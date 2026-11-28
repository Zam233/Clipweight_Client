import { useEffect } from 'react';
import { t as i18nT } from '@/i18n';
import type { HealthResponse } from '@/types/api';
import {
  useHealthStore,
  EXPECTED_CONTRACT_VERSION,
  type BackendStatus,
} from '@/stores/healthStore';

export { EXPECTED_CONTRACT_VERSION, type BackendStatus };

/** 后端 `/health` 里各组件状态的自有字段（service/status 之外的部件）。 */
export type BackendComponent = 'mongodb' | 'llm' | 'ffmpeg' | 'hyperframes' | 'queue';

export interface BackendHealthDetail {
  status: BackendStatus;
  /** 原始响应（离线/未上报时为空） */
  detail: HealthResponse | null;
  /** 后端合同版本与前端期望不一致（含旧后端缺字段）：必须显式提示，不能静默连 */
  contractMismatch: boolean;
}

/**
 * 探测后端连接状态**与组件健康**：底层由全局单例 `useHealthStore` 维护引用计数轮询（30s），
 * 首页、侧栏、创作页与设置页共享同一份健康快照，切页不会重复探测或重置状态。
 */
export function useBackendHealthDetail(): BackendHealthDetail {
  const status = useHealthStore((s) => s.status);
  const detail = useHealthStore((s) => s.detail);
  const contractMismatch = useHealthStore((s) => s.contractMismatch);
  const acquirePolling = useHealthStore((s) => s.acquirePolling);

  useEffect(() => acquirePolling(), [acquirePolling]);

  return { status, detail, contractMismatch };
}

/**
 * 只要连接状态时用这个（Agent 面板等）。内部复用 detail 版本，避免两个轮询器。
 */
export function useBackendHealth(): BackendStatus {
  return useBackendHealthDetail().status;
}

/** 组件状态的展示口径：ok 绿、未配置/未找到 黄、错误/断开 红、其余灰。 */
export function componentTone(value?: string): 'ok' | 'warn' | 'error' | 'idle' {
  const status = (value ?? '').toLowerCase();
  if (!status) return 'idle';
  if (['ok', 'ready', 'idle'].includes(status)) return 'ok';
  if (['no_key', 'not_found', 'checking', 'disabled', 'skipped'].includes(status)) return 'warn';
  return 'error';
}

export interface HealthComponentChip {
  key: BackendComponent;
  label: string;
  value: string;
  valueLabel: string;
  tone: 'ok' | 'warn' | 'error' | 'idle';
}

const COMPONENT_LABELS: Record<BackendComponent, string> = {
  get mongodb() { return i18nT('commonExtra.k_f4dbbc63'); },
  get llm() { return i18nT('commonExtra.k_3401ed05'); },
  ffmpeg: 'FFmpeg',
  get hyperframes() { return i18nT('commonExtra.k_b45f5a9b'); },
  get queue() { return i18nT('export.k_154398b0'); },
};

const VALUE_LABELS: Record<string, string> = {
  get ok() { return i18nT('commonExtra.k_b796f2d4'); },
  get ready() { return i18nT('commonExtra.k_b796f2d4'); },
  get no_key() { return i18nT('commonExtra.k_8e5cdf84'); },
  get not_found() { return i18nT('commonExtra.k_6f7dc945'); },
  get checking() { return i18nT('commonExtra.k_34494f55'); },
  get disconnected() { return i18nT('commonExtra.k_f2f3e980'); },
  get error() { return i18nT('commonExtra.k_5caf2793'); },
  get idle() { return i18nT('commonExtra.k_837e7a10'); },
  get disabled() { return i18nT('common.disabled'); },
};

/**
 * 把 `/health` 的组件字段翻成可展示的 chip（**只翻译后端给的，不推测**）。
 * 缺字段就不出现——后端没上报的组件不该在界面上装成"正常"。
 */
export function buildHealthComponents(detail: HealthResponse | null): HealthComponentChip[] {
  if (!detail) return [];
  const chips: HealthComponentChip[] = [];
  const order: BackendComponent[] = ['mongodb', 'llm', 'ffmpeg', 'hyperframes', 'queue'];
  for (const key of order) {
    let raw: unknown = detail[key];
    if (key === 'queue') {
      // 后端没上报队列就不出现（不让"没探测"伪装成"空闲"）
      if (
        detail.queue === undefined
        && detail.queue_pending === undefined
        && detail.queue_running === undefined
      ) {
        continue;
      }
      const pending = detail.queue_pending ?? 0;
      const running = detail.queue_running ?? 0;
      raw = detail.queue ?? 'idle';
      const value = String(raw);
      chips.push({
        key,
        label: COMPONENT_LABELS[key],
        value,
        valueLabel:
          pending || running
            ? `${VALUE_LABELS[value] ?? value} ${running}/${pending}`
            : VALUE_LABELS[value] ?? value,
        tone: componentTone(value),
      });
      continue;
    }
    if (raw === undefined || raw === null || raw === '') continue;
    const value = String(raw);
    chips.push({
      key,
      label: COMPONENT_LABELS[key],
      value,
      valueLabel: VALUE_LABELS[value] ?? value,
      tone: componentTone(value),
    });
  }
  return chips;
}
