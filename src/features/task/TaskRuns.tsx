/**
 * 子会话列表（PRD modern-agent-review M2）。
 *
 * 主 Agent 派出去的每个阶段子 agent 都是**可寻址的子会话**：能看见它当时的状态、
 * 降级条数、工具轨迹，也能对它「追问」（要求排队到下一次同阶段派发）和「重放」
 * （同样的阶段与 brief 真重跑，不是回放缓存）。旧实现只有一句 summary，
 * 用户想"让那个子 agent 改一下"时无处落脚。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { MessageSquarePlus, RefreshCw } from 'lucide-react';

import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import { taskApi } from '@/services/api';
import { useTaskStore } from '@/stores/taskStore';
import type { TaskRunSummary } from '@/types/task';

import { TaskRunDetail } from './TaskRunDetail';
import { describeRunActionError } from './taskApiError';

interface Props {
  taskId: string;
  /** 任务在跑时才允许追问/重放（结束后 run 已不在内存里） */
  active?: boolean;
  className?: string;
}

function statusTone(status: string): string {
  if (status === 'ok') return 'text-primary';
  if (status === 'degraded' || status === 'needs') return 'text-warning';
  if (status === 'failed' || status === 'refused') return 'text-error';
  return 'text-on-surface-variant';
}

export function TaskRuns({ taskId, active = false, className }: Props) {
  useTranslation();
  const [runs, setRuns] = useState<TaskRunSummary[]>([]);
  /** 逐 run 逐动作的忙碌态：{run_id: 'message' | 'replay'}，不互相阻塞 */
  const [busy, setBusy] = useState<Record<string, 'message' | 'replay'>>({});
  /** 展开详情的 run（同一时刻只展开一个） */
  const [openRun, setOpenRun] = useState('');
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  const loadGenRef = useRef(0);
  const currentTaskRef = useRef(taskId);
  currentTaskRef.current = taskId;

  const load = useCallback(async () => {
    if (!taskId) return;
    const gen = ++loadGenRef.current;
    const targetId = taskId;
    try {
      const res = await taskApi.runs(targetId);
      if (gen !== loadGenRef.current || currentTaskRef.current !== targetId) return;
      setRuns(res.items ?? []);
      setError('');
    } catch (e) {
      if (gen !== loadGenRef.current || currentTaskRef.current !== targetId) return;
      setError((e as Error)?.message || i18nT('feat_task.k_71c0c87d'));
    }
  }, [taskId]);

  // S15：消费独立维护的 s.runEvents（不受主 events 400 条窗口淘汰影响），且按 activeTaskId 防跨任务触发
  const lastRunSeq = useTaskStore((s) => {
    if (s.activeTaskId && s.activeTaskId !== taskId) return 0;
    const list = s.runEvents;
    return list.length > 0 ? list[list.length - 1].seq : 0;
  });
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 300);
    return () => window.clearTimeout(timer);
  }, [load, lastRunSeq]);

  const message = async (run: TaskRunSummary) => {
    const text = (draft[run.run_id] || '').trim();
    if (!text) return;
    setBusy((b) => ({ ...b, [run.run_id]: 'message' }));
    setNote('');
    try {
      const res = await taskApi.runMessage(taskId, run.run_id, text);
      setNote(i18nT('feat_task.k_fb841d93', { v0: res.pending, v1: res.stage }));
      setDraft((d) => ({ ...d, [run.run_id]: '' }));
    } catch (e) {
      setNote(i18nT('feat_task.k_eb4c527a', { v0: describeRunActionError(e, 'message').message }));
    } finally {
      setBusy((b) => { const n = { ...b }; delete n[run.run_id]; return n; });
    }
  };

  const replay = async (run: TaskRunSummary) => {
    setBusy((b) => ({ ...b, [run.run_id]: 'replay' }));
    setNote('');
    try {
      const res = await taskApi.runReplay(taskId, run.run_id);
      // 后端带回本次 run：先就地显示结果，再刷新列表；replayed=true 必须照实说
      setNote(res.replayed
        ? i18nT('feat_task.k_60aa1ed0', { v0: res.stage })
        : i18nT('feat_task.k_52ab9010', { v0: res.stage, v1: res.status }));
      await load();
    } catch (e) {
      setNote(i18nT('feat_task.k_44d70eae', { v0: describeRunActionError(e, 'replay').message }));
    } finally {
      setBusy((b) => { const n = { ...b }; delete n[run.run_id]; return n; });
    }
  };

  if (!runs.length && !error) return null;

  return (
    <section className={cn('border-b border-outline-variant/20 px-3 py-2', className)}
      data-testid="task-runs" aria-label={i18nT('feat_task.k_9d7fbeae')}>
      <p className="mb-1 text-label-sm text-on-surface-variant">
        {i18nT('feat_task.k_3cd1c57b')}{runs.length}）
        <span className="ml-2 text-caption text-on-surface-variant/60">
          {i18nT('feat_task.k_9ab757fe')} </span>
      </p>
      {error && <p className="text-caption text-error" data-testid="task-runs-error">{error}</p>}
      <ul className="space-y-1">
        {runs.map((run) => (
          <li key={run.run_id} className="rounded-cw-sm bg-surface-container px-2 py-1.5"
            data-run-id={run.run_id}>
            <div className="flex flex-wrap items-baseline gap-2 text-caption">
              <span className="font-mono text-on-surface">{asText(run.stage || run.role)}</span>
              <span className="text-on-surface-variant/60">#{run.attempt}</span>
              <span className={statusTone(asText(run.status))}>{asText(run.status)}</span>
              {run.degradations > 0 && (
                <span className="text-warning">{i18nT('feat_sessionTimeline.k_d8518883')} {run.degradations}</span>
              )}
              <span className="text-on-surface-variant/60">{i18nT('feat_keyboard.k_a72ef18d')} {run.tool_calls}</span>
              {run.duration_ms > 0 && (
                <span className="text-on-surface-variant/60">
                  {Math.round(run.duration_ms / 100) / 10}s
                </span>
              )}
              {run.replayed && <span className="text-warning/80">{i18nT('feat_task.k_747545e4')}</span>}
              <span className="ml-auto flex shrink-0 items-center gap-1">
                <input
                  value={draft[run.run_id] ?? ''}
                  disabled={!active || Boolean(busy[run.run_id])}
                  onChange={(e) => setDraft((d) => ({ ...d, [run.run_id]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing && active && !busy[run.run_id]) {
                      e.preventDefault();
                      void message(run);
                    }
                  }}
                  placeholder={i18nT('feat_task.k_89e3f386')}
                  data-run-message={run.run_id}
                  className="w-44 rounded-cw-xs bg-surface-container-high px-1.5 py-0.5 text-caption text-on-surface disabled:opacity-40"
                />
                <button
                  type="button"
                  data-run-send={run.run_id}
                  disabled={!active || Boolean(busy[run.run_id])}
                  title={active ? i18nT('feat_task.k_837ecf58') : i18nT('feat_task.k_5273e2db')}
                  className="rounded-cw-xs border border-outline-variant/40 px-1.5 py-0.5 text-caption text-primary hover:border-primary disabled:opacity-40"
                  onClick={() => void message(run)}
                >
                  <MessageSquarePlus className="inline w-3 h-3" />
                  {busy[run.run_id] === 'message' ? i18nT('feat_task.k_f62e202e') : i18nT('feat_task.k_978e9dfd')}
                </button>
                <button
                  type="button"
                  data-run-replay={run.run_id}
                  disabled={!active || Boolean(busy[run.run_id])}
                  title={active ? i18nT('feat_task.k_d4803776') : i18nT('feat_task.k_587cceb0')}
                  className="rounded-cw-xs border border-outline-variant/40 px-1.5 py-0.5 text-caption text-on-surface-variant hover:border-primary disabled:opacity-40"
                  onClick={() => void replay(run)}
                >
                  <RefreshCw className={cn('inline w-3 h-3',
                    busy[run.run_id] === 'replay' && 'animate-spin')} />
                  {busy[run.run_id] === 'replay' ? i18nT('feat_task.k_2d26f7cf') : i18nT('feat_task.k_ede67202')}
                </button>
              </span>
            </div>
            {run.summary && (
              <p className="mt-0.5 truncate text-caption text-on-surface-variant/70"
                title={run.summary}>
                {asText(run.summary)}
              </p>
            )}
            <button
              type="button"
              className="mt-0.5 text-caption text-on-surface-variant/70 underline decoration-dotted hover:text-on-surface"
              aria-expanded={openRun === run.run_id}
              data-run-expand={run.run_id}
              onClick={() => setOpenRun((cur) => (cur === run.run_id ? '' : run.run_id))}
            >
              {openRun === run.run_id ? i18nT('feat_task.k_a86af73b') : i18nT('feat_task.k_faea8c1d')}
            </button>
            {openRun === run.run_id && (
              <TaskRunDetail taskId={taskId} runId={run.run_id} />
            )}
          </li>
        ))}
      </ul>
      {note && (
        <p className="mt-1 text-caption text-on-surface-variant" data-testid="task-runs-note">
          {note}
        </p>
      )}
    </section>
  );
}
