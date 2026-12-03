/**
 * 单个 run 的详情（PRD §5 P1-1）。
 *
 * 后端 `GET /api/task/{id}/runs/{run_id}` 返回的是一整份 `AgentResult`：
 * brief / outputs / needs / failure / degradations / tool_calls_path。旧界面上
 * 这些字段**一个都看不到**——用户只知道"animation 跑了两次、有一次 degraded"，
 * 不知道它被要求做什么、产出了什么、缺了什么。这一块就是把那次派发摊开。
 *
 * 纪律：
 * - 按「输入要求 → 产出 → 待补 → 失败 → 降级 → 轨迹文件」顺序，空字段显式说"没有记录"；
 * - 不伪造 `agent` 名字（后端 `AgentResult` 没有该字段，就只显示 stage/role）；
 * - 404 给"记录不可用 + 重试"，不把已加载内容清空。
 */

import { useCallback, useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Copy } from 'lucide-react';

import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import { taskApi } from '@/services/api';
import { TaskToolTrace } from './TaskToolTrace';
import type { TaskRunDegradation, TaskRunDetail as RunDetail, TaskRunIssue } from '@/types/task';

import { describeRunActionError } from './taskApiError';

interface Props {
  taskId: string;
  runId: string;
  className?: string;
}

function _str(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 1);
  } catch {
    return String(value);
  }
}

function Section({ title, children, empty }: {
  title: string;
  children?: React.ReactNode;
  empty?: string;
}) {
  useTranslation();
  return (
    <div className="mt-1.5">
      <p className="text-caption font-medium text-on-surface-variant">{title}</p>
      {children ? (
        <div className="mt-0.5 space-y-0.5 text-caption text-on-surface">{children}</div>
      ) : (
        <p className="mt-0.5 text-caption text-on-surface-variant/60">{empty || i18nT('feat_task.k_09f60f26')}</p>
      )}
    </div>
  );
}

function CopyPath({ path }: { path: string }) {
  useTranslation();
  if (!path) return null;
  return (
    <button
      type="button"
      title={i18nT('feat_copilot.k_e0c29eae')}
      data-run-path={path}
      className="mt-0.5 inline-flex items-center gap-1 font-mono text-caption text-on-surface-variant/70 underline decoration-dotted hover:text-on-surface"
      onClick={() => { void navigator.clipboard?.writeText(path); }}
    >
      <Copy className="w-3 h-3" />
      {path.split(/[\\/]/).slice(-2).join('/')}
    </button>
  );
}

function DegradationList({ items }: { items: TaskRunDegradation[] }) {
  useTranslation();
  if (!items.length) return null;
  return (
    <ul className="space-y-0.5" data-testid="run-detail-degradations">
      {items.map((d, i) => (
        <li key={`${asText(d.kind) || 'k'}-${i}`} className="text-caption">
          <span className="mr-1 font-mono text-warning">{asText(d.kind) || i18nT('feat_task.k_f9f4256f')}</span>
          {d.scope && <span className="text-on-surface-variant/60">{asText(d.scope)} </span>}
          {d.detail && <span className="text-on-surface-variant">{asText(d.detail)}</span>}
        </li>
      ))}
    </ul>
  );
}

function IssueList({ items }: { items: TaskRunIssue[] }) {
  useTranslation();
  if (!items.length) return null;
  return (
    <ul className="space-y-0.5" data-testid="run-detail-issues">
      {items.map((it, i) => {
        const retryIds = it.retry?.inputs?.retry_clip_ids;
        return (
          <li key={`${asText(it.clip_id) || 'i'}-${i}`} className="text-caption">
            <span className="mr-1 font-mono text-error">{asText(it.category) || 'issue'}</span>
            {it.clip_id && <span className="mr-1 font-mono">{asText(it.clip_id)}</span>}
            {it.reason && <span className="text-on-surface-variant">{asText(it.reason)}</span>}
            {Array.isArray(retryIds) && retryIds.length > 0 && (
              <span className="ml-1 text-on-surface-variant/60">
                {i18nT('feat_task.k_d9fa0363')} {retryIds.map((x) => asText(x)).join(', ')}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function TaskRunDetail({ taskId, runId, className }: Props) {
  useTranslation();
  const [run, setRun] = useState<RunDetail | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(true);

  const load = useCallback(async () => {
    if (!taskId || !runId) return;
    setLoading(true);
    setError('');
    try {
      const res = await taskApi.runDetail(taskId, runId);
      setRun((res.run ?? null) as RunDetail | null);
    } catch (e) {
      const f = describeRunActionError(e, 'detail');
      setError(f.message);
    } finally {
      setLoading(false);
    }
  }, [taskId, runId]);

  useEffect(() => { void load(); }, [load]);

  const brief = asText(run?.brief);
  const outputs = (run?.outputs || {}) as Record<string, unknown>;
  const needs = (run?.needs || []) as Array<Record<string, unknown>>;
  const failure = (run?.failure || null) as Record<string, unknown> | null;
  const degradations = (run?.degradations || []) as TaskRunDegradation[];
  const issues = (run?.issues || []) as TaskRunIssue[];
  const redoHint = asText(run?.redo_hint);
  const redoRequest = (run?.redo_request || null) as Record<string, unknown> | null;
  const details = (run?.details || {}) as Record<string, unknown>;
  const toolCalls = (run?.tool_calls || []) as Array<Record<string, unknown>>;
  const callsPath = asText(run?.tool_calls_path);
  const terminalReason = asText(run?.terminal_reason);
  const handoff = asText(run?.handoff_summary);
  const reportState = asText(run?.report_state);
  const traceState = asText(run?.trace_state);
  const totalCalls = typeof run?.tool_calls_total === 'number' ? run.tool_calls_total : undefined;

  return (
    <div
      className={cn('mt-1 border-t border-outline-variant/20 pt-1', className)}
      data-testid="task-run-detail"
      data-run-id={runId}
    >
      <button
        type="button"
        className="flex w-full items-center gap-1 text-left"
        aria-expanded={open}
        data-testid="run-detail-toggle"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        <span className="text-caption text-on-surface">{i18nT('feat_task.k_a939e999')}</span>
        {loading && <span className="text-caption text-on-surface-variant/50">{i18nT('settingsPanels.k_f950213a')}</span>}
        {run?.status && (
          <span className="text-caption text-on-surface-variant/70">
            {String(run.status)}{terminalReason ? ` · ${terminalReason}` : ''}
          </span>
        )}
      </button>

      {error && (
        <p className="mt-1 text-caption text-error" data-testid="run-detail-error">
          {error}
          <button
            type="button"
            className="ml-2 underline decoration-dotted hover:text-on-surface"
            data-testid="run-detail-retry"
            onClick={() => void load()}
          >
            {i18nT('feat_task.k_b647ee0b')} </button>
        </p>
      )}

      {open && run && (
        <div className="rounded-cw-sm bg-surface-container/60 px-2 py-1.5">
          <Section title={i18nT('feat_task.k_9877c8e9')} empty={i18nT('feat_task.k_3e73c940')}>
            {brief ? <p className="whitespace-pre-wrap break-words">{brief}</p> : undefined}
          </Section>

          <Section title={i18nT('feat_task.k_6931bb1d')} empty={i18nT('feat_task.k_594eacd6')}>
            {Object.keys(outputs).length > 0
              ? Object.entries(outputs).slice(0, 8).map(([k, v]) => (
                <p key={k} className="truncate" title={`${k}: ${_str(v)}`}>
                  <span className="font-mono text-on-surface-variant/70">{k}</span>
                  {' = '}
                  {_str(v).slice(0, 200)}
                </p>
              ))
              : undefined}
          </Section>

          <Section title={i18nT('feat_task.k_d631b49f')} empty={i18nT('feat_task.k_d988ba03')}>
            {needs.length > 0
              ? needs.slice(0, 6).map((n, i) => (
                <p key={i} className="truncate" title={_str(n)}>
                  {String(n.field || n.key || n.kind || i18nT('feat_task.k_d6e5de19'))}
                  {n.from_stage ? ` ← ${String(n.from_stage)}` : ''}
                  {n.why || n.reason ? `：${String(n.why || n.reason)}` : ''}
                  {n.resolution ? i18nT('feat_task.k_f770b3b7', { v0: String(n.resolution) }) : ''}
                </p>
              ))
              : undefined}
          </Section>

          <Section title={i18nT('feat_copilot.k_918468e7')} empty={i18nT('feat_task.k_fd413f65')}>
            {failure ? (
              <>
                <p>{String(failure.category || failure.blocking_point || i18nT('export.k_3e3c8068'))}</p>
                {failure.retryable ? (
                  <p className="text-on-surface-variant/70">{i18nT('feat_task.k_99bd2bfe')}{String(failure.retryable)}</p>
                ) : null}
                {Array.isArray(failure.evidence) && failure.evidence.length > 0 ? (
                  <p className="text-on-surface-variant/70">
                    {i18nT('feat_task.k_349d6f78')}{(failure.evidence as unknown[]).slice(0, 3).map(_str).join('；')}
                  </p>
                ) : null}
              </>
            ) : undefined}
          </Section>

          <Section title={i18nT('feat_task.k_13675b17', { v0: issues.length })} empty={i18nT('feat_task.k_17b7bd33')}>
            {issues.length > 0 ? <IssueList items={issues} /> : undefined}
          </Section>

          {redoHint && (
            <Section title={i18nT('feat_task.k_02b9f79e')}>
              <p className="whitespace-pre-wrap break-words">{redoHint}</p>
            </Section>
          )}

          {redoRequest && (
            <Section title={i18nT('feat_task.k_332b325f')}>
              <p data-testid="run-redo-request">
                {i18nT('feat_task.k_5e5b5fc0')}{String(redoRequest.target_stage || i18nT('feat_task.k_ed38f4ea'))}
                {redoRequest.scope ? i18nT('feat_task.k_b3f7e7f0', { v0: String(redoRequest.scope) }) : ''}
              </p>
              {redoRequest.base_artifact_sha ? (
                <p className="truncate font-mono text-on-surface-variant/70"
                   title={String(redoRequest.base_artifact_sha)}>
                  {i18nT('feat_task.k_cf20e3aa')}{String(redoRequest.base_artifact_sha).slice(0, 16)}…
                </p>
              ) : null}
              {Array.isArray(redoRequest.issue_ids) && redoRequest.issue_ids.length > 0 ? (
                <p className="text-on-surface-variant/70">
                  {i18nT('settingsPanels.k_3bd2c577')}{(redoRequest.issue_ids as unknown[]).slice(0, 5).map(_str).join('、')}
                </p>
              ) : null}
            </Section>
          )}

          {Object.keys(details).length > 0 && (
            <Section title={i18nT('feat_task.k_747d4b53')}>
              {Object.entries(details).slice(0, 8).map(([k, v]) => (
                <p key={k} className="truncate" title={`${k}: ${_str(v)}`}>
                  <span className="font-mono text-on-surface-variant/70">{k}</span>
                  {' = '}
                  {_str(v).slice(0, 200)}
                </p>
              ))}
            </Section>
          )}

          <Section title={i18nT('feat_task.k_12c94087', { v0: degradations.length })} empty={i18nT('feat_task.k_b2c4619d')}>
            {degradations.length > 0 ? <DegradationList items={degradations} /> : undefined}
          </Section>

          <Section title={i18nT('feat_task.k_12a9acbf', { v0: toolCalls.length })} empty={i18nT('feat_task.k_7b61e86b')}>
            {toolCalls.length > 0 ? (
              <ul className="space-y-0.5" data-testid="run-detail-tool-calls">
                {toolCalls.map((c, i) => {
                  const kind = String(c.kind || 'tool');
                  const rawName = String(c.skill || c.tool || '?');
                  const name = rawName.startsWith('skill:') ? rawName.slice(6) : rawName;
                  const status = String(c.status || '');
                  const ms = typeof c.duration_ms === 'number' ? c.duration_ms : undefined;
                  const seq = typeof c.seq_in_run === 'number' ? c.seq_in_run : undefined;
                  return (
                    <li
                      key={i}
                      className="flex items-baseline gap-1.5 truncate"
                      data-call-kind={kind}
                    >
                      <span
                        className={cn(
                          'shrink-0 rounded-cw-xs px-1',
                          kind === 'skill'
                            ? 'bg-primary/15 text-primary'
                            : 'bg-surface-container-high text-on-surface-variant/70',
                        )}
                      >
                        {kind === 'skill' ? i18nT('feat_copilot.k_53da139b') : i18nT('feat_keyboard.k_a72ef18d')}
                      </span>
                      <span className="w-40 shrink-0 truncate font-mono">{name}</span>
                      <span className="shrink-0 text-on-surface-variant/70">{status}</span>
                      {typeof ms === 'number' && (
                        <span className="shrink-0 text-on-surface-variant/60">{ms}ms</span>
                      )}
                      {typeof seq === 'number' && (
                        <span className="shrink-0 text-on-surface-variant/40">#{seq}</span>
                      )}
                      {c.error ? (
                        <span className="min-w-0 truncate text-error/80">{_str(c.error)}</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : undefined}
          </Section>

          {(handoff || reportState) && (
            <Section title={i18nT('feat_task.k_aa0cbbe3')}>
              {handoff ? <p className="whitespace-pre-wrap break-words">{handoff}</p> : undefined}
              <p className="text-on-surface-variant/70">
                {i18nT('feat_task.k_2eb71ac8')}{reportState === 'not_applicable' ? i18nT('feat_task.k_162a9e88')
                  : reportState === 'unavailable' ? i18nT('feat_task.k_bb30845d') : (reportState || i18nT('common.unknown'))}
                {run?.report_seq ? `（#${String(run.report_seq)}）` : ''}
              </p>
            </Section>
          )}

          <Section title={i18nT('residual.fullTraceTitle', { v0: totalCalls != null ? i18nT('feat_task.k_c997c254', { v0: totalCalls }) : '' })}
                   empty={i18nT('feat_task.k_ccd48f17')}>
            {(callsPath || traceState || (runId && totalCalls)) ? (
              <>
                {callsPath ? <CopyPath path={callsPath} /> : null}
                {traceState ? (
                  <p className="text-on-surface-variant/70" data-testid="run-trace-state">
                    {i18nT('feat_task.k_1aaf684b')}{traceState}
                  </p>
                ) : null}
                {runId && (callsPath || totalCalls) ? (
                  <div className="mt-1">
                    <TaskToolTrace taskId={taskId} runId={runId} />
                  </div>
                ) : null}
              </>
            ) : undefined}
          </Section>
        </div>
      )}
    </div>
  );
}
