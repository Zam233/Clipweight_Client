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
import { MAX_THINKING_CHARS } from '@/features/task/thinkingLimit';
import { useVisualCommentStore } from '@/stores/visualCommentStore';
import type { VisualCommentStatus } from '@/types/visualComment';
import type { PlanStep, Task, TaskEvent, TaskListItem } from '@/types/task';

export interface SceneStatusEntry {
  scene_id: string;
  title?: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  subagent_id?: string;
  attempts?: number;
}

export const MAX_TASK_EVENTS = 400;
/** 用户手动展开更早历史后提高窗口上限，避免实时事件到达立刻把翻出的历史挤掉 */
export const MAX_EXPANDED_TASK_EVENTS = 4000;
export const MAX_RUN_EVENTS = 600;
export { MAX_THINKING_CHARS };

export type TaskStreamLink = 'idle' | 'loading' | 'live' | 'retry' | 'stalled' | 'down' | 'ended';

/** WP-3.1 (S14)：O(1) 任务徽标摘要，仅在 stage/approval/question/answer 变化时更新引用。 */
export interface TaskBadgeSummary {
  latestStage: string;
  pendingApprovalIds: string[];
  resolvedApprovalIds: string[];
  pendingQuestionIds: string[];
  answeredQuestionIds: string[];
}

export const EMPTY_TASK_BADGE: TaskBadgeSummary = {
  latestStage: '',
  pendingApprovalIds: [],
  resolvedApprovalIds: [],
  pendingQuestionIds: [],
  answeredQuestionIds: [],
};

function _sameStrList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function _sameTaskBadge(a: TaskBadgeSummary, b: TaskBadgeSummary): boolean {
  return a.latestStage === b.latestStage
    && _sameStrList(a.pendingApprovalIds, b.pendingApprovalIds)
    && _sameStrList(a.resolvedApprovalIds, b.resolvedApprovalIds)
    && _sameStrList(a.pendingQuestionIds, b.pendingQuestionIds)
    && _sameStrList(a.answeredQuestionIds, b.answeredQuestionIds);
}

function _foldTaskBadgeOne(prev: TaskBadgeSummary, ev: TaskEvent): TaskBadgeSummary {
  const d = (ev.detail || {}) as Record<string, unknown>;
  if (ev.type === 'step_start' && typeof d.stage === 'string' && d.stage) {
    if (prev.latestStage === d.stage) return prev;
    return { ...prev, latestStage: d.stage };
  }
  if (ev.type === 'approval_result' && typeof d.approval_id === 'string' && d.approval_id) {
    const id = d.approval_id;
    const hasPending = prev.pendingApprovalIds.includes(id);
    const hasResolved = prev.resolvedApprovalIds.includes(id);
    if (!hasPending && hasResolved) return prev;
    return {
      ...prev,
      pendingApprovalIds: hasPending ? prev.pendingApprovalIds.filter((x) => x !== id) : prev.pendingApprovalIds,
      resolvedApprovalIds: hasResolved ? prev.resolvedApprovalIds : [...prev.resolvedApprovalIds, id],
    };
  }
  if (ev.type === 'approval_request' && typeof d.approval_id === 'string' && d.approval_id && !d.status) {
    const id = d.approval_id;
    if (prev.resolvedApprovalIds.includes(id) || prev.pendingApprovalIds.includes(id)) return prev;
    return { ...prev, pendingApprovalIds: [...prev.pendingApprovalIds, id] };
  }
  if (ev.type === 'answer' && typeof d.question_id === 'string' && d.question_id) {
    const id = d.question_id;
    const hasPending = prev.pendingQuestionIds.includes(id);
    const hasAnswered = prev.answeredQuestionIds.includes(id);
    if (!hasPending && hasAnswered) return prev;
    return {
      ...prev,
      pendingQuestionIds: hasPending ? prev.pendingQuestionIds.filter((x) => x !== id) : prev.pendingQuestionIds,
      answeredQuestionIds: hasAnswered ? prev.answeredQuestionIds : [...prev.answeredQuestionIds, id],
    };
  }
  if (ev.type === 'question' && typeof d.question_id === 'string' && d.question_id) {
    const id = d.question_id;
    if (prev.answeredQuestionIds.includes(id) || prev.pendingQuestionIds.includes(id)) return prev;
    return { ...prev, pendingQuestionIds: [...prev.pendingQuestionIds, id] };
  }
  return prev;
}

function _computeTaskBadge(events: TaskEvent[], prev?: TaskBadgeSummary): TaskBadgeSummary {
  let acc = EMPTY_TASK_BADGE;
  for (const ev of events) {
    acc = _foldTaskBadgeOne(acc, ev);
  }
  if (prev && _sameTaskBadge(prev, acc)) return prev;
  return acc;
}

// WP-3.1：高频率 thinking delta 帧级 rAF 合批队列
let _pendingThinkingQueue: Array<{ event: TaskEvent; forTaskId?: string }> = [];
let _thinkingRafId: number | null = null;
const _isTestEnv = typeof import.meta !== 'undefined'
  && (import.meta as { env?: { MODE?: string } }).env?.MODE === 'test';
let _thinkingBatchingEnabled = typeof requestAnimationFrame === 'function' && !_isTestEnv;

export function setThinkingBatchingForTest(enabled: boolean): void {
  flushPendingThinking();
  _thinkingBatchingEnabled = enabled;
}

export function flushPendingThinking(): void {
  if (_thinkingRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(_thinkingRafId);
    _thinkingRafId = null;
  }
  if (_pendingThinkingQueue.length === 0) return;
  const batch = _pendingThinkingQueue;
  _pendingThinkingQueue = [];

  const state = useTaskStore.getState();
  let liveGap = state.seqGap;
  const draft: FoldDraft = {
    events: state.events,
    runEvents: state.runEvents,
    lastSeq: state.lastSeq,
    oldestLoadedSeq: state.oldestLoadedSeq,
    hasEarlierEvents: state.hasEarlierEvents,
    historyExpanded: state.historyExpanded,
    task: state.task,
    badgeSummary: state.badgeSummary,
  };
  let anyChanged = false;
  for (const { event, forTaskId } of batch) {
    if (forTaskId && state.activeTaskId !== forTaskId) continue;
    if (event.seq <= draft.lastSeq) continue;
    if (draft.lastSeq > 0 && event.seq > draft.lastSeq + 1 && !liveGap) {
      liveGap = { from: draft.lastSeq + 1, to: event.seq - 1 };
    }
    if (_foldOneEvent(draft, event)) anyChanged = true;
  }
  if (!anyChanged) return;
  useTaskStore.setState({
    events: draft.events,
    runEvents: draft.runEvents,
    lastSeq: draft.lastSeq,
    task: draft.task,
    oldestLoadedSeq: draft.oldestLoadedSeq,
    hasEarlierEvents: draft.hasEarlierEvents,
    seqGap: liveGap,
    badgeSummary: draft.badgeSummary,
  });
}

function _scheduleThinkingFlush(): void {
  if (_thinkingRafId !== null) return;
  if (typeof requestAnimationFrame !== 'function') {
    flushPendingThinking();
    return;
  }
  _thinkingRafId = requestAnimationFrame(() => {
    _thinkingRafId = null;
    flushPendingThinking();
  });
}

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
  /** S6：resume 后跳过此前已见过的旧 task_end seq，允许 SSE 立即重连 */
  ignoreEndUpToSeq: number;
  /** WP-3.1 (S14)：O(1) 增量徽标摘要 */
  badgeSummary: TaskBadgeSummary;
  /** M2-FE-1：按幕并发团队与通用子 Agent O(1) 实时状态索引（随 rAF 折叠更新） */
  sceneStatusById: Record<string, SceneStatusEntry>;
  subagentsById: Record<string, Record<string, unknown>>;

  createTask: (body: Parameters<typeof taskApi.create>[0]) => Promise<Task | null>;
  load: (taskId: string) => Promise<void>;
  /** S5：收到 task_end 后保序补水 usage/closeout/escrow，同时保留已有非空 finish 清单 */
  refreshAfterTaskEnd: (taskId: string) => Promise<void>;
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
  ignoreEndUpToSeq: 0,
  badgeSummary: EMPTY_TASK_BADGE,
  sceneStatusById: {} as Record<string, SceneStatusEntry>,
  subagentsById: {} as Record<string, Record<string, unknown>>,
};

let _taskEpoch = 0;

const CAPPED_TERMINAL_REASONS = new Set([
  'capped', 'max_rounds', 'max_calls', 'budget_exhausted', 'no_progress',
  'round_limit', 'call_limit', 'time_limit', 'wall_clock_limit',
]);

const TERMINAL_STATUSES = new Set<Task['status']>([
  'done', 'failed', 'cancelled', 'capped', 'unknown_terminal',
]);

/** `task_end.detail` → 前端 status（S5：优先尊重 detail.status 与 detail.terminal_reason，再回退 reason 字符串）。 */
export function terminalStatusOf(
  reason: string,
  detailStatus?: unknown,
  terminalReason?: unknown,
): Task['status'] {
  const ds = typeof detailStatus === 'string' ? detailStatus.trim() : '';
  if (ds === 'done' || ds === 'capped' || ds === 'failed' || ds === 'cancelled' || ds === 'paused' || ds === 'unknown_terminal') {
    return ds;
  }
  const tr = typeof terminalReason === 'string' ? terminalReason.trim() : '';
  if (tr && CAPPED_TERMINAL_REASONS.has(tr)) return 'capped';
  if (tr === 'achieved') return 'done';
  if (tr === 'cancelled') return 'cancelled';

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

function _mergeTaskFinish(prev: Task['finish'] | undefined, next: Task['finish'] | undefined): Task['finish'] {
  if (!next) return prev ?? null;
  if (!prev) return next;
  return {
    ...prev,
    ...next,
    conclusion: next.conclusion || prev.conclusion || '',
    completed: Array.isArray(next.completed) && next.completed.length > 0
      ? next.completed
      : (prev.completed ?? []),
    unfinished: Array.isArray(next.unfinished) && next.unfinished.length > 0
      ? next.unfinished
      : (prev.unfinished ?? []),
    reason: next.reason || prev.reason || '',
  };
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
  badgeSummary: TaskBadgeSummary;
  sceneStatusById?: Record<string, SceneStatusEntry>;
  subagentsById?: Record<string, Record<string, unknown>>;
}

function _foldOneEvent(draft: FoldDraft, event: TaskEvent): boolean {
  if (!event || typeof event.seq !== 'number' || typeof event.type !== 'string') return false;
  if (event.seq <= draft.lastSeq) return false;

  const prevEvent = draft.events[draft.events.length - 1];
  if (_canMergeThinking(prevEvent, event)) {
    const prevDetail = (prevEvent.detail || {}) as Record<string, unknown>;
    const curDetail = (event.detail || {}) as Record<string, unknown>;
    // S17：兼容 detail.delta 与 detail.text 两种载荷字段
    const prevChunk = String(prevDetail.delta ?? prevDetail.text ?? '');
    const curChunk = String(curDetail.delta ?? curDetail.text ?? '');
    const combined = prevChunk + curChunk;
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
      const tr = typeof detail.terminal_reason === 'string' ? detail.terminal_reason : undefined;
      nextTask = {
        ...nextTask,
        status: terminalStatusOf(String(detail.reason || ''), detail.status, tr),
        ...(tr ? { terminal_reason: tr as Task['terminal_reason'] } : {}),
        finish: {
          conclusion: event.message || prevFinish?.conclusion || '',
          completed: Array.isArray(detail.completed)
            ? (detail.completed as string[])
            : (prevFinish?.completed ?? []),
          unfinished: Array.isArray(detail.unfinished)
            ? (detail.unfinished as string[])
            : (prevFinish?.unfinished ?? []),
          reason: String(detail.reason || prevFinish?.reason || ''),
          ...(tr ? { terminal_reason: tr as Task['terminal_reason'] } : {}),
        },
      };
    } else if (event.type === 'gate_hit') {
      nextTask = { ...nextTask };
    }
    draft.task = nextTask;
  }

  // M1/M2：在 O(1) 折叠热路径更新幕团队索引、子会话索引与批注回执状态
  const d = (event.detail || {}) as Record<string, unknown>;
  if (event.type === 'scene_team_init' && Array.isArray(d.scenes)) {
    const nextMap: Record<string, SceneStatusEntry> = { ...(draft.sceneStatusById || {}) };
    for (const raw of d.scenes) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const sid = String(r.scene_id || '').trim();
      if (!sid) continue;
      nextMap[sid] = {
        scene_id: sid,
        title: typeof r.title === 'string' ? r.title : undefined,
        status: (r.status as SceneStatusEntry['status']) || 'pending',
        subagent_id: typeof r.subagent_id === 'string' ? r.subagent_id : undefined,
      };
    }
    draft.sceneStatusById = nextMap;
  } else if (event.type === 'scene_status_update') {
    const sid = String(d.scene_id || '').trim();
    if (sid) {
      const prev = draft.sceneStatusById?.[sid];
      const stRaw = String(d.status || prev?.status || 'running');
      const normStatus: SceneStatusEntry['status'] =
        stRaw === 'done' || stRaw === 'failed' || stRaw === 'running' ? stRaw : 'pending';
      draft.sceneStatusById = {
        ...(draft.sceneStatusById || {}),
        [sid]: {
          scene_id: sid,
          title: typeof d.title === 'string' ? d.title : prev?.title,
          status: normStatus,
          subagent_id: typeof d.subagent_id === 'string' ? d.subagent_id : prev?.subagent_id,
          attempts: typeof d.attempts === 'number' ? d.attempts : prev?.attempts,
        },
      };
    }
  } else if (event.type === 'subagent_state_change') {
    const subId = String(d.subagent_id || '').trim();
    if (subId) {
      draft.subagentsById = {
        ...(draft.subagentsById || {}),
        [subId]: { ...(draft.subagentsById?.[subId] || {}), ...d, subagent_id: subId },
      };
    }
  } else if (event.type === 'visual_comment_status') {
    const cid = String(d.comment_id || '').trim();
    const st = String(d.status || '').trim() as VisualCommentStatus;
    if (cid && (st === 'resolving' || st === 'resolved' || st === 'needs_user_input' || st === 'submitted')) {
      useVisualCommentStore.getState().applyServerStatus(
        cid,
        st,
        typeof d.resolution_note === 'string' ? d.resolution_note : undefined,
      );
    }
  }

  draft.badgeSummary = _foldTaskBadgeOne(draft.badgeSummary, event);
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
        badgeSummary: EMPTY_TASK_BADGE,
        sceneStatusById: {},
        subagentsById: {},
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
    if (switching) {
      _pendingThinkingQueue = [];
      if (_thinkingRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(_thinkingRafId);
        _thinkingRafId = null;
      }
    }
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
          ignoreEndUpToSeq: 0,
          badgeSummary: EMPTY_TASK_BADGE,
          sceneStatusById: {},
          subagentsById: {},
        }
        : {}),
    });
    try {
      const res = await taskApi.get(id);
      if (epoch !== _taskEpoch || get().activeTaskId !== id) return;
      const current = get().task;
      let mergedTask = res.task;
      // S17：非切换刷新时，若 SSE 已落地更晚的终态且 REST 仍返回旧的 running 快照，不回退状态；
      // 若双方均为终态，合并保留已有非空 finish.completed/unfinished（不变量 #17）
      if (!switching && current && current.id === id) {
        if (TERMINAL_STATUSES.has(current.status) && res.task.status === 'running') {
          mergedTask = {
            ...res.task,
            status: current.status,
            finish: _mergeTaskFinish(current.finish, res.task.finish),
          };
        } else if (current.finish || res.task.finish) {
          mergedTask = {
            ...res.task,
            finish: _mergeTaskFinish(current.finish, res.task.finish),
          };
        }
      }
      set({ task: mergedTask, loading: false });
    } catch (e) {
      if (epoch !== _taskEpoch || get().activeTaskId !== id) return;
      set({ loading: false, error: e instanceof Error ? e.message : String(e) });
    }
  },

  refreshAfterTaskEnd: async (taskId) => {
    const id = String(taskId || '');
    if (!id || get().activeTaskId !== id) return;
    const epoch = _taskEpoch;
    try {
      const res = await taskApi.get(id);
      if (epoch !== _taskEpoch || get().activeTaskId !== id) return;
      set((state) => {
        const cur = state.task;
        const incoming = res.task;
        if (!incoming) return state;
        const nextStatus = cur && TERMINAL_STATUSES.has(cur.status) && incoming.status === 'running'
          ? cur.status
          : incoming.status;
        return {
          task: {
            ...incoming,
            status: nextStatus,
            finish: _mergeTaskFinish(cur?.finish, incoming.finish),
          },
        };
      });
    } catch {
      /* task_end 补水失败不覆盖已有终态 */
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
      flushPendingThinking();
      const state = get();
      const draft: FoldDraft = {
        events: state.events,
        runEvents: state.runEvents,
        lastSeq: state.lastSeq,
        oldestLoadedSeq: state.oldestLoadedSeq,
        hasEarlierEvents: state.hasEarlierEvents,
        historyExpanded: state.historyExpanded,
        task: state.task,
        badgeSummary: state.badgeSummary,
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
        badgeSummary: draft.badgeSummary,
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
        const sorted = [...merged.values()].sort((a, b) => a.seq - b.seq);
        // S17：向前翻页复用连续 thinking 合并逻辑，并遵守 MAX_EXPANDED_TASK_EVENTS 上限
        const collapsed: TaskEvent[] = [];
        for (const ev of sorted) {
          const prev = collapsed[collapsed.length - 1];
          if (_canMergeThinking(prev, ev)) {
            const pd = (prev.detail || {}) as Record<string, unknown>;
            const cd = (ev.detail || {}) as Record<string, unknown>;
            const combined = String(pd.delta ?? pd.text ?? '') + String(cd.delta ?? cd.text ?? '');
            const truncated = Boolean(pd._truncated) || combined.length > MAX_THINKING_CHARS;
            collapsed[collapsed.length - 1] = {
              ...prev,
              message: ev.message || prev.message,
              detail: {
                ...pd,
                ...cd,
                _last_seq: ev.seq,
                _truncated: truncated,
                delta: truncated ? combined.slice(-MAX_THINKING_CHARS) : combined,
              },
            };
          } else {
            collapsed.push(ev);
          }
        }
        const ordered = collapsed.length > MAX_EXPANDED_TASK_EVENTS
          ? collapsed.slice(-MAX_EXPANDED_TASK_EVENTS)
          : collapsed;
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
          hasEarlierEvents: Boolean(res.has_more) || collapsed.length > MAX_EXPANDED_TASK_EVENTS,
          historyExpanded: true,
          seqGap: nextGap,
          badgeSummary: _computeTaskBadge(ordered, state.badgeSummary),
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
    if (event.type === 'thinking' && _thinkingBatchingEnabled) {
      _pendingThinkingQueue.push({ event, forTaskId });
      _scheduleThinkingFlush();
      return;
    }
    flushPendingThinking();
    const state = get();
    if (event.seq <= state.lastSeq) return;
    // S17：实时检测 SSE 跳号缺口（lastSeq > 0 且新事件 seq > lastSeq + 1）
    const liveGap = state.lastSeq > 0 && event.seq > state.lastSeq + 1 && !state.seqGap
      ? { from: state.lastSeq + 1, to: event.seq - 1 }
      : state.seqGap;
    const draft: FoldDraft = {
      events: state.events,
      runEvents: state.runEvents,
      lastSeq: state.lastSeq,
      oldestLoadedSeq: state.oldestLoadedSeq,
      hasEarlierEvents: state.hasEarlierEvents,
      historyExpanded: state.historyExpanded,
      task: state.task,
      badgeSummary: state.badgeSummary,
      sceneStatusById: state.sceneStatusById,
      subagentsById: state.subagentsById,
    };
    if (!_foldOneEvent(draft, event)) return;
    set({
      events: draft.events,
      runEvents: draft.runEvents,
      lastSeq: draft.lastSeq,
      task: draft.task,
      oldestLoadedSeq: draft.oldestLoadedSeq,
      hasEarlierEvents: draft.hasEarlierEvents,
      seqGap: liveGap,
      badgeSummary: draft.badgeSummary,
      ...(draft.sceneStatusById !== state.sceneStatusById ? { sceneStatusById: draft.sceneStatusById } : {}),
      ...(draft.subagentsById !== state.subagentsById ? { subagentsById: draft.subagentsById } : {}),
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
      // S6：任务恢复 running 时跳过历史 task_end 并立即触发 SSE 重连
      if (get().activeTaskId === taskId && get().task?.status === 'running') {
        set((s) => ({
          ignoreEndUpToSeq: Math.max(s.ignoreEndUpToSeq, s.lastSeq),
          streamReconnectTick: s.streamReconnectTick + 1,
          streamLink: 'loading',
        }));
      }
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
      // S6：暂停/恢复后清除旧 task_end 阻断并递增 reconnectTick，使 useTaskEvents 立刻重建 SSE
      if (get().activeTaskId === taskId && get().task?.status === 'running') {
        set((s) => ({
          ignoreEndUpToSeq: Math.max(s.ignoreEndUpToSeq, s.lastSeq),
          streamReconnectTick: s.streamReconnectTick + 1,
          streamLink: 'loading',
        }));
      }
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
    _pendingThinkingQueue = [];
    if (_thinkingRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(_thinkingRafId);
      _thinkingRafId = null;
    }
    _taskEpoch += 1;
    set({ ...EMPTY, list: [] });
  },
}));
