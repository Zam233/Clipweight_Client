/**
 * 需求对话核心动作 Hook（WP-1.3 抽离自 AgentPanel.tsx）。
 *
 * 关键不变量：
 * 1. `inFlightControllers` 挂在模块级按 sessionId 管理——切换右侧 Tab 或收起面板
 *    不会误杀在途请求；仅用户显式点「停止」时调用 `cancelInFlight()`；
 * 2. 流式对话中途点「停止」保留已经吐出的半段正文并追加中性「已停止」尾注，不再清空；
 * 3. `init` 与 `proceed` 保持完整创作提示词与镜头节奏策略透传（守住 F-04 与 D23 约束）。
 */
import { useCallback, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useAgentStore } from '@/stores/agentStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useTaskStore } from '@/stores/taskStore';
import { useSessionTimelineStore } from '@/stores/sessionTimelineStore';
import { toast } from '@/stores/toastStore';
import { requirementsApi, taskApi } from '@/services/api';
import { StreamTimeoutError } from '@/services/api/ssePost';
import { uid } from '@/lib/utils';
import { asText } from '@/lib/render';
import { applyProceedResult } from './proceedResult';
import { resolveMessageAttachments } from './requirementsAttachments';
import { buildSelectionSnapshot, type SelectionSnapshot } from './selectionSnapshot';
import type { Clip, ClipKind } from '@/types/timeline';
import type { CreativeBrief, ProductionPlan, RequirementsStatus } from '@/types/persona';
import type { TaskEvent, TaskQuestionItem } from '@/types/task';
import { clipDisplayText, type IntentPreviewPayload, type PendingIntentState } from './ComposerBar';

/** 模块级在途请求控制器（避免面板切 Tab 卸载误取消流式生成） */
const inFlightControllers = new Map<string, AbortController>();

export function cancelSessionInFlight(sessionId?: string | null): void {
  if (sessionId) {
    const ctrl = inFlightControllers.get(sessionId);
    ctrl?.abort();
    inFlightControllers.delete(sessionId);
    return;
  }
  for (const ctrl of inFlightControllers.values()) ctrl.abort();
  inFlightControllers.clear();
}

export function errText(e: unknown): string {
  const err = e as { response?: { data?: { detail?: unknown }; status?: number }; message?: string };
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (detail && typeof detail === 'object') {
    const msg = (detail as { message?: unknown; error?: unknown }).message
      ?? (detail as { error?: unknown }).error;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  if (err?.response?.status) return `HTTP ${err.response.status}`;
  return err?.message || i18nT('feat_agent.k_e8a4f691');
}

export async function pullTimelineOnce(sid: string, sinceSeq = 0): Promise<void> {
  if (!sid || typeof requirementsApi.timeline !== 'function') return;
  try {
    const page = await requirementsApi.timeline(sid, { sinceSeq, limit: 500 });
    useSessionTimelineStore.getState().hydrate(sid, page.items ?? [], {
      latestSeq: page.latest_seq ?? 0,
      hasMore: page.has_more ?? false,
      archivedUntil: page.archived_until_seq ?? 0,
    });
  } catch {
    /* 轮询补拉失败静默 */
  }
}

export interface ReasoningMeta {
  supported?: boolean;
  streaming?: boolean;
  reason?: string | null;
  detail?: string;
}

export type ReasoningState = 'idle' | 'pending' | 'available' | 'unsupported' | 'fallback';

export function useRequirementsActions(params: {
  selectedClips: Array<{ clip: Clip; kind: ClipKind }>;
  setLiveReasoning: React.Dispatch<React.SetStateAction<string>>;
  setReasoningState: React.Dispatch<React.SetStateAction<ReasoningState>>;
  setReasoningMeta: React.Dispatch<React.SetStateAction<ReasoningMeta>>;
  setStageHint: React.Dispatch<React.SetStateAction<string>>;
  setQuestions: React.Dispatch<React.SetStateAction<TaskQuestionItem[]>>;
  setQuestionEvents: React.Dispatch<React.SetStateAction<TaskEvent[]>>;
  setIntentPending: React.Dispatch<React.SetStateAction<PendingIntentState | null>>;
}) {
  const {
    selectedClips,
    setLiveReasoning,
    setReasoningState,
    setReasoningMeta,
    setStageHint,
    setQuestions,
    setQuestionEvents,
    setIntentPending,
  } = params;

  const [manualBusy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);

  const addMessage = useAgentStore((s) => s.addRequirementsMessage);
  const setStatus = useAgentStore((s) => s.setRequirementsStatus);
  const setBrief = useAgentStore((s) => s.setCreativeBrief);
  const setPlan = useAgentStore((s) => s.setProductionPlan);
  const setSession = useAgentStore((s) => s.setRequirementsSession);
  const setPipelineId = useAgentStore((s) => s.setPipelineId);
  const updatePhase = useAgentStore((s) => s.updatePhase);

  const pushLocal = useCallback((
    sid: string | null | undefined,
    kind: 'error' | 'stopped' | 'info' | 'reply',
    text: string,
    retryMessage?: string,
  ) => {
    if (!sid || !text) return;
    useSessionTimelineStore.getState().pushLocalNotice?.(sid, { kind, text, retryMessage });
  }, []);

  const refreshQuestions = useCallback(async (sid: string | null) => {
    if (!sid) {
      setQuestions([]);
      setQuestionEvents([]);
      return;
    }
    try {
      const [qs, evs] = await Promise.all([
        requirementsApi.questions(sid, 'all'),
        requirementsApi.sessionEvents(sid, 0, 200),
      ]);
      setQuestions(qs?.items ?? []);
      setQuestionEvents(evs?.items ?? []);
    } catch {
      /* 离线时不挡对话 */
    }
  }, [setQuestions, setQuestionEvents]);

  const cancelInFlight = useCallback(() => {
    const sid = useAgentStore.getState().requirementsSessionId;
    cancelSessionInFlight(sid);
  }, []);

  const stopRunningTask = useCallback(async (sessionId: string) => {
    if (stopping) return;
    setStopping(true);
    try {
      const res = await requirementsApi.stop(sessionId);
      // S19（不变量 #20）：仅在后端确认 stopped === true 时才按 res.status 回写会话状态并结束忙态
      if (res?.stopped === true) {
        const VALID_STOP_STATUS: RequirementsStatus[] = [
          'idle', 'gathering', 'brief_ready', 'brief_confirmed', 'planning',
          'plan_ready', 'plan_confirmed', 'pipeline_running', 'pipeline_done', 'completed',
        ];
        const nextStatus = VALID_STOP_STATUS.includes(res.status as RequirementsStatus)
          ? (res.status as RequirementsStatus)
          : 'plan_ready';
        setStatus(nextStatus);
        useAgentStore.getState().setRequirementsBusy(false);
        cancelSessionInFlight(sessionId);
        if (res.note) {
          const noteText = asText(res.note);
          addMessage({
            id: uid('m'),
            role: 'assistant',
            timestamp: new Date().toISOString(),
            content: noteText,
          });
          pushLocal(sessionId, 'stopped', noteText);
        }
      } else if (res?.note) {
        toast(asText(res.note), 'info');
      }
      void refreshQuestions(sessionId);
    } catch (e) {
      toast(i18nT('feat_agent.k_43295a94', { v0: asText((e as Error)?.message || e) }), 'error');
    } finally {
      setStopping(false);
    }
  }, [stopping, setStatus, addMessage, pushLocal, refreshQuestions]);

  const sendChat = useCallback(async (sessionId: string, message: string) => {
    addMessage({ id: uid('m'), role: 'user', content: message, timestamp: new Date().toISOString() });
    setBusy(true);
    setLiveReasoning('');
    setReasoningState('pending');
    setReasoningMeta({});
    cancelSessionInFlight(sessionId);
    const controller = new AbortController();
    inFlightControllers.set(sessionId, controller);
    const signal = controller.signal;

    const originProjectId = useProjectStore.getState().projectId;
    const isStaleChat = () =>
      signal.aborted
      || useProjectStore.getState().projectId !== originProjectId
      || useAgentStore.getState().requirementsSessionId !== sessionId;
    let streamId: string | null = null;
    const pushDelta = (text: string) => {
      if (!text || isStaleChat()) return;
      const ag = useAgentStore.getState();
      if (!streamId) {
        streamId = uid('m');
        ag.addRequirementsMessage({
          id: streamId,
          role: 'assistant',
          content: text,
          timestamp: new Date().toISOString(),
          streaming: true,
        });
      } else {
        ag.appendRequirementsDelta(streamId, text);
      }
    };

    try {
      let res: {
        reply?: unknown;
        message?: unknown;
        creative_brief?: unknown;
        production_plan?: unknown;
        status?: unknown;
      } = {};
      const _pid = useProjectStore.getState().projectId || '';
      let receivedAnyChunk = false;
      res = await requirementsApi.streamChat(sessionId, message, (chunk) => {
        if (isStaleChat()) return;
        receivedAnyChunk = true;
        if (chunk.type === 'status' && typeof chunk.data === 'string') {
          const st = chunk.data;
          const KNOWN = ['gathering', 'brief_ready', 'brief_confirmed', 'planning',
            'plan_ready', 'plan_confirmed', 'pipeline_running', 'pipeline_done'];
          if (KNOWN.includes(st)) setStatus(st as RequirementsStatus);
        } else if (chunk.type === 'delta' && typeof chunk.data === 'string') {
          pushDelta(chunk.data);
        } else if (chunk.type === 'reasoning' && typeof chunk.data === 'string' && chunk.data) {
          setLiveReasoning((prev) => (prev + chunk.data).slice(0, 200_000));
          setReasoningState('available');
        } else if (chunk.type === 'stage' && chunk.data && typeof chunk.data === 'object') {
          const d = chunk.data as { stage?: string; action?: string };
          setStageHint(d.action || d.stage || '');
        } else if (chunk.type === 'reasoning_status' && chunk.data && typeof chunk.data === 'object') {
          const meta = chunk.data as ReasoningMeta & { available?: boolean | null };
          setReasoningMeta(meta);
          if (meta.supported === false) setReasoningState('unsupported');
          else if (meta.reason === 'stream_fallback') setReasoningState('fallback');
          else if (meta.available === false) setReasoningState('unsupported');
          else setReasoningState((prev) => (prev === 'available' ? prev : 'pending'));
        } else if (chunk.type === 'question' && chunk.data && typeof chunk.data === 'object') {
          const q = chunk.data as TaskQuestionItem;
          if (q.question_id) {
            setQuestions((prev) => (prev.some((x) => x.question_id === q.question_id)
              ? prev.map((x) => (x.question_id === q.question_id ? { ...x, ...q } : x))
              : [...prev, q]));
          }
        }
      }, signal, _pid);

      if (isStaleChat()) return;
      // S8：一旦收到任意流式分片/事件，严禁回退调用一次性 chat 造成双发重复消息
      if (!receivedAnyChunk && Object.keys(res).length === 0) {
        res = await requirementsApi.chat({ session_id: sessionId, message, project_id: _pid }, signal);
      }
      if (isStaleChat()) return;

      const brief = res.creative_brief ? (res.creative_brief as CreativeBrief) : null;
      const plan = res.production_plan ? (res.production_plan as ProductionPlan) : null;
      const st = res.status as string | undefined;
      if (brief) setBrief(brief);
      if (plan) setPlan(plan);
      const VALID: string[] = ['gathering', 'brief_ready', 'brief_confirmed', 'planning', 'plan_ready', 'plan_confirmed', 'pipeline_running', 'pipeline_done', 'completed'];
      if (st && VALID.includes(st)) setStatus(st as RequirementsStatus);
      else if (plan) setStatus('plan_ready');
      else if (brief) setStatus('brief_ready');

      const att = resolveMessageAttachments(st, brief, plan);
      const contTaskId = typeof (res as { task_id?: unknown }).task_id === 'string'
        ? String((res as { task_id?: string }).task_id)
        : '';
      if (contTaskId) {
        void useTaskStore.getState().load(contTaskId).catch(() => {});
      }
      const dispatch = (res as { plan_dispatch?: { task_id?: unknown } }).plan_dispatch;
      const dispatchTaskId = typeof dispatch?.task_id === 'string' ? dispatch.task_id : '';
      if (dispatchTaskId && dispatchTaskId !== contTaskId) {
        void useTaskStore.getState().load(dispatchTaskId).catch(() => {});
      }
      const rawReply = res.reply ?? res.message;
      const finalContent = rawReply != null && rawReply !== '' ? asText(rawReply) : i18nT('feat_agent.k_ba519aac');
      if (streamId) {
        useAgentStore.getState().updateRequirementsMessage(streamId, {
          content: finalContent,
          streaming: false,
          creative_brief: att.creative_brief,
          production_plan: att.production_plan,
        });
      } else {
        addMessage({
          id: uid('m'),
          role: 'assistant',
          content: finalContent,
          timestamp: new Date().toISOString(),
          creative_brief: att.creative_brief,
          production_plan: att.production_plan,
        });
      }
    } catch (e) {
      // 若已切项目或切会话，不向新项目写错误提示
      if (useProjectStore.getState().projectId !== originProjectId || useAgentStore.getState().requirementsSessionId !== sessionId) {
        return;
      }
      const isTimeout = e instanceof StreamTimeoutError;
      const aborted = !isTimeout && (signal.aborted || (e instanceof DOMException && e.name === 'AbortError'));
      const notice = isTimeout
        ? i18nT('feat_agent.streamTimeout')
        : aborted
          ? i18nT('feat_agent.k_653c4820')
          : i18nT('feat_agent.k_e4fde4be', { v0: errText(e) });
      pushLocal(sessionId, aborted ? 'stopped' : 'error', notice, aborted ? undefined : message);
      if (streamId) {
        // WP-1.3：停止生成时保留已流式输出的半段正文，并追加中性「已停止」尾注
        const existing = useAgentStore.getState().requirementsMessages.find((m) => m.id === streamId)?.content ?? '';
        const kept = aborted && existing.trim() ? `${existing}\n\n_${notice}_` : notice;
        useAgentStore.getState().updateRequirementsMessage(streamId, {
          content: kept,
          streaming: false,
        });
      } else {
        addMessage({
          id: uid('m'),
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: notice,
        });
      }
    } finally {
      setBusy(false);
      if (inFlightControllers.get(sessionId) === controller) {
        inFlightControllers.delete(sessionId);
      }
    }
  }, [addMessage, setStatus, setBrief, setPlan, setLiveReasoning, setReasoningState, setReasoningMeta, setStageHint, setQuestions]);

  const startSession = useCallback(async (topic: string) => {
    if (!topic.trim()) return;
    setBusy(true);
    setStatus('gathering');
    addMessage({ id: uid('m'), role: 'user', content: i18nT('feat_agent.k_860fe007', { v0: topic }), timestamp: new Date().toISOString() });
    try {
      const st = useProjectStore.getState();
      const res = await requirementsApi.init({
        topic,
        persona_id: st.personaId ?? undefined,
        category_plugin_id: st.pluginId ?? undefined,
        script_text: st.requirementsScript || st.scriptText || undefined,
        audio_duration_sec: st.requirementsAudioDuration || st.audioDurationSec || undefined,
        extra: {
          audio_path: st.audioPath || undefined,
          material_source_ids: st.materialSourceIds.length > 0 ? st.materialSourceIds : undefined,
          split_mode: st.splitMode || undefined,
          video_mode: st.videoMode || undefined,
          auto_dub: st.autoDub,
          voice_id: st.voiceId || undefined,
          dub_segments: st.dubSegments?.length ? st.dubSegments : undefined,
          // F-04：创作页提示词随需求会话下发（L1，优先于类型默认风格）
          creative_prompt: st.creativePrompt || undefined,
          creative_avoid: st.creativeAvoid.length > 0 ? st.creativeAvoid : undefined,
        },
      });
      setSession(res.session_id);
      await sendChat(res.session_id, i18nT('feat_agent.k_640e5300', { v0: topic }));
    } catch (e) {
      addMessage({
        id: uid('m'),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_db432b18', { v0: errText(e) }),
      });
      setStatus('gathering');
    } finally {
      setBusy(false);
    }
  }, [addMessage, setStatus, setSession, sendChat]);

  const applyIntent = useCallback(async (
    sid: string,
    message: string,
    preview: IntentPreviewPayload,
    answers: Record<string, string>,
    frozen?: SelectionSnapshot,
  ) => {
    setBusy(true);
    cancelSessionInFlight(sid);
    const controller = new AbortController();
    inFlightControllers.set(sid, controller);
    const signal = controller.signal;
    try {
      const sel = useSelectionStore.getState();
      const region = (sel.rangeStart != null && sel.rangeEnd != null)
        ? { region_start_sec: sel.rangeStart, region_end_sec: sel.rangeEnd }
        : {};
      const selection = frozen ?? buildSelectionSnapshot(
        useSelectionStore.getState().selectedClipIds,
        useTimelineStore.getState().timeline,
      );
      const nowIds = useSelectionStore.getState().selectedClipIds;
      const selectionChanged = frozen
        ? !(nowIds.length === frozen.ids.length && nowIds.every((id) => frozen.ids.includes(id)))
        : false;
      const res = await requirementsApi.intentApply(sid, {
        message,
        timeline: useTimelineStore.getState().timeline,
        selected_clip_ids: selection.ids,
        selection_summary: selection.summary,
        selection_truncated: selection.truncated,
        intent_raw: preview.intent_raw,
        answers,
        apply: true,
        ...region,
      }, signal);
      if (selectionChanged) {
        addMessage({
          id: uid('m'),
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_b9423fb1', { v0: selection.ids.length })
            + i18nT('feat_agent.k_25c31784'),
        });
      }
      if (res.applied && res.timeline) {
        useAgentStore.getState().setAgentTimeline(res.timeline as never);
        const lines = res.report?.preview ?? [];
        const appliedText = [i18nT('feat_agent.k_cbb4699a'), ...lines.map((l) => `· ${l}`)].join('\n');
        pushLocal(sid, 'reply', appliedText);
        addMessage({
          id: uid('m'),
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: appliedText,
        });
      } else {
        const errs = (res.report?.problems ?? []).filter((p) => p.level === 'error');
        const why = (errs.length ? errs : (res.problems ?? [])).map((p) => p.message).slice(0, 3);
        const unchangedText = i18nT('residual.timelineUnchangedWhy', { v0: why.join('；') || i18nT('feat_agent.k_f44adda4') });
        pushLocal(sid, 'error', unchangedText);
        addMessage({
          id: uid('m'),
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: unchangedText,
        });
        setIntentPending({
          sid,
          message,
          selection,
          preview: { ...preview, problems: [...(preview.problems ?? []), ...(res.report?.problems ?? [])] },
        });
      }
    } catch {
      const failText = i18nT('feat_agent.k_656397a0');
      pushLocal(sid, 'error', failText);
      addMessage({
        id: uid('m'),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: failText,
      });
    } finally {
      setBusy(false);
      if (inFlightControllers.get(sid) === controller) inFlightControllers.delete(sid);
    }
  }, [addMessage, setIntentPending]);

  const sendEdit = useCallback(async (sessionId: string, message: string) => {
    const labels = selectedClips.map(({ clip, kind }) => `${clipDisplayText(clip, kind)}(${kind})`);
    const content = i18nT('feat_agent.k_8e68309c', { v0: labels.join('、'), v1: message });
    addMessage({ id: uid('m'), role: 'user', content, timestamp: new Date().toISOString() });
    setBusy(true);
    cancelSessionInFlight(sessionId);
    const controller = new AbortController();
    inFlightControllers.set(sessionId, controller);
    const editSignal = controller.signal;
    try {
      const sel = useSelectionStore.getState();
      const region = (sel.rangeStart != null && sel.rangeEnd != null)
        ? { region_start_sec: sel.rangeStart, region_end_sec: sel.rangeEnd }
        : {};
      const selection = buildSelectionSnapshot(
        useSelectionStore.getState().selectedClipIds,
        useTimelineStore.getState().timeline,
      );
      try {
        const preview = await requirementsApi.intent(sessionId, {
          message,
          timeline: useTimelineStore.getState().timeline,
          selected_clip_ids: selection.ids,
          selection_summary: selection.summary,
          selection_truncated: selection.truncated,
          project_id: useProjectStore.getState().projectId ?? undefined,
          ...region,
        }, editSignal);
        const questionsCount = preview?.resolution?.questions?.length ?? 0;
        const hardErrors = (preview?.problems ?? []).filter((p) => p.level === 'error').length;
        if (preview && (preview.blocked || questionsCount > 0 || hardErrors > 0)) {
          setIntentPending({ sid: sessionId, message, preview, selection });
          return;
        }
      } catch {
        /* /intent 不可用时继续走 /edit 兼容路径 */
      }

      const res = await requirementsApi.edit({
        session_id: sessionId,
        message,
        timeline: useTimelineStore.getState().timeline,
        selected_clip_ids: selection.ids,
        ...region,
      }, editSignal);
      if (res?.proposed_timeline) {
        useAgentStore.getState().setAgentTimeline(res.proposed_timeline);
      }
      const editReply = res?.reply ?? i18nT('feat_agent.k_992b3697');
      pushLocal(sessionId, 'reply', String(editReply));
      addMessage({
        id: uid('m'),
        role: 'assistant',
        content: editReply,
        timestamp: new Date().toISOString(),
      });
    } catch (e) {
      const aborted = editSignal.aborted || (e instanceof DOMException && e.name === 'AbortError');
      const editErr = aborted
        ? i18nT('feat_agent.k_f72e711f')
        : i18nT('feat_agent.k_90f45646', { v0: errText(e) });
      pushLocal(sessionId, aborted ? 'stopped' : 'error', editErr);
      addMessage({
        id: uid('m'),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: editErr,
      });
    } finally {
      setBusy(false);
      if (inFlightControllers.get(sessionId) === controller) inFlightControllers.delete(sessionId);
    }
  }, [selectedClips, addMessage, setIntentPending]);

  const confirmBrief = useCallback(async () => {
    const ag = useAgentStore.getState();
    if (ag.requirementsBusy) return;
    ag.setRequirementsBusy(true);
    setStatus('planning');
    addMessage({
      id: uid('m'),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: i18nT('feat_agent.k_bf46138e'),
    });
    try {
      const sid = ag.requirementsSessionId;
      if (sid) {
        const res = await requirementsApi.dispatchPlan(sid, false) as {
          task_id?: string; status?: string; reused?: boolean;
        };
        if (res?.task_id) {
          void useTaskStore.getState().load(String(res.task_id));
        }
        setStatus('planning');
        void (async () => {
          const stillCurrent = () => useAgentStore.getState().requirementsSessionId === sid;
          for (let i = 0; i < 900; i += 1) {
            await new Promise((r) => { setTimeout(r, 2000); });
            if (!stillCurrent()) return;
            let st = '';
            try {
              const s = await requirementsApi.getSession(sid) as {
                status?: string; creative_brief?: CreativeBrief; production_plan?: ProductionPlan;
              };
              st = String(s?.status || '');
              if (!stillCurrent()) return;
              if (s?.production_plan) setPlan(s.production_plan);
              if (s?.creative_brief) setBrief(s.creative_brief);
            } catch { /* ignore */ }
            if (!stillCurrent()) return;
            if (st && st !== 'planning') {
              useAgentStore.getState().setRequirementsStatus(st as RequirementsStatus);
              void pullTimelineOnce(sid, 0);
              void refreshQuestions(sid);
              break;
            }
          }
          if (stillCurrent()) useAgentStore.getState().setRequirementsBusy(false);
        })();
        return;
      }
      addMessage({
        id: uid('m'),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_fa57bf2d'),
      });
      setStatus('gathering');
      useAgentStore.getState().setRequirementsBusy(false);
    } catch (e) {
      const detail = (e as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
      const reason = typeof detail === 'object' && detail
        ? String((detail as { reason?: string }).reason || '')
        : '';
      const briefErr = reason === 'no_brief'
        ? i18nT('feat_agent.k_db691183')
        : i18nT('residual.planDispatchFailed', { v0: (e as Error)?.message || i18nT('export.k_5f76edc5') });
      pushLocal(ag.requirementsSessionId, 'error', briefErr);
      addMessage({
        id: uid('m'),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: briefErr,
      });
      setStatus('brief_ready');
      useAgentStore.getState().setRequirementsBusy(false);
    }
  }, [setStatus, addMessage, setPlan, setBrief, refreshQuestions]);

  const confirmPlan = useCallback(async () => {
    const ag = useAgentStore.getState();
    if (ag.requirementsBusy) return;
    ag.setRequirementsBusy(true);
    const sid = ag.requirementsSessionId;
    try {
      if (ag.requirementsStatus === 'pipeline_running') {
        addMessage({
          id: uid('m'),
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_619e7e60'),
        });
        return;
      }
      if (!sid) {
        addMessage({
          id: uid('m'),
          role: 'assistant',
          timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_34e0ea7c'),
        });
        return;
      }
      setStatus('pipeline_running');
      useAgentStore.getState().setError(null);
      addMessage({
        id: uid('m'),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_bf94e887'),
      });
      const st = useProjectStore.getState();
      const res = await requirementsApi.proceed(
        sid,
        st.personaId ?? 'default',
        st.pluginId ?? 'knowledge_longform',
        {
          dry_run: st.dryRun,
          ...(st.cutOnBeat && st.beatBpm ? { cut_on_beat: true, bpm: st.beatBpm } : {}),
          // F-04：提示词直达管线（需求阶段已消费；这里再兜一次，保证 proceed 也带）
          ...(st.creativePrompt ? { creative_prompt: st.creativePrompt } : {}),
          ...(st.creativeAvoid.length > 0 ? { creative_avoid: st.creativeAvoid } : {}),
          // D23：镜头节奏策略。`default` = 不下发，跟随后端默认（merge + split
          // 都保总时长）；off/record/extend/loop 是显式覆盖，用于取证或救急。
          ...(st.shotFloorPolicy && st.shotFloorPolicy !== 'default'
            ? { shot_floor_policy: st.shotFloorPolicy }
            : {}),
          // 上界切分（V35）：只在显式选择时下发，默认交给后端 split
          ...(st.shotCapPolicy && st.shotCapPolicy !== 'default'
            ? { shot_cap_policy: st.shotCapPolicy }
            : {}),
          // B5：推理强度（空 = 不下发，跟随模型配置）
          ...(st.reasoningEffort ? { reasoning_effort: st.reasoningEffort } : {}),
        },
        st.projectId ?? undefined,
      ) as { pipeline_id?: string; task_id?: string; workspace_root?: string };
      const target = applyProceedResult(res);
      if (target?.mode === 'task') {
        setStatus('pipeline_running');
        updatePhase('structure', 5);
        void useTaskStore.getState().load(target.id);
      } else if (target) {
        setPipelineId(target.id);
        updatePhase('structure', 5);
      }
    } catch {
      setStatus('plan_ready');
      const planErr = i18nT('feat_agent.k_7203ae20');
      pushLocal(sid, 'error', planErr);
      addMessage({
        id: uid('m'),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: planErr,
      });
    } finally {
      useAgentStore.getState().setRequirementsBusy(false);
    }
  }, [setStatus, addMessage, updatePhase, setPipelineId]);

  const handleUploadFile = useCallback(async (file: File) => {
    const sid = useAgentStore.getState().requirementsSessionId;
    if (!sid) {
      addMessage({
        id: uid('m'),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_ebc3b7d9'),
      });
      return;
    }
    setBusy(true);
    try {
      const res = await requirementsApi.upload(sid, file);
      const upOk = i18nT('feat_agent.k_852ccc65', { v0: res?.file_name ?? file.name });
      pushLocal(sid, 'info', upOk);
      addMessage({
        id: uid('m'),
        role: 'system',
        timestamp: new Date().toISOString(),
        content: upOk,
      });
    } catch (e: unknown) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
        ?? (e instanceof Error ? e.message : i18nT('create.uploadFailed'));
      const upErr = i18nT('feat_agent.k_ae389a72', { v0: detail });
      pushLocal(sid, 'error', upErr);
      addMessage({
        id: uid('m'),
        role: 'assistant',
        timestamp: new Date().toISOString(),
        content: upErr,
      });
    } finally {
      setBusy(false);
    }
  }, [addMessage]);

  const answerRequirementQuestion = useCallback(async (
    ans: { questionId: string; optionId?: string | null; text?: string | null },
  ) => {
    const sid = useAgentStore.getState().requirementsSessionId;
    if (!sid) throw new Error(i18nT('feat_agent.k_02328822'));
    let res: { reply?: unknown; status?: unknown };
    try {
      res = await requirementsApi.answer(sid, {
        question_id: ans.questionId,
        option_id: ans.optionId ?? null,
        text: ans.text ?? null,
      }) as { reply?: unknown; status?: unknown };
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      const taskId = useTaskStore.getState().task?.id ?? '';
      if (status === 404 && taskId) {
        await taskApi.answer(taskId, {
          questionId: ans.questionId,
          optionId: ans.optionId ?? null,
          text: ans.text ?? null,
        });
        return;
      }
      throw err;
    }
    if (typeof res?.reply === 'string' && res.reply) {
      addMessage({
        id: uid('m'),
        role: 'assistant',
        content: res.reply,
        timestamp: new Date().toISOString(),
      });
    }
    if (typeof res?.status === 'string') setStatus(res.status as RequirementsStatus);
    await refreshQuestions(sid);
  }, [addMessage, setStatus, refreshQuestions]);

  return {
    manualBusy,
    stopping,
    refreshQuestions,
    cancelInFlight,
    stopRunningTask,
    startSession,
    sendChat,
    sendEdit,
    applyIntent,
    confirmBrief,
    confirmPlan,
    handleUploadFile,
    answerRequirementQuestion,
  };
}
