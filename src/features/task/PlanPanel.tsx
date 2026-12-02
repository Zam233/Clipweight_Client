/**
 * 计划面板（路线 C / C4）。
 *
 * B10（2026-10-28 PRD / 缺口 N2）：主 agent 化之后 Plan **只是初始假设**
 * （后端 `hypothesis_only=true`）。真实执行由 tool_loop 按现场决定，步骤状态
 * 可能永远停在 pending。所以：
 * - `hypothesis_only !== false` → 按「初始假设」展示：不显示执行进度条、不把
 *   pending 说成"待执行"，明确告诉用户"按现场决定，可能不按这里走"；
 * - 老数据（`hypothesis_only === false`）→ 保留原来的计划/确认语义。
 */

import { AlertTriangle, Check, Loader2, Play, SkipForward, X } from 'lucide-react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';

import { Badge, Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import type { Plan, PlanStep, Task } from '@/types/task';

import { KIND_CN, STEP_STATUS_CN, moneyText, stepLabel } from './labels';

interface Props {
  task: Task;
  busy?: boolean;
  onStart?: () => void;
  onReplan?: () => void;
  className?: string;
}

function StepIcon({ step }: { step: PlanStep }) {
  useTranslation();
  switch (step.status) {
    case 'done':
      return <Check className="w-3.5 h-3.5 text-success" />;
    case 'failed':
      return <X className="w-3.5 h-3.5 text-error" />;
    case 'running':
      return <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />;
    case 'skipped':
      return <SkipForward className="w-3.5 h-3.5 text-on-surface-variant" />;
    default:
      return <span className="w-1.5 h-1.5 rounded-full bg-outline-variant" />;
  }
}

function estimateOf(plan: Plan): { known: boolean; total: number } {
  let total = 0;
  let known = false;
  for (const step of plan.steps) {
    if (typeof step.est_cost_usd === 'number') {
      total += step.est_cost_usd;
      known = true;
    }
  }
  return { known, total };
}

export function PlanPanel({ task, busy, onStart, onReplan, className }: Props) {
  useTranslation();
  const plan = task.plan;
  if (!plan) {
    return (
      <p className="text-caption text-on-surface-variant py-4">
        {i18nT('feat_task.k_3872a49a')} </p>
    );
  }
  const est = estimateOf(plan);
  const started = ['running', 'done', 'failed', 'paused'].includes(task.status);
  // 只有后端明确说"不是假设"（老数据）才按执行进度展示
  const hypothesis = plan.hypothesis_only !== false;

  return (
    <section
      className={cn('space-y-3', className)}
      aria-label={hypothesis ? i18nT('feat_task.k_4e33eec4') : i18nT('feat_task.k_822376cc')}
      data-hypothesis={hypothesis ? 'true' : 'false'}
    >
      <header className="flex items-center gap-2 flex-wrap">
        <h3 className="text-body-sm font-semibold text-on-surface">
          {hypothesis ? i18nT('feat_task.k_4e33eec4') : i18nT('feat_task.k_c17bb5de')}（{plan.steps.length} {i18nT('feat_task.k_9dc953da')} </h3>
        <Badge variant={hypothesis ? 'info' : 'default'}>
          {hypothesis ? i18nT('feat_task.k_4b8d57c4') : i18nT('feat_task.k_fe584c0e', { v0: plan.version })}
        </Badge>
        {plan.version > 1 && <Badge variant="info">{i18nT('feat_task.k_5598a7a0')} {plan.version - 1} {i18nT('feat_copilot.k_5e5b8169')}</Badge>}
        <span className="text-caption text-on-surface-variant ml-auto">
          {est.known
            ? i18nT('residual.costEstimateLabel', { v0: hypothesis ? i18nT('feat_task.k_13c308cf') : i18nT('feat_task.k_545d6d31'), v1: moneyText(est.total) })
            : i18nT('feat_task.k_697bb9e1')}
        </span>
      </header>

      {hypothesis && (
        <p
          className="text-caption text-on-surface-variant rounded-cw-sm bg-surface-container px-2.5 py-2"
          data-testid="plan-hypothesis-note"
        >
          {i18nT('feat_task.k_6ae29038')} </p>
      )}

      {plan.rationale && (
        <p className="text-caption text-on-surface-variant">{asText(plan.rationale)}</p>
      )}

      <ol className="space-y-1.5">
        {plan.steps.map((step, index) => (
          <li
            key={step.id}
            className="flex items-start gap-2 rounded-cw-sm bg-surface-container px-2.5 py-2"
          >
            <span className="mt-0.5 w-4 shrink-0 flex justify-center">
              <StepIcon step={step} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-caption font-mono text-on-surface-variant">
                  {index + 1}.
                </span>
                <span className="text-body-sm text-on-surface">{asText(stepLabel(step))}</span>
                <Badge variant="default">{KIND_CN[step.kind] ?? asText(step.kind)}</Badge>
                {hypothesis && step.status === 'pending' ? (
                  <Badge variant="default">{i18nT('feat_task.k_b4642779')}</Badge>
                ) : (
                  <Badge
                    variant={
                      step.status === 'failed'
                        ? 'error'
                        : step.status === 'done'
                          ? 'success'
                          : 'default'
                    }
                  >
                    {STEP_STATUS_CN[step.status] ?? asText(step.status)}
                  </Badge>
                )}
                {step.attempt > 1 && (
                  <span className="text-caption text-on-surface-variant">
                    {i18nT('feat_supervisor.k_dae828fe')} {step.attempt} {i18nT('feat_copilot.k_5e5b8169')} </span>
                )}
              </div>
              {step.why && (
                <p className="text-caption text-on-surface-variant mt-0.5">{asText(step.why)}</p>
              )}
              {step.error && (
                <p className="text-caption text-error mt-0.5 flex items-start gap-1">
                  <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                  {asText(step.error)}
                </p>
              )}
              {step.result_brief && !step.error && (
                <p className="text-caption text-on-surface-variant mt-0.5">
                  {asText(step.result_brief)}
                </p>
              )}
            </div>
            <span className="text-caption text-on-surface-variant shrink-0">
              {step.duration_ms > 0 ? `${Math.round(step.duration_ms)}ms` : ''}
            </span>
          </li>
        ))}
      </ol>

      <div className="flex items-center gap-2 flex-wrap">
        <Button
          size="sm"
          onClick={onStart}
          disabled={busy || started || task.status === 'cancelled'}
        >
          <Play className="w-3.5 h-3.5 mr-1" />
          {started ? i18nT('feat_task.k_6b9afe62') : hypothesis ? i18nT('feat_task.k_5a976124') : i18nT('feat_task.k_39e53435')}
        </Button>
        <Button size="sm" variant="outline" onClick={onReplan} disabled={busy || started}>
          {i18nT('feat_task.k_c4a314cf')} </Button>
        <span className="text-caption text-on-surface-variant">
          {i18nT('feat_task.k_ab7d0641')} </span>
      </div>
    </section>
  );
}
