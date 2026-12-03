/**
 * `app.overlay` 的「可安装依赖」通用钩子。
 *
 * 插件在贡献里声明（后端 `ui_slot` 贡献的 payload）：
 * ```json
 * {
 *   "kind": "installable-dependency",
 *   "probe":   {"endpoint": "/api/x", "path": "dep", "installedField": "installed"},
 *   "install": {"endpoint": "/api/x/install", "method": "POST", "pollMs": 2000},
 *   "copy":    {"title": "...", "why": "...", "benefit": "...", ...}
 * }
 * ```
 * 宿主只按这份声明行事：探状态 → 缺就弹框 → 点安装 → 轮询到装好。
 * **不认识任何具体依赖**（chrome / ffmpeg / 模型权重都一样能跑）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';

import { asRecord, pickPath, probeEndpoint, triggerEndpoint } from './overlayActions';
import { authorizePluginCall } from './pluginApiGuard';
import type { SlotContribution } from './slots';

export interface InstallableDependencyPayload {
  kind: 'installable-dependency';
  once?: { scope?: 'backend-boot'; bootIdField?: string };
  probe: {
    endpoint: string;
    path?: string;
    installedField?: string;
    installingField?: string;
    versionField?: string;
    resultField?: string;
  };
  install: { endpoint: string; method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; pollMs?: number };
  copy?: {
    title?: string;
    why?: string;
    benefit?: string;
    installLabel?: string;
    retryLabel?: string;
    laterLabel?: string;
    installingLabel?: string;
    successTitle?: string;
    successBody?: string;
  };
}

export interface DependencyState {
  loaded: boolean;
  installed: boolean;
  installing: boolean;
  version: string;
  message: string;
  failed: boolean;
  /** C4：用户主动取消安装——与失败分开，UI 用中性文案，不给“重试”暗示。 */
  cancelled: boolean;
  waitedSec: number;
}

const EMPTY: DependencyState = {
  loaded: false,
  installed: true, // 拿到状态前不弹，避免闪一下
  installing: false,
  version: '',
  message: '',
  failed: false,
  cancelled: false,
  waitedSec: 0,
};

/** 从贡献里取出「可安装依赖」payload；不是这类贡献返回 null。 */
export function readInstallableDependency(
  contribution: SlotContribution,
): InstallableDependencyPayload | null {
  const payload = asRecord(contribution.payload ?? contribution.layout ?? {});
  if (payload.kind !== 'installable-dependency') return null;
  const probe = asRecord(payload.probe);
  const install = asRecord(payload.install);
  const endpoint = typeof probe.endpoint === 'string' ? probe.endpoint : '';
  const installEndpoint = typeof install.endpoint === 'string' ? install.endpoint : '';
  if (!endpoint || !installEndpoint) return null;
  // PL-01：在读取贡献时就把非法/未登记端点挡掉，整个浮层不渲染，
  // 也不发探针或安装请求（默认拒绝，不依赖后续调用点记得校验）。
  if (!authorizePluginCall({ endpoint, method: 'GET' }).ok) return null;
  if (!authorizePluginCall({
    endpoint: installEndpoint, method: install.method ?? 'POST',
  }).ok) return null;
  return {
    kind: 'installable-dependency',
    once: payload.once as InstallableDependencyPayload['once'],
    probe: { ...(probe as InstallableDependencyPayload['probe']), endpoint },
    install: { ...(install as InstallableDependencyPayload['install']), endpoint: installEndpoint },
    copy: (payload.copy as InstallableDependencyPayload['copy']) ?? undefined,
  };
}

/** localStorage（跨刷新持久）——一次性提示要去重到「后端进程」级别，不能用 sessionStorage。 */
function onceKey(contributionId: string, bootId: string): string {
  return `cw:overlay-shown:${contributionId}:${bootId}`;
}

function readOnce(contributionId: string, bootId: string): boolean {
  if (!bootId) return false;
  try {
    return localStorage.getItem(onceKey(contributionId, bootId)) === '1';
  } catch {
    return false;
  }
}

function markOnce(contributionId: string, bootId: string): void {
  if (!bootId) return;
  try {
    const prefix = `cw:overlay-shown:${contributionId}:`;
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix) && key !== onceKey(contributionId, bootId)) {
        localStorage.removeItem(key);
      }
    }
    localStorage.setItem(onceKey(contributionId, bootId), '1');
  } catch {
    // 隐私模式禁写：退化成「本次渲染提示一次」
  }
}

function snoozeKey(contributionId: string): string {
  return `cw:overlay-snooze:${contributionId}`;
}

function readSnooze(contributionId: string): boolean {
  try {
    return sessionStorage.getItem(snoozeKey(contributionId)) === '1';
  } catch {
    return false;
  }
}

export interface DependencyGate {
  payload: InstallableDependencyPayload;
  state: DependencyState;
  visible: boolean;
  showSuccess: boolean;
  snooze: () => void;
  install: () => Promise<void>;
  dismissSuccess: () => void;
}

export function useInstallableDependency(
  contribution: SlotContribution,
  payload: InstallableDependencyPayload,
): DependencyGate {
  const pollMs = Math.max(500, Number(payload.install.pollMs) || 2000);
  const [state, setState] = useState<DependencyState>(EMPTY);
  const [snoozed, setSnoozed] = useState<boolean>(() => readSnooze(contribution.id));
  const [showSuccess, setShowSuccess] = useState(false);
  const [bootId, setBootId] = useState('');
  const [onceBlocked, setOnceBlocked] = useState(false);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearInterval(timer.current);
    };
  }, []);

  // P17：拆出原始字符串/布尔依赖，防止新 payload 对象引用引发重复 probe 循环
  const probeEndpointUrl = payload.probe.endpoint;
  const probePath = payload.probe.path;
  const probeInstalledField = payload.probe.installedField ?? 'installed';
  const probeInstallingField = payload.probe.installingField ?? 'installing';
  const probeVersionField = payload.probe.versionField ?? 'version';
  const probeResultField = payload.probe.resultField ?? 'last_result';
  const hasOnce = Boolean(payload.once);
  const onceBootIdField = payload.once?.bootIdField ?? 'boot_id';
  const installEndpointUrl = payload.install.endpoint;
  const installMethod = payload.install.method ?? 'POST';

  const refresh = useCallback(async () => {
    try {
      const raw = await probeEndpoint(probeEndpointUrl, contribution.owner ?? '', contribution.id);
      if (!alive.current) return;
      const node = asRecord(pickPath(raw, probePath));
      const installed = Boolean(node[probeInstalledField]);
      const result = asRecord(node[probeResultField]);
      if (hasOnce) {
        const id = String(raw[onceBootIdField] ?? '');
        setBootId(id);
        setOnceBlocked(readOnce(contribution.id, id));
      }
      setState((prev) => {
        if (installed && prev.installing) setShowSuccess(true);
        return {
          loaded: true,
          installed,
          installing: Boolean(node[probeInstallingField]),
          version: String(node[probeVersionField] ?? ''),
          message: String(result.message ?? ''),
          failed: result.ok === false,
          cancelled: false,
          waitedSec: installed ? 0 : prev.waitedSec,
        };
      });
      if (installed) stopPolling();
    } catch {
      if (alive.current) setState((prev) => (prev.loaded ? prev : { ...EMPTY, loaded: true }));
    }
  }, [
    contribution.id,
    contribution.owner,
    probeEndpointUrl,
    probePath,
    probeInstalledField,
    probeInstallingField,
    probeVersionField,
    probeResultField,
    hasOnce,
    onceBootIdField,
    stopPolling,
  ]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const visible =
    state.loaded && !state.installed && !snoozed && !onceBlocked;

  useEffect(() => {
    if (!visible || !hasOnce || !bootId) return;
    markOnce(contribution.id, bootId);
  }, [visible, hasOnce, bootId, contribution.id]);

  useEffect(() => {
    if (!state.installing || state.installed) {
      stopPolling();
      return;
    }
    if (timer.current) return;
    timer.current = setInterval(() => {
      setState((prev) =>
        prev.installing
          ? { ...prev, waitedSec: prev.waitedSec + Math.max(1, Math.round(pollMs / 1000)) }
          : prev,
      );
      void refresh();
    }, pollMs);
  }, [state.installing, state.installed, pollMs, refresh, stopPolling]);

  const install = useCallback(async () => {
    setState((prev) => ({ ...prev, installing: true, failed: false, message: '', waitedSec: 0 }));
    try {
      const res = await triggerEndpoint(
        installEndpointUrl,
        installMethod,
        contribution.owner ?? '',
        contribution.id,
      );
      if (res.ok === false) {
        if (res.cancelled === true) {
          setState((prev) => ({
            ...prev, installing: false, failed: false, cancelled: true, message: '',
          }));
          return;
        }
        setState((prev) => ({
          ...prev,
          installing: false,
          failed: true,
          cancelled: false,
          message: String(res.message ?? i18nT('feat_plugins.k_62a76b64')),
        }));
        return;
      }
      setState((prev) => ({ ...prev, cancelled: false }));
    } catch (e) {
      setState((prev) => ({
        ...prev,
        installing: false,
        failed: true,
        message: e instanceof Error ? e.message : i18nT('feat_plugins.k_9ba47ba4'),
      }));
      return;
    }
    await refresh();
  }, [contribution.id, contribution.owner, installEndpointUrl, installMethod, refresh]);

  const snooze = useCallback(() => {
    try {
      sessionStorage.setItem(snoozeKey(contribution.id), '1');
    } catch {
      // 隐私模式禁写：仅本次渲染生效
    }
    setSnoozed(true);
  }, [contribution.id]);

  const dismissSuccess = useCallback(() => setShowSuccess(false), []);

  return {
    payload,
    state,
    visible,
    showSuccess,
    snooze,
    install,
    dismissSuccess,
  };
}
