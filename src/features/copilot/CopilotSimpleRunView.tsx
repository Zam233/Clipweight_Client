/**
 * 任务简洁执行视图（WP-1.4）：
 * 与专业追踪视图互补，面向常规创作场景：阶段进度（含成本）+ 进行中/最近工具活动 + 审批/提问 + 产物。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { asText } from '@/lib/render';
import { parseTaskEvent } from '@/features/task/eventSchema';
import type { TaskEvent } from '@/types/task';
import type { CallRow } from './CopilotTaskRunTab';

export interface CopilotSimpleRunViewProps {
  events: TaskEvent[];
  calls: CallRow[];
  onOpenStage?: (stage: string) => void;
  onInspectEvent?: (seq: number) => void;
}

export function CopilotSimpleRunView({
  events,
  calls,
  onOpenStage,
  onInspectEvent,
}: CopilotSimpleRunViewProps) {
  useTranslation();

  const stages = React.useMemo(() => {
    const map = new Map<string, { stage: string; status: string; summary?: string; cost?: number }>();
    for (const ev of events) {
      const parsed = parseTaskEvent(ev);
      if (parsed.kind !== 'step_start' && parsed.kind !== 'step_end') continue;
      const { stage, status, summary, cost_usd } = parsed.stage;
      if (!stage) continue;
      if (parsed.kind === 'step_start') map.set(stage, { stage, status: 'running' });
      else map.set(stage, { stage, status: status ?? 'done', summary, cost: cost_usd });
    }
    return Array.from(map.values());
  }, [events]);

  const recentCalls = React.useMemo(() => calls.slice(-15).reverse(), [calls]);

  return (
    <div className="space-y-3 p-3 text-caption" data-testid="copilot-simple-run-view">
      {stages.length > 0 && (
        <section>
          <p className="mb-1.5 text-label-sm font-medium text-on-surface">{i18nT('feat_copilot.k_4ca39faa')}</p>
          <ul className="space-y-1">
            {stages.map((s) => (
              <li
                key={s.stage}
                className="flex items-center gap-2 rounded-cw-sm bg-surface-container px-2.5 py-1.5"
              >
                {s.status === 'running' ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                ) : s.status === 'failed' || s.status === 'error' ? (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-error" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-track-audio" />
                )}
                <button
                  type="button"
                  onClick={() => onOpenStage?.(s.stage)}
                  className="font-medium text-on-surface hover:text-primary hover:underline cursor-pointer"
                >
                  {s.stage}
                </button>
                <span className="min-w-0 flex-1 truncate text-on-surface-variant/80">
                  {asText(s.summary)}
                </span>
                {typeof s.cost === 'number' && s.cost > 0 && (
                  <span className="shrink-0 font-mono text-on-surface-variant/60">
                    ${s.cost.toFixed(4)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {recentCalls.length > 0 && (
        <section>
          <p className="mb-1.5 text-label-sm font-medium text-on-surface">
            {i18nT('feat_copilot.simpleRecentTools', { v0: calls.length })}
          </p>
          <ul className="space-y-1">
            {recentCalls.map((c) => {
              const running = c.status === 'running';
              const ok = c.status === 'ok' || c.status === 'success' || c.status === 'dry_run' || c.status === '';
              return (
                <li key={c.key}>
                  <button
                    type="button"
                    onClick={() => onInspectEvent?.(c.seq)}
                    className="flex w-full items-center gap-2 rounded-cw-xs px-2 py-1 text-left hover:bg-surface-container cursor-pointer"
                  >
                    {running ? (
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin text-primary" />
                    ) : ok ? (
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-primary" />
                    ) : (
                      <XCircle className="h-3 w-3 shrink-0 text-error" />
                    )}
                    <span className="truncate font-mono text-on-surface">{asText(c.skill || c.tool)}</span>
                    <span className="ml-auto shrink-0 text-on-surface-variant/60">
                      {running ? i18nT('feat_task.k_1f425b6b') : typeof c.ms === 'number' ? `${c.ms}ms` : c.status}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
