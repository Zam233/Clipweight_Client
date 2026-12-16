/**
 * 需求对话宿主与 AgentPanel 兼容壳（WP-1.3 瘦身重构）。
 *
 * 按冻结决策 D5：彻底删除 382 行僵尸 `BottomBar`、已下线旧管线 SSE 与死代码；
 * 将简报卡（BriefCard）、输入栏（ComposerBar）、执行日志（LogPanel）与对话动作
 * （useRequirementsActions）拆分至独立模块。
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useAgentStore, loadRequirementsDraft, clearRequirementsDraft } from '@/stores/agentStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useSessionTimelineStore } from '@/stores/sessionTimelineStore';
import { useBackendHealth } from '@/pages/useBackendHealth';
import { requirementsApi } from '@/services/api';
import { Markdown } from '@/components/shared/Markdown';
import { Button } from '@/components/ui';
import { DisplaySpecsBlock } from '@/features/genui/DisplaySpecsBlock';
import type { GenUIActionEvent } from '@/features/genui/types';
import { TaskQuestionCard } from '@/features/task/TaskQuestionCard';
import { ThinkingDisclosure } from '@/features/copilot/ThinkingDisclosure';
import { SessionTimeline } from '@/features/sessionTimeline/SessionTimeline';
import { isSessionTimelineEnabled } from '@/features/sessionTimeline/flag';
import {
  isBriefItem,
  itemRole,
  itemText,
  type SessionTimelineItem,
} from '@/features/sessionTimeline/types';
import { uid } from '@/lib/utils';
import { asText } from '@/lib/render';
import { TimelineDiffView } from './TimelineDiffView';
import { BriefCard } from './BriefCard';
import { AudioStrategyCard } from './AudioStrategyCard';
import type { AudioStrategyDecision } from '@/types/harnessEntry';
import { ComposerBar, type PendingIntentState } from './ComposerBar';
import {
  pullTimelineOnce,
  useRequirementsActions,
  type ReasoningMeta,
  type ReasoningState,
} from './useRequirementsActions';
import type { Clip, ClipKind } from '@/types/timeline';
import type { CreativeBrief, ProductionPlan, RequirementMessage } from '@/types/persona';
import type { TaskEvent, TaskQuestionItem } from '@/types/task';
import { FileText, ListChecks, Loader2, Sparkles, Square, Zap } from 'lucide-react';

export { LogPanel } from './LogPanel';

function formatMsgTime(ts: string | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function timelineItemAsMessage(item: SessionTimelineItem): RequirementMessage {
  return {
    id: `seq-${item.seq}`,
    role: itemRole(item),
    content: itemText(item),
    timestamp: item.time,
    streaming: item.state === 'streaming',
  };
}

function PlanCard({ markdown, plan, onGenUIAction, onConfirm, busy, onReview }: {
  markdown?: string;
  plan?: unknown;
  onGenUIAction?: (event: GenUIActionEvent) => void;
  onConfirm: () => void;
  busy: boolean;
  onReview?: () => void;
}) {
  useTranslation();
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="bg-surface-container border border-primary/30 rounded-cw-md overflow-hidden text-left" data-testid="plan-card">
      <div className="flex items-center gap-2 px-3 py-2 bg-primary/10 border-b border-primary/20">
        <ListChecks className="w-3.5 h-3.5 text-primary" />
        <span className="text-label font-medium text-primary">{i18nT('feat_agent.k_ccf4bfa9')}</span>
      </div>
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
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="text-label text-primary hover:underline mt-1.5 cursor-pointer"
        >
          {expanded ? i18nT('persona.k_5d581564') : i18nT('feat_agent.k_cabb83a7')}
        </button>
      </div>
      <div className="flex gap-2 px-3 pb-3">
        {onReview && (
          <Button size="sm" variant="outline" onClick={onReview} className="flex-1">
            <FileText className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_843264eb')}
          </Button>
        )}
        <Button size="sm" onClick={onConfirm} disabled={busy} className="flex-1">
          <Zap className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_ba6b6c06')}
        </Button>
      </div>
    </div>
  );
}

function RequirementsBubble({
  m, busy, onConfirmBrief, onConfirmPlan, onReview, onGenUIAction,
}: {
  m: RequirementMessage;
  busy: boolean;
  onConfirmBrief: () => void;
  onConfirmPlan: () => void;
  onReview: (mode: 'brief' | 'plan') => void;
  onGenUIAction?: (event: GenUIActionEvent) => void;
}) {
  useTranslation();
  const isUser = m.role === 'user';
  const isError = /^(会话创建失败|消息发送失败|时间线编辑失败|初始化失败|管线启动失败)/.test(m.content);
  return (
    <div className={isUser ? 'flex justify-end' : 'flex justify-center'}>
      <div className={isUser
        ? 'max-w-[85%] rounded-cw-md px-3 py-2 text-body-sm leading-relaxed bg-primary-container text-on-primary-container rounded-br-cw-xs whitespace-pre-wrap'
        : isError
          ? 'max-w-[92%] rounded-cw-md px-3 py-2 text-body-sm leading-relaxed bg-error/10 text-error border border-error/30 rounded-bl-cw-xs'
          : 'w-full px-1 py-1.5 text-body-sm leading-relaxed text-on-surface'}>
        {m.role === 'user' ? asText(m.content) : <Markdown text={asText(m.content)} />}
        {m.streaming && (
          <span
            className="inline-block w-1.5 h-3.5 align-text-bottom ml-0.5 bg-primary animate-pulse"
            aria-label={i18nT('feat_agent.k_91796bb7')}
          />
        )}
        {m.creative_brief && (
          <div className="mt-2 pt-2 border-t border-outline-variant/20">
            <BriefCard
              brief={m.creative_brief}
              onGenUIAction={onGenUIAction}
              onConfirm={onConfirmBrief}
              busy={busy}
              onReview={() => onReview('brief')}
            />
          </div>
        )}
        {m.production_plan && (
          <div className="mt-2 pt-2 border-t border-outline-variant/20">
            <PlanCard
              markdown={m.production_plan.markdown_content || m.production_plan.markdown || ''}
              plan={m.production_plan}
              onGenUIAction={onGenUIAction}
              onConfirm={onConfirmPlan}
              busy={busy}
              onReview={() => onReview('plan')}
            />
          </div>
        )}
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
  const backend = useBackendHealth();

  return (
    <div className="flex flex-col h-full bg-surface-container-low" data-testid="requirements-pane">
      {backend === 'offline' && (
        <div className="px-3 py-1 text-caption font-medium text-warning bg-warning/10 border-b border-warning/30 shrink-0">
          {i18nT('feat_agent.k_53ddac06')}
        </div>
      )}

      <div className="flex-1 overflow-hidden min-h-0">
        <RequirementsView />
      </div>

      {agentTimeline && (
        <div
          data-testid="timeline-diff-dock"
          className="fixed bottom-8 left-4 right-4 z-40 max-h-[44vh] shadow-2xl rounded-cw-md flex flex-col"
        >
          <TimelineDiffView agentTimeline={agentTimeline} onDone={() => setAgentTimeline(null)} />
        </div>
      )}
    </div>
  );
}

export function AgentPanel() {
  useTranslation();
  return <RequirementsPane />;
}

function RequirementsView() {
  useTranslation();
  const status = useAgentStore((s) => s.requirementsStatus);
  const messages = useAgentStore((s) => s.requirementsMessages);
  const addMessage = useAgentStore((s) => s.addRequirementsMessage);
  const prependMessages = useAgentStore((s) => s.prependRequirementsMessages);
  const setMessages = useAgentStore((s) => s.setRequirementsMessages);
  const setStatus = useAgentStore((s) => s.setRequirementsStatus);
  const setBrief = useAgentStore((s) => s.setCreativeBrief);
  const setPlan = useAgentStore((s) => s.setProductionPlan);
  const setSession = useAgentStore((s) => s.setRequirementsSession);
  const setReviewMode = useAgentStore((s) => s.setReviewMode);
  const autoBusy = useAgentStore((s) => s.requirementsBusy);
  const requirementsSessionId = useAgentStore((s) => s.requirementsSessionId);

  const [topic, setTopic] = useState('');
  const [liveReasoning, setLiveReasoning] = useState('');
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [reasoningState, setReasoningState] = useState<ReasoningState>('idle');
  const [reasoningMeta, setReasoningMeta] = useState<ReasoningMeta>({});
  const [questions, setQuestions] = useState<TaskQuestionItem[]>([]);
  const [questionEvents, setQuestionEvents] = useState<TaskEvent[]>([]);
  const [hasEarlierMessages, setHasEarlierMessages] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [stageHint, setStageHint] = useState('');
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [intentPending, setIntentPending] = useState<PendingIntentState | null>(null);

  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds);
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

  const actions = useRequirementsActions({
    selectedClips,
    setLiveReasoning,
    setReasoningState,
    setReasoningMeta,
    setStageHint,
    setQuestions,
    setQuestionEvents,
    setIntentPending,
  });

  const busy = actions.manualBusy || autoBusy;
  const unified = isSessionTimelineEnabled();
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

  const scrollRef = useRef<HTMLDivElement>(null);
  const outerStickBottom = useRef(true);

  useEffect(() => {
    void actions.refreshQuestions(requirementsSessionId);
  }, [requirementsSessionId, actions.refreshQuestions]);

  // 任务运行或规划生成中低频轮询会话状态，确保终态及时恢复输入框
  // S4：对 brief/plan 做内容签名比对，未变化绝不调 setBrief/setPlan（杜绝每 5s 误触发 PUT /api/project）；
  //     且仅在 SSE 链接非 'live' 时按 latestSeq 增量补拉，严禁从 0 全量覆写。
  useEffect(() => {
    const sid = requirementsSessionId;
    if (!sid || !['pipeline_running', 'planning'].includes(String(status))) return undefined;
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
          const curState = useAgentStore.getState();
          const briefChanged = Boolean(
            s?.creative_brief && JSON.stringify(s.creative_brief) !== JSON.stringify(curState.creativeBrief),
          );
          const planChanged = Boolean(
            s?.production_plan && JSON.stringify(s.production_plan) !== JSON.stringify(curState.productionPlan),
          );
          if (!changed && !briefChanged && !planChanged) return;
          if (briefChanged && s?.creative_brief) setBrief(s.creative_brief);
          if (planChanged && s?.production_plan) setPlan(s.production_plan);
          if (changed) {
            setStatus(next as Parameters<typeof setStatus>[0]);
            useAgentStore.getState().setRequirementsBusy(false);
          }
          const tlStore = useSessionTimelineStore.getState();
          if (tlStore.link[sid] !== 'live') {
            void pullTimelineOnce(sid, tlStore.latestSeq[sid] ?? 0);
          }
          void actions.refreshQuestions(sid);
        } catch {
          /* ignore */
        }
      })();
    }, 5000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [requirementsSessionId, status, setBrief, setPlan, setStatus, actions.refreshQuestions]);

  // 切换会话时清理旧会话内存桶
  const prevSessionRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevSessionRef.current;
    if (prev && prev !== requirementsSessionId) {
      useSessionTimelineStore.getState().reset(prev);
    }
    prevSessionRef.current = requirementsSessionId;
  }, [requirementsSessionId]);

  const prevBusyRef = useRef(false);
  useEffect(() => {
    if (prevBusyRef.current && !busy && requirementsSessionId) {
      void actions.refreshQuestions(requirementsSessionId);
    }
    prevBusyRef.current = busy;
  }, [busy, requirementsSessionId, actions.refreshQuestions]);

  // 刷新/首次进入拉取最近消息页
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
        const oldest = local[0]?.id;
        const probe = await requirementsApi.messages(sid, { beforeId: oldest || '', limit: 1 });
        if (!alive) return;
        setHasEarlierMessages(Boolean(probe?.has_more) || Boolean(probe?.items?.length));
      } catch {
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

  useEffect(() => {
    if (draftLoaded) return;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftLoaded]);

  const lastMsgLen = messages.length ? messages[messages.length - 1].content.length : 0;
  useEffect(() => {
    if (unified) return;
    const el = scrollRef.current;
    if (!el || !outerStickBottom.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [unified, messages.length, busy, lastMsgLen]);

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
      if (sid && prompt) void actions.sendChat(sid, prompt);
      return;
    }
    if (event.action.type === 'select') {
      const value = text('value');
      if (sid && value) void actions.sendChat(sid, i18nT('feat_agent.k_f6a0e553', { v0: value }));
      return;
    }
    if (event.action.type === 'confirm') {
      if (busy) return;
      const isPlan = event.scope === 'plan';
      if (!isPlan && event.scope !== 'brief') return;
      const what = isPlan ? i18nT('feat_agent.k_ccf4bfa9') : i18nT('feat_agent.k_64d2e094');
      const next = isPlan ? i18nT('feat_agent.k_b7553072') : i18nT('feat_agent.k_584d7e12');
      const ok = typeof window === 'undefined'
        ? false
        : window.confirm(i18nT('feat_agent.k_43f02351', { v0: what, v1: next }));
      if (!ok) return;
      if (isPlan) void actions.confirmPlan();
      else void actions.confirmBrief();
    }
  };

  // R1-FE-1：监听 TaskFinishSummary「继续制作剩余 N 幕」按钮，向当前会话发起标准续跑指令
  useEffect(() => {
    const onResumeScenes = (ev: Event) => {
      const detail = (ev as CustomEvent<{ pendingSceneIds?: string[] }>).detail;
      const pending = Array.isArray(detail?.pendingSceneIds) ? detail.pendingSceneIds.filter(Boolean) : [];
      const sid = useAgentStore.getState().requirementsSessionId;
      if (!sid || pending.length === 0) return;
      const msg = i18nT('closeoutR1.resumeScenesPrompt', { v0: pending.join('、') });
      void actions.sendChat(sid, msg);
    };
    window.addEventListener('clipwright:resume-remaining-scenes', onResumeScenes);
    return () => window.removeEventListener('clipwright:resume-remaining-scenes', onResumeScenes);
  }, [actions]);

  return (
    <div className="flex flex-col h-full">
      <div
        ref={scrollRef}
        onScroll={unified ? undefined : (e) => {
          const el = e.currentTarget;
          outerStickBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 40;
        }}
        className={`flex-1 p-3 space-y-3 min-h-0 ${unified ? 'flex flex-col overflow-hidden' : 'overflow-y-auto'}`}
        data-testid="requirements-scroll"
        data-scroll-mode={unified ? 'inner' : 'outer'}
      >
        {!requirementsSessionId && messages.length === 0 && (
          <div className="bg-surface-container border border-outline-variant/40 rounded-cw-md p-3">
            <div className="flex items-center gap-2 mb-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <span className="text-body-sm font-medium text-on-surface">{i18nT('feat_agent.k_50523df2')}</span>
            </div>
            <p className="text-label-sm text-on-surface-variant leading-relaxed">
              {i18nT('feat_agent.k_7b704d92')} <b className="text-on-surface">{i18nT('feat_agent.k_64d2e094')}</b> {i18nT('feat_agent.k_070b525e')} <b className="text-on-surface">{i18nT('feat_agent.k_ccf4bfa9')}</b> {i18nT('feat_agent.k_73a47a57')}
            </p>
            <div className="mt-3">
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) void actions.startSession(topic);
                }}
                placeholder={i18nT('feat_agent.k_cd2f72b5')}
                className="w-full bg-surface-container rounded-cw-xs px-3 py-2 text-body-sm text-on-surface outline-none border border-outline-variant/30 focus:border-primary placeholder:text-on-surface-variant/50"
              />
              <Button size="sm" onClick={() => void actions.startSession(topic)} disabled={!topic.trim() || busy} className="mt-2 w-full">
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {i18nT('feat_agent.k_20548dad')}
              </Button>
              {/* R4-FE-1（#5）：对话空态上下文感知快捷指令模板 */}
              <div className="mt-2.5 pt-2 border-t border-outline-variant/20" data-testid="agent-empty-quick-prompts">
                <p className="text-[11px] text-on-surface-variant/75 mb-1.5">{i18nT('closeoutR4.emptyQuickLabel')}</p>
                <div className="flex flex-wrap gap-1.5">
                  {(() => {
                    const tl = useTimelineStore.getState().timeline;
                    const hasTimeline = Boolean(tl && (tl.tracks?.length ?? 0) > 0);
                    const hasCaptions = Boolean(tl?.tracks?.some((tr) => tr.kind === 'caption'));
                    const suggestions = hasTimeline
                      ? [
                        i18nT('closeoutR4.quickOptimizeHook'),
                        ...(hasCaptions ? [i18nT('closeoutR4.quickUnifySubtitles')] : []),
                        i18nT('closeoutR4.quickPolishPacing'),
                      ]
                      : [
                        i18nT('closeoutR4.quickPlan3Min'),
                        i18nT('closeoutR4.quickScriptOutline'),
                      ];
                    return suggestions.map((tpl) => (
                      <button
                        key={tpl}
                        type="button"
                        disabled={busy}
                        onClick={() => setTopic(tpl)}
                        className="rounded-cw-full border border-outline-variant/35 bg-surface px-2 py-0.5 text-[11px] text-on-surface-variant hover:border-primary hover:text-primary cursor-pointer disabled:opacity-40"
                      >
                        {tpl}
                      </button>
                    ));
                  })()}
                </div>
              </div>
              {loadRequirementsDraft() && (
                <button
                  type="button"
                  onClick={() => clearRequirementsDraft()}
                  className="text-caption text-on-surface-variant/50 hover:text-error cursor-pointer mt-1.5 block w-full text-center"
                >
                  {i18nT('feat_agent.k_6bd6c9c0')}
                </button>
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
              key={requirementsSessionId}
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
              onAnswerQuestion={async (a) => { await actions.answerRequirementQuestion(a); }}
              onRetryMessage={(msg) => { if (requirementsSessionId) void actions.sendChat(requirementsSessionId, msg); }}
              renderContent={(it) => {
                const m = timelineItemAsMessage(it);
                return (
                  <div data-testid="unified-item-message" data-role={m.role} data-seq={it.seq}>
                    <RequirementsBubble
                      m={m}
                      busy={busy}
                      onConfirmBrief={actions.confirmBrief}
                      onConfirmPlan={actions.confirmPlan}
                      onReview={setReviewMode}
                      onGenUIAction={onGenUIAction}
                    />
                  </div>
                );
              }}
              renderReport={(it) => {
                if (it.meta?.kind === 'audio_strategy_decided' && it.meta?.audio_strategy && typeof it.meta.audio_strategy === 'object') {
                  return (
                    <div data-testid="timeline-item-audio-strategy" data-seq={it.seq} className="px-1 py-1">
                      <AudioStrategyCard
                        strategy={it.meta.audio_strategy as AudioStrategyDecision}
                        busy={busy}
                        onOverride={(prompt) => {
                          if (requirementsSessionId) void actions.sendChat(requirementsSessionId, prompt);
                        }}
                      />
                    </div>
                  );
                }
                if (!isBriefItem(it)) return null;
                return (
                  <div data-testid="timeline-item-report" data-seq={it.seq}>
                    <RequirementsBubble
                      m={{ ...timelineItemAsMessage(it), content: '', creative_brief: it.content as RequirementMessage['creative_brief'] }}
                      busy={busy}
                      onConfirmBrief={actions.confirmBrief}
                      onConfirmPlan={actions.confirmPlan}
                      onReview={setReviewMode}
                      onGenUIAction={onGenUIAction}
                    />
                  </div>
                );
              }}
              renderPlan={(it) => (
                <div data-testid="timeline-item-plan" data-seq={it.seq}>
                  <RequirementsBubble
                    m={{ ...timelineItemAsMessage(it), content: '', production_plan: it.content as RequirementMessage['production_plan'] }}
                    busy={busy}
                    onConfirmBrief={actions.confirmBrief}
                    onConfirmPlan={actions.confirmPlan}
                    onReview={setReviewMode}
                    onGenUIAction={onGenUIAction}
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
            onConfirmBrief={actions.confirmBrief}
            onConfirmPlan={actions.confirmPlan}
            onReview={setReviewMode}
            onGenUIAction={onGenUIAction}
          />
        ))}

        {!unified && (busy || !!liveReasoning) && (!messages.some((m) => m.streaming) || !!liveReasoning || reasoningState !== 'pending') && (
          <div className="px-3 text-label-sm text-on-surface-variant" data-testid="live-thinking-strip">
            <div className="flex items-center gap-2">
              <Loader2 className="w-3 h-3 animate-spin text-primary" />
              {liveReasoning ? (
                <button
                  type="button"
                  data-testid="live-thinking-toggle"
                  className="hover:text-on-surface"
                  onClick={() => setReasoningOpen((v) => !v)}
                  aria-expanded={reasoningOpen}
                >
                  {i18nT('feat_agent.k_58572ec4')}{liveReasoning.length.toLocaleString()} {i18nT('persona.k_83442815')} {reasoningOpen ? ' ▴' : ' ▾'}
                </button>
              ) : reasoningState === 'unsupported' ? (
                <span data-testid="live-thinking-unsupported">
                  {reasoningMeta.reason === 'phase_not_streaming'
                    ? i18nT('feat_agent.k_084e22a8')
                    : i18nT('feat_agent.k_146244be')}
                </span>
              ) : reasoningState === 'fallback' ? (
                <span data-testid="live-thinking-fallback" title={reasoningMeta.detail || ''}>
                  {i18nT('feat_agent.k_343cb1da')}
                </span>
              ) : (
                <span data-testid="live-thinking-pending">{busyLabel}</span>
              )}
            </div>
            {reasoningOpen && liveReasoning && (
              <pre
                data-testid="live-reasoning"
                className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-cw-sm bg-surface-container p-2 text-caption"
              >
                {liveReasoning}
              </pre>
            )}
          </div>
        )}
      </div>

      {!unified && questionEvents.some((e) => e.type === 'thinking') && !(busy && liveReasoning) && (
        <div className="shrink-0 border-t border-outline-variant/20" data-testid="requirements-thinking-history">
          <ThinkingDisclosure events={questionEvents} />
        </div>
      )}

      {!unified && questions.length > 0 && (
        <div className="shrink-0 border-t border-outline-variant/20 px-3 py-2" data-testid="requirements-question-host">
          <TaskQuestionCard
            events={questionEvents}
            questions={questions.filter((q) => (q.status ?? 'pending') === 'pending')}
            askerLabel={i18nT('feat_agent.k_1ae0536c')}
            onSubmit={actions.answerRequirementQuestion}
          />
        </div>
      )}

      {requirementsSessionId && ['pipeline_running', 'planning'].includes(status) && (
        <div className="shrink-0 border-t border-outline-variant/20 p-3" data-testid="requirements-running-bar">
          <div className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            <span className="text-caption text-on-surface-variant">
              {i18nT('feat_agent.k_f581a85a')}{status === 'planning' ? i18nT('feat_agent.k_1bc86175') : i18nT('feat_agent.k_fe0db3e4')}）…
            </span>
            <button
              type="button"
              data-testid="requirements-stop"
              disabled={actions.stopping}
              onClick={() => void actions.stopRunningTask(requirementsSessionId)}
              className="ml-auto flex items-center gap-1 rounded-cw-sm border border-error/50 px-2.5 py-1 text-caption text-error hover:bg-error/10 disabled:opacity-50"
            >
              {actions.stopping ? <Loader2 className="h-3 w-3 animate-spin" /> : <Square className="h-3 w-3" />}
              {actions.stopping ? i18nT('feat_agent.k_b5826da4') : i18nT('feat_agent.k_c57181ba')}
            </button>
          </div>
          <p className="mt-1 text-caption text-on-surface-variant/60">
            {i18nT('feat_agent.k_732ea05e')}
          </p>
        </div>
      )}

      {requirementsSessionId && !['pipeline_running', 'planning'].includes(status) && (
        <ComposerBar
          busy={busy}
          selectedClips={selectedClips}
          intentPending={intentPending}
          onConfirmIntent={(pending, answers) => {
            setIntentPending(null);
            void actions.applyIntent(pending.sid, pending.message, pending.preview, answers, pending.selection);
          }}
          onCancelIntent={() => {
            setIntentPending(null);
            addMessage({
              id: uid('m'),
              role: 'assistant',
              timestamp: new Date().toISOString(),
              content: i18nT('feat_agent.k_8c12d10f'),
            });
          }}
          onSendChat={(sid, msg, files, refs) => void actions.sendChat(sid, msg, files, refs)}
          onSendEdit={(sid, msg) => void actions.sendEdit(sid, msg)}
          onCancelInFlight={actions.cancelInFlight}
          onUploadFile={(f) => void actions.handleUploadFile(f)}
        />
      )}
    </div>
  );
}

export function demoBrief(topic: string) {
  return {
    title: `《${topic}》`,
    overview: i18nT('feat_agent.k_0091eddd', { v0: topic }),
    target_audience: i18nT('feat_agent.k_7c57fef1'),
    core_message: i18nT('feat_agent.k_f5277e98', { v0: topic }),
    style_direction: i18nT('feat_agent.k_17cf15f1'),
    structure_suggestion: i18nT('feat_agent.k_c55ea181'),
    duration_estimate: i18nT('feat_agent.k_7aa2bd23'),
    key_elements: [i18nT('feat_agent.k_d281bfcc'), i18nT('settingsPanels.k_65b15b94'), i18nT('feat_agent.k_702b3dff')],
    special_requirements: [],
  };
}
