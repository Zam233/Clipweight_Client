import { useState, useRef, useCallback } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { applyProceedResult } from './proceedResult';
import { useAgentStore } from '@/stores/agentStore';
import { requirementsApi } from '@/services/api';
import { useProjectStore } from '@/stores/projectStore';
import { useTaskStore } from '@/stores/taskStore';
import { Button } from '@/components/ui';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';
import { Markdown } from '@/components/shared/Markdown';
import { resolveMessageAttachments } from './requirementsAttachments';
import { uid } from '@/lib/utils';
import { asText, textList } from '@/lib/render';
import { PlanReviewPanel, type PlanView } from '@/features/plan/PlanReviewPanel';
import { DisplaySpecsBlock } from '@/features/genui/DisplaySpecsBlock';
import { MessageSquare, ThumbsDown, ThumbsUp, X, Send, Check, Loader2, ChevronLeft } from 'lucide-react';

interface ReviewPanelProps {
  brief?: NonNullable<ReturnType<typeof useAgentStore.getState>['creativeBrief']> | null;
  planMarkdown?: string;
  /** F-06：结构化规划（有则渲染双栏确认视图；无则保持旧的 markdown 只读视图） */
  planView?: PlanView | null;
  /** 规划书对象（只读渲染其中的 display_specs；确认前最后一屏不提供动作） */
  plan?: unknown;
  onBack: () => void;
}

type AnnType = 'comment' | 'dislike' | 'like';

export function ReviewPanel({ brief, planMarkdown, planView, plan, onBack }: ReviewPanelProps) {
  useTranslation();
  const navigate = useNavigate();
  const addAnnotation = useAgentStore((s) => s.addAnnotation);
  const removeAnnotation = useAgentStore((s) => s.removeAnnotation);
  const annotations = useAgentStore((s) => s.annotations);
  const setStatus = useAgentStore((s) => s.setRequirementsStatus);
  const setBrief = useAgentStore((s) => s.setCreativeBrief);
  const setPlan = useAgentStore((s) => s.setProductionPlan);
  const sessionId = useAgentStore((s) => s.requirementsSessionId);
  const addMessage = useAgentStore((s) => s.addRequirementsMessage);

  const [selText, setSelText] = useState('');
  const [toolbarPos, setToolbarPos] = useState<{ x: number; y: number } | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [showComment, setShowComment] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useModalKeybindingGuard(true);
  const contentRef = useRef<HTMLDivElement>(null);

  const onSelection = useCallback(() => {
    // 评注输入弹层打开时，忽略冒泡上来的 keyup/mouseup，避免清空 toolbarPos 导致输入框被卸载
    if (showComment) return;
    const sel = window.getSelection();
    const txt = sel?.toString().trim();
    if (!txt || txt.length < 2) { setToolbarPos(null); setSelText(''); return; }
    const range = sel?.getRangeAt(0);
    if (!range) return;
    const rect = range.getBoundingClientRect();
    setSelText(txt);
    setToolbarPos({ x: rect.left + rect.width / 2, y: rect.top - 8 });
    setShowComment(false);
  }, [showComment]);

  const addAnn = (type: AnnType) => {
    if (!selText) return;
    if (type === 'comment') {
      setShowComment(true);
      return;
    }
    addAnnotation({ type, text: selText });
    setToolbarPos(null);
    setSelText('');
  };

  const submitComment = () => {
    addAnnotation({ type: 'comment', text: selText, note: commentInput || undefined });
    setToolbarPos(null);
    setSelText('');
    setShowComment(false);
    setCommentInput('');
  };

  const sendFeedback = async () => {
    if (annotations.length === 0 || !sessionId) return;
    setSubmitting(true);
    const lines = annotations.map((a) => {
      const tag = a.type === 'dislike' ? i18nT('feat_agent.k_83580598') : a.type === 'like' ? i18nT('feat_agent.k_8c6d1aa9') : `[${a.type || i18nT('feat_agent.k_42a36e94')}]`;
      const note = a.note ? ` — ${a.note}` : '';
      return `${tag}「${a.text}」${note}`;
    });
    const msg = i18nT('feat_agent.k_1ea869e7', { v0: lines.join('\n') });
    addMessage({ id: uid('m'), role: 'user', content: msg, timestamp: new Date().toISOString() });
    try {
      const res = await requirementsApi.chat({ session_id: sessionId, message: msg });
      const newBrief = res.creative_brief ?? null;
      const newPlan = res.production_plan ?? null;
      const st = res.status as string | undefined;
      // Only reset brief during gathering/brief_ready; preserve it after confirmation
      if (newBrief && (st === 'gathering' || st === 'brief_ready')) { setBrief(newBrief); setStatus('brief_ready'); }
      if (newPlan) { setPlan(newPlan); setStatus('plan_ready'); }
      addMessage({ id: uid('m'), role: 'assistant', content: res.reply ?? i18nT('feat_agent.k_058f12ea'),
        timestamp: new Date().toISOString(),
        creative_brief: (st === 'gathering' || st === 'brief_ready') ? newBrief : null,
        production_plan: newPlan });
      useAgentStore.getState().clearAnnotations();
      onBack();
    } catch (e) {
      // B14: 区分离线（网络层失败 → 演示文案）与真实请求失败（4xx/5xx → 提示重试）
      const code = (e as { code?: string })?.code;
      const hasResponse = Boolean((e as { response?: unknown })?.response);
      const isNetwork = code === 'ERR_NETWORK' || code === 'ECONNABORTED' || (!hasResponse && code !== undefined);
      if (isNetwork) {
        addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_879b04dd') });
        onBack();
      } else {
        addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_acc0f034') });
      }
    } finally { setSubmitting(false); }
  };

  const confirm = async () => {
    // 防双击并发：同一时刻只允许一次确认，避免产生两条回复/两次管线启动
    if (confirming) return;
    setConfirming(true);
    useAgentStore.getState().setRequirementsBusy(true);
    // 立即关闭审阅界面并清理标注——LLM 生成转入后台执行，UI 不被阻塞
    onBack();
    useAgentStore.getState().clearAnnotations();
    const st = useProjectStore.getState();
    try {
      if (planMarkdown) {
        // 轮71：与 AgentPanel.confirmPlan 统一走 /proceed（旧实现直连 /run-async，
        // 会话停在 plan_ready、animation_intents/素材源等 user_inputs 全部丢失）
        if (!sessionId) {
          setStatus('plan_ready');
          addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
            content: i18nT('feat_agent.k_2d8aacbf') });
          return;
        }
        setStatus('pipeline_running');
        useAgentStore.getState().setError(null);
        addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
          content: i18nT('feat_agent.k_91ef5bf1') });
        const res = await requirementsApi.proceed(
          sessionId,
          st.personaId ?? 'default',
          st.pluginId ?? 'knowledge_longform',
          // P8: dry-run 预览模式；后端 /proceed 会补齐超时公式与 owner/预算校验
          // P2-04: 踩点剪辑透传（用户开关 + BPM，extra_params 用户优先）
          {
            dry_run: st.dryRun,
            ...(st.cutOnBeat && st.beatBpm ? { cut_on_beat: true, bpm: st.beatBpm } : {}),
          },
          st.projectId ?? undefined,
        ) as { pipeline_id?: string; task_id?: string; workspace_root?: string };
        // 双轨（PRD workspace-prd §6.2）：agent_mode=on 时后端返回 task_id，
        // 必须跳 /task/{id} 走 Task 事件流；否则才挂老管线 SSE。
        const target = applyProceedResult(res);
        if (target?.mode === 'task') {
          // 与 AgentPanel 同一收口：新生产任务必须成为当前任务数据源。
          void useTaskStore.getState().load(target.id);
          useAgentStore.getState().updatePhase('structure', 5);
          // PRD §19.3：不跳页——任务在编辑器右侧的「任务运行」标签里就地跑（applyProceedResult 已开标签）
        } else if (target) {
          useAgentStore.getState().setPipelineId(target.id);
          useAgentStore.getState().updatePhase('structure', 5);
        }
      } else {
        setStatus('brief_confirmed');
        addMessage({ id: uid('m'), role: 'user', content: i18nT('feat_agent.k_f54f7d31'), timestamp: new Date().toISOString() });
        if (sessionId) {
          try {
            const res = await requirementsApi.chat({ session_id: sessionId, message: i18nT('feat_agent.k_f54f7d31') });
            const plan = res.production_plan ?? null;
            if (plan) { setPlan(plan); setStatus('plan_ready'); }
            // assistant 回复按统一附件规则挂载（规划书消息不再挂旧的创意简报，避免消息内容错配）
            const att = resolveMessageAttachments(res.status, null, plan);
            addMessage({ id: uid('m'), role: 'assistant', content: res.reply ?? i18nT('feat_agent.k_87c4822f'),
              timestamp: new Date().toISOString(), creative_brief: att.creative_brief, production_plan: att.production_plan });
          } catch {
            addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
              content: i18nT('feat_agent.k_f18f95d8') });
          }
        }
      }
    } catch {
      // 启动失败：回滚状态并提示，避免卡在 pipeline_running 无法重试（仅 plan 分支走此路径）
      setStatus('plan_ready');
      addMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(),
        content: i18nT('feat_agent.k_7203ae20') });
    } finally {
      useAgentStore.getState().setRequirementsBusy(false);
      setConfirming(false);
    }
  };

  return (
    <div className="flex flex-col h-full" onMouseUp={onSelection} onKeyUp={onSelection}>
      <div className="flex items-center gap-2 px-3 py-2 border-b border-outline-variant/20 shrink-0">
        <button onClick={onBack} className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-label-sm font-medium text-on-surface">
          {planMarkdown ? i18nT('feat_agent.k_d2dcd48d') : i18nT('feat_agent.k_a4d2c4f1')}
        </span>
        <div className="flex items-center gap-1.5 ml-auto">
          <Button size="sm" variant="outline" onClick={sendFeedback} disabled={submitting || annotations.length === 0}>
            {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {i18nT('feat_agent.k_abf1d3c4')} </Button>
          <Button size="sm" onClick={confirm} disabled={confirming}>
            {confirming ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            {i18nT('feat_agent.k_f07b229e')} </Button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <div ref={contentRef} className="flex-1 overflow-y-auto p-4 min-w-0 select-text text-body-sm leading-relaxed whitespace-pre-wrap bg-surface-container-low">
          {brief && !planMarkdown && (
            <div className="space-y-3">
              <h3 className="text-title-sm font-bold text-on-surface">{asText(brief.title)}</h3>
              {/* 审阅覆盖层的展示 spec：只读、不带动作（`hideActions`）。
                  理由：这是确认前的最后一屏，动作应当只有下面那一个确认按钮。 */}
              <DisplaySpecsBlock
                obj={brief}
                surface="brief"
                testId="review-brief-genui"
                hideActions
                className="pb-3 border-b border-outline-variant/20"
              />
              <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_cece1634')}</span>{asText(brief.overview)}</div>
              <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_17e4867e')}</span>{asText(brief.target_audience)}</div>
              <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_04ebdac0')}</span>{asText(brief.core_message)}</div>
              <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_08207cbf')}</span>{asText(brief.style_direction)}</div>
              <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_da442334')}</span>{asText(brief.structure_suggestion)}</div>
              <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_a3444a06')}</span>{asText(brief.duration_estimate)}</div>
              {textList(brief.key_elements).length > 0 && (
                <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_a8c98cd7')}</span>{textList(brief.key_elements).join('、')}</div>
              )}
              {textList(brief.special_requirements).length > 0 && (
                <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_9f3fd16f')}</span>{textList(brief.special_requirements).join('、')}</div>
              )}
              {brief.production_plan && (
                <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_e1e5d841')}</span>{asText(brief.production_plan)}</div>
              )}
              {brief.reference_style && (
                <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_e97de21e')}</span>{asText(brief.reference_style)}</div>
              )}
              {brief.bgm_requirement && (
                <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_691b9978')}</span>{asText(brief.bgm_requirement)}</div>
              )}
              {brief.era_background && (
                <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_196ffa54')}</span>{asText(brief.era_background)}</div>
              )}
              {brief.material_requirements && (
                <div className="pt-1 border-t border-outline-variant/10 space-y-1">
                  {asText(brief.material_requirements.type) && (
                    <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_2d1b1264')}</span>{asText(brief.material_requirements.type)}</div>
                  )}
                  {asText(brief.material_requirements.source) && (
                    <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_1a97dac2')}</span>{asText(brief.material_requirements.source)}</div>
                  )}
                  {asText(brief.material_requirements.preference) && (
                    <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_99a4180a')}</span>{asText(brief.material_requirements.preference)}</div>
                  )}
                </div>
              )}
              {brief.animation_style && (
                <div className="pt-1 border-t border-outline-variant/10 space-y-1">
                  {asText(brief.animation_style.style) && (
                    <div><span className="text-on-surface-variant">{i18nT('persona.k_e17b84b7')}</span>{asText(brief.animation_style.style)}</div>
                  )}
                  {asText(brief.animation_style.tone) && (
                    <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_da4516ac')}</span>{asText(brief.animation_style.tone)}</div>
                  )}
                </div>
              )}
              {brief.asset_ratio && (
                <div><span className="text-on-surface-variant">{i18nT('feat_agent.k_57167d83')}</span>{i18nT('feat_agent.k_ebdf5b66')} {asText(brief.asset_ratio.footage)} · MG {asText(brief.asset_ratio.mg)}</div>
              )}
            </div>
          )}
          <DisplaySpecsBlock
            obj={plan}
            surface="plan"
            testId="review-plan-genui"
            hideActions
            className="mb-4"
          />
          {planView && (
            <div className="mb-4">
              <PlanReviewPanel
                plan={planView}
                brief={(brief as unknown as Record<string, unknown>) ?? undefined}
                readOnly
              />
            </div>
          )}
          {planMarkdown && <Markdown text={planMarkdown} />}
        </div>

        <div className="w-[240px] shrink-0 border-l border-outline-variant/20 flex flex-col overflow-y-auto bg-surface-container p-3">
          <p className="text-label font-medium text-on-surface-variant mb-2">
            {i18nT('feat_agent.k_2df36f10')} {annotations.length}
          </p>
          {annotations.length === 0 && (
            <p className="text-caption text-on-surface-variant/50">{i18nT('feat_agent.k_e7388099')}</p>
          )}
          {annotations.map((a) => (
            <div key={a.id} className="bg-surface rounded-cw-xs border border-outline-variant/20 p-2 mb-1.5 text-label-sm group">
              <div className="flex items-start gap-1.5">
                <span className="shrink-0">
                  {a.type === 'comment' ? <MessageSquare className="w-3 h-3 text-primary" /> :
                   a.type === 'dislike' ? <ThumbsDown className="w-3 h-3 text-error" /> :
                   <ThumbsUp className="w-3 h-3 text-track-audio" />}
                </span>
                <span className="flex-1 break-all">
                  <span className="text-on-surface/60 line-clamp-2">「{a.text.slice(0, 60)}」</span>
                  {a.note && <span className="block text-primary mt-0.5">{a.note}</span>}
                </span>
                <button onClick={() => removeAnnotation(a.id)}
                  className="opacity-0 group-hover:opacity-100 text-on-surface-variant hover:text-error cursor-pointer shrink-0">
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {toolbarPos && !showComment && (
        <div className="fixed z-50 bg-surface-container-high border border-outline-variant/40 rounded-cw-md shadow-xl px-1.5 py-1 flex items-center gap-0.5"
          style={{
            left: Math.max(12, Math.min((typeof window !== 'undefined' ? window.innerWidth : 1280) - 220, toolbarPos.x - 60)),
            top: Math.max(12, Math.min((typeof window !== 'undefined' ? window.innerHeight : 800) - 56, toolbarPos.y - 40)),
          }}>
          <button onClick={() => addAnn('comment')}
            className="flex items-center gap-1 px-2 py-1 rounded-cw-xs text-label-sm text-on-surface-variant hover:text-primary hover:bg-primary/10 cursor-pointer">
            <MessageSquare className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_cf510562')} </button>
          <button onClick={() => addAnn('dislike')}
            className="flex items-center gap-1 px-2 py-1 rounded-cw-xs text-label-sm text-on-surface-variant hover:text-error hover:bg-error/10 cursor-pointer">
            <ThumbsDown className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_57d906e3')} </button>
          <button onClick={() => addAnn('like')}
            className="flex items-center gap-1 px-2 py-1 rounded-cw-xs text-label-sm text-on-surface-variant hover:text-track-audio hover:bg-track-audio/10 cursor-pointer">
            <ThumbsUp className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_e07f300d')} </button>
        </div>
      )}

      {toolbarPos && showComment && (
        <div className="fixed z-50 bg-surface-container-high border border-outline-variant/40 rounded-cw-md shadow-xl p-3 w-64"
          style={{
            left: Math.max(12, Math.min((typeof window !== 'undefined' ? window.innerWidth : 1280) - 272, toolbarPos.x - 130)),
            top: Math.max(12, Math.min((typeof window !== 'undefined' ? window.innerHeight : 800) - 140, toolbarPos.y - 60)),
          }}>
          <textarea value={commentInput} onChange={(e) => setCommentInput(e.target.value)}
            placeholder={i18nT('feat_agent.k_aff7dba3')} rows={2} autoFocus
            className="w-full bg-surface rounded-cw-xs border border-outline-variant/30 p-2 text-label-sm text-on-surface outline-none resize-none" />
          <div className="flex gap-1.5 mt-1.5">
            <Button size="sm" onClick={submitComment} className="flex-1">{i18nT('admin_videoEditor.k_94191ce2')}</Button>
            <Button size="sm" variant="outline" onClick={() => setShowComment(false)} className="flex-1">{i18nT('common.cancel')}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
