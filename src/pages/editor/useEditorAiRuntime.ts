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
import { useTaskStore, type TaskBadgeSummary } from '@/stores/taskStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useSessionTimelineStore, type SessionBadgeSummary } from '@/stores/sessionTimelineStore';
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
      clips?: Array<{
        id?: string;
        start_sec?: number;
        duration_sec?: number;
        asset_id?: string;
        text?: string | null;
        font_color?: string | null;
        font_size?: number | null;
        metadata?: Record<string, unknown>;
      }>;
    }>;
    subtitle_config?: unknown;
    chapter_config?: unknown;
    subtitle_feature_state?: unknown;
  } | null | undefined,
): string {
  const trackSig = (tl?.tracks || [])
    .map(
      (tr) =>
        `${tr.id ?? ''}:[${(tr.clips || [])
          .map(
            (c) =>
              `${c.id ?? ''}@${Number(c.start_sec ?? 0).toFixed(3)}+${Number(c.duration_sec ?? 0).toFixed(3)}#${c.asset_id ?? ''}:${c.text ?? ''}:${c.font_color ?? ''}:${c.font_size ?? ''}`,
          )
          .join(',')}]`,
    )
    .join('|');
  const subSig = JSON.stringify([
    tl?.subtitle_config ?? null,
    tl?.chapter_config ?? null,
    tl?.subtitle_feature_state ?? null,
  ]);
  return `${trackSig}||${subSig}`;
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

const FALLBACK_TASK_BADGE: TaskBadgeSummary = {
  latestStage: '',
  pendingApprovalIds: [],
  resolvedApprovalIds: [],
  pendingQuestionIds: [],
  answeredQuestionIds: [],
};

const FALLBACK_SESSION_BADGE: SessionBadgeSummary = {
  pendingApprovalIds: [],
  resolvedApprovalIds: [],
  pendingQuestionIds: [],
  answeredQuestionIds: [],
};

/** 供 EditorToolbar / StatusBar 消费的 AI 状态摘要（WP-3.1 S14：O(1) 增量订阅，chunk/thinking 流式帧 0 重绘） */
export function useEditorAiBadge(): EditorAiBadge {
  const reqStatus = useAgentStore((s) => s.requirementsStatus);
  const reqBusy = useAgentStore((s) => s.requirementsBusy);
  const sessionId = useAgentStore((s) => s.requirementsSessionId);
  const diffReady = useAgentStore((s) => Boolean(s.agentTimeline));
  const taskStatus = useTaskStore((s) => s.task?.status ?? '');
  const taskBadge = useTaskStore((s) => s.badgeSummary ?? FALLBACK_TASK_BADGE);
  const taskStreamLink = useTaskStore((s) => s.streamLink);
  const sessionLink = useSessionTimelineStore((s) => (sessionId ? (s.link[sessionId] ?? 'idle') : 'idle'));
  const sessionBadge = useSessionTimelineStore((s) =>
    (sessionId ? (s.badgeBySession?.[sessionId] ?? FALLBACK_SESSION_BADGE) : FALLBACK_SESSION_BADGE),
  );

  return useMemo(() => {
    const running = reqBusy
      || reqStatus === 'pipeline_running'
      || reqStatus === 'planning'
      || ['running', 'planning', 'waiting_user'].includes(taskStatus);

    const resolvedApprovals = new Set<string>([
      ...taskBadge.resolvedApprovalIds,
      ...sessionBadge.resolvedApprovalIds,
    ]);
    const pendingApprovalsSet = new Set<string>();
    for (const id of taskBadge.pendingApprovalIds) {
      if (!resolvedApprovals.has(id)) pendingApprovalsSet.add(id);
    }
    for (const id of sessionBadge.pendingApprovalIds) {
      if (!resolvedApprovals.has(id)) pendingApprovalsSet.add(id);
    }

    const answeredQuestions = new Set<string>([
      ...taskBadge.answeredQuestionIds,
      ...sessionBadge.answeredQuestionIds,
    ]);
    const pendingQuestionsSet = new Set<string>();
    for (const id of taskBadge.pendingQuestionIds) {
      if (!answeredQuestions.has(id)) pendingQuestionsSet.add(id);
    }
    for (const id of sessionBadge.pendingQuestionIds) {
      if (!answeredQuestions.has(id)) pendingQuestionsSet.add(id);
    }

    const streamLink = taskStreamLink !== 'idle' && taskStreamLink !== 'ended'
      ? taskStreamLink
      : sessionLink;

    return {
      running,
      stage: taskBadge.latestStage || (reqStatus === 'planning' ? 'planning' : ''),
      pendingApprovals: pendingApprovalsSet.size,
      pendingQuestions: pendingQuestionsSet.size,
      diffReady,
      streamLink,
    };
  }, [reqStatus, reqBusy, diffReady, taskStatus, taskBadge, taskStreamLink, sessionLink, sessionBadge]);
}
