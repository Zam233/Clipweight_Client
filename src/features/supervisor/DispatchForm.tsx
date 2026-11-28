/**
 * 人工改派工单（F4）。
 *
 * 只允许选核心环节；必须写理由（进账本留痕）。
 *
 * 文案纪律：结果必须**如实**——重跑真起来了才说「已开始重做」，跑不起来要说清
 * 为什么（管线不在内存 / 没有前置成功结果 / 已在跑）。旧文案「已登记，重试该环节
 * 后生效」在后端根本不触发重试，属于骗人。
 */

import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { DispatchResponse } from '@/types/supervisor';

import { STAGE_CN, stageLabel } from './labels';

const STAGES = ['structure', 'material', 'edit', 'animation', 'audio'] as const;

interface Props {
  onSubmit?: (order: { target_stage: string; reason: string }) => void;
  busy?: boolean;
  result?: DispatchResponse | null;
  className?: string;
}

export function DispatchForm({ onSubmit, busy, result, className }: Props) {
  useTranslation();
  const [stage, setStage] = useState<string>('edit');
  const [reason, setReason] = useState('');

  const disabled = busy || !reason.trim();

  const outcome = (() => {
    if (!result) return i18nT('feat_supervisor.k_6907e32d');
    if (result.retry?.retried) {
      return i18nT('feat_supervisor.k_78bc340b', { v0: stageLabel(result.order?.target_stage ?? stage) });
    }
    return i18nT('residual.dispatchRedoNotStarted', { v0: result.retry?.reason || i18nT('feat_plugins.k_1a3f23c8') });
  })();

  return (
    <form
      className={cn('space-y-2', className)}
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled) return;
        onSubmit?.({ target_stage: stage, reason: reason.trim() });
      }}
    >
      <label className="block text-caption text-on-surface-variant">
        {i18nT('feat_supervisor.k_8fecedbc')} <select
          className="mt-1 w-full bg-surface-container rounded-cw-sm px-2 py-1 text-body-sm text-on-surface"
          value={stage}
          onChange={(e) => setStage(e.target.value)}
        >
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {stageLabel(s)}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-caption text-on-surface-variant">
        {i18nT('feat_supervisor.k_81a95346')} <textarea
          className="mt-1 w-full bg-surface-container rounded-cw-sm px-2 py-1 text-body-sm text-on-surface"
          rows={2}
          value={reason}
          placeholder={i18nT('feat_supervisor.k_2354c623')}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>

      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={disabled}>
          {i18nT('feat_supervisor.k_a6ae3878')} </Button>
        <span
          className={cn(
            'text-caption',
            result?.retry && !result.retry.retried ? 'text-error' : 'text-on-surface-variant',
          )}
        >
          {result ? outcome : i18nT('feat_supervisor.k_0b4fb322', { v0: STAGE_CN[stage] ?? stage })}
        </span>
      </div>
    </form>
  );
}
