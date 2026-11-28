import { useState, useEffect, useRef, useCallback, useMemo, memo } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { applyProceedResult } from './proceedResult';
import { useAgentStore, loadRequirementsDraft, clearRequirementsDraft } from '@/stores/agentStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { Markdown } from '@/components/shared/Markdown';
import { TimelineDiffView } from './TimelineDiffView';
import { IntentCard, type IntentPreview } from './IntentCard';
import { resolveMessageAttachments } from './requirementsAttachments';
import { pipelineApi, requirementsApi, personaApi, taskApi } from '@/services/api';
import { fetchSseToken, withSseToken } from '@/services/api/sse';
import { loadPipelineId, clearPipelineId } from '@/services/storage/pipelineSession';
import { useBackendHealth } from '@/pages/useBackendHealth';
import { toast } from '@/stores/toastStore';
import { Button } from '@/components/ui';
import { TaskQuestionCard } from '@/features/task/TaskQuestionCard';
import { ThinkingDisclosure } from '@/features/copilot/ThinkingDisclosure';
import { SessionTimeline } from '@/features/sessionTimeline/SessionTimeline';
import { isSessionTimelineEnabled } from '@/features/sessionTimeline/flag';
import { useSessionTimelineStore } from '@/stores/sessionTimelineStore';
import {
  isBriefItem,
  itemRole,
  itemText,
  type SessionTimelineItem,
} from '@/features/sessionTimeline/types';
import { useTaskStore } from '@/stores/taskStore';
import { useTaskEvents } from '@/features/task/useTaskEvents';
import { uid } from '@/lib/utils';
// PRD W3.1：选区快照（发送时冻结，预览与确认执行共用同一份，避免确认前改选导致错配）
import { buildSelectionSnapshot, selectionHint, type SelectionSnapshot } from './selectionSnapshot';
import { asText, textList } from '@/lib/render';
// GenUI：创意简报 / 规划书的只读结构化视图（spec 由后端产出并清洗，前端再洗一遍）
import { GenUISpecRenderer } from '@/features/genui/GenUISpecRenderer';
import { DisplaySpecsBlock } from '@/features/genui/DisplaySpecsBlock';
import type { GenUIActionEvent } from '@/features/genui/types';
import type { PipelinePhase, LogEventType, LogEntry } from '@/types/pipeline';
import type { Timeline, Clip, ClipKind } from '@/types/timeline';
import type { RequirementsStatus, CreativeBrief, ProductionPlan, RequirementMessage } from '@/types/persona';
import type { TaskEvent, TaskQuestionItem } from '@/types/task';

/** R6/R7：`/intent` 响应里前端真正需要的字段（后端结构见 requirementsApi.intent） */
type IntentPreviewPayload = {
  intent: string;
  blocked: boolean;
  resolution: {
    preview: string[];
    affected_clip_ids: string[];
    questions: { code: string; text: string; options: { value: string; label: string }[] }[];
    problems: string[];
  };
  problems: { level: string; where: string; message: string }[];
  /** R7：后端已解析的意图原样回传，确认执行时按**这份**跑，不再重新解析 */
  intent_raw?: unknown;
};

const toIntentCardData = (payload: IntentPreviewPayload): IntentPreview => ({
  intent: payload.intent,
  preview: payload.resolution?.preview ?? [],
  affected_clip_ids: payload.resolution?.affected_clip_ids ?? [],
  questions: payload.resolution?.questions ?? [],
  problems: payload.resolution?.problems ?? [],
  blocked: payload.blocked,
  hardProblems: payload.problems ?? [],
});
import {
  Send, Sparkles, Check, FileText, ListChecks, Loader2, Zap,
  ChevronDown, ChevronRight, X, Paperclip, RefreshCw, Copy, Square,
} from 'lucide-react';

const PHASE_LABELS: Record<PipelinePhase, string> = {
  get idle() { return i18nT('feat_agent.k_1a0db8dc'); }, get structure() { return i18nT('feat_agent.k_953c96d7'); }, get material() { return i18nT('feat_workspace.k_75e00c77'); }, get edit() { return i18nT('feat_agent.k_801f1d23'); },
  get animation() { return i18nT('export.k_135f634f'); }, get audio() { return i18nT('feat_agent.k_505e64c2'); }, get quality() { return i18nT('feat_agent.k_ba360761'); },
  get self_heal() { return i18nT('feat_agent.k_1df800af'); }, get completed() { return i18nT('export.k_33246f6a'); }, get failed() { return i18nT('export.k_3e3c8068'); },
};

const PHASE_ORDER: PipelinePhase[] = ['structure', 'material', 'edit', 'animation', 'audio', 'quality'];

const LOG_ICONS: Record<LogEventType, string> = {
  agent_start: '▶', agent_end: '✓', llm: '🤖', tool: '🔧',
  skill: '🧠', plugin: '🔌', info: '○', warning: '⚠',
  error: '✗', timeline_snapshot: '📊', progress: '▸',
  mg_start: '🎬', mg_end: '✨',
};

const LOG_COLORS: Record<LogEventType, string> = {
  agent_start: 'text-primary', agent_end: 'text-track-audio',
  llm: 'text-track-caption', tool: 'text-on-surface-variant/70',
  skill: 'text-tertiary', plugin: 'text-track-image',
  info: 'text-on-surface-variant/50', warning: 'text-track-text',
  error: 'text-error', timeline_snapshot: 'text-track-video', progress: 'text-snap-guide',
  mg_start: 'text-track-text', mg_end: 'text-track-animation',
};


/** 会话时间线的兜底补拉：SSE 增量丢失时按 since_seq 拉一次并合并（规划书/简报）。 */
async function pullTimelineOnce(sessionId: string, sinceSeq?: number): Promise<void> {
  try {
    const store = useSessionTimelineStore.getState();
    const page = await requirementsApi.timeline(sessionId, {
      // 规划书/简报这类大条目，SSE 只发 begin/finish（不带 content），必须从
      // REST 重新取一次同 seq 的**已解析正文**；传 0 = 整页回填并合并。
      sinceSeq: sinceSeq ?? store.latestSeq[sessionId] ?? 0,
      limit: 500,
    });
    useSessionTimelineStore.getState().hydrate(sessionId, page.items ?? [], {
      latestSeq: page.latest_seq ?? 0,
      hasMore: page.has_more ?? false,
      archivedUntil: page.archived_until_seq ?? 0,
    });
  } catch {
    /* 后端忙/抖动：下次轮询再来，不影响状态机 */
  }
}

function errText(e: unknown): string {
  const anyE = e as {
    code?: string;
    response?: { status?: number; data?: { detail?: string } };
  };
  const detail = anyE?.response?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (anyE?.code === 'ERR_NETWORK' || anyE?.code === 'ECONNABORTED') {
    return i18nT('feat_agent.k_e32054d0');
  }
  return anyE?.response?.status
    ? i18nT('feat_agent.k_dd5c92ef', { v0: anyE.response.status })
    : i18nT('feat_agent.k_8fdc4112');
}

/** 轮70：消息时间戳格式化（非法/缺失 → 空串，调用方跳过渲染）。 */
function formatMsgTime(ts: string | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

/**
 * 时间线条目 → 气泡消息（session-timeline PRD §6.5）。
 *
 * 气泡组件（`RequirementsBubble`）只认 `RequirementMessage`，而新数据源是服务端条目。
 * 这一层适配的意义：**换数据源不换渲染**——Markdown、时间戳、打字光标、简报卡、
 * 规划书卡都还在，只是"位置"改由服务端 seq 决定。
 *
 * `id` 用 `seq`：它就是条目的稳定身份，不再靠"消息下标"这种会被压缩打乱的东西。
 */
function timelineItemAsMessage(item: SessionTimelineItem): RequirementMessage {
  return {
    id: `seq-${item.seq}`,
    role: itemRole(item),
    content: itemText(item),
    timestamp: item.time,
    streaming: item.state === 'streaming',
  };
}


/**
 * 需求对话宿主（无标题行、无内部标签）。
 *
 * 2026-10-28 PRD B1：全局只保留一排标签（CopilotTabBar）。原先 AgentPanel 自带的
 * 「Agent 副驾驶」标题行 + 内部「需求对话 / 执行日志」二选一标签已删除——它会与
 * 副驾驶标签栏叠成两层。现在这里只负责 requirements 标签需要的东西：离线横幅、
 * 需求视图、底部输入、时间轴差异浮层。
 */
/**
 * 需求消息气泡（旧视图与单流**共用**）。
 *
 * 为什么单独抽出来：单流视图一开始自己写了一套纯文本渲染，
 * 结果把 Markdown、创意简报卡、规划书卡、时间戳、打字光标全丢了。
 * 现在两个视图渲染同一个组件——功能只可能一起坏、一起好。
 */
function RequirementsBubble({
  m, busy, onConfirmBrief, onConfirmPlan, onReview, onGenUIAction,
}: {
  m: RequirementMessage;
  busy: boolean;
  onConfirmBrief: () => void;
  onConfirmPlan: () => void;
  onReview: (mode: 'brief' | 'plan') => void;
  /** GenUI 动作回调（目前只有 `ask` 有语义：把问题发回当前需求会话） */
  onGenUIAction?: (event: GenUIActionEvent) => void;
}) {
  useTranslation();
  const isUser = m.role === 'user';
  const isError = /^(会话创建失败|消息发送失败|时间线编辑失败|初始化失败|管线启动失败)/.test(m.content);
  return (
    // 用户消息：右侧气泡；模型/系统消息：居中平铺（无气泡框）——用户 2026-10-31 裁定
    <div className={isUser ? 'flex justify-end' : 'flex justify-center'}>
      <div className={isUser
        ? 'max-w-[85%] rounded-cw-md px-3 py-2 text-body-sm leading-relaxed bg-primary-container text-on-primary-container rounded-br-cw-xs whitespace-pre-wrap'
        : isError
          ? 'max-w-[92%] rounded-cw-md px-3 py-2 text-body-sm leading-relaxed bg-error/10 text-error border border-error/30 rounded-bl-cw-xs'
          : 'w-full px-1 py-1.5 text-body-sm leading-relaxed text-on-surface'}>
        {m.role === 'user'
          ? m.content
          // 正文**始终渲染**：带附件也照常显示（用户 2026-10-31：模型输出被创意简报顶掉）。
          // 重复感靠卡片自身折叠解决，不能靠"把正文丢掉"来解决。
          : <Markdown text={m.content} />}
        {m.streaming && (
          <span className="inline-block w-1.5 h-3.5 align-text-bottom ml-0.5 bg-primary animate-pulse" aria-label={i18nT('feat_agent.k_91796bb7')} />
        )}
        {m.creative_brief && (
          <div className="mt-2 pt-2 border-t border-outline-variant/20">
            <BriefCard brief={m.creative_brief}
              onGenUIAction={onGenUIAction}
              onConfirm={onConfirmBrief} busy={busy}
              onReview={() => onReview('brief')} />
          </div>
        )}
        {m.production_plan && (
          <div className="mt-2 pt-2 border-t border-outline-variant/20">
            <PlanCard markdown={m.production_plan.markdown_content || m.production_plan.markdown || ''}
              plan={m.production_plan}
              onGenUIAction={onGenUIAction}
              onConfirm={onConfirmPlan} busy={busy} onReview={() => onReview('plan')} />
          </div>
        )}
        {/* 轮70：消息时间戳（旧草稿可能无 timestamp → 空串不渲染） */}
        {formatMsgTime(m.timestamp) && (
          <span className={`block mt-1 text-caption text-on-surface-variant/50 tabular-nums ${m.role === 'user' ? 'text-right' : ''}`}>
            {formatMsgTime(m.timestamp)}
          </span>
        )}
      </div>
    </div>
  );
}

export function RequirementsPane() {
  useTranslation();
  const agentTimeline = useAgentStore((s) => s.agentTimeline);
  const setAgentTimeline = useAgentStore((s) => s.setAgentTimeline);
  // G5: 后端心跳——离线时显示横幅，区分"未连接"与"请求失败"
  const backend = useBackendHealth();

  return (
    <div className="flex flex-col h-full bg-surface-container-low" data-testid="requirements-pane">
      {backend === 'offline' && (
        <div className="px-3 py-1 text-caption font-medium text-warning bg-warning/10 border-b border-warning/30 shrink-0">
          {i18nT('feat_agent.k_53ddac06')} </div>
      )}

      <div className="flex-1 overflow-hidden min-h-0">
        <RequirementsView />
      </div>

      <BottomBar />

      {agentTimeline && (
        <div className="fixed inset-0 z-[60] bg-surface flex flex-col">
          <TimelineDiffView agentTimeline={agentTimeline} onDone={() => setAgentTimeline(null)} />
        </div>
      )}
    </div>
  );
}

/**
 * 兼容壳：外部（EditorPage / 测试 / 旧扩展）仍可 `<AgentPanel />`，
 * 但它不再有自己的标题行与标签——标签统一由 CopilotTabBar 提供。
 */
export function AgentPanel() {
  useTranslation();
  return <RequirementsPane />;
}

function RequirementsView() {
  useTranslation();
  const status = useAgentStore((s) => s.requirementsStatus);
  // B5：推理强度（存在 projectStore，切标签/刷新不丢）
  const reasoningEffort = useProjectStore((s) => s.reasoningEffort);
  const setReasoningEffort = useProjectStore((s) => s.setReasoningEffort);
  const messages = useAgentStore((s) => s.requirementsMessages);
  const addMessage = useAgentStore((s) => s.addRequirementsMessage);
  const prependMessages = useAgentStore((s) => s.prependRequirementsMessages);
  const setMessages = useAgentStore((s) => s.setRequirementsMessages);
  const setStatus = useAgentStore((s) => s.setRequirementsStatus);
  const setBrief = useAgentStore((s) => s.setCreativeBrief);
  const setPlan = useAgentStore((s) => s.setProductionPlan);
  const setSession = useAgentStore((s) => s.setRequirementsSession);
  const setPipelineId = useAgentStore((s) => s.setPipelineId);
  const updatePhase = useAgentStore((s) => s.updatePhase);
  const navigate = useNavigate();
  const setReviewMode = useAgentStore((s) => s.setReviewMode);
  const [topic, setTopic] = useState('');
  const [input, setInput] = useState('');
  // PRD §19.4 / unified-stream PRD §5.2：思考内容五态机——
  // idle 不显示；pending 只说"正在生成/正在思考"；available 才给可展开按钮；
  // unsupported 明说"该模型不提供"；fallback 明说"流式已回退"。不许假按钮。
  const [liveReasoning, setLiveReasoning] = useState('');
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [reasoningState, setReasoningState] = useState<
    'idle' | 'pending' | 'available' | 'unsupported' | 'fallback'>('idle');
  const [reasoningMeta, setReasoningMeta] = useState<{
    supported?: boolean; streaming?: boolean; reason?: string | null; detail?: string;
  }>({});
  // M5c（PRD §15.5）：需求会话的 ask_user 问答——问题与事件都走 /api/requirements
  const [questions, setQuestions] = useState<TaskQuestionItem[]>([]);
  const [questionEvents, setQuestionEvents] = useState<TaskEvent[]>([]);
  // M4：需求消息历史分页（向上翻不重复、刷新后从服务端重建）
  const [hasEarlierMessages, setHasEarlierMessages] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [manualBusy, setBusy] = useState(false);
  // 规划书生成阶段的一句话进展（stage 帧），只影响忙碌文案；位置由服务端条目决定
  const [stageHint, setStageHint] = useState('');
  // Auto-start (from HomePage launch) runs in EditorPage via useRequirementsAutoStart;
  // reflect its busy flag here so the UI shows progress even though it's store-driven.
  const autoBusy = useAgentStore((s) => s.requirementsBusy);
  const busy = manualBusy || autoBusy;
  // 会话时间线（session-timeline PRD §6）：默认读服务端唯一有序流；关掉后回到旧消息列表。
  const unified = isSessionTimelineEnabled();
  const taskId = useTaskStore((s) => s.task?.id ?? '');
  // 任务事件不再由面板订阅：服务端已经把它们投影进会话时间线（同一份 seq），
  // 「轨迹」面板自己订阅任务流。两条流同时挂会重复应用事件、成本翻倍。
  useTaskEvents(taskId || null, false);
  // 不同阶段的"忙"含义不同：需求澄清才谈得上思考，规划/管线阶段说清楚在干什么
  // E-06 线索 8（复核确认，PRD §5A）：busyLabel 属于 RequirementsView 本地 state
  // （stageHint 由 stage 帧写入），而终态事件由 BottomBar 的流处理——跨组件清
  // stageHint 会踩错作用域。改为：终态（pipeline_done / idle）时忙碌条整体不渲染，
  // stageHint 残留也不可见；下一次 stage 帧到来时自然覆盖。
  const terminal = status === 'pipeline_done' || status === 'idle';
  const busyLabel = terminal
    ? ''
    : (stageHint
      || (status === 'brief_ready' || status === 'brief_confirmed'
        ? i18nT('feat_agent.k_8fc6061d')
        : status === 'planning'
          ? i18nT('feat_agent.k_c93d461a')
          : status === 'plan_ready' || status === 'plan_confirmed'
            ? i18nT('feat_agent.k_7c03c38e')
            : i18nT('feat_agent.k_4cc57deb')));
  const [draftLoaded, setDraftLoaded] = useState(false);
  const requirementsSessionId = useAgentStore((s) => s.requirementsSessionId);

  // 思考条只认本轮 SSE 增量帧。**位置**不再由这里决定——思考已经作为时间线条目
  // 由服务端分配 seq（旧实现靠 projectedReasoning 猜位置，思考因此总沉到底部）。
  const reasoningText = liveReasoning;


  /** M5c：拉问题与事件（刷新/重连后重建问题卡，不依赖任务 API） */
  const refreshQuestions = useCallback(async (sid: string | null) => {
    if (!sid) { setQuestions([]); setQuestionEvents([]); return; }
    try {
      const [qs, evs] = await Promise.all([
        requirementsApi.questions(sid, 'all'),
        requirementsApi.sessionEvents(sid, 0, 200),
      ]);
      setQuestions(qs?.items ?? []);
      setQuestionEvents(evs?.items ?? []);
    } catch {
      // 后端不可用（离线/演示）时不挡对话：问题卡不出现，但也不假装有答案
    }
  }, []);

  useEffect(() => { void refreshQuestions(requirementsSessionId); }, [requirementsSessionId, refreshQuestions]);

  // 任务跑完/失败后**会话要放开**（用户 2026-10-31）：状态停在 pipeline_running / planning
  // 时后端已挂终态监听把会话拉回可对话状态，但前端不知道——输入区会一直隐藏。
  // 这里在这两个状态下降频轮询会话状态，变了就跟着变（用户就能继续跟主 agent 说话）。
  useEffect(() => {
    const sid = requirementsSessionId;
    if (!sid) return undefined;
    if (!['pipeline_running', 'planning'].includes(String(status))) return undefined;
    let alive = true;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const s = await requirementsApi.getSession(sid) as {
            status?: string; creative_brief?: CreativeBrief; production_plan?: ProductionPlan;
          };
          const next = String(s?.status || '');
          if (!alive || !next) return;
          const changed = next !== status;
          // 规划书可能已在后端回填，但 SSE 增量没到（断线/重连窗口）——会话里
          // 已经有产物就同步过来，并让时间线补拉一次，避免"必须刷新才显示"。
          if (!changed && !s?.production_plan) return;
          if (s?.creative_brief) setBrief(s.creative_brief);
          if (s?.production_plan) setPlan(s.production_plan);
          if (changed) {
            setStatus(next as Parameters<typeof setStatus>[0]);
            useAgentStore.getState().setRequirementsBusy(false);
          }
          void pullTimelineOnce(sid, 0);
          void refreshQuestions(sid);
        } catch {
          /* 后端忙/抖动：下一轮再来 */
        }
      })();
    }, 5000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [requirementsSessionId, status, refreshQuestions]);

  // 切换/新建会话时清掉上一个会话的前端条目（服务端仍在，不会丢数据）——
  // 否则长会话的桶会一直挂在内存里（T4）
  const prevSessionRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevSessionRef.current;
    if (prev && prev !== requirementsSessionId) {
      useSessionTimelineStore.getState().reset(prev);
    }
    prevSessionRef.current = requirementsSessionId;
  }, [requirementsSessionId]);

  // 任何路径结束后都补一次会话事件（包含 autoStart 的非 AgentPanel 发起）：
  // 否则首轮思考虽已落盘，界面上的「历史思考」块永远不出现。
  const prevBusyRef = useRef(false);
  useEffect(() => {
    if (prevBusyRef.current && !busy && requirementsSessionId) {
      // 本轮结束：刷新会话事件（思考条目由服务端在收尾时自己落定，前端不再改状态）
      void refreshQuestions(requirementsSessionId);
    }
    prevBusyRef.current = busy;
  }, [busy, requirementsSessionId, refreshQuestions]);

  // 刷新/首次进入：本地没有消息时从服务端取最新一页（id 稳定，翻页不会重复）
  useEffect(() => {
    const sid = requirementsSessionId;
    if (!sid) return;
    let alive = true;
    void (async () => {
      try {
        const local = useAgentStore.getState().requirementsMessages;
        if (local.length === 0) {
          const page = await requirementsApi.messages(sid, { limit: 50 });
          if (!alive || !page?.items?.length) return;
          setMessages(page.items.map((m) => ({
            id: m.id, role: m.role as 'user' | 'assistant' | 'system',
            content: m.content, timestamp: m.timestamp ?? '',
          })));
          setHasEarlierMessages(Boolean(page.has_more));
          return;
        }
        // 本地已有消息（草稿/实时）：只探测"服务端是否还有更早的"，不动已有消息
        const oldest = local[0]?.id;
        const probe = await requirementsApi.messages(sid, { beforeId: oldest || '', limit: 1 });
        if (!alive) return;
        setHasEarlierMessages(Boolean(probe?.has_more) || Boolean(probe?.items?.length));
      } catch {
        // 后端不可用：不显示"加载更早"，也不伪造历史
        setHasEarlierMessages(false);
      }
    })();
    return () => { alive = false; };
  }, [requirementsSessionId, setMessages]);

  const loadEarlierMessages = useCallback(async () => {
    const sid = useAgentStore.getState().requirementsSessionId;
    if (!sid || loadingEarlier) return;
    const oldest = useAgentStore.getState().requirementsMessages[0]?.id;
    if (!oldest) return;
    setLoadingEarlier(true);
    try {
      const page = await requirementsApi.messages(sid, { beforeId: oldest, limit: 50 });
      if (page?.items?.length) {
        prependMessages(page.items.map((m) => ({
          id: m.id, role: m.role as 'user' | 'assistant' | 'system',
          content: m.content, timestamp: m.timestamp ?? '',
        })));
      }
      setHasEarlierMessages(Boolean(page?.has_more));
    } catch {
      setHasEarlierMessages(false);
    } finally {
      setLoadingEarlier(false);
    }
  }, [loadingEarlier, prependMessages]);

  // 需求消息只用于**旧视图**（flag 关掉时）与问题卡；单流视图读服务端时间线，
  // 不再从前端消息数组投影出第二个数据源（旧实现正是这样把顺序搞乱的）。

  /** 回答需求会话问题 → 后端带答案继续 → 回显新回复并刷新问题状态 */
  const answerRequirementQuestion = useCallback(async (
    ans: { questionId: string; optionId?: string | null; text?: string | null },
  ) => {
    const sid = useAgentStore.getState().requirementsSessionId;
    if (!sid) throw new Error(i18nT('feat_agent.k_02328822'));
    // 问题可能属于「需求会话」也可能属于「任务」（阶段子代理提问，如质检
    // replan_closure）。需求侧 answer 只接受 requirements-owned 问题，任务问题
    // 会 404（question_not_found）——实测 E2E 点选项直接“提交失败 404”。
    // 先按需求会话答；404 且有活动任务时回退到任务作答接口。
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
        id: uid('m'), role: 'assistant', content: res.reply,
        timestamp: new Date().toISOString(),
      });
    }
    if (typeof res?.status === 'string') setStatus(res.status as Parameters<typeof setStatus>[0]);
    await refreshQuestions(sid);
  }, [addMessage, setStatus, refreshQuestions]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  // G7: 参考文件上传——无会话时提示先开始会话
  const handleUploadFile = async (file: File) => {
    const sid = useAgentStore.getState().requirementsSessionId;
    if (!sid) {
      addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_ebc3b7d9') });
      return;
    }
    setBusy(true);
    try {
      const res = await requirementsApi.upload(sid, file);
      addMessage({ id: uid('m'), role: 'system', timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_852ccc65', { v0: res?.file_name ?? file.name }) });
    } catch (e: unknown) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
        ?? (e instanceof Error ? e.message : i18nT('create.uploadFailed'));
      addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_ae389a72', { v0: detail }) });
    } finally { setBusy(false); }
  };

  // 选中素材标签（C6）：订阅时间轴选中片段与当前时间线
  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds);
  // R6：待确认的意图（有未答问题或解析失败时挂起，用户确认后再执行）
  const [intentPending, setIntentPending] = useState<
    {
      sid: string; message: string; preview: IntentPreviewPayload;
      /** PRD W3：确认卡上冻结的选区快照（执行时用它，不再重新读选区） */
      selection: SelectionSnapshot;
    } | null
  >(null);
  const timeline = useTimelineStore((s) => s.timeline);
  const selectedClips = selectedClipIds
    .map((id) => {
      for (const track of timeline.tracks) {
        const c = track.clips.find((clip) => clip.id === id);
        if (c) return { clip: c, kind: track.kind };
      }
      return null;
    })
    .filter((x): x is { clip: Clip; kind: ClipKind } => x !== null);

  useEffect(() => {
    if (draftLoaded) return;
    // Guard: if store already has messages (e.g. from auto-start or StrictMode re-mount),
    // skip draft loading to prevent duplication.
    if (useAgentStore.getState().requirementsMessages.length > 0) {
      setDraftLoaded(true);
      return;
    }
    const draft = loadRequirementsDraft();
    if (draft && draft.messages?.length > 0) {
      draft.messages.forEach((m) => addMessage(m));
      if (draft.brief) setBrief(draft.brief);
      if (draft.plan) setPlan(draft.plan);
      if (draft.status) setStatus(draft.status);
      if (draft.sessionId) setSession(draft.sessionId);
    }
    setDraftLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store actions are stable; draft loading must run once
  }, [draftLoaded]);

  // 轮69：流式追加时消息数不变、内容变长——依赖末条内容长度才能持续贴底
  const lastMsgLen = messages.length ? messages[messages.length - 1].content.length : 0;
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, busy, lastMsgLen]);

  const startSession = async () => {
    if (!topic.trim()) return;
    setBusy(true);
    setStatus('gathering');
    addMessage({ id: uid('m'), role: 'user', content: i18nT('feat_agent.k_860fe007', { v0: topic }), timestamp: new Date().toISOString() });
    try {
      // E2E 修复：init 传完整上下文（此前仅 topic，导致脚本/配音/素材源/Persona 丢失）
      const st = useProjectStore.getState();
      const res = await requirementsApi.init({
        topic,
        persona_id: st.personaId ?? undefined,
        category_plugin_id: st.pluginId ?? undefined,
        script_text: st.requirementsScript || st.scriptText || undefined,
        audio_duration_sec: st.requirementsAudioDuration || st.audioDurationSec || undefined,
        extra: {
          audio_path: st.audioPath || undefined,
          // 批B：键名统一 material_source_ids（旧 material_sources 后端不消费）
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
      // 批B：失败如实上屏（旧实现静默降级假简报 → 用户确认假方案后管线无法启动）
      addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_db432b18', { v0: errText(e) }) });
      setStatus('gathering');
    } finally { setBusy(false); }
  };

  // P1-35：长请求可取消——进行中的对话/编辑请求可被「停止」或组件卸载中断
  const chatAbortRef = useRef<AbortController | null>(null);
  const [stopping, setStopping] = useState(false);
  const cancelInFlight = () => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
  };
  useEffect(() => () => cancelInFlight(), []);

  /**
   * 任务运行期间点「停止」：中止任务 → 会话回可对话 → 输入区恢复。
   *
   * 为什么要调后端而不是只掐本地流：任务是在后端跑的，掐掉 SSE 只是"我这边不看了"，
   * 任务会继续烧钱；而且中止这件事必须在会话里留痕——续跑的主 agent 得知道
   * "是用户主动喊停"，而不是自己跑完/异常退出（后端会写一条 user_stopped 记录）。
   */
  const stopRunningTask = async (sessionId: string) => {
    if (stopping) return;
    setStopping(true);
    try {
      const res = await requirementsApi.stop(sessionId);
      setStatus('plan_ready');
      useAgentStore.getState().setRequirementsBusy(false);
      cancelInFlight();
      if (res?.note) {
        addMessage({
          id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: String(res.note),
        });
      }
      void refreshQuestions(sessionId);
    } catch (e) {
      toast(i18nT('feat_agent.k_43295a94', { v0: asText((e as Error)?.message || e) }), 'error');
    } finally {
      setStopping(false);
    }
  };

  const sendChat = async (sessionId: string, message: string) => {
    addMessage({ id: uid('m'), role: 'user', content: message, timestamp: new Date().toISOString() });
    setBusy(true);
    // 每轮提问重新累积思考（上一轮的 reasoning 不能挂到这一轮下面）
    setLiveReasoning('');
    setReasoningState('pending');
    setReasoningMeta({});
    cancelInFlight();
    chatAbortRef.current = new AbortController();
    const signal = chatAbortRef.current.signal;
    // 轮69：真流式——首个 delta 创建打字气泡，后续增量追加；result 到达后收尾替换
    let streamId: string | null = null;
    const pushDelta = (text: string) => {
      if (!text) return;
      const ag = useAgentStore.getState();
      if (!streamId) {
        streamId = uid('m');
        ag.addRequirementsMessage({
          id: streamId, role: 'assistant', content: text,
          timestamp: new Date().toISOString(), streaming: true,
        });
      } else {
        ag.appendRequirementsDelta(streamId, text);
      }
    };
    try {
      // W1: 优先流式消费（实时「思考中」状态 + 无长轮询超时）；失败回退一次性 chat
      let res: {
        reply?: unknown; message?: unknown; creative_brief?: unknown;
        production_plan?: unknown; status?: unknown;
      } = {};
      // 批B：流式失败不再自动整跑一次性 chat（会重复消耗一次完整 LLM 生成），
      // 如实上屏错误；仅在流正常返回但无内容时回退
      const _pid = useProjectStore.getState().projectId || '';
      res = await requirementsApi.streamChat(sessionId, message, (chunk) => {
        // P2-33: 按后端权威状态映射——只接受已知状态；`typing` 与未知值保持当前状态。
        // 旧实现把白名单外的值一律打回 gathering，后端每轮发的 "typing" 会让
        // planning 阶段在流式过程中闪回 gathering（输入框在错误时机出现）。
        if (chunk.type === 'status' && typeof chunk.data === 'string') {
          const st = chunk.data;
          const KNOWN = ['gathering', 'brief_ready', 'brief_confirmed', 'planning',
            'plan_ready', 'plan_confirmed', 'pipeline_running', 'pipeline_done'];
          if (KNOWN.includes(st)) setStatus(st as Parameters<typeof setStatus>[0]);
        }
        else if (chunk.type === 'delta' && typeof chunk.data === 'string') pushDelta(chunk.data);
        // PRD §19.4：provider 给了 reasoning 就逐块上屏（旧实现声明了 liveReasoning
        // 却从不赋值，折叠条永远是空——"思考过程可见"实际没兑现）。
        // 后端不发 reasoning 时这里一帧都收不到，折叠条不出现，不假装思考。
        else if (chunk.type === 'reasoning' && typeof chunk.data === 'string' && chunk.data) {
          setLiveReasoning((prev) => (prev + chunk.data).slice(0, 200_000));
          setReasoningState('available');
          // 不再在这里往时间线写思考：服务端已经按 seq 落了条目（位置=发生时刻），
          // 前端再写一份就是"两份数据、两种顺序"——顺序错乱的根源。
        }
        // 规划书生成过程帧（stage）：时间线条目由服务端写（stage 类型），
        // 这里只负责让旧视图的忙碌文案有进展（stage 帧本身仍会到达，只是不再落前端流）。
        else if (chunk.type === 'stage' && chunk.data && typeof chunk.data === 'object') {
          const d = chunk.data as { stage?: string; status?: string; action?: string; summary?: string };
          setStageHint(d.action || d.stage || '');
        }
        // 后端自报思考能力/可用性（PRD §5.1）：不再靠"有没有收到帧"反推
        else if (chunk.type === 'reasoning_status' && chunk.data && typeof chunk.data === 'object') {
          const meta = chunk.data as {
            supported?: boolean; streaming?: boolean; available?: boolean | null;
            reason?: string | null; detail?: string;
          };
          setReasoningMeta(meta);
          if (meta.supported === false) setReasoningState('unsupported');
          else if (meta.reason === 'stream_fallback') setReasoningState('fallback');
          else if (meta.available === false) setReasoningState('unsupported');
          else setReasoningState((prev) => (prev === 'available' ? prev : 'pending'));
        }
        // M5c：agent 提问 → 立刻出问题卡（等用户回答才继续）
        else if (chunk.type === 'question' && chunk.data && typeof chunk.data === 'object') {
          const q = chunk.data as TaskQuestionItem;
          if (q.question_id) {
            setQuestions((prev) => (prev.some((x) => x.question_id === q.question_id)
              ? prev.map((x) => (x.question_id === q.question_id ? { ...x, ...q } : x))
              : [...prev, q]));
          }
        }
      }, signal, _pid);
      if (Object.keys(res).length === 0) {
        res = await requirementsApi.chat({ session_id: sessionId, message, project_id: _pid }, signal);
      }
      const brief = res.creative_brief ? (res.creative_brief as CreativeBrief) : null;
      const plan = res.production_plan ? (res.production_plan as ProductionPlan) : null;
      const st = res.status as string | undefined;
      // 有简报/规划书就刷新（不再仅限特定状态，避免修订版被丢弃）
      if (brief) setBrief(brief);
      if (plan) setPlan(plan);
      // 以后端权威状态同步前端状态机（映射到合法的 RequirementsStatus）
      const VALID: string[] = ['gathering', 'brief_ready', 'brief_confirmed', 'planning', 'plan_ready', 'plan_confirmed', 'pipeline_running', 'pipeline_done', 'completed'];
      if (st && VALID.includes(st)) setStatus(st as RequirementsStatus);
      else if (plan) setStatus('plan_ready');
      else if (brief) setStatus('brief_ready');
      const att = resolveMessageAttachments(st, brief, plan);
      // 续跑（中止后再发指令）：后端重新拉起主 agent 并返回新 task_id，
      // 这里把 task 装进 store，「轨迹」标签就会立刻跟到新任务上（否则还停在旧任务）。
      const contTaskId = typeof (res as { task_id?: unknown }).task_id === 'string'
        ? String((res as { task_id?: string }).task_id)
        : '';
      if (contTaskId) {
        void useTaskStore.getState().load(contTaskId).catch(() => { /* 拿不到就让轨迹自己轮询 */ });
      }
      // 确认「确认」后后端改走**任务派发**：返回 `plan_dispatch.task_id` 而不是顶层 task_id。
      // 这里同样把 task 装进 store——否则用户点「轨迹」看到的还是上一个任务（旧缺陷）。
      const dispatch = (res as { plan_dispatch?: { task_id?: unknown } }).plan_dispatch;
      const dispatchTaskId = typeof dispatch?.task_id === 'string' ? dispatch.task_id : '';
      if (dispatchTaskId && dispatchTaskId !== contTaskId) {
        void useTaskStore.getState().load(dispatchTaskId).catch(() => { /* 轮询兜底 */ });
      }
      const finalContent = (res.reply ?? res.message ?? i18nT('feat_agent.k_ba519aac')) as string;
      if (streamId) {
        // 流式气泡已存在 → 用权威回复替换（delta 与最终 reply 内容一致，此处兜底差异）
        useAgentStore.getState().updateRequirementsMessage(streamId, {
          content: finalContent, streaming: false,
          creative_brief: att.creative_brief, production_plan: att.production_plan,
        });
      } else {
        addMessage({ id: uid('m'), role: 'assistant', content: finalContent,
          timestamp: new Date().toISOString(),
          creative_brief: att.creative_brief,
          production_plan: att.production_plan });
      }
    } catch (e) {
      // P1-35：主动取消不是错误——中性提示
      const aborted = signal.aborted || (e instanceof DOMException && e.name === 'AbortError');
      const text = aborted ? i18nT('feat_agent.k_653c4820') : i18nT('feat_agent.k_e4fde4be', { v0: errText(e) });
      if (streamId) {
        useAgentStore.getState().updateRequirementsMessage(streamId, {
          content: text, streaming: false,
        });
      } else {
        addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: text });
      }
    } finally { setBusy(false); chatAbortRef.current = null; }
  };

  /**
   * GenUI 动作回落：三种动作各有**一条固定通道**，spec 只带参数、不带路由。
   *
   * - `ask` → `sendChat(当前需求会话, payload.prompt)`；
   * - `select` → `sendChat(当前需求会话, "选择：" + payload.value)`：**文案由宿主模板拼**，
   *   模型只能决定"有哪些选项"，不能决定"点下去会说什么"（C3 的延伸）；
   * - `confirm` → 调当前卡片的确认回调（`confirmBrief` / `confirmPlan`，靠 `scope` 区分），
   *   **必须过二次确认**：这是"模型写的按钮推进状态机"，不确认就单击直达等于把确认流程交给模型（C10）。
   *
   * 为什么不让 spec 自带 endpoint/URL：那等于把"往哪发请求"交给模型（PRD §4.5 明令禁止）。
   */
  const onGenUIAction = (event: GenUIActionEvent) => {
    const sid = useAgentStore.getState().requirementsSessionId;
    const payload = (event.action.payload || {}) as Record<string, unknown>;
    const text = (...keys: string[]) => {
      for (const key of keys) {
        const value = asText(payload[key]).trim();
        if (value) return value;
      }
      return '';
    };

    if (event.action.type === 'ask') {
      const prompt = text('prompt', 'message', 'question');
      if (sid && prompt) void sendChat(sid, prompt);
      return;
    }

    if (event.action.type === 'select') {
      const value = text('value');
      if (sid && value) void sendChat(sid, i18nT('feat_agent.k_f6a0e553', { v0: value }));
      return;
    }

    if (event.action.type === 'confirm') {
      // 正在跑（生成规划书 / 启动管线）时不允许再点：与卡片上的确认按钮同一道闸
      if (busy) return;
      const isPlan = event.scope === 'plan';
      if (!isPlan && event.scope !== 'brief') return; // 来源不明不猜
      const what = isPlan ? i18nT('feat_agent.k_ccf4bfa9') : i18nT('feat_agent.k_64d2e094');
      const next = isPlan ? i18nT('feat_agent.k_b7553072') : i18nT('feat_agent.k_584d7e12');
      const ok = typeof window === 'undefined'
        ? false
        : window.confirm(i18nT('feat_agent.k_43f02351', { v0: what, v1: next }));
      if (!ok) return;
      if (isPlan) void confirmPlan();
      else void confirmBrief();
    }
  };

  // R7：用户在确认卡上点了"确认执行"——走 `/intent/apply` 执行**用户刚看到的那份补丁**。
  //
  // 为什么不用 `/edit` 兜一圈：`/edit` 会让模型重新理解一遍原话，用户确认的
  // "将改动什么"和模型实际做出来的东西可能不是一回事。既然卡上已经把补丁摊开了，
  // 执行的就该是那份补丁（`intent_raw` 原样回传，后端不再重新解析）。
  // 执行成功后仍然走既有 diff 审阅覆盖层（`setAgentTimeline`），保持"改完先看再落"的习惯。
  const applyIntent = async (
    sid: string,
    message: string,
    preview: IntentPreviewPayload,
    answers: Record<string, string>,
    /** PRD W3.3：确认卡上冻结的选区快照；执行时用它，不重新读选区 */
    frozen?: SelectionSnapshot,
  ) => {
    setBusy(true);
    cancelInFlight();
    chatAbortRef.current = new AbortController();
    const signal = chatAbortRef.current.signal;
    try {
      const sel = useSelectionStore.getState();
      const region = (sel.rangeStart != null && sel.rangeEnd != null)
        ? { region_start_sec: sel.rangeStart, region_end_sec: sel.rangeEnd }
        : {};
      // 执行用的是**冻结快照**：如果用户在确认卡停留期间改了选区，这里不会跟着变，
      // 否则就会"按旧意图去改新选中的片段"。发现变化时明确告知（不静默）。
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
          id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_b9423fb1', { v0: selection.ids.length })
            + i18nT('feat_agent.k_25c31784'),
        });
      }
      if (res.applied && res.timeline) {
        // 走既有 diff 审阅：接受/合并时才注册真实媒体并写入 store
        useAgentStore.getState().setAgentTimeline(res.timeline as never);
        const lines = res.report?.preview ?? [];
        addMessage({
          id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: [i18nT('feat_agent.k_cbb4699a'), ...lines.map((l) => `· ${l}`)].join('\n'),
        });
      } else {
        // 没执行成功：把"为什么"如实说清楚，并把问题挂回卡上让用户改口径
        const errs = (res.report?.problems ?? []).filter((p) => p.level === 'error');
        const why = (errs.length ? errs : (res.problems ?? [])).map((p) => p.message).slice(0, 3);
        addMessage({
          id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: `这次没有改动时间线：${why.join('；') || i18nT('feat_agent.k_f44adda4')}`,
        });
        setIntentPending({
          sid, message,
          // 把"为什么没执行"挂回卡上（hardProblems 是卡上唯一会拦住确认的字段），
          // 用户改口径或换选项后可以再来一次；**选区快照沿用本次这份**（不乱换目标）
          selection,
          preview: { ...preview, problems: [...(preview.problems ?? []), ...(res.report?.problems ?? [])] },
        });
      }
    } catch {
      addMessage({
        id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_656397a0'),
      });
    } finally {
      setBusy(false);
      chatAbortRef.current = null;
    }
  };

  // 选中素材 + 自然语言指令 → 时间线编辑（C6）：走 /edit 端点，返回 proposed_timeline 触发 diff 审阅
  // R6：先走意图落位（/intent）拿"将改动什么 + 需要拍板的问题"；有未答问题或解析失败时
  // **不进入执行**，改为在输入框上方弹"意图确认卡"（用户确认后才继续）。
  const sendEdit = async (sessionId: string, message: string) => {
    const labels = selectedClips.map(({ clip, kind }) => {
      const label = clipText(clip, kind);
      return `${label}(${kind})`;
    });
    const content = i18nT('feat_agent.k_8e68309c', { v0: labels.join('、'), v1: message });
    addMessage({ id: uid('m'), role: 'user', content, timestamp: new Date().toISOString() });
    setBusy(true);
    cancelInFlight();
    chatAbortRef.current = new AbortController();
    const editSignal = chatAbortRef.current.signal;
    try {
      // W12: 区域级返工 — 附带当前范围选择（M14 range 工具），后端限定编辑窗口
      const sel = useSelectionStore.getState();
      const region = (sel.rangeStart != null && sel.rangeEnd != null)
        ? { region_start_sec: sel.rangeStart, region_end_sec: sel.rangeEnd }
        : {};
      // PRD W3.1：**发送那一刻**冻结选区快照。后续预览/确认/执行都用这一份，
      // 不再各自去读 useSelectionStore（那就是"确认时改选导致改错片段"的根因）。
      const selection = buildSelectionSnapshot(
        selectedClipIds, useTimelineStore.getState().timeline,
      );
      const selectionPayload = {
        selected_clip_ids: selection.ids,
        selection_summary: selection.summary,
        selection_truncated: selection.truncated,
      };
      // R6：任何一次自然语言改动**都先落位一遍**（不再有"跳过检查"的旁路——
      // 确认卡是唯一的执行入口，两个入口对同一句话给出不同理解是最难查的那类 bug）。
      try {
        const preview = await requirementsApi.intent(sessionId, {
          message,
          timeline: useTimelineStore.getState().timeline,
          ...selectionPayload,
          ...region,
        }, editSignal);
        const needsConfirm = Boolean(preview?.blocked)
          || (preview?.resolution?.questions?.length ?? 0) > 0
          || (preview?.problems ?? []).some((p) => p.level === 'error');
        if (needsConfirm) {
          // 停在确认卡：把原始指令、意图**和那份选区快照**一起存下来，确认后按它们执行
          setIntentPending({ sid: sessionId, message, preview, selection });
          setBusy(false);
          chatAbortRef.current = null;
          return;
        }
      } catch (e) {
        // 意图预览失败不该挡住编辑能力：降级为原来的直接编辑
        if (!(e instanceof DOMException && e.name === 'AbortError')) {
          // 静默降级（后端未升级/网络抖动都以旧路径为准）
        }
      }
      const res = await requirementsApi.edit({
        session_id: sessionId,
        message,
        timeline: useTimelineStore.getState().timeline,
        ...selectionPayload,
        ...region,
      }, editSignal);
      if (res.proposed_timeline) {
        // 触发既有 TimelineDiffView 审阅覆盖层；接受/合并时 TimelineDiffView 会注册真实媒体
        useAgentStore.getState().setAgentTimeline(res.proposed_timeline);
      }
      const att = resolveMessageAttachments(res.status, null, null);
      addMessage({ id: uid('m'), role: 'assistant', content: res.reply ?? i18nT('feat_agent.k_5027ba33'),
        timestamp: new Date().toISOString(),
        creative_brief: att.creative_brief, production_plan: att.production_plan });
    } catch (e) {
      const aborted = editSignal.aborted || (e instanceof DOMException && e.name === 'AbortError');
      if (!aborted) {
        addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_70ce1014', { v0: errText(e) }) });
      }
    } finally { setBusy(false); chatAbortRef.current = null; }
  };

  const confirmBrief = async () => {
    // 防双击并发：store busy 同步置位，二次进入直接返回，杜绝双消息
    const ag = useAgentStore.getState();
    if (ag.requirementsBusy) return;
    ag.setRequirementsBusy(true);
    setStatus('planning');
    // 立刻在流里留一条可见回执：规划书生成通常 30–90s，没有回执时用户会以为
    // "点了没后续"（用户 2026-10-31 实测反馈）。
    addMessage({
      id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
      content: i18nT('feat_agent.k_bf46138e'),
    });
    try {
      const sid = ag.requirementsSessionId;
      if (sid) {
        // D3（plan-dispatch PRD §5）：改走**主 agent 派发**——
        // 建一个 plan_only 任务，由 kernel 派 structure、产物落 reports/plan.json，
        // 需求侧读产物回填 production_plan。不再让需求服务内联跑（那条路看不见）。
        // 事件由服务端投影进同一份时间线（C3：前端**不**再订阅任务流）。
        const res = await requirementsApi.dispatchPlan(sid, false) as {
          task_id?: string; status?: string; reused?: boolean;
        };
        if (res?.task_id) {
          // 拉完整 task 对象（taskApi.get）。**不要**只塞一个 {id} 的假对象：
          // 「轨迹」会读 task.usage/limits，假对象直接把它打崩（2026-10-31 实测）。
          void useTaskStore.getState().load(String(res.task_id));
        }
        setStatus('planning');
        // 终态由后端驱动（C4）：轮询会话状态，等它离开 planning 再放开 busy。
        // 不做"本地推断 plan_ready"——两套真相必然互相覆盖。
        void (async () => {
          const stillCurrent = () => useAgentStore.getState().requirementsSessionId === sid;
          for (let i = 0; i < 900; i += 1) {
            await new Promise((r) => { setTimeout(r, 2000); });
            // 用户已切到别的会话：这个轮询不得再改全局状态，也不得替新会话清 busy。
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
            } catch { /* 后端暂时不可用：继续等，不谎报状态 */ }
            if (!stillCurrent()) return;
            if (st && st !== 'planning') {
              useAgentStore.getState().setRequirementsStatus(
                st as Parameters<typeof setStatus>[0],
              );
              // plan 条目由后端写进会话时间线；若 SSE 增量丢失，这里按
              // since_seq 直接补拉，规划书无需刷新即可出现。
              void pullTimelineOnce(sid, 0);
              void refreshQuestions(sid);
              break;
            }
          }
          if (stillCurrent()) useAgentStore.getState().setRequirementsBusy(false);
        })();
        return;
      }
      // 批B：无会话 = 后端未连接/初始化失败——如实提示（旧实现伪造假规划书）
      addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_fa57bf2d') });
      setStatus('gathering');
    } catch (e) {
      // 失败要说原因并给可重试的路（PRD §3.2 的 brief_ready 回退）
      const detail = (e as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
      const reason = typeof detail === 'object' && detail
        ? String((detail as { reason?: string }).reason || '')
        : '';
      addMessage({
        id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
        content: reason === 'no_brief'
          ? i18nT('feat_agent.k_db691183')
          : `派发规划书失败：${(e as Error)?.message || i18nT('export.k_5f76edc5')}。可再点一次「确认简报」重试。`,
      });
      setStatus('brief_ready');
      useAgentStore.getState().setRequirementsBusy(false);
    }
  };

  const confirmPlan = async () => {
    // 防双击并发：store busy 同步置位
    const ag = useAgentStore.getState();
    if (ag.requirementsBusy) return;
    ag.setRequirementsBusy(true);
    const sid = ag.requirementsSessionId;
    try {
      // 批B：已在运行则拒绝（旧实现刷新后草稿状态回 plan_ready → 重复启动双倍开销）
      if (ag.requirementsStatus === 'pipeline_running') {
        addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_619e7e60') });
        return;
      }
      if (!sid) {
        addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_34e0ea7c') });
        return;
      }
      setStatus('pipeline_running');
      // 轮70：新一轮启动即清除上一轮失败残留的错误横幅
      useAgentStore.getState().setError(null);
      addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_bf94e887') });
      const st = useProjectStore.getState();
      const res = await requirementsApi.proceed(
        sid,
        st.personaId ?? 'default',
        st.pluginId ?? 'knowledge_longform',
        // P8: dry-run 预览模式 — 只生成粗剪时间线，跳过动画/音频/质检
        // P2-04: 踩点剪辑透传（用户显式开关 + BPM；后端 extra_params 用户优先）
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
        // 批B：携带当前项目——成品时间线自动保存回项目（否则 60s 后丢失）
        st.projectId ?? undefined,
      ) as { pipeline_id?: string; task_id?: string; workspace_root?: string };
      // 双轨（PRD workspace-prd §6.2）：task_id 存在即主 Agent 任务，跳详情页走 Task 事件流
      const target = applyProceedResult(res);
      if (target?.mode === 'task') {
        setStatus('pipeline_running');
        updatePhase('structure', 5);
        // 生产任务是**新** task：必须把 taskStore 从上一轮 plan_only 任务切过去。
        // 只开标签不换数据源，轨迹/暂停/子 Agent 列表会继续指向规划任务。
        void useTaskStore.getState().load(target.id);
        // PRD §19.3：不跳页——任务在编辑器右侧的「任务运行」标签里就地跑（applyProceedResult 已开标签）
      } else if (target) {
        // 设置 pipelineId + 运行相位，BottomBar 的 effect 会自动挂接 SSE 追踪
        setPipelineId(target.id);
        updatePhase('structure', 5);
      }
    } catch {
      setStatus('plan_ready');
      addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_7203ae20') });
    } finally {
      useAgentStore.getState().setRequirementsBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div
        ref={scrollRef}
        className={`flex-1 p-3 space-y-3 min-h-0 ${unified ? 'flex flex-col overflow-hidden' : 'overflow-y-auto'}`}
        data-testid="requirements-scroll"
        data-scroll-mode={unified ? 'inner' : 'outer'}
      >
        {/* 只有"还没有会话"时才出这张开场卡：单流视图的开场白是时间线上的一个条目，
            两块一起出就是同一句话出现两次（T3.5） */}
        {!requirementsSessionId && messages.length === 0 && (
          <div className="bg-agent-bubble/40 border border-primary-container/40 rounded-cw-md p-3">
            <div className="flex items-center gap-2 mb-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <span className="text-body-sm font-medium text-on-surface">{i18nT('feat_agent.k_50523df2')}</span>
            </div>
            <p className="text-label-sm text-on-surface-variant leading-relaxed">
              {i18nT('feat_agent.k_7b704d92')}<b className="text-on-surface">{i18nT('feat_agent.k_64d2e094')}</b>{i18nT('feat_agent.k_070b525e')}<b className="text-on-surface">{i18nT('feat_agent.k_ccf4bfa9')}</b>{i18nT('feat_agent.k_73a47a57')} </p>
            <div className="mt-3">
              <input value={topic} onChange={(e) => setTopic(e.target.value)}
                onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) startSession();
              }}
                placeholder={i18nT('feat_agent.k_cd2f72b5')} className="w-full bg-surface-container rounded-cw-xs px-3 py-2 text-body-sm text-on-surface
                  outline-none border border-outline-variant/30 focus:border-primary placeholder:text-on-surface-variant/50" />
              <Button size="sm" onClick={startSession} disabled={!topic.trim() || busy} className="mt-2 w-full">
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {i18nT('feat_agent.k_20548dad')} </Button>
              {loadRequirementsDraft() && (
                <button onClick={() => clearRequirementsDraft()} className="text-caption text-on-surface-variant/50 hover:text-error cursor-pointer mt-1.5 block w-full text-center">
                  {i18nT('feat_agent.k_6bd6c9c0')} </button>
              )}
            </div>
          </div>
        )}

        {!unified && hasEarlierMessages && messages.length > 0 && (
          <button
            type="button"
            data-testid="requirements-load-earlier"
            disabled={loadingEarlier}
            className="mb-2 w-full text-caption text-primary hover:underline disabled:opacity-50"
            onClick={() => void loadEarlierMessages()}
          >
            {loadingEarlier ? i18nT('common.loading') : i18nT('feat_agent.k_4bf919ed')}
          </button>
        )}

        {unified && requirementsSessionId && (
          <div data-testid="requirements-unified-stream" className="min-h-0 flex-1">
            <SessionTimeline
              sessionId={requirementsSessionId}
              busy={busy}
              busyLabel={busyLabel}
              reasoningNote={reasoningState === 'unsupported'
                ? (reasoningMeta.reason === 'phase_not_streaming'
                  ? i18nT('feat_agent.k_084e22a8')
                  : i18nT('feat_agent.k_146244be'))
                : reasoningState === 'fallback'
                  ? i18nT('feat_agent.k_343cb1da')
                  : ''}
              onAnswerQuestion={async (a) => { await answerRequirementQuestion(a); }}
              renderContent={(it) => {
                // 气泡渲染仍走同一个 RequirementsBubble：Markdown / 时间戳 / 打字光标
                // 不会因为换了数据源而丢失。id 用 seq——它就是条目的稳定身份。
                const m = timelineItemAsMessage(it);
                return (
                  <div data-testid="unified-item-message" data-role={m.role} data-seq={it.seq}>
                    <RequirementsBubble
                      m={m}
                      busy={busy}
                      onConfirmBrief={confirmBrief}
                      onConfirmPlan={confirmPlan}
                      onReview={setReviewMode} onGenUIAction={onGenUIAction}
                    />
                  </div>
                );
              }}
              renderReport={(it) => {
                // 只有**创意简报**才用 BriefCard 模板。内核每轮也会 emit `report`
                // （headline + bullets），它被投影成 report 条目后曾在这里被当成简报渲染，
                // 于是界面上出现「创意简报 / 标题：undefined」（用户 2026-10-31 实测）。
                // 认不出来就返回 null，让时间线走默认渲染（主 agent 汇报 = bullets 列表）。
                if (!isBriefItem(it)) return null;
                return (
                  <div data-testid="timeline-item-report" data-seq={it.seq}>
                    <RequirementsBubble
                      m={{ ...timelineItemAsMessage(it), content: '', creative_brief: it.content as RequirementMessage['creative_brief'] }}
                      busy={busy}
                      onConfirmBrief={confirmBrief}
                      onConfirmPlan={confirmPlan}
                      onReview={setReviewMode} onGenUIAction={onGenUIAction}
                    />
                  </div>
                );
              }}
              renderPlan={(it) => (
                <div data-testid="timeline-item-plan" data-seq={it.seq}>
                  <RequirementsBubble
                    m={{ ...timelineItemAsMessage(it), content: '', production_plan: it.content as RequirementMessage['production_plan'] }}
                    busy={busy}
                    onConfirmBrief={confirmBrief}
                    onConfirmPlan={confirmPlan}
                    onReview={setReviewMode} onGenUIAction={onGenUIAction}
                  />
                </div>
              )}
            />
          </div>
        )}

        {!unified && messages.map((m) => (
          <RequirementsBubble
            key={m.id}
            m={m}
            busy={busy}
            onConfirmBrief={confirmBrief}
            onConfirmPlan={confirmPlan}
            onReview={setReviewMode} onGenUIAction={onGenUIAction}
          />
        ))}

        {/* 思考条（unified-stream PRD §5.2 五态机）：可展开只在真有内容时出现 */}
        {/* 旧视图才需要这条独立思考条；单流视图里思考是时间线的一个条目（只此一处，
            用户 2026-10-31：不要再出现三处重复展示思考） */}
        {!unified && (busy || !!reasoningText) && (!messages.some((m) => m.streaming) || !!reasoningText || reasoningState !== 'pending') && (
          <div className="px-3 text-label-sm text-on-surface-variant" data-testid="live-thinking-strip">
            <div className="flex items-center gap-2">
              <Loader2 className="w-3 h-3 animate-spin text-primary" />
              {reasoningText ? (
                <button
                  type="button"
                  data-testid="live-thinking-toggle"
                  className="hover:text-on-surface"
                  onClick={() => setReasoningOpen((v) => !v)}
                  aria-expanded={reasoningOpen}
                >
                  {i18nT('feat_agent.k_58572ec4')}{reasoningText.length.toLocaleString()} {i18nT('persona.k_83442815')} {reasoningOpen ? ' ▴' : ' ▾'}
                </button>
              ) : reasoningState === 'unsupported' ? (
                // 模型不回吐思考：明说，且不给可点控件
                <span data-testid="live-thinking-unsupported">
                  {reasoningMeta.reason === 'phase_not_streaming'
                    ? i18nT('feat_agent.k_084e22a8')
                    : i18nT('feat_agent.k_146244be')}
                </span>
              ) : reasoningState === 'fallback' ? (
                <span data-testid="live-thinking-fallback" title={reasoningMeta.detail || ''}>
                  {i18nT('feat_agent.k_343cb1da')} </span>
              ) : (
                // 请求在路上、还没收到能力声明或第一块思考：按阶段说人话
                <span data-testid="live-thinking-pending">{busyLabel}</span>
              )}
            </div>
            {reasoningOpen && reasoningText && (
              <pre
                data-testid="live-reasoning"
                className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-cw-sm bg-surface-container p-2 text-caption"
              >
                {reasoningText}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* 历史思考（unified-stream PRD §5.1.4）：本轮结束后从会话事件流回放，
          刷新/重连不丢；正在生成时由上面的实时思考条负责，不重复渲染 */}
      {!unified && (questionEvents.some((e) => e.type === 'thinking'))
        && !(busy && liveReasoning) && (
        <div className="shrink-0 border-t border-outline-variant/20" data-testid="requirements-thinking-history">
          <ThinkingDisclosure events={questionEvents} />
        </div>
      )}

      {/* M5c：agent 主动提问 → 问题卡（回答后 agent 继续；刷新后从会话事件重建） */}
      {/* 单流视图里问题是时间线的一个条目（条目上就能作答），不再重复出问题卡（T3.3） */}
      {!unified && questions.length > 0 && (
        <div className="shrink-0 border-t border-outline-variant/20 px-3 py-2" data-testid="requirements-question-host">
          <TaskQuestionCard
            events={questionEvents}
            questions={questions.filter((q) => (q.status ?? 'pending') === 'pending')}
            askerLabel={i18nT('feat_agent.k_1ae0536c')}
            onSubmit={answerRequirementQuestion}
          />
        </div>
      )}

      {/* B17: 管线运行/规划生成期间隐藏输入；完成/失败后恢复 */}
      {/* 输入框门控看'有没有会话'，不看 messages：单流视图的 messages 只是旧视图遗留数据，
          用它做门控会让刷新后的会话整块输入区消失（T3.5） */}
      {/* 任务运行中：输入区让位给「停止」——用户说过，跑任务时必须能一键停下，
          并且停下之后输入框/附件/发送要立刻回来（后端把会话放回 plan_ready）。 */}
      {requirementsSessionId && ['pipeline_running', 'planning'].includes(status) && (
        <div className="shrink-0 border-t border-outline-variant/20 p-3"
          data-testid="requirements-running-bar">
          <div className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            <span className="text-caption text-on-surface-variant">
              {i18nT('feat_agent.k_f581a85a')}{status === 'planning' ? i18nT('feat_agent.k_1bc86175') : i18nT('feat_agent.k_fe0db3e4')}）…
            </span>
            <button
              type="button"
              data-testid="requirements-stop"
              disabled={stopping}
              onClick={() => void stopRunningTask(requirementsSessionId)}
              className="ml-auto flex items-center gap-1 rounded-cw-sm border border-error/50 px-2.5 py-1 text-caption text-error hover:bg-error/10 disabled:opacity-50"
            >
              {stopping ? <Loader2 className="h-3 w-3 animate-spin" /> : <Square className="h-3 w-3" />}
              {stopping ? i18nT('feat_agent.k_b5826da4') : i18nT('feat_agent.k_c57181ba')}
            </button>
          </div>
          <p className="mt-1 text-caption text-on-surface-variant/60">
            {i18nT('feat_agent.k_732ea05e')} </p>
        </div>
      )}

      {requirementsSessionId && !['pipeline_running', 'planning'].includes(status) && (
        <div className="p-3 border-t border-outline-variant/20 shrink-0">
          {/* B5（2026-10-28 PRD）：推理强度入口。'' = 不下发（跟随模型配置）；
              选了但 provider 不支持时，后端记 degradation 并在任务事件流里显示"已忽略" */}
          <div className="mb-2 flex items-center gap-2">
            <label className="text-caption text-on-surface-variant/70" htmlFor="reasoning-effort">
              {i18nT('feat_agent.k_66778fde')} </label>
            <select
              id="reasoning-effort"
              data-testid="reasoning-effort"
              className="rounded-cw-sm border border-outline-variant/40 bg-surface-container px-2 py-1 text-caption text-on-surface"
              value={reasoningEffort}
              onChange={(e) => setReasoningEffort(
                e.target.value as '' | 'low' | 'medium' | 'high',
              )}
            >
              <option value="">{i18nT('feat_agent.k_57029b9c')}</option>
              <option value="low">{i18nT('persona.k_b9ee259b')}</option>
              <option value="medium">{i18nT('persona.k_0869071c')}</option>
              <option value="high">{i18nT('persona.k_b096b3f5')}</option>
            </select>
            {reasoningEffort !== '' && (
              <span className="text-caption text-on-surface-variant/60">
                {i18nT('feat_agent.k_dc017a25')} </span>
            )}
          </div>
          {/* R6：意图确认卡 —— 有未答问题/解析失败时先让用户看清"将改动什么"再执行 */}
          {intentPending && (
            <div className="mb-2">
              <IntentCard
                data={toIntentCardData(intentPending.preview)}
                onConfirm={(answers) => {
                  const pending = intentPending;
                  setIntentPending(null);
                  void applyIntent(pending.sid, pending.message, pending.preview, answers, pending.selection);
                }}
                onCancel={() => {
                  setIntentPending(null);
                  addMessage({
                    id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
                    content: i18nT('feat_agent.k_8c12d10f'),
                  });
                }}
              />
            </div>
          )}
          {selectedClips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              <span className="text-caption text-on-surface-variant/60">{i18nT('feat_agent.k_63e8c5f8')}</span>
              {selectedClips.map(({ clip, kind }) => (
                <span key={clip.id}
                  className="flex items-center gap-1.5 px-2 py-0.5 rounded-cw-full bg-primary-container/60 text-label-sm text-on-primary-container">
                  <span className="text-caption text-primary uppercase">{kind}</span>
                  <span className="max-w-[130px] truncate">{clipText(clip, kind)}</span>
                  <button onClick={() => useSelectionStore.getState().selectClip(clip.id, true)}
                    className="hover:text-error cursor-pointer" title={i18nT('feat_agent.k_420c29ee')}>
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <button onClick={() => useSelectionStore.getState().deselectAll()}
                className="text-caption text-on-surface-variant/60 hover:text-error cursor-pointer">
                {i18nT('feat_agent.k_2e9ab493')} </button>
            </div>
          )}
          <div className="flex gap-2">
            {/* G7: 参考文件上传 */}
            <input              ref={uploadInputRef}
              type="file"
              accept=".txt,.md,.pdf,.docx,.png,.jpg,.jpeg,.webp,.gif,.srt"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadFile(f);
                e.target.value = '';
              }}
            />
            <Button size="icon" variant="outline" disabled={busy}
              onClick={() => uploadInputRef.current?.click()} title={i18nT('feat_agent.k_9bda6b94')}>
              <Paperclip className="w-3.5 h-3.5" />
            </Button>
            <textarea value={input} rows={1}
              onChange={(e) => {
                setInput(e.target.value);
                // 批P2：自动增高（上限 ~5 行）
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey) return; // Shift+Enter 换行
                // 批B(P0-1)：中文输入法组词中的回车是"确认候选词"，不是发送
                if (e.nativeEvent.isComposing) return;
                if (busy) return; // 与发送按钮一致，避免并发重复发送
                const sid = useAgentStore.getState().requirementsSessionId;
                if (input.trim() && sid) {
                  const m = input; setInput('');
                  (e.target as HTMLTextAreaElement).style.height = 'auto';
                  // PRD W3.4：按**有效选区**路由（快照里真能在这条时间线找到的片段），
                  // 而不是原始 id 数组——过期选区（片段已删/来自别的项目）不当成"在改选中素材"。
                  const snap = buildSelectionSnapshot(
                    useSelectionStore.getState().selectedClipIds,
                    useTimelineStore.getState().timeline,
                  );
                  if (snap.ids.length > 0) {
                    if (snap.truncated) toast(selectionHint(snap), 'info');
                    sendEdit(sid, m);
                  } else {
                    if (selectedClipIds.length > 0) {
                      toast(i18nT('feat_agent.k_abe8a5a5'), 'info');
                    }
                    sendChat(sid, m);
                  }
                }
              }}
              placeholder={selectedClipIds.length > 0 ? i18nT('feat_agent.k_0e891247') : i18nT('feat_agent.k_cf2c8c9f')}
              className="flex-1 bg-surface-container rounded-cw-sm px-3 py-2 text-body-sm text-on-surface resize-none
                outline-none border border-outline-variant/30 focus:border-primary placeholder:text-on-surface-variant/50" />
            {busy ? (
              // P1-35：进行中提供「停止」——中断在途请求（网络层真正 abort）
              <Button size="icon" variant="outline" onClick={cancelInFlight} title={i18nT('feat_agent.k_76349aa6')}>
                <Square className="w-3.5 h-3.5" />
              </Button>
            ) : (
              <Button size="icon" onClick={() => {
                const sid = useAgentStore.getState().requirementsSessionId;
                if (input.trim() && sid) {
                  const m = input; setInput('');
                  const snap = buildSelectionSnapshot(
                    useSelectionStore.getState().selectedClipIds,
                    useTimelineStore.getState().timeline,
                  );
                  if (snap.ids.length > 0) {
                    if (snap.truncated) toast(selectionHint(snap), 'info');
                    sendEdit(sid, m);
                  } else {
                    if (selectedClipIds.length > 0) {
                      toast(i18nT('feat_agent.k_abe8a5a5'), 'info');
                    }
                    sendChat(sid, m);
                  }
                }
              }} disabled={!input.trim()}>
                <Send className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** 执行日志面板（B1：由副驾驶 `logs` 标签直接渲染，不再藏在 AgentPanel 内部）。 */
export function LogPanel() {
  useTranslation();
  const logEntries = useAgentStore((s) => s.logEntries);
  const toggleExpand = useAgentStore((s) => s.toggleLogExpand);
  const clearLogs = useAgentStore((s) => s.clearLogs);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const [grouped, setGrouped] = useState(true);

  // 批P2：以最后一条 id 为依赖（旧实现依赖 length——500 条上限后长度恒定，
  // 自动滚动永久失效）；用户上翻阅读时不再强制拉底
  const lastId = logEntries.length ? logEntries[logEntries.length - 1].id : '';
  useEffect(() => {
    if (stickToBottom.current) {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
    }
  }, [lastId]);

  // 轮72：分组结果按 logEntries 记忆——其他 store 字段变化（进度/计时）不再重算
  const groups = useMemo(() => (grouped ? buildGroups(logEntries) : null), [grouped, logEntries]);

  return (
    <div className="flex flex-col h-full" data-testid="log-panel">
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-outline-variant/20 shrink-0">
        <span className="text-caption text-on-surface-variant font-mono">
          {logEntries.length} {i18nT('admin_typeForge.k_bce2ef61')} </span>
        <button onClick={() => setGrouped(!grouped)}
          className="text-caption text-on-surface-variant hover:text-on-surface cursor-pointer ml-auto">
          {grouped ? i18nT('feat_agent.k_64edd632') : i18nT('feat_agent.k_97d8a6c0')}
        </button>
        <button
          onClick={() => {
            const text = logEntries
              .map((e) => `[${new Date(e.timestamp).toLocaleTimeString()}] ${e.agent}/${e.type}: ${e.summary}`)
              .join('\n');
            const blob = new Blob([text || i18nT('feat_chatforge.k_c6db2737')], { type: 'text/plain;charset=utf-8' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `pipeline_log_${Date.now()}.log`;
            a.click();
            URL.revokeObjectURL(a.href);
          }}
          className="text-caption text-on-surface-variant hover:text-on-surface cursor-pointer"
          title={i18nT('feat_agent.k_252fed94')}
        >
          {i18nT('admin_videoEditor.k_18889679')} </button>
        <button onClick={clearLogs}
          className="text-caption text-on-surface-variant hover:text-error cursor-pointer">
          {i18nT('common.clear')} </button>
      </div>
      <div ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="flex-1 overflow-y-auto p-2 min-h-0 font-mono text-label-sm leading-relaxed">
        {logEntries.length === 0 && (
          <div className="text-center py-8 text-on-surface-variant/40 text-label-sm">{i18nT('feat_agent.k_503de3fd')}</div>
        )}
        {grouped && groups
          ? groups.map((g, gi) => <AgentGroup key={gi} group={g} onToggle={toggleExpand}
              defaultOpen={gi === groups.length - 1} />)
          : logEntries.map((e) => <LogLine key={e.id} entry={e} onToggle={toggleExpand} />)
        }
      </div>
    </div>
  );
}

function AgentGroup({ group, onToggle, defaultOpen = false }: {
  group: { agent: string; entries: LogEntry[] };
  onToggle: (id: string) => void;
  defaultOpen?: boolean;
}) {
  useTranslation();
  const { agent, entries } = group;
  // E7: 默认折叠（已有）；最后一组默认展开，便于查看最近活动
  const [folded, setFolded] = useState(agent !== 'system' && !defaultOpen);
  const types = entries.reduce((acc, e) => { acc[e.type] = (acc[e.type] || 0) + 1; return acc; }, {} as Record<string, number>);
  const typeSummary = Object.entries(types).slice(0, 4).map(([t, n]) => `${n}x ${t}`).join(' ');

  return (
    <div className="mb-1">
      <button onClick={() => setFolded(!folded)}
        className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded-cw-xs hover:bg-surface-container/50 transition-colors cursor-pointer text-label-sm">
        {folded ? <ChevronRight className="w-3 h-3 shrink-0" /> : <ChevronDown className="w-3 h-3 shrink-0" />}
        <span className="font-semibold text-on-surface">{agent}</span>
        <span className="text-on-surface-variant/50 ml-auto">{entries.length} {i18nT('admin_typeForge.k_bce2ef61')}</span>
        <span className="text-on-surface-variant/30 text-caption ml-1 truncate max-w-[120px]">{typeSummary}</span>
      </button>
      {!folded && (
        <div className="pl-4">
          {entries.map((e) => <LogLine key={e.id} entry={e} onToggle={onToggle} />)}
        </div>
      )}
    </div>
  );
}

function LogLineBase({ entry, onToggle }: { entry: LogEntry; onToggle: (id: string) => void }) {
  useTranslation();
  return (
    <div className="group">
      <button onClick={() => onToggle(entry.id)}
        className={`w-full text-left flex items-start gap-1 py-0.5 hover:bg-surface-container/40 rounded-cw-xs px-1 cursor-pointer ${LOG_COLORS[entry.type]}`}>
        <span className="shrink-0 w-4 text-center">{LOG_ICONS[entry.type]}</span>
        <span className="shrink-0 text-on-surface-variant/50 text-caption tabular-nums">
          {new Date(entry.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}
        </span>
        <span className="flex-1 truncate" title={entry.summary}>{entry.summary}</span>
        {entry.detail && (
          <span className="text-on-surface-variant/30 text-caption shrink-0">{entry.expanded ? '▾' : '▸'}</span>
        )}
      </button>
      {entry.expanded && entry.detail && (
        <div className="pl-5 pr-1 pb-1">
          <pre className="text-caption text-on-surface-variant/60 bg-surface-container rounded-cw-xs p-2 overflow-x-auto max-h-[200px] overflow-y-auto whitespace-pre-wrap">
            {JSON.stringify(entry.detail, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

// 轮72：日志行 memo——展开/折叠单条时其余条目不再重渲染（store 保留未动条目引用）
const LogLine = memo(LogLineBase);

function BottomBar() {
  useTranslation();
  const phase = useAgentStore((s) => s.phase);
  const progress = useAgentStore((s) => s.progress);
  const pipelineId = useAgentStore((s) => s.pipelineId);
  const error = useAgentStore((s) => s.error);
  const pipelineSummary = useAgentStore((s) => s.pipelineSummary);
  const mgTotal = useAgentStore((s) => s.mgTotal);
  const mgDone = useAgentStore((s) => s.mgDone);
  const logEntries = useAgentStore((s) => s.logEntries);
  const addLogEntry = useAgentStore((s) => s.addLogEntry);
  const updatePhase = useAgentStore((s) => s.updatePhase);
  const cancelling = useAgentStore((s) => s.cancelling);
  const setCancelling = useAgentStore((s) => s.setCancelling);
  const suggestions = useAgentStore((s) => s.suggestions);
  const removeSuggestion = useAgentStore((s) => s.removeSuggestion);
  // 轮72：运行中耗时计时
  const pipelineStartedAt = useAgentStore((s) => s.pipelineStartedAt);
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!pipelineStartedAt) return;
    const t = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pipelineStartedAt]);
  const elapsedSec = pipelineStartedAt ? Math.max(0, Math.floor((clock - pipelineStartedAt) / 1000)) : 0;
  const elapsedText = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;

  // M13: 编辑器内 Persona 切换
  const personaId = useProjectStore((s) => s.personaId);
  const [personas, setPersonas] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    personaApi.listIds().then((ids) => { if (alive) setPersonas(Array.isArray(ids) ? ids : []); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const esRef = useRef<EventSource | null>(null);
  const lastTimelineRef = useRef<Timeline | null>(null);
  // SSE 断线重连定时器
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // SSE 连续失败计数（任何一次成功 onmessage/onopen 都会清零）
  const retryCountRef = useRef(0);
  const [sseDisconnected, setSseDisconnected] = useState(false);

  const running = pipelineId !== null && phase !== 'completed' && phase !== 'failed' && phase !== 'idle';

  // G2: 停止管线 —— 发送取消请求；SSE 端收到 cancelled 事件后走 finish(false) 收尾
  const handleStop = useCallback(async () => {
    if (!pipelineId) return;
    // 批B：取消不可逆（中间产物保留），先确认
    if (!window.confirm(i18nT('feat_agent.k_ec546598'))) return;
    setCancelling(true);
    try {
      await pipelineApi.cancel(pipelineId);
      addLogEntry({ timestamp: Date.now(), agent: 'system', type: 'info', summary: i18nT('feat_agent.k_9f43cec4') });
    } catch (e) {
      addLogEntry({ timestamp: Date.now(), agent: 'system', type: 'error', summary: `取消失败: ${(e as Error)?.message || i18nT('export.k_5f76edc5')}` });
    } finally {
      setCancelling(false);
    }
  }, [pipelineId, addLogEntry, setCancelling]);

  const openSSE = useCallback((pid: string) => {
    esRef.current?.close();
    esRef.current = null; // P0-9/10: 挂接异步化（先取一次性 token）
    void fetchSseToken().then((tok) => {
      if (esRef.current) return; // 已有更新的挂接
      const es = new EventSource(withSseToken(pipelineApi.getTraceStreamUrl(pid), tok));
      esRef.current = es;

    const startTimes: Record<string, number> = {};
    // 批B(P0-2)：SSE 重连回放去重游标（每次挂接重置；finish 后 closed 不再回放）
    let lastSeq = 0;
    let finished = false;
    // 每次挂接 SSE 前清空上一次运行残留的时间线，避免 finish 复用旧时间线（张冠李戴）
    lastTimelineRef.current = null;

    // 完成处理：ok=true 拉取最终时间线进入审阅；ok=false 标记失败并提示
    const finish = async (ok: boolean, errMsg?: string) => {
      if (finished) return;
      finished = true;
      // 批B(P1-2)：到达终态即清空上一轮建议（跨运行不再堆叠、回放不再成倍复制）
      useAgentStore.getState().clearSuggestions();
      if (ok) {
        updatePhase('completed', 100);
        // 轮70：成功终态清除上一轮失败残留的红色错误横幅
        useAgentStore.getState().setError(null);
        // B17: 管线完成 → 复位需求状态，输入框恢复可继续对话
        useAgentStore.getState().setRequirementsStatus('pipeline_done');
        // W2: 从 warning 日志生成建议列表（质检/节奏提示等，供用户下一步参考）
        const warns = useAgentStore.getState().logEntries
          .filter((l) => l.type === 'warning')
          .slice(0, 5)
          .map((l) => ({
            id: l.id,
            type: 'pace' as const,
            message: l.summary,
            confidence: 0.6,
          }));
        if (warns.length > 0) {
          useAgentStore.getState().clearSuggestions();
          warns.forEach((w) => useAgentStore.getState().addSuggestion(w));
        }
        // E8/C7: 质检摘要展示——后端 /result 附带 quality_issues，此前前端
        // 从不渲染，质检发现了什么用户完全看不到
        void (async () => {
          try {
            const res = await pipelineApi.getResult(pid) as {
              quality_issues?: {
                error_count?: number;
                warning_count?: number;
                issues?: { severity: string; message: string }[];
              } | null;
              agent_notes?: Record<string, string[]> | null;
            };
            const q = res?.quality_issues;
            if (q && (q.error_count || q.warning_count)) {
              (q.issues ?? [])
                .filter((i) => i.severity === 'error' || i.severity === 'warning')
                .slice(0, 5)
                .forEach((i) => {
                  useAgentStore.getState().addSuggestion({
                    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                    type: 'pace' as const,
                    message: `[质检${i.severity === 'error' ? i18nT('feat_agent.k_b859c7be') : i18nT('feat_agent.k_5521e368')}] ${i.message}`,
                    confidence: i.severity === 'error' ? 0.9 : 0.7,
                  });
                });
            }
            // 批8b：agent_notes（结构警告/素材/剪辑/音频备注）此前从未渲染——
            // 取前 4 条转为建议供用户参考
            const notes = res?.agent_notes;
            if (notes && typeof notes === 'object') {
              const flat = Object.entries(notes).flatMap(([k, arr]) =>
                (Array.isArray(arr) ? arr : []).slice(0, 2).map((m) => `[${k}] ${m}`));
              flat.slice(0, 4).forEach((m) => {
                useAgentStore.getState().addSuggestion({
                  id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                  type: 'pace' as const,
                  message: m,
                  confidence: 0.5,
                });
              });
            }
          } catch {
            /* 离线/结果已清理时静默——质检展示为增强功能 */
          }
        })();
        // 优先用 SSE 快照；否则从 result 接口取最终时间线
        let tl = lastTimelineRef.current;
        if (!tl) {
          try {
            const result = await pipelineApi.getResult(pid) as { shared_data?: { final_timeline?: Timeline } };
            tl = result?.shared_data?.final_timeline ?? null;
          } catch { tl = null; }
        }
        if (tl) useAgentStore.getState().setAgentTimeline(tl);
      } else {
        updatePhase('failed');
        useAgentStore.getState().setRequirementsStatus('error');
        useAgentStore.getState().setError(errMsg || i18nT('feat_agent.k_f4a3413b'));
        addLogEntry({ timestamp: Date.now(), agent: 'system', type: 'error', summary: errMsg || i18nT('feat_agent.k_f4a3413b') });
      }
      es.close();
      esRef.current = null;
      // 管线到达终态：清除持久化的 pipelineId，避免刷新后误重连
      clearPipelineId();
    };

    es.onopen = () => {
      // 连接成功：清零连续失败计数并恢复横幅
      retryCountRef.current = 0;
      setSseDisconnected(false);
    };

    // 后端 SSE 不带 event: 字段，所有事件都走默认 message，类型在 payload 的 type 中。
    es.onmessage = (e) => {
      // 任何一条成功事件都说明连接健康，清零重连计数
      retryCountRef.current = 0;
      setSseDisconnected(false);
      let d: Record<string, unknown>;
      try {
        d = JSON.parse((e as MessageEvent).data);
      } catch { return; }
      // 批B(P0-2)：后端重连会全量回放历史事件——按单调 seq 去重，
      // 只处理比已见游标更新的事件（终态回放的 seq=0 恒放行）
      const seq = Number(d.seq ?? 0);
      if (seq > 0 && seq <= lastSeq) return;
      lastSeq = Math.max(lastSeq, seq);
      const t = (d.type as string) || '';
      const name = (d.agent_name || d.agent || 'system') as string;

      switch (t) {
        case 'agent_start': {
          startTimes[name] = Date.now();
          const ph = normalizePhase(name);
          if (ph) updatePhase(ph);
          addLogEntry({ timestamp: Date.now(), agent: name, type: 'agent_start', summary: `${name} 启动` });
          break;
        }
        case 'agent_end':
        case 'agent_complete': {
          const dur = startTimes[name] ? ((Date.now() - startTimes[name]) / 1000).toFixed(1) + 's' : '';
          addLogEntry({ timestamp: Date.now(), agent: name, type: 'agent_end', summary: `${name} 完成${dur ? ` (${dur})` : ''}` });
          break;
        }
        case 'error':
          // 批B：error 事件不再视为终态——后端在熔断跳过/自愈重做异常时也发
          // error（管线仍继续并可能成功），终态由 done（按 result.status 判定）、
          // cancelled、timeout 决定
          addLogEntry({ timestamp: Date.now(), agent: name, type: 'error', summary: (d.error || d.summary || `${name} 失败`) as string });
          useAgentStore.getState().addSuggestion({
            id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            type: 'pace', message: `[警告] ${(d.error || d.summary || `${name} 失败`) as string}`, confidence: 0.6,
          });
          break;
        case 'agent_error':
          // 单个 Agent 错误（管线可能自愈恢复）→ 仅记录
          addLogEntry({ timestamp: Date.now(), agent: name, type: 'error', summary: (d.error || d.summary || `${name} 失败`) as string });
          break;
        case 'timeline_snapshot': {
          // 时间线存放在 detail 字段（非 timeline）
          const tl = (d.detail || d.timeline) as Timeline | undefined;
          if (tl) {
            lastTimelineRef.current = tl;
            addLogEntry({ timestamp: Date.now(), agent: name, type: 'timeline_snapshot',
              summary: `时间线: ${tl.tracks?.length || 0}轨, ${tl.duration_sec?.toFixed(0) || 0}s` });
          }
          break;
        }
        case 'done':
        case 'pipeline_complete':
          // 批B：done 不必然成功——按 /result 的 status 判定（后端失败也发 done）
          void (async () => {
            try {
              const res = await pipelineApi.getResult(pid) as { status?: string };
              if (res?.status === 'failed') {
                void finish(false, '管线执行失败（详见质检与日志）');
                return;
              }
            } catch { /* 结果可能已清理：按成功收尾 */ }
            void finish(true);
          })();
          break;
        case 'progress': {
          // C5: 细粒度进度事件 → 更新 store 进度条
          const pct = Number((d.detail as { progress?: number } | undefined)?.progress ?? d.progress);
          if (Number.isFinite(pct) && pct >= 0) {
            useAgentStore.setState({ progress: Math.min(100, Math.max(0, pct)) });
          }
          addLogEntry({
            timestamp: Date.now(), agent: name, type: 'progress',
            summary: (d.summary || `${name} 进度更新`) as string,
            detail: (d.detail as Record<string, unknown>) || null,
          });
          break;
        }
        case 'llm':
        case 'tool':
        case 'skill':
        case 'plugin':
        case 'info':
        case 'warning':
          addLogEntry({
            timestamp: Date.now(),
            agent: (d.agent as string) || 'system',
            type: t as LogEventType,
            summary: (d.summary || d.message || '') as string,
            detail: (d.detail as Record<string, unknown>) || null,
          });
          break;
        case 'mg_start':
          useAgentStore.getState().mgStarted();
          addLogEntry({
            timestamp: Date.now(),
            agent: (d.agent as string) || 'animation',
            type: 'mg_start',
            summary: (d.summary || d.message || 'MG 生成开始') as string,
            detail: (d.detail as Record<string, unknown>) || null,
          });
          break;
          case 'mg_end':
          useAgentStore.getState().mgFinished();
          addLogEntry({
            timestamp: Date.now(),
            agent: (d.agent as string) || 'animation',
            type: 'mg_end',
            summary: (d.summary || d.message || 'MG 生成完成') as string,
            detail: (d.detail as Record<string, unknown>) || null,
          });
          break;
        case 'cancelled':
          // 批B：取消为中性结果（旧实现按 failed 红色报错展示）
          addLogEntry({ timestamp: Date.now(), agent: name, type: 'info', summary: (d.summary || '管线已取消') as string });
          void finish(false, '管线已取消（可在规划书确认后重新启动）');
          break;
        case 'timeout':
          addLogEntry({ timestamp: Date.now(), agent: name, type: 'error', summary: (d.summary || '管线执行超时') as string });
          void finish(false, (d.summary || '管线执行超时，可在规划书确认后重试') as string);
          break;
        default:
          break;
      }
    };

    es.onerror = () => {
      // 管线可能长达 30-60 分钟：后端流硬上限/网络抖动都会触发 onerror。
      // B2: 不能依赖 EventSource 原生自动重连（行为不可控、双连接风险）——
      // 先显式 close 释放连接，再走单一手动定时器重连；连续失败 5 次后
      // 判定断线并停止调度（实例已关闭，不再创建新实例）。
      if (finished) return;
      es.close();
      esRef.current = null;
      retryCountRef.current += 1;
      if (retryCountRef.current >= 5) {
        setSseDisconnected(true);
        addLogEntry({ timestamp: Date.now(), agent: 'system', type: 'error',
          summary: i18nT('feat_agent.k_120f8665') });
        return; // 已 close + 不调度 → 无后台重连
      }
      if (!retryTimerRef.current) {
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          if (!finished && !esRef.current) openSSE(pid);
        }, 3000);
      }
      addLogEntry({ timestamp: Date.now(), agent: 'system', type: 'warning', summary: i18nT('feat_agent.k_a048eb47') });
    };
    });
  }, [addLogEntry, updatePhase]);

  // 页面刷新后 store 被重置：从 pipelineSession 恢复运行中的 pipelineId 并重新挂接 SSE。
  // confirmPlan 启动管线时写入，finish（终态）时清除；轮72 起跨标签页可见。
  useEffect(() => {
    const stored = loadPipelineId();
    if (stored && !useAgentStore.getState().pipelineId) {
      useAgentStore.getState().setPipelineId(stored);
      // phase 刷新后回落为 idle，恢复为运行相位以触发下方 SSE 挂接 effect
      if (useAgentStore.getState().phase === 'idle') {
        useAgentStore.getState().updatePhase('structure');
      }
    }
  }, []);

  useEffect(() => {
    if (pipelineId && running && !esRef.current) {
      openSSE(pipelineId);
    }
  }, [pipelineId, running, openSSE]);

  useEffect(() => () => {
    esRef.current?.close();
    if (retryTimerRef.current) { clearTimeout(retryTimerRef.current); retryTimerRef.current = null; }
  }, []);

  // Phase 4.1: 断连后手动重连（连续失败 5 次后自动重连停止，提供显式入口）
  const handleManualReconnect = () => {
    retryCountRef.current = 0;
    setSseDisconnected(false);
    if (retryTimerRef.current) { clearTimeout(retryTimerRef.current); retryTimerRef.current = null; }
    if (pipelineId && !esRef.current) openSSE(pipelineId);
  };

  return (
    <div className="border-t border-outline-variant/20 shrink-0 bg-surface-container-low">
      {sseDisconnected && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-caption font-medium text-error bg-error/10 border-b border-error/30">
          <span>{i18nT('feat_agent.k_570f6d33')}</span>
          <button
            onClick={handleManualReconnect}
            className="flex items-center gap-1 text-label-sm text-error hover:text-on-error hover:bg-error/15 px-2 py-0.5 rounded-cw-xs cursor-pointer border border-error/40"
          >
            <RefreshCw className="w-3 h-3" /> {i18nT('feat_agent.k_bac95e1e')} </button>
        </div>
      )}
      {/* 用户 2026-10-31：底部大「停止」按钮删掉——输入区的发送按钮在生成中已经是
          「停止」（调 cancelInFlight），不需要第二个入口。 */}

      {/* 用户 2026-10-31：当前活动/阶段汇总/MG 进度/统计/建议这一整块删掉——
          这些信息都在时间线的事件里（stage / progress / artifact），面板上不再重复。 */}
    </div>
  );
}

function BriefCard({ brief, onGenUIAction, onConfirm, busy, onReview }: { brief: NonNullable<ReturnType<typeof useAgentStore.getState>['creativeBrief']>; onGenUIAction?: (event: GenUIActionEvent) => void; onConfirm: () => void; busy: boolean; onReview?: () => void }) {
  useTranslation();
  return (
    <div className="bg-surface-container border border-primary/30 rounded-cw-md overflow-hidden text-left" data-testid="brief-card">
      <div className="flex items-center gap-2 px-3 py-2 bg-primary/10 border-b border-primary/20">
        <FileText className="w-3.5 h-3.5 text-primary" />
        <span className="text-label font-medium text-primary">{i18nT('feat_agent.k_64d2e094')}</span>
      </div>
      {/* 展示 spec（契约来自插件；渲染前已过前端第二道闸）。
          它**不替代**下面的字段：权威数据永远是字段本身；插件未装/被禁用时整块不渲染。
          `scope="brief"` 让 `confirm` 动作知道要确认的是简报。 */}
      <DisplaySpecsBlock
        obj={brief}
        surface="brief"
        testId="brief-genui"
        scope="brief"
        onAction={onGenUIAction}
      />
      <div className="p-3 space-y-1 text-label-sm">
        {/* 落地纪律：简报表单字段全是**模型产物**，运行时形状可能不是字符串
            （实测出现 `{"name": "..."}`，整页崩在 "Objects are not valid as a React child"）。
            一律过 asText，结构化内容退化成 JSON 文本显示，绝不白屏。 */}
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_5825a055')}</span>{asText(brief.title)}</span>
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_cece1634')}</span>{asText(brief.overview)}</span>
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_17e4867e')}</span>{asText(brief.target_audience)}</span>
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_04ebdac0')}</span>{asText(brief.core_message)}</span>
        {brief.style_direction && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_08207cbf')}</span>{asText(brief.style_direction)}</span>
        )}
        {brief.structure_suggestion && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_da442334')}</span>{asText(brief.structure_suggestion)}</span>
        )}
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_a3444a06')}</span>{asText(brief.duration_estimate)}</span>
        {textList(brief.key_elements).length > 0 && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_a8c98cd7')}</span>{textList(brief.key_elements).join('、')}</span>
        )}
        {textList(brief.special_requirements).length > 0 && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_9f3fd16f')}</span>{textList(brief.special_requirements).join('、')}</span>
        )}
        {brief.production_plan && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_e1e5d841')}</span>{asText(brief.production_plan)}</span>
        )}
        {brief.reference_style && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_e97de21e')}</span>{asText(brief.reference_style)}</span>
        )}
        {brief.bgm_requirement && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_691b9978')}</span>{asText(brief.bgm_requirement)}</span>
        )}
        {brief.era_background && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_196ffa54')}</span>{asText(brief.era_background)}</span>
        )}
        {brief.material_requirements && (
          <div className="mt-1 pt-1 border-t border-outline-variant/10">
            {asText(brief.material_requirements.type) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_2d1b1264')}</span>{asText(brief.material_requirements.type)}</span>
            )}
            {asText(brief.material_requirements.source) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_1a97dac2')}</span>{asText(brief.material_requirements.source)}</span>
            )}
            {asText(brief.material_requirements.preference) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_99a4180a')}</span>{asText(brief.material_requirements.preference)}</span>
            )}
          </div>
        )}
        {brief.animation_style && (
          <div className="mt-1 pt-1 border-t border-outline-variant/10">
            {asText(brief.animation_style.style) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('persona.k_e17b84b7')}</span>{asText(brief.animation_style.style)}</span>
            )}
            {asText(brief.animation_style.tone) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_da4516ac')}</span>{asText(brief.animation_style.tone)}</span>
            )}
          </div>
        )}
        {brief.asset_ratio && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_57167d83')}</span>{i18nT('feat_agent.k_ebdf5b66')} {asText(brief.asset_ratio.footage)} · MG {asText(brief.asset_ratio.mg)}</span>
        )}
      </div>
      <div className="flex gap-2 px-3 pb-3">
        {onReview && (
          <Button size="sm" variant="outline" onClick={onReview} className="flex-1">
            <FileText className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_843264eb')} </Button>
        )}
        <Button size="sm" onClick={onConfirm} disabled={busy} className="flex-1">
          <Check className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_4869bfb6')} </Button>
      </div>
    </div>
  );
}

function PlanCard({ markdown, plan, onGenUIAction, onConfirm, busy, onReview }: { markdown?: string; plan?: unknown; onGenUIAction?: (event: GenUIActionEvent) => void; onConfirm: () => void; busy: boolean; onReview?: () => void }) {
  useTranslation();
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="bg-surface-container border border-primary/30 rounded-cw-md overflow-hidden text-left" data-testid="plan-card">
      <div className="flex items-center gap-2 px-3 py-2 bg-primary/10 border-b border-primary/20">
        <ListChecks className="w-3.5 h-3.5 text-primary" />
        <span className="text-label font-medium text-primary">{i18nT('feat_agent.k_ccf4bfa9')}</span>
      </div>
      {/* 展示 spec 概览（几段、多长、用了哪些镜头）；它不替代 markdown 正文——
          用户确认的仍是下面这份规划书。契约缺失时整块不渲染。 */}
      <DisplaySpecsBlock
        obj={plan}
        surface="plan"
        testId="plan-genui"
        scope="plan"
        onAction={onGenUIAction}
      />
      <div className="p-3">
        <div className={`${expanded ? 'max-h-[300px] overflow-y-auto' : 'max-h-24 overflow-hidden'} transition-all`}>
          <Markdown text={markdown || ''} />
        </div>
        <button onClick={() => setExpanded(!expanded)} className="text-label text-primary hover:underline mt-1.5 cursor-pointer">
          {expanded ? i18nT('persona.k_5d581564') : i18nT('feat_agent.k_cabb83a7')}
        </button>
      </div>
      <div className="flex gap-2 px-3 pb-3">
        {onReview && (
          <Button size="sm" variant="outline" onClick={onReview} className="flex-1">
            <FileText className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_843264eb')} </Button>
        )}
        <Button size="sm" onClick={onConfirm} disabled={busy} className="flex-1">
          <Zap className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_ba6b6c06')} </Button>
      </div>
    </div>
  );
}

/** G4: 当前 Agent 活动文本——取日志尾部非 system 条目的 "agent · summary"。 */
function currentActivity(entries: ReturnType<typeof useAgentStore.getState>['logEntries']): string | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.agent === 'system') continue;
    return `${e.agent} · ${e.summary}`;
  }
  return null;
}

function buildGroups(entries: ReturnType<typeof useAgentStore.getState>['logEntries']) {  const groups: { agent: string; entries: typeof entries }[] = [];
  for (const e of entries) {
    const last = groups[groups.length - 1];
    if (last && last.agent === e.agent) {
      last.entries.push(e);
    } else {
      groups.push({ agent: e.agent, entries: [e] });
    }
  }
  return groups;
}

function normalizePhase(name: string): PipelinePhase | null {
  const n = name.toLowerCase();
  if (n.includes('structure')) return 'structure';
  if (n.includes('material')) return 'material';
  if (n.includes('edit')) return 'edit';
  if (n.includes('animation')) return 'animation';
  if (n.includes('audio')) return 'audio';
  if (n.includes('quality')) return 'quality';
  if (n.includes('self_heal') || n.includes('heal')) return 'self_heal';
  // 未知/编排类 Agent 不映射到具体相位，避免相位指示回退（如 quality→structure）
  return null;
}

export function demoBrief(topic: string) {
  return {
    title: `《${topic}》`, overview: i18nT('feat_agent.k_0091eddd', { v0: topic }),
    target_audience: i18nT('feat_agent.k_7c57fef1'),
    core_message: i18nT('feat_agent.k_f5277e98', { v0: topic }),
    style_direction: i18nT('feat_agent.k_17cf15f1'),
    structure_suggestion: i18nT('feat_agent.k_c55ea181'),
    duration_estimate: i18nT('feat_agent.k_7aa2bd23'),
    key_elements: [i18nT('feat_agent.k_d281bfcc'), i18nT('settingsPanels.k_65b15b94'), i18nT('feat_agent.k_702b3dff')],
    special_requirements: [],
  };
}

/** 选中素材标签的显示文案：文字/字幕取 text，否则 metadata.title 或 asset_id。 */
function clipText(clip: Clip, kind: string): string {
  if ((kind === 'text' || kind === 'caption') && clip.text) return clip.text;
  if (clip.metadata && typeof clip.metadata.title === 'string') return clip.metadata.title as string;
  if (clip.asset_id) return clip.asset_id;
  return kind;
}

function demoPlanMarkdown(topic: string) {
  return `# 制作规划书：${topic || i18nT('feat_agent.k_207f0fd1')}\n\n## 一、整体结构\n- 00:00-00:20  钩子\n- 00:20-01:00  背景\n- 01:00-03:30  三个核心论点\n- 03:30-04:00  总结\n\n## 二、场景列表\n1. 开场钩子\n2. 数据展示\n3. 论点一\n4. 论点二\n5. 论点三\n6. 结尾引导`;
}



