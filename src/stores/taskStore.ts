/**
 * 任务 store（路线 C / C4 / WP-1.2）。
 *
 * WP-1.2 升级：
 * - 新增 `streamLink` / `streamRetryCount` / `streamError` / `reconnectStream()` 对接 `useTaskEvents`；
 * - `hydrateEvents` 在内存中一次性合并去重与推导，单次 `set(...)` 提交（消除 2000 次同步 set 风暴）；
 * - 修复 `sinceSeq === 0` 正常分页窗口被误报 `seqGap` 及重水合覆写更小 `oldestLoadedSeq`；
 * - 新增 `historyExpanded`：用户手动翻页后，新 SSE 事件不再把刚翻出的历史一帧抹掉；
 * - `thinking` 增量合并保留首帧稳定 `seq`（`detail._last_seq` 记录最新 seq），根除二次方文本重复与 React key 抖动。
 */

import { create } from 'zustand';
import { t as i18nT } from '@/i18n';

import { taskApi } from '@/services/api/task';
import { toTaskEvent } from '@/features/task/useTaskEvents';
import type { PlanStep, Task, TaskEvent, TaskListItem } from '@/types/task';

export const MAX_TASK_EVENTS = 400;
/** 用户手动展开更早历史后提高窗口上限，避免实时事件到达立刻把翻出的历史挤掉 */
export const MAX_EXPANDED_TASK_EVENTS = 4000;
export const MAX_RUN_EVENTS = 600;
const MAX_THINKING_CHARS = 8000;

export type TaskStreamLink = 'idle' | 'loading' | 'live' | 'retry' | 'stalled' | 'down' | 'ended';

export interface TaskState {
  task: Task | null;
  activeTaskId: string;
  events: TaskEvent[];
  runEvents: TaskEvent[];
  lastSeq: number;
  oldestLoadedSeq: number;
  hasEarlierEvents: boolean;
  /** 用户是否已主动翻页展开更早历史 */
  historyExpanded: boolean;
  seqGap: { from: number; to: number } | null;
  list: TaskListItem[];
  loading: boolean;
  error: string;
  listError: string;
  injectedAt: number;
  injectedText: string;
  /** WP-1.2：任务事件 SSE 连接状态 */
  streamLink: TaskStreamLink;
  streamRetryCount: number;
  streamError: string;
  streamReconnectTick: number;

  createTask: (body: Parameters<typeof taskApi.create>[0]) => Promise<Task | null>;
  load: (taskId: string) => Promise<void>;
  hydrateEvents: (
    taskId: string,
    opts?: number | { sinceSeq?: number; beforeSeq?: number; limit?: number },
  ) => Promise<void>;
  loadEarlierEvents: (taskId: string, limit?: number) => Promise<void>;
  applyEvent: (event: TaskEvent, forTaskId?: string) => void;
  setStreamLink: (
    link: TaskStreamLink,
    opts?: { retryCount?: number; error?: string },
  ) => void;
  reconnectStream: () => void;
  start: (taskId: string) => Promise<void>;
  pause: (taskId: string) => Promise<void>;
  resume: (taskId: string) => Promise<void>;
  cancel: (taskId: string) => Promise<void>;
  inject: (taskId: string, text: string) => Promise<void>;
  replan: (taskId: string) => Promise<void>;
  loadList: () => Promise<void>;
  reset: () => void;
}

const EMPTY = {
  task: null as Task | null,
  activeTaskId: '',
  events: [] as TaskEvent[],
  runEvents: [] as TaskEvent[],
  lastSeq: 0,
  oldestLoadedSeq: 0,
  hasEarlierEvents: false,
  historyExpanded: false,
  seqGap: null as { from: number; to: number } | null,
  loading: false,
  error: '',
  listError: '',
  injectedAt: 0,
  injectedText: '',
  streamLink: 'idle' as TaskStreamLink,
  streamRetryCount: 0,
  streamError: '',
  streamReconnectTick: 0,
};

let _taskEpoch = 0;

/** `task_end.detail.reason` → 前端 status（口径与后端 TaskFinish.reason 对齐）。 */
export function terminalStatusOf(reason: string): Task['status'] {
  const r = String(reason || '').trim();
  if (r === 'cancelled' || r === 'cancel') return 'cancelled';
  if (r === 'paused') return 'paused';
  if (r === 'capped') return 'capped';
  if (r === 'tool_loop_completed' || r === 'plan_completed'
      || r === 'dry_run_preview' || r === 'plan_only_completed'
      || r === 'task_completed') return 'done';
  if (r === '' || r.startsWith('gate:') || r.startsWith('step_failed')
      || r.startsWith('tool_loop_error') || r.startsWith('tool_loop_unavailable')
      || r === 'validation_failed' || r.includes('缺少可渲染时间线')) return 'failed';
  if (/Error$|Exception$|Timeout$/.test(r)) return 'failed';
  return 'unknown_terminal';
}

function _foldPlan(task: Task, event: TaskEvent): Task | null {
  const detail = event.detail || {};
  const plan = task.plan;
  if (!plan) return null;

  const hypothesis = plan.hypothesis_only !== false;
  if (hypothesis && !['plan', 'replan'].includes(event.type)) return null;

  if (event.type === 'plan' && Array.isArray(detail.steps)) {
    return { ...task, plan: { ...plan, steps: detail.steps as PlanStep[] } };
  }
  if (event.type === 'replan' && Array.isArray(detail.steps)) {
    const added = detail.steps as PlanStep[];
    return {
      ...task,
      plan: { ...plan, version: plan.version + 1, steps: [...plan.steps, ...added] },
    };
  }
  const stepId = String(detail.step_id || '');
  if (!stepId) return null;
  const idx = plan.steps.findIndex((s) => s.id === stepId);
  if (idx < 0) return null;
  const steps = [...plan.steps];
  const current = steps[idx];

  if (event.type === 'step_start') {
    steps[idx] = {
      ...current,
      status: 'running',
      attempt: Number(detail.attempt ?? current.attempt + 1),
    };
  } else if (event.type === 'tool_result') {
    const status = String(detail.status || 'error');
    steps[idx] = {
      ...current,
      status: status === 'ok' || status === 'dry_run' ? 'running' : 'failed',
      result_brief: String(detail.brief || ''),
      error: (detail.error as string | null) ?? null,
      duration_ms: Number(detail.duration_ms ?? 0),
    };
  } else if (event.type === 'step_end') {
    const status = String(detail.status || current.status);
    steps[idx] = {
      ...current,
      status: (status as typeof current.status) || 'done',
    };
  } else {
    return null;
  }
  return { ...task, plan: { ...plan, steps } };
}

function _canMergeThinking(prevEvent: TaskEvent | undefined, event: TaskEvent): boolean {
  if (event.type !== 'thinking' || prevEvent?.type !== 'thinking') return false;
  const prevRound = (prevEvent.detail as Record<string, unknown> | undefined)?.round;
  const curRound = (event.detail as Record<string, unknown> | undefined)?.round;
  // round 均缺省时：因为 prevEvent 紧邻前一条（中间无其他事件插入），允许合并；
  // 任一方有 round 则必须严格相等。
  if (prevRound === undefined && curRound === undefined) return true;
  return prevRound !== undefined && curRound !== undefined && String(prevRound) === String(curRound);
}

interface FoldDraft {
  events: TaskEvent[];
  runEvents: TaskEvent[];
  lastSeq: number;
  oldestLoadedSeq: number;
  hasEarlierEvents: boolean;
  historyExpanded: boolean;
  task: Task | null;
}

function _foldOneEvent(draft: FoldDraft, event: TaskEvent): boolean {
  if (!event || typeof event.seq !== 'number' || typeof event.type !== 'string') return false;
  if (event.seq <= draft.lastSeq) return false;

  const prevEvent = draft.events[draft.events.length - 1];
  if (_canMergeThinking(prevEvent, event)) {
    const prevDetail = (prevEvent.detail || {}) as Record<string, unknown>;
    const curDetail = (event.detail || {}) as Record<string, unknown>;
    const combined = String(prevDetail.delta || '') + String(curDetail.delta || '');
    const truncated = Boolean(prevDetail._truncated) || combined.length > MAX_THINKING_CHARS;
    const merged: TaskEvent = {
      ...prevEvent,
      // 保留首个 thinking 的稳定 seq，避免 React key 抖动与下游重复拼接
      seq: prevEvent.seq,
      message: event.message || prevEvent.message,
      detail: {
        ...prevDetail,
        ...curDetail,
        _last_seq: event.seq,
        _truncated: truncated,
        delta: truncated ? combined.slice(-MAX_THINKING_CHARS) : combined,
      },
    };
    draft.events = [...draft.events.slice(0, -1), merged];
    draft.lastSeq = event.seq;
    return true;
  }

  const maxCap = draft.historyExpanded ? MAX_EXPANDED_TASK_EVENTS : MAX_TASK_EVENTS;
  const rawNext = [...draft.events, event];
  const trimmed = rawNext.length > maxCap;
  draft.events = trimmed ? rawNext.slice(-maxCap) : rawNext;

  if (event.type.startsWith('agent_run_')) {
    const nextRuns = [...draft.runEvents, event];
    draft.runEvents = nextRuns.length > MAX_RUN_EVENTS ? nextRuns.slice(-MAX_RUN_EVENTS) : nextRuns;
  }

  if (trimmed && draft.events.length) {
    draft.oldestLoadedSeq = draft.events[0].seq;
    draft.hasEarlierEvents = true;
  } else if (draft.oldestLoadedSeq === 0 && draft.events.length) {
    draft.oldestLoadedSeq = draft.events[0].seq;
  }

  if (draft.task) {
    const folded = _foldPlan(draft.task, event);
    let nextTask = folded ?? draft.task;
    if (event.type === 'task_end') {
      const detail = event.detail || {};
      const prevFinish = nextTask.finish;
      nextTask = {
        ...nextTask,
        status: terminalStatusOf(String(detail.reason || '')),
        finish: {
          conclusion: event.message || prevFinish?.conclusion || '',
          completed: Array.isArray(detail.completed)
            ? (detail.completed as string[])
            : (prevFinish?.completed ?? []),
          unfinished: Array.isArray(detail.unfinished)
            ? (detail.unfinished as string[])
            : (prevFinish?.unfinished ?? []),
          reason: String(detail.reason || prevFinish?.reason || ''),
        },
      };
    } else if (event.type === 'gate_hit') {
      nextTask = { ...nextTask };
    }
    draft.task = nextTask;
  }

  draft.lastSeq = event.seq;
  return true;
}

export const useTaskStore = create<TaskState>((set, get) => ({
  list: [],
  ...EMPTY,

  createTask: async (body) => {
    const epoch = ++_taskEpoch;
    set({ loading: true, error: '' });
    try {
      const res = await taskApi.create(body);
      if (epoch !== _taskEpoch) return null;
      set({
        task: res.task,
        activeTaskId: res.task.id,
        events: [],
        runEvents: [],
        lastSeq: 0,
        oldestLoadedSeq: 0,
        hasEarlierEvents: false,
        historyExpanded: false,
        seqGap: null,
        streamLink: 'idle',
        streamRetryCount: 0,
        streamError: '',
        loading: false,
      });
      return res.task;
    } catch (e) {
      if (epoch !== _taskEpoch) return null;
      set({ loading: false, error: e instanceof Error ? e.message : String(e) });
      return null;
    }
  },

  load: async (taskId) => {
    const id = String(taskId || '');
    if (!id) return;
    const switching = get().activeTaskId !== id;
    const epoch = ++_taskEpoch;
    set({
      loading: true,
      error: '',
      activeTaskId: id,
      ...(switching
        ? {
          task: null,
          events: [],
          runEvents: [],
          lastSeq: 0,
          oldestLoadedSeq: 0,
          hasEarlierEvents: false,
          historyExpanded: false,
          seqGap: null,
          streamLink: 'idle' as TaskStreamLink,
          streamRetryCount: 0,
          streamError: '',
        }
        : {}),
    });
    try {
      const res = await taskApi.get(id);
      if (epoch !== _taskEpoch || get().activeTaskId !== id) return;
      set({ task: res.task, loading: false });
    } catch (e) {
      if (epoch !== _taskEpoch || get().activeTaskId !== id) return;
      set({ loading: false, error: e instanceof Error ? e.message : String(e) });
    }
  },

  hydrateEvents: async (taskId, opts = {}) => {
    const cfg = typeof opts === 'number' ? { sinceSeq: opts } : opts;
    const sinceSeq = cfg.sinceSeq ?? 0;
    const current = get().activeTaskId;
    if (current && current !== taskId) return;
    if (!current) set({ activeTaskId: taskId });
    const epoch = _taskEpoch;
    try {
      const res = await taskApi.events(taskId, {
        sinceSeq,
        beforeSeq: cfg.beforeSeq,
        limit: cfg.limit,
      });
      if (epoch !== _taskEpoch || get().activeTaskId !== taskId) return;
      const items = (res.items ?? []).map((raw) => toTaskEvent(raw) ?? (raw as TaskEvent));
      const state = get();
      const draft: FoldDraft = {
        events: state.events,
        runEvents: state.runEvents,
        lastSeq: state.lastSeq,
        oldestLoadedSeq: state.oldestLoadedSeq,
        hasEarlierEvents: state.hasEarlierEvents,
        historyExpanded: state.historyExpanded,
        task: state.task,
      };

      // WP-1.2：sinceSeq === 0 时窗口起始 seq > 1 属于正常服务端分页窗口，不算缺口；
      // 仅当 sinceSeq > 0 起始跳号，或本页返回内部存在不连续跳号时才标记 seqGap。
      let expected = sinceSeq > 0
        ? sinceSeq + 1
        : (typeof items[0]?.seq === 'number' ? items[0].seq : 1);
      let gap: { from: number; to: number } | null = null;
      for (const event of items) {
        if (typeof event.seq === 'number' && event.seq > expected && !gap) {
          gap = { from: expected, to: event.seq - 1 };
        }
        if (typeof event.seq === 'number') expected = Math.max(expected, event.seq + 1);
        _foldOneEvent(draft, event);
      }

      const seqs = items.map((e) => e.seq).filter((n) => typeof n === 'number');
      const batchOldest = seqs.length ? Math.min(...seqs) : 0;
      const windowOldest = draft.events.length ? draft.events[0].seq : 0;
      // 重水合不得用更大的 seq 覆盖已经加载的更早 oldestLoadedSeq
      const prevOldest = state.oldestLoadedSeq;
      const candidateOldest = batchOldest > 0 && windowOldest > 0
        ? Math.min(batchOldest, windowOldest)
        : (windowOldest || batchOldest);
      const nextOldest = prevOldest > 0 && candidateOldest > 0
        ? Math.min(prevOldest, candidateOldest)
        : (candidateOldest || prevOldest);

      const hasEarlier = Boolean(res.has_more)
        || draft.hasEarlierEvents
        || (nextOldest > 0 && Number(res.oldest_available_seq ?? 0) > 0
          && Number(res.oldest_available_seq) < nextOldest);

      set({
        events: draft.events,
        runEvents: draft.runEvents,
        lastSeq: draft.lastSeq,
        task: draft.task,
        oldestLoadedSeq: nextOldest,
        hasEarlierEvents: hasEarlier,
        seqGap: gap ?? state.seqGap,
      });
    } catch (e) {
      if (epoch !== _taskEpoch || get().activeTaskId !== taskId) return;
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  loadEarlierEvents: async (taskId, limit = 200) => {
    if (get().activeTaskId !== taskId) return;
    const before = get().oldestLoadedSeq;
    if (!before || before <= 1) {
      set({ hasEarlierEvents: false });
      return;
    }
    const epoch = _taskEpoch;
    try {
      const res = await taskApi.events(taskId, { beforeSeq: before, limit });
      if (epoch !== _taskEpoch || get().activeTaskId !== taskId) return;
      const items = (res.items ?? []).map((raw) => toTaskEvent(raw) ?? (raw as TaskEvent));
      if (!items.length) {
        set({ hasEarlierEvents: false });
        return;
      }
      set((state) => {
        const merged = new Map<number, TaskEvent>();
        for (const e of [...items, ...state.events]) merged.set(e.seq, e);
        const ordered = [...merged.values()].sort((a, b) => a.seq - b.seq);
        const runMerged = new Map<number, TaskEvent>();
        for (const e of [...items.filter((x) => x.type.startsWith('agent_run_')),
          ...state.runEvents]) {
          runMerged.set(e.seq, e);
        }
        const orderedRuns = [...runMerged.values()]
          .sort((a, b) => a.seq - b.seq)
          .slice(-MAX_RUN_EVENTS);
        const nextOldest = ordered.length ? ordered[0].seq : state.oldestLoadedSeq;
        // 若此前记录的 seqGap 已被向前翻页覆盖补齐，自动清除缺口提示
        const nextGap = state.seqGap && nextOldest <= state.seqGap.from ? null : state.seqGap;
        return {
          events: ordered,
          runEvents: orderedRuns,
          oldestLoadedSeq: nextOldest,
          hasEarlierEvents: Boolean(res.has_more),
          historyExpanded: true,
          seqGap: nextGap,
        };
      });
    } catch (e) {
      if (epoch !== _taskEpoch || get().activeTaskId !== taskId) return;
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  applyEvent: (event, forTaskId) => {
    if (!event || typeof event.seq !== 'number' || typeof event.type !== 'string') return;
    if (forTaskId && get().activeTaskId !== forTaskId) return;
    const state = get();
    if (event.seq <= state.lastSeq) return;
    const draft: FoldDraft = {
      events: state.events,
      runEvents: state.runEvents,
      lastSeq: state.lastSeq,
      oldestLoadedSeq: state.oldestLoadedSeq,
      hasEarlierEvents: state.hasEarlierEvents,
      historyExpanded: state.historyExpanded,
      task: state.task,
    };
    if (!_foldOneEvent(draft, event)) return;
    set({
      events: draft.events,
      runEvents: draft.runEvents,
      lastSeq: draft.lastSeq,
      task: draft.task,
      oldestLoadedSeq: draft.oldestLoadedSeq,
      hasEarlierEvents: draft.hasEarlierEvents,
    });
  },

  setStreamLink: (link, opts = {}) => set((s) => ({
    streamLink: link,
    streamRetryCount: opts.retryCount ?? (link === 'live' || link === 'ended' ? 0 : s.streamRetryCount),
    streamError: opts.error ?? (link === 'live' || link === 'ended' ? '' : s.streamError),
  })),

  reconnectStream: () => set((s) => ({
    streamReconnectTick: s.streamReconnectTick + 1,
    streamLink: 'loading',
    streamRetryCount: 0,
    streamError: '',
  })),

  start: async (taskId) => {
    try {
      set({ error: '' });
      const res = await taskApi.resume(taskId);
      if (res?.refused) {
        set({ error: res.message || i18nT('runtime.k_428de392') });
        return;
      }
      await get().load(taskId);
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  pause: async (taskId) => {
    try {
      await taskApi.pause(taskId);
      await get().load(taskId);
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  resume: async (taskId) => {
    try {
      const res = await taskApi.resume(taskId);
      if (res?.refused) {
        set({ error: res.message || i18nT('runtime.k_5a254e83') });
        return;
      }
      await get().load(taskId);
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  cancel: async (taskId) => {
    try {
      await taskApi.cancel(taskId);
      await get().load(taskId);
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  inject: async (taskId, text) => {
    try {
      set({ error: '' });
      await taskApi.inject(taskId, text);
      set({ injectedAt: Date.now(), injectedText: text });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  replan: async (taskId) => {
    if (get().activeTaskId !== taskId) return;
    const epoch = _taskEpoch;
    try {
      set({ error: '' });
      const res = await taskApi.replan(taskId);
      if (epoch !== _taskEpoch || get().activeTaskId !== taskId) return;
      set({ task: res.task });
    } catch (e) {
      if (epoch !== _taskEpoch || get().activeTaskId !== taskId) return;
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  loadList: async () => {
    try {
      set({ listError: '' });
      const res = await taskApi.list();
      set({ list: res.items });
    } catch (e) {
      set({ listError: e instanceof Error ? e.message : String(e) });
    }
  },

  reset: () => {
    _taskEpoch += 1;
    set({ ...EMPTY, list: [] });
  },
}));
