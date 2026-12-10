/**
 * 子 agent 详情标签（PRD §19.3 / B11 / WP-1.4）：
 * - 校验 `activeTaskId === taskId` 防止跨任务错读 `runEvents`；
 * - 切换子代理时重置快照与错误状态；
 * - 展示该子代理的实时工具活动流（`subagent_tool`）与可点击报告链接。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { supervisorApi, taskApi } from '@/services/api';
import { toast } from '@/stores/toastStore';
import { useTaskStore } from '@/stores/taskStore';
import { useTaskEvents } from '@/features/task/useTaskEvents';
import { handleArtifactClick } from './artifactOpen';
import type { TaskEvent } from '@/types/task';
import { asText } from '@/lib/render';

interface Node {
  id: string;
  role?: string;
  status?: string;
  cost_usd?: number;
  duration_ms?: number;
  last_output?: string;
}

export interface RunDetail {
  runId: string;
  label: string;
  status: string;
  summary: string;
  cost?: number;
  durationMs?: number;
  reportPath?: string;
  failure?: Record<string, unknown>;
  needs: Array<Record<string, unknown>>;
  replayed?: boolean;
}

export function foldRunDetail(events: TaskEvent[], runId: string): RunDetail | null {
  const acc: { detail: RunDetail | null } = { detail: null };
  for (const ev of events) {
    if (!['agent_run_start', 'agent_run_update', 'agent_run_end'].includes(ev.type)) continue;
    const d = (ev.detail || {}) as Record<string, unknown>;
    if (String(d.run_id || '') !== runId) continue;
    const prev = acc.detail;
    acc.detail = {
      runId,
      label: String(d.stage || d.role || d.kind || '') || prev?.label || i18nT('feat_copilot.k_e1492a39'),
      status: ev.type === 'agent_run_start'
        ? 'running'
        : String(d.status || (ev.type === 'agent_run_end' ? 'done' : prev?.status || 'running')),
      summary: String(d.summary || prev?.summary || ''),
      cost: typeof d.cost_usd === 'number' ? d.cost_usd : prev?.cost,
      durationMs: typeof d.duration_ms === 'number' ? d.duration_ms : prev?.durationMs,
      reportPath: String(d.report_path || prev?.reportPath || '') || undefined,
      failure: (typeof d.failure === 'string'
        ? { category: d.failure }
        : (d.failure as Record<string, unknown> | undefined)) ?? prev?.failure,
      needs: Array.isArray(d.needs)
        ? (d.needs as Array<Record<string, unknown>>)
        : (prev?.needs ?? []),
      replayed: Boolean(d.replayed) || Boolean(prev?.replayed),
    };
  }
  return acc.detail;
}

export function CopilotSubagentTab({ taskId, subagentId }: { taskId?: string; subagentId?: string }) {
  useTranslation();
  useTaskEvents(taskId ?? null, Boolean(taskId));
  const activeTaskId = useTaskStore((s) => s.activeTaskId);
  const runEvents = useTaskStore((s) => s.runEvents);
  const allEvents = useTaskStore((s) => s.events);
  const [snapshot, setSnapshot] = React.useState<Node | null>(null);
  const [fullOutput, setFullOutput] = React.useState<string>('');
  const [sessionAttempts, setSessionAttempts] = React.useState<number>(0);
  const [sessionMeta, setSessionMeta] = React.useState<{
    parent_run_id?: string;
    team_id?: string;
    scene_id?: string;
    quota?: { max_rounds?: number; max_calls?: number; budget_usd?: number | null };
  } | null>(null);
  const [reviveInput, setReviveInput] = React.useState('');
  const [reviving, setReviving] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    let alive = true;
    setFullOutput('');
    setSessionAttempts(0);
    setSessionMeta(null);
    if (!taskId || !subagentId) return undefined;
    void (async () => {
      try {
        const res = await taskApi.getSubagent(taskId, subagentId, { includeMessages: false });
        if (!alive) return;
        if (typeof res.output_full === 'string') setFullOutput(res.output_full);
        const sess = (res.session || {}) as Record<string, unknown>;
        const attempts = Number(sess.total_attempts ?? 0);
        if (Number.isFinite(attempts)) setSessionAttempts(attempts);
        setSessionMeta({
          parent_run_id: typeof sess.parent_run_id === 'string' ? sess.parent_run_id : undefined,
          team_id: typeof sess.team_id === 'string' ? sess.team_id : undefined,
          scene_id: typeof sess.scene_id === 'string' ? sess.scene_id : undefined,
          quota: (sess.quota && typeof sess.quota === 'object')
            ? (sess.quota as { max_rounds?: number; max_calls?: number; budget_usd?: number | null })
            : undefined,
        });
      } catch {
        /* 老任务无持久 subagent 会话时静默回退到事件/快照视图 */
      }
    })();
    return () => { alive = false; };
  }, [taskId, subagentId]);

  const handleReviveSend = React.useCallback(async () => {
    const msg = reviveInput.trim();
    if (!taskId || !subagentId || !msg || reviving) return;
    setReviving(true);
    try {
      const res = await taskApi.sendSubagentMessage(taskId, subagentId, msg);
      setReviveInput('');
      const out = asText((res.result as { output?: unknown })?.output);
      if (out) setFullOutput(out);
      const nextAtt = Number((res.result as { attempt?: number })?.attempt ?? sessionAttempts + 1);
      if (Number.isFinite(nextAtt)) setSessionAttempts(nextAtt);
      toast(i18nT('subagentRevive.sentSuccess'), 'success');
    } catch (e) {
      toast(asText((e as Error)?.message || e) || i18nT('subagentRevive.sentFailed'), 'error');
    } finally {
      setReviving(false);
    }
  }, [reviveInput, reviving, sessionAttempts, subagentId, taskId]);

  // 仅当 activeTaskId 匹配（或未设）时消费 store 中的 runEvents，避免跨任务串台
  const taskMatches = !activeTaskId || activeTaskId === taskId;
  const run = React.useMemo(
    () => (taskId && subagentId && taskMatches ? foldRunDetail(runEvents, subagentId) : null),
    [runEvents, subagentId, taskId, taskMatches],
  );

  const liveTools = React.useMemo(() => {
    if (!subagentId || !taskMatches) return [];
    return allEvents.filter((ev) => {
      if (ev.type !== 'subagent_tool' && ev.type !== 'subagent_progress') return false;
      const d = (ev.detail || {}) as Record<string, unknown>;
      return String(d.run_id || ev.run_id || '') === subagentId;
    });
  }, [allEvents, subagentId, taskMatches]);

  React.useEffect(() => {
    setSnapshot(null);
    setError('');
  }, [taskId, subagentId]);

  React.useEffect(() => {
    let alive = true;
    if (!taskId || !subagentId || run) return undefined;
    const load = async () => {
      try {
        const res = await supervisorApi.getSubagents(taskId);
        if (!alive) return;
        const list = ((res as { tree?: Node[]; nodes?: Node[] }).tree
          ?? (res as { nodes?: Node[] }).nodes ?? []) as Node[];
        setSnapshot(list.find((n) => n.id === subagentId) ?? null);
      } catch (e) {
        if (alive) setError(String((e as Error)?.message || e));
      }
    };
    void load();
    return () => { alive = false; };
  }, [taskId, subagentId, run]);

  if (!taskId || !subagentId) {
    return <div className="p-3 text-caption text-on-surface-variant">{i18nT('feat_copilot.k_419e49ca')}</div>;
  }
  if (run) {
    return (
      <div className="space-y-2 p-3 text-caption" data-testid="subagent-tab" data-source="events">
        <p className="text-label-sm text-on-surface">{asText(run.label)}</p>
        <dl className="grid grid-cols-[80px_1fr] gap-1 text-on-surface-variant">
          <dt>{i18nT('feat_workspace.k_62e951a6')}</dt>
          <dd className="text-on-surface" data-run-status={asText(run.status)}>
            {asText(run.status)}
            {run.replayed && <span className="ml-1 text-on-surface-variant/60">{i18nT('feat_copilot.k_8561412e')}</span>}
          </dd>
          <dt>{i18nT('feat_copilot.k_5354b098')}</dt>
          <dd className="text-on-surface" data-testid="subagent-cost-quota">
            {typeof run.cost === 'number' && Number.isFinite(run.cost) ? `$${run.cost.toFixed(4)}` : i18nT('common.unknown')}
            {typeof sessionMeta?.quota?.budget_usd === 'number' && Number.isFinite(sessionMeta.quota.budget_usd) && (
              <span className="ml-1 font-mono text-on-surface-variant/75">
                / ${sessionMeta.quota.budget_usd.toFixed(2)}
              </span>
            )}
          </dd>
          {(sessionMeta?.parent_run_id || sessionMeta?.team_id || sessionMeta?.scene_id) && (
            <>
              <dt>{i18nT('closeoutR1.lineageLabel')}</dt>
              <dd className="flex flex-wrap items-center gap-1 text-on-surface font-mono" data-testid="subagent-lineage">
                {sessionMeta.parent_run_id && <span>parent:{asText(sessionMeta.parent_run_id)}</span>}
                {sessionMeta.team_id && <span>team:{asText(sessionMeta.team_id)}</span>}
                {sessionMeta.scene_id && (
                  <span className="rounded bg-primary/15 px-1 text-primary">{asText(sessionMeta.scene_id)}</span>
                )}
              </dd>
            </>
          )}
          <dt>{i18nT('feat_copilot.k_a9704e19')}</dt>
          <dd className="text-on-surface">{typeof run.durationMs === 'number' && run.durationMs > 0 ? `${run.durationMs}ms` : '—'}</dd>
          {run.reportPath && (
            <>
              <dt>{i18nT('feat_copilot.k_93e6f95f')}</dt>
              <dd className="break-all">
                <button
                  type="button"
                  onClick={(e) => { void handleArtifactClick(e, asText(run.reportPath)); }}
                  className="text-left text-primary underline decoration-dotted hover:text-primary/80 cursor-pointer"
                >
                  {asText(run.reportPath)}
                </button>
              </dd>
            </>
          )}
        </dl>
        {run.failure && (
          <div data-testid="subagent-failure">
            <p className="text-error">{i18nT('feat_copilot.k_918468e7')}</p>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-cw-sm bg-surface-container p-2 text-error/90">
              {asText(run.failure.blocking_point || run.failure.category)}
              {run.failure.retryable ? `（retryable=${asText(run.failure.retryable)}）` : ''}
            </pre>
          </div>
        )}
        {run.needs.length > 0 && (
          <div data-testid="subagent-needs">
            <p className="text-on-surface-variant/70">{i18nT('feat_copilot.k_89d9521d')}</p>
            <ul className="mt-1 space-y-0.5">
              {run.needs.slice(0, 5).map((need, i) => (
                <li key={i} className="text-on-surface-variant">
                  · {asText(need.field || need.name) || i18nT('feat_copilot.k_e8850440')}
                  {need.from_stage || need.from
                    ? i18nT('feat_copilot.k_4b3bdf7f', { v0: asText(need.from_stage || need.from) })
                    : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
        {liveTools.length > 0 && (
          <div data-testid="subagent-live-tools">
            <p className="text-on-surface-variant/70">{i18nT('feat_copilot.subagentToolActivity', { v0: liveTools.length })}</p>
            <ul className="mt-1 max-h-40 space-y-0.5 overflow-auto rounded-cw-sm bg-surface-container p-2">
              {liveTools.slice(-20).map((ev) => {
                const d = (ev.detail || {}) as Record<string, unknown>;
                return (
                  <li key={ev.seq} className="flex items-baseline gap-1.5 font-mono text-caption">
                    <span className="text-on-surface-variant/50">#{ev.seq}</span>
                    <span className="text-on-surface truncate">{asText(d.tool || ev.message)}</span>
                    {d.status != null && (
                      <span className="ml-auto text-on-surface-variant/70">{asText(d.status)}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {(fullOutput || run.summary) && (
          <>
            <p className="text-on-surface-variant/70">
              {i18nT('feat_copilot.k_32b3f16d')}
              {fullOutput && (
                <span className="ml-1.5 font-mono text-[10px] text-primary">
                  ({fullOutput.length} chars)
                </span>
              )}
            </p>
            <pre
              data-testid="subagent-full-output"
              className="max-h-72 overflow-auto whitespace-pre-wrap rounded-cw-sm bg-surface-container p-2"
            >
              {asText(fullOutput || run.summary)}
            </pre>
          </>
        )}
        {!fullOutput && !run.summary && run.status === 'running' && (
          <p className="text-on-surface-variant/70">{i18nT('feat_copilot.k_1b5c5efa')}</p>
        )}
        {/* M2-FE-1：通用 Subagent 复活追问框 */}
        <div className="pt-2 border-t border-outline-variant/30 space-y-1.5" data-testid="subagent-revive-box">
          <p className="text-[11px] text-on-surface-variant">
            {i18nT('subagentRevive.title')}
            {sessionAttempts > 0 ? ` · #${sessionAttempts}` : ''}
          </p>
          <div className="flex gap-1.5">
            <input
              type="text"
              data-testid="subagent-revive-input"
              value={reviveInput}
              onChange={(e) => setReviveInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleReviveSend();
                }
              }}
              placeholder={i18nT('subagentRevive.placeholder')}
              className="flex-1 min-w-0 rounded-cw-xs border border-outline-variant/50 bg-surface-container px-2 py-1 text-caption text-on-surface outline-none focus:border-primary"
            />
            <button
              type="button"
              data-testid="subagent-revive-send"
              disabled={!reviveInput.trim() || reviving}
              onClick={() => void handleReviveSend()}
              className="px-2.5 py-1 rounded-cw-xs bg-primary text-on-primary text-caption font-medium disabled:opacity-40 cursor-pointer shrink-0"
            >
              {reviving ? i18nT('subagentRevive.sending') : i18nT('subagentRevive.send')}
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (error) return <div className="p-3 text-caption text-error">{i18nT('admin_supervisorAdmin.k_e6d92111')}{error}</div>;
  if (!snapshot) {
    return (
      <div className="p-3 text-caption text-on-surface-variant">
        {i18nT('feat_copilot.k_9daa3b47')}
      </div>
    );
  }

  return (
    <div className="space-y-2 p-3 text-caption" data-testid="subagent-tab" data-source="snapshot">
      <p className="text-label-sm text-on-surface">{asText(snapshot.role || snapshot.id)}</p>
      <p className="text-caption text-on-surface-variant/60">
        {i18nT('feat_copilot.k_814b8931')}
      </p>
      <dl className="grid grid-cols-[80px_1fr] gap-1 text-on-surface-variant">
        <dt>{i18nT('feat_workspace.k_62e951a6')}</dt><dd className="text-on-surface">{asText(snapshot.status) || '—'}</dd>
        <dt>{i18nT('feat_copilot.k_5354b098')}</dt>
        <dd className="text-on-surface">
          {typeof snapshot.cost_usd === 'number' && Number.isFinite(snapshot.cost_usd) ? `$${snapshot.cost_usd}` : i18nT('common.unknown')}
        </dd>
        <dt>{i18nT('feat_copilot.k_a9704e19')}</dt>
        <dd className="text-on-surface">
          {snapshot.duration_ms ? `${snapshot.duration_ms}ms` : '—'}
        </dd>
      </dl>
      {snapshot.last_output && (
        <>
          <p className="text-on-surface-variant/70">{i18nT('feat_copilot.k_52d97a21')}</p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-cw-sm bg-surface-container p-2">
            {asText(snapshot.last_output)}
          </pre>
        </>
      )}
    </div>
  );
}
