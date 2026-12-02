/**
 * 编辑器 Headless AI 运行时（WP-1.3）。
 *
 * 挂载在 `EditorPage` 顶层，使 SSE 订阅与时间线增量同步**脱离右侧面板折叠/切 Tab 生命周期**：
 * 1. 常驻维护当前会话的 `useSessionTimeline` 与当前任务的 `useTaskEvents`；
 * 2. 负责任务运行期间的事件驱动 + 4s 轮询兜底时间线写回与终态重载（单一同步源）；
 * 3. 衍生聚合态 `useEditorAiBadge()` 供顶栏 AI 状态胶囊与状态栏消费。
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { t as i18nT } from '@/i18n';
import { useAgentStore } from '@/stores/agentStore';
import { useProjectStore } from '@/stores/projectStore';
import { useTaskStore } from '@/stores/taskStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { EMPTY_BUCKET, useSessionTimelineStore } from '@/stores/sessionTimelineStore';
import { useSessionTimeline } from '@/features/sessionTimeline/useSessionTimeline';
import { isSessionTimelineEnabled } from '@/features/sessionTimeline/flag';
import { useTaskEvents } from '@/features/task/useTaskEvents';
import { projectApi } from '@/services/api';
import { mediaManager } from '@/services/media/mediaManager';
import { toast } from '@/stores/toastStore';

export interface EditorAiBadge {
  running: boolean;
  stage: string;
  pendingApprovals: number;
  pendingQuestions: number;
  diffReady: boolean;
  streamLink: string;
}

function clipCountOf(tl: { tracks?: { clips?: unknown[] }[] } | null | undefined): number {
  return (tl?.tracks || []).reduce((n, tr) => n + ((tr?.clips || []).length), 0);
}

function timelineFingerprint(
  tl: {
    tracks?: Array<{
      id?: string;
      clips?: Array<{ id?: string; start_sec?: number; duration_sec?: number; asset_id?: string }>;
    }>;
  } | null | undefined,
): string {
  return (tl?.tracks || [])
    .map(
      (tr) =>
        `${tr.id ?? ''}:[${(tr.clips || [])
          .map(
            (c) =>
              `${c.id ?? ''}@${Number(c.start_sec ?? 0).toFixed(3)}+${Number(c.duration_sec ?? 0).toFixed(3)}#${c.asset_id ?? ''}`,
          )
          .join(',')}]`,
    )
    .join('|');
}

export function useEditorAiRuntime(): void {
  const sessionId = useAgentStore((s) => s.requirementsSessionId);
  const reqStatus = useAgentStore((s) => s.requirementsStatus);
  const taskId = useTaskStore((s) => s.task?.id ?? '');
  const taskStatus = useTaskStore((s) => s.task?.status ?? '');
  const taskEvents = useTaskStore((s) => s.events);
  const unified = isSessionTimelineEnabled();

  // Headless SSE 订阅：即使右侧面板收起或切到属性栏也持续保活
  useSessionTimeline(sessionId, { enabled: Boolean(sessionId && unified) });
  useTaskEvents(taskId || null, Boolean(taskId));

  // 任务终态重载最终时间线（done / capped）
  const reloadedTaskRef = useRef<string | null>(null);
  useEffect(() => {
    if (taskStatus !== 'done' && taskStatus !== 'capped') return;
    const pid = useProjectStore.getState().projectId;
    if (!pid || !taskId) return;
    if (reloadedTaskRef.current === taskId) return;
    reloadedTaskRef.current = taskId;
    void (async () => {
      try {
        const project = await projectApi.load(pid);
        if (useProjectStore.getState().projectId !== pid) return;
        const tl = project?.timeline;
        if (!tl || !Array.isArray(tl.tracks) || tl.tracks.length === 0) return;
        useTimelineStore.getState().setTimeline(tl);
        mediaManager.registerTimeline(tl);
        toast(i18nT('editor.k_7c091758'), 'info');
      } catch {
        /* 拉取失败静默：用户可手动刷新 */
      }
    })();
  }, [taskStatus, taskId]);

  // 单一时间线增量同步器（含 clip 几何指纹去重 + mediaManager 注册）
  const lastSyncToastRef = useRef(0);
  const syncTimelineFromProject = useCallback(async (pid: string) => {
    const project = await projectApi.load(pid);
    if (useProjectStore.getState().projectId !== pid) return;
    const tl = project?.timeline;
    if (!tl || !Array.isArray(tl.tracks) || tl.tracks.length === 0) return;
    const cur = useTimelineStore.getState().timeline;
    if (timelineFingerprint(tl) === timelineFingerprint(cur)) return;
    useTimelineStore.getState().setTimeline(tl);
    mediaManager.registerTimeline(tl);
    const now = Date.now();
    if (now - lastSyncToastRef.current > 1500) {
      lastSyncToastRef.current = now;
      toast(i18nT('editor.k_c6521749', { v0: (tl.tracks || []).length, v1: clipCountOf(tl) }), 'info');
    }
  }, []);

  // ① 事件驱动：扫描整批新增事件中的 artifact(kind=timeline)（避免同批尾部有其他事件时漏掉）
  const lastTimelineEventRef = useRef(0);
  const lastTimelineTaskRef = useRef(taskId);
  useEffect(() => {
    if (lastTimelineTaskRef.current !== taskId) {
      lastTimelineTaskRef.current = taskId;
      lastTimelineEventRef.current = 0;
    }
    if (!taskEvents.length) return;
    let maxSeq = lastTimelineEventRef.current;
    let shouldSync = false;
    for (let i = taskEvents.length - 1; i >= 0; i -= 1) {
      const ev = taskEvents[i];
      if (ev.seq <= lastTimelineEventRef.current) break;
      if (ev.seq > maxSeq) maxSeq = ev.seq;
      if (ev.type === 'artifact') {
        const detail = (ev.detail || {}) as Record<string, unknown>;
        if (String(detail.kind || '') === 'timeline') shouldSync = true;
      }
    }
    if (maxSeq > lastTimelineEventRef.current) {
      lastTimelineEventRef.current = maxSeq;
    }
    if (!shouldSync) return;
    const pid = useProjectStore.getState().projectId;
    if (!pid) return;
    void syncTimelineFromProject(pid).catch(() => {});
  }, [taskId, taskEvents, syncTimelineFromProject]);

  // ② 轮询兜底：任务运行或会话 planning/pipeline_running 时每 4s 拉一次
  useEffect(() => {
    const runningTask = Boolean(taskId)
      && ['running', 'planning', 'waiting_user', 'paused'].includes(String(taskStatus));
    const sessionRunning = String(reqStatus) === 'pipeline_running' || String(reqStatus) === 'planning';
    if (!runningTask && !sessionRunning) return;
    const pid = useProjectStore.getState().projectId;
    if (!pid) return;
    let alive = true;
    const tick = async () => {
      if (!alive) return;
      try {
        await syncTimelineFromProject(pid);
      } catch {
        /* 后端忙/网络抖动：下一轮再来 */
      }
    };
    void tick();
    const h = window.setInterval(() => void tick(), 4000);
    return () => { alive = false; window.clearInterval(h); };
  }, [taskId, taskStatus, reqStatus, syncTimelineFromProject]);
}

/** 供 EditorToolbar / StatusBar 消费的 AI 状态摘要 */
export function useEditorAiBadge(): EditorAiBadge {
  const reqStatus = useAgentStore((s) => s.requirementsStatus);
  const reqBusy = useAgentStore((s) => s.requirementsBusy);
  const sessionId = useAgentStore((s) => s.requirementsSessionId);
  const diffReady = useAgentStore((s) => Boolean(s.agentTimeline));
  const taskStatus = useTaskStore((s) => s.task?.status ?? '');
  const taskEvents = useTaskStore((s) => s.events);
  const taskStreamLink = useTaskStore((s) => s.streamLink);
  const sessionLink = useSessionTimelineStore((s) => (sessionId ? (s.link[sessionId] ?? 'idle') : 'idle'));
  const sessionBucket = useSessionTimelineStore((s) => (sessionId ? (s.bySession[sessionId] ?? EMPTY_BUCKET) : EMPTY_BUCKET));

  return useMemo(() => {
    const running = reqBusy
      || reqStatus === 'pipeline_running'
      || reqStatus === 'planning'
      || ['running', 'planning', 'waiting_user'].includes(taskStatus);

    // 统计未决审批与待答问题
    const resolvedApprovals = new Set<string>();
    const pendingApprovalsSet = new Set<string>();
    const answeredQuestions = new Set<string>();
    const pendingQuestionsSet = new Set<string>();
    let latestStage = '';

    for (const ev of taskEvents) {
      const d = (ev.detail || {}) as Record<string, unknown>;
      if (ev.type === 'step_start' && typeof d.stage === 'string') {
        latestStage = d.stage;
      } else if (ev.type === 'approval_result' && typeof d.approval_id === 'string') {
        resolvedApprovals.add(d.approval_id);
        pendingApprovalsSet.delete(d.approval_id);
      } else if (ev.type === 'approval_request' && typeof d.approval_id === 'string' && !d.status) {
        if (!resolvedApprovals.has(d.approval_id)) pendingApprovalsSet.add(d.approval_id);
      } else if (ev.type === 'answer' && typeof d.question_id === 'string') {
        answeredQuestions.add(d.question_id);
        pendingQuestionsSet.delete(d.question_id);
      } else if (ev.type === 'question' && typeof d.question_id === 'string') {
        if (!answeredQuestions.has(d.question_id)) pendingQuestionsSet.add(d.question_id);
      }
    }

    // 也扫描 sessionTimeline 桶内未决项
    const sessionItems = Object.values(sessionBucket);
    for (const it of sessionItems) {
      if (it.type === 'answer' && typeof it.meta?.question_id === 'string') {
        answeredQuestions.add(it.meta.question_id);
        pendingQuestionsSet.delete(it.meta.question_id);
      }
    }
    for (const it of sessionItems) {
      if (it.type === 'approval') {
        const aid = typeof it.meta?.approval_id === 'string' ? it.meta.approval_id : '';
        const st = String(it.meta?.status ?? '').toLowerCase();
        if (aid && st === 'pending' && !resolvedApprovals.has(aid)) {
          pendingApprovalsSet.add(aid);
        }
      } else if (it.type === 'question') {
        const qid = typeof it.meta?.question_id === 'string' ? it.meta.question_id : '';
        if (qid && !answeredQuestions.has(qid)) pendingQuestionsSet.add(qid);
      }
    }

    const streamLink = taskStreamLink !== 'idle' && taskStreamLink !== 'ended'
      ? taskStreamLink
      : sessionLink;

    return {
      running,
      stage: latestStage || (reqStatus === 'planning' ? 'planning' : ''),
      pendingApprovals: pendingApprovalsSet.size,
      pendingQuestions: pendingQuestionsSet.size,
      diffReady,
      streamLink,
    };
  }, [reqStatus, reqBusy, diffReady, taskStatus, taskEvents, taskStreamLink, sessionLink, sessionBucket]);
}
