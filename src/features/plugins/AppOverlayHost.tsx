/**
 * `app.overlay` 宿主 —— 插件声明的全局浮层，由这里统一渲染。
 *
 * 为什么不写在 App.tsx 里：浮层的内容（缺什么、为什么缺、怎么装）属于**插件**
 * 的知识，不是宿主的。宿主只提供 slot + 一个声明式渲染器：
 * 插件在 `ui_slot` 贡献里给出 `payload.kind = installable-dependency`
 * （probe 端点 / install 端点 / 文案），这里就能画出「缺失提示 + 一键安装」，
 * 且同一套代码对 ffmpeg、模型权重、任何可选二进制一视同仁。
 *
 * P12 / P17：
 * - 所有来自插件的 copy / state 文案统一过 `asText()`；
 * - 稳定 memo 化 `payload` 避免重渲染触发重复 probe；
 * - FIFO 队列保证同一时刻只弹一个全局浮层，关闭后再展示下一个。
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';

import { usePluginSlots } from './usePluginSlots';
import {
  readInstallableDependency,
  useInstallableDependency,
  type DependencyGate,
} from './useInstallableDependency';
import { usableContributions, type SlotContribution } from './slots';

interface DialogProps {
  gate: DependencyGate;
  contributionId: string;
  className?: string;
}

/** 单个「可安装依赖」浮层（纯展示，状态在 hook 里） */
export function InstallableDependencyDialog({ gate, contributionId, className }: DialogProps) {
  useTranslation();
  const { payload, state, visible, showSuccess, snooze, install, dismissSuccess } = gate;
  const copy = payload.copy ?? {};
  const titleId = useId();
  const descId = useId();
  const primaryBtn = useRef<HTMLButtonElement>(null);

  const open = visible || showSuccess;
  // P2-19：插件覆盖层打开时停用单键快捷键
  useModalKeybindingGuard(open);

  useEffect(() => {
    if (!open) return;
    primaryBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showSuccess) dismissSuccess();
      else snooze();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, showSuccess, dismissSuccess, snooze]);

  if (!open) return null;

  const dialogClass = cn(
    'fixed inset-0 z-[60] flex items-center justify-center bg-black/50',
    className,
  );
  const safeId = asText(contributionId);
  const safeVersion = asText(state.version);
  const safeMessage = asText(state.message);

  if (showSuccess) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-contribution={safeId}
        className={dialogClass}
      >
        <div className="w-[560px] max-w-[92vw] rounded-cw-md border border-outline-variant/40 bg-surface-container p-4 space-y-3">
          <h2 id={titleId} className="text-body-sm font-semibold text-on-surface">
            {copy.successTitle ? asText(copy.successTitle) : i18nT('feat_plugins.k_79a649b3')}
          </h2>
          <p className="text-caption text-on-surface-variant">
            {copy.successBody ? asText(copy.successBody) : i18nT('feat_plugins.k_f0755822')}
            {safeVersion ? i18nT('feat_plugins.k_9e4ce2d9', { v0: safeVersion }) : ''}
          </p>
          <footer className="flex justify-end">
            <Button size="sm" onClick={dismissSuccess} autoFocus>
              {i18nT('feat_plugins.k_cb63c62e')}
            </Button>
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      data-contribution={safeId}
      className={dialogClass}
    >
      <div className="w-[600px] max-w-[92vw] rounded-cw-md border border-outline-variant/40 bg-surface-container p-4 space-y-3">
        <h2 id={titleId} className="text-body-sm font-semibold text-on-surface">
          {copy.title ? asText(copy.title) : i18nT('feat_plugins.k_c388da16', { v0: safeId })}
        </h2>

        <div id={descId} className="space-y-2 text-caption text-on-surface-variant">
          {copy.why && <p>{asText(copy.why)}</p>}
          {copy.benefit && <p>{asText(copy.benefit)}</p>}
        </div>

        {state.installing && (
          <p className="text-caption text-primary">
            {i18nT('feat_plugins.k_2d23c034')} {state.waitedSec}{i18nT('feat_plugins.k_0a1886ef')}
          </p>
        )}

        {!state.installing && state.failed && (
          <p className="text-caption text-error">
            {i18nT('feat_plugins.k_0b16527f')}{safeMessage || i18nT('feat_plugins.k_1a3f23c8')}{i18nT('feat_plugins.k_9111e2d3')}
          </p>
        )}

        {!state.installing && state.cancelled && (
          <p className="text-caption text-on-surface-variant">
            {i18nT('feat_plugins.k_71d2c30a')}
          </p>
        )}

        {!state.installing && !state.failed && safeMessage && (
          <p className="text-caption text-on-surface-variant">{i18nT('feat_plugins.k_57a820ea')}{safeMessage}</p>
        )}

        <footer className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={snooze}>
            {state.installing
              ? i18nT('feat_plugins.k_c0422837')
              : (copy.laterLabel ? asText(copy.laterLabel) : i18nT('feat_plugins.k_52b7c8fa'))}
          </Button>
          <Button size="sm" ref={primaryBtn} onClick={() => void install()} disabled={state.installing}>
            {state.installing
              ? (copy.installingLabel ? asText(copy.installingLabel) : i18nT('export.k_b2c69136'))
              : state.failed
                ? (copy.retryLabel ? asText(copy.retryLabel) : i18nT('feat_plugins.k_87c0fd2d'))
                : (copy.installLabel ? asText(copy.installLabel) : i18nT('feat_plugins.k_9615563c'))}
          </Button>
        </footer>
      </div>
    </div>
  );
}

function DependencyOverlayInner({
  overlayKey,
  contribution,
  payload,
  activeKey,
  onWantsOpen,
}: {
  overlayKey: string;
  contribution: SlotContribution;
  payload: NonNullable<ReturnType<typeof readInstallableDependency>>;
  activeKey: string | null;
  onWantsOpen: (key: string, wants: boolean) => void;
}) {
  useTranslation();
  const gate = useInstallableDependency(contribution, payload);
  const wantsOpen = gate.visible || gate.showSuccess;

  useEffect(() => {
    onWantsOpen(overlayKey, wantsOpen);
    return () => onWantsOpen(overlayKey, false);
  }, [overlayKey, wantsOpen, onWantsOpen]);

  if (activeKey !== overlayKey) return null;
  return <InstallableDependencyDialog gate={gate} contributionId={contribution.id} />;
}

function DependencyOverlay({
  overlayKey,
  contribution,
  activeKey,
  onWantsOpen,
}: {
  overlayKey: string;
  contribution: SlotContribution;
  activeKey: string | null;
  onWantsOpen: (key: string, wants: boolean) => void;
}) {
  useTranslation();
  const payload = useMemo(() => readInstallableDependency(contribution), [contribution]);
  if (!payload) return null;
  return (
    <DependencyOverlayInner
      overlayKey={overlayKey}
      contribution={contribution}
      payload={payload}
      activeKey={activeKey}
      onWantsOpen={onWantsOpen}
    />
  );
}

/** 全局挂载点：App 里挂一次，插件贡献什么就渲染什么（FIFO 队列一次只展示一个浮层） */
export function AppOverlayHost() {
  useTranslation();
  const raw = usePluginSlots('app.overlay');
  const [queue, setQueue] = useState<string[]>([]);

  const items = useMemo(
    () => usableContributions(raw, {}, (c) => Boolean(readInstallableDependency(c))),
    [raw],
  );

  const onWantsOpen = useCallback((key: string, wants: boolean) => {
    setQueue((prev) => {
      const has = prev.includes(key);
      if (wants && !has) return [...prev, key];
      if (!wants && has) return prev.filter((k) => k !== key);
      return prev;
    });
  }, []);

  const activeKey = queue[0] ?? null;

  return (
    <>
      {items.map((c) => {
        const overlayKey = `${c.owner ?? ''}:${c.id}`;
        return (
          <DependencyOverlay
            key={overlayKey}
            overlayKey={overlayKey}
            contribution={c}
            activeKey={activeKey}
            onWantsOpen={onWantsOpen}
          />
        );
      })}
    </>
  );
}
