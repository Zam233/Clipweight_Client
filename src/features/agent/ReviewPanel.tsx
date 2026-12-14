import { useState, useRef, useCallback, useEffect } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { confirmBriefAction, confirmPlanAction } from './confirmActions';
import { useAgentStore } from '@/stores/agentStore';
import { requirementsApi, projectSubtitlesApi } from '@/services/api';
import { fontApi, type FontCheckResult } from '@/services/api/font';
import type { PlanQuote, VisualDirection } from '@/services/api/requirements';
import { evaluateWcagAA } from '@/lib/colorContrast';
import { Button } from '@/components/ui';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';
import { Markdown } from '@/components/shared/Markdown';
import { uid } from '@/lib/utils';
import { asText, textList } from '@/lib/render';
import { PlanReviewPanel, type PlanView } from '@/features/plan/PlanReviewPanel';
import { SubtitleChapterSettingsPanel } from '@/features/subtitles/SubtitleChapterSettingsPanel';
import { HarnessPlanSummary } from '@/features/harness-entry/HarnessPlanSummary';
import {
  DEFAULT_CHAPTER_CONFIG,
  DEFAULT_SUBTITLE_CONFIG,
  type ChapterProductionConfig,
  type SubtitleProductionConfig,
} from '@/types/timeline';
import { DisplaySpecsBlock } from '@/features/genui/DisplaySpecsBlock';
import { toast } from '@/stores/toastStore';
import { MessageSquare, ThumbsDown, ThumbsUp, X, Send, Check, Loader2, ChevronLeft, Save, Sparkles, Clock } from 'lucide-react';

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
  const [savingPatch, setSavingPatch] = useState(false);
  const [planDirty, setPlanDirty] = useState(false);
  const [editedPlanView, setEditedPlanView] = useState<PlanView | null>(planView ?? null);
  const isPlanReview = Boolean(planMarkdown || planView || plan);
  const planObj = (plan && typeof plan === 'object' ? (plan as Record<string, unknown>) : null);
  const initialVd = (planObj?.visual_direction as VisualDirection | undefined) ?? {};
  const [visualDir, setVisualDir] = useState<VisualDirection>({
    animation_style: initialVd.animation_style || 'editorial_clean',
    motion_intensity: initialVd.motion_intensity || 'moderate',
    transition_preference: initialVd.transition_preference || 'fade',
    color_palette: {
      primary: initialVd.color_palette?.primary || '#4F6BED',
      accent: initialVd.color_palette?.accent || '#F59E0B',
      surface: initialVd.color_palette?.surface || '#0E101A',
      caption_text: initialVd.color_palette?.caption_text || '#FFFFFF',
    },
    typography: {
      heading_font: initialVd.typography?.heading_font || 'Noto Sans SC',
      caption_font: initialVd.typography?.caption_font || 'Noto Sans SC',
    },
  });
  const [fontChecks, setFontChecks] = useState<Record<string, FontCheckResult>>({});
  const [quote, setQuote] = useState<PlanQuote | null>(
    (planObj?.quote as PlanQuote | undefined) ?? null,
  );
  const [subtitleCfg, setSubtitleCfg] = useState<SubtitleProductionConfig>({
    ...DEFAULT_SUBTITLE_CONFIG,
    ...((planObj?.subtitle_config as Partial<SubtitleProductionConfig> | undefined) ?? {}),
  });
  const [chapterCfg, setChapterCfg] = useState<ChapterProductionConfig>({
    ...DEFAULT_CHAPTER_CONFIG,
    ...((planObj?.chapter_config as Partial<ChapterProductionConfig> | undefined) ?? {}),
  });
  useModalKeybindingGuard(true);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isPlanReview) return;
    const hFont = String(visualDir.typography?.heading_font || '').trim();
    const cFont = String(visualDir.typography?.caption_font || '').trim();
    const targets = Array.from(new Set([hFont, cFont].filter(Boolean)));
    if (!targets.length) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      void fontApi.checkBatch(targets).then((res) => {
        if (!alive) return;
        const map: Record<string, FontCheckResult> = {};
        for (const item of res.results) {
          map[item.requested] = item;
        }
        setFontChecks(map);
      }).catch(() => {});
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [isPlanReview, visualDir.typography?.heading_font, visualDir.typography?.caption_font]);

  useEffect(() => {
    if (!isPlanReview || !sessionId) return;
    let alive = true;
    void requirementsApi.getPlanQuote(sessionId).then((res) => {
      if (alive && res?.quote) setQuote(res.quote);
    }).catch(() => {});
    return () => { alive = false; };
  }, [isPlanReview, sessionId]);

  const savePlanPatch = useCallback(async () => {
    if (!sessionId || !isPlanReview) return true;
    setSavingPatch(true);
    try {
      const scenePatches = (editedPlanView?.sections ?? []).map((s, idx) => ({
        index: idx,
        scene_id: s.id,
        title: s.name,
        duration_sec: Math.max(0.5, Number((s.t1 ?? 0) - (s.t0 ?? 0))),
        ...(s.style_override ? { style_override: s.style_override } : {}),
      }));
      const res = await requirementsApi.patchPlan(sessionId, {
        visual_direction: visualDir,
        transition_style: visualDir.transition_preference,
        scene_patches: scenePatches,
      });
      await projectSubtitlesApi.patchPlanSubtitleChapter(sessionId, {
        subtitle_config: subtitleCfg,
        chapter_config: chapterCfg,
      });
      if (res.production_plan) {
        setPlan({
          ...(res.production_plan as Record<string, unknown>),
          subtitle_config: subtitleCfg,
          chapter_config: chapterCfg,
        } as never);
      }
      if (res.quote) setQuote(res.quote);
      setPlanDirty(false);
      toast(i18nT('planReview.patchSaved'), 'success');
      return true;
    } catch {
      toast(i18nT('planReview.patchFailed'), 'error');
      return false;
    } finally {
      setSavingPatch(false);
    }
  }, [sessionId, isPlanReview, editedPlanView, visualDir, subtitleCfg, chapterCfg, setPlan]);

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
    if (isPlanReview && planDirty) {
      const ok = await savePlanPatch();
      if (!ok) {
        setConfirming(false);
        return;
      }
    }
    useAgentStore.getState().setRequirementsBusy(true);
    // 立即关闭审阅界面并清理标注——LLM 生成转入后台执行，UI 不被阻塞
    onBack();
    useAgentStore.getState().clearAnnotations();
    let keepBusyAsync = false;
    try {
      if (planMarkdown) {
        await confirmPlanAction({ sessionId });
      } else {
        keepBusyAsync = await confirmBriefAction({ sessionId });
      }
    } finally {
      if (!keepBusyAsync) {
        useAgentStore.getState().setRequirementsBusy(false);
      }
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
          {isPlanReview && planDirty && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void savePlanPatch()}
              disabled={savingPatch || confirming}
              data-testid="review-save-patch"
            >
              {savingPatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {i18nT('planReview.savePatch')}
            </Button>
          )}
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
          {isPlanReview && quote && (
            <div
              data-testid="plan-quote-banner"
              className="mb-4 rounded-cw-md border border-primary/25 bg-primary/5 px-3 py-2.5 text-caption"
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1 font-semibold text-on-surface">
                  <Clock className="w-3.5 h-3.5 text-primary" />
                  {i18nT('planReview.quoteTitle')}
                </span>
                <span className="text-on-surface-variant">
                  {i18nT('planReview.quoteCounts', {
                    v0: quote.scene_count,
                    v1: quote.shot_count,
                  })}
                </span>
                <span className="font-mono text-on-surface">
                  {i18nT('planReview.quoteWall', {
                    v0: Math.max(1, Math.round(quote.estimated_wall_sec_min / 60)),
                    v1: Math.max(1, Math.round(quote.estimated_wall_sec_max / 60)),
                  })}
                </span>
                {quote.estimated_cost_usd_max > 0 ? (
                  <span className="font-mono text-primary">
                    ${quote.estimated_cost_usd_min.toFixed(3)} – ${quote.estimated_cost_usd_max.toFixed(3)}
                  </span>
                ) : (
                  <span className="text-on-surface-variant/80">
                    {i18nT('planReview.quoteCostUnknown')}
                  </span>
                )}
              </div>
              {quote.unknown_cost_items.length > 0 && (
                <p className="mt-1 text-[11px] text-on-surface-variant/75">
                  {i18nT('planReview.quoteUnknownItems', { v0: quote.unknown_cost_items.join(', ') })}
                </p>
              )}
            </div>
          )}
          {isPlanReview && (
            <div
              data-testid="plan-visual-direction-card"
              className="mb-4 rounded-cw-md border border-outline-variant/30 bg-surface-container p-3 space-y-2.5"
            >
              <div className="flex items-center gap-1.5 text-label-sm font-semibold text-on-surface">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                <span>{i18nT('planReview.visualDirectionTitle')}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-caption">
                <label className="space-y-1">
                  <span className="text-on-surface-variant block">{i18nT('planReview.animationStyle')}</span>
                  <select
                    value={visualDir.animation_style || 'editorial_clean'}
                    onChange={(e) => {
                      setVisualDir((v) => ({ ...v, animation_style: e.target.value }));
                      setPlanDirty(true);
                    }}
                    className="w-full rounded-cw-xs border border-outline-variant/40 bg-surface px-2 py-1 text-caption text-on-surface"
                  >
                    <option value="editorial_clean">editorial_clean</option>
                    <option value="kinetic_typo">kinetic_typo</option>
                    <option value="infographic_data">infographic_data</option>
                    <option value="meme_fast_cut">meme_fast_cut</option>
                    <option value="cinematic_minimal">cinematic_minimal</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-on-surface-variant block">{i18nT('planReview.motionIntensity')}</span>
                  <select
                    value={visualDir.motion_intensity || 'moderate'}
                    onChange={(e) => {
                      setVisualDir((v) => ({ ...v, motion_intensity: e.target.value }));
                      setPlanDirty(true);
                    }}
                    className="w-full rounded-cw-xs border border-outline-variant/40 bg-surface px-2 py-1 text-caption text-on-surface"
                  >
                    <option value="subtle">subtle</option>
                    <option value="moderate">moderate</option>
                    <option value="high">high</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-on-surface-variant block">{i18nT('planReview.transitionPref')}</span>
                  <select
                    value={visualDir.transition_preference || 'fade'}
                    onChange={(e) => {
                      setVisualDir((v) => ({ ...v, transition_preference: e.target.value }));
                      setPlanDirty(true);
                    }}
                    className="w-full rounded-cw-xs border border-outline-variant/40 bg-surface px-2 py-1 text-caption text-on-surface"
                  >
                    <option value="fade">fade</option>
                    <option value="cut">cut</option>
                    <option value="crossfade">crossfade</option>
                    <option value="wipe">wipe</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-caption">
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-on-surface-variant">{i18nT('planReview.primaryColor')}</span>
                  <input
                    type="color"
                    value={visualDir.color_palette?.primary || '#4F6BED'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVisualDir((v) => ({
                        ...v,
                        color_palette: { ...(v.color_palette || {}), primary: val },
                      }));
                      setPlanDirty(true);
                    }}
                    className="h-5 w-7 cursor-pointer rounded border border-outline-variant/40 bg-transparent"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-on-surface-variant">{i18nT('planReview.accentColor')}</span>
                  <input
                    type="color"
                    value={visualDir.color_palette?.accent || '#F59E0B'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVisualDir((v) => ({
                        ...v,
                        color_palette: { ...(v.color_palette || {}), accent: val },
                      }));
                      setPlanDirty(true);
                    }}
                    className="h-5 w-7 cursor-pointer rounded border border-outline-variant/40 bg-transparent"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-on-surface-variant">{i18nT('closeoutR2.captionColor')}</span>
                  <input
                    type="color"
                    data-testid="vd-caption-color"
                    value={visualDir.color_palette?.caption_text || '#FFFFFF'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVisualDir((v) => ({
                        ...v,
                        color_palette: { ...(v.color_palette || {}), caption_text: val },
                      }));
                      setPlanDirty(true);
                    }}
                    className="h-5 w-7 cursor-pointer rounded border border-outline-variant/40 bg-transparent"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-on-surface-variant">{i18nT('closeoutR2.surfaceColor')}</span>
                  <input
                    type="color"
                    data-testid="vd-surface-color"
                    value={visualDir.color_palette?.surface || '#0E101A'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVisualDir((v) => ({
                        ...v,
                        color_palette: { ...(v.color_palette || {}), surface: val },
                      }));
                      setPlanDirty(true);
                    }}
                    className="h-5 w-7 cursor-pointer rounded border border-outline-variant/40 bg-transparent"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 flex-1 min-w-[140px]">
                  <span className="text-on-surface-variant shrink-0">{i18nT('planReview.headingFont')}</span>
                  <input
                    type="text"
                    data-testid="vd-heading-font"
                    value={asText(visualDir.typography?.heading_font || 'Noto Sans SC')}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVisualDir((v) => ({
                        ...v,
                        typography: { ...(v.typography || {}), heading_font: val },
                      }));
                      setPlanDirty(true);
                    }}
                    className="w-full rounded-cw-xs border border-outline-variant/40 bg-surface px-2 py-0.5 text-caption text-on-surface"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 flex-1 min-w-[140px]">
                  <span className="text-on-surface-variant shrink-0">{i18nT('closeoutR2.captionFont')}</span>
                  <input
                    type="text"
                    data-testid="vd-caption-font"
                    value={asText(visualDir.typography?.caption_font || 'Noto Sans SC')}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVisualDir((v) => ({
                        ...v,
                        typography: { ...(v.typography || {}), caption_font: val },
                      }));
                      setPlanDirty(true);
                    }}
                    className="w-full rounded-cw-xs border border-outline-variant/40 bg-surface px-2 py-0.5 text-caption text-on-surface"
                  />
                </label>
              </div>
              {(() => {
                const surfaceHex = visualDir.color_palette?.surface || '#0E101A';
                const captionHex = visualDir.color_palette?.caption_text || '#FFFFFF';
                const primaryHex = visualDir.color_palette?.primary || '#4F6BED';
                const captionWcag = evaluateWcagAA(captionHex, surfaceHex, 4.5);
                const primaryWcag = evaluateWcagAA(primaryHex, surfaceHex, 3.0);
                const hFont = asText(visualDir.typography?.heading_font || 'Noto Sans SC');
                const cFont = asText(visualDir.typography?.caption_font || 'Noto Sans SC');
                const hCheck = fontChecks[hFont];
                const cCheck = fontChecks[cFont];
                return (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-outline-variant/20 text-[11px]">
                    {captionWcag && (
                      <span
                        data-testid="wcag-caption-badge"
                        className={captionWcag.pass
                          ? 'rounded-full bg-primary/15 px-2 py-0.5 font-mono text-primary'
                          : 'rounded-full bg-warning/20 px-2 py-0.5 font-mono text-warning'}
                      >
                        {captionWcag.pass
                          ? i18nT('closeoutR2.wcagCaptionPass', { v0: captionWcag.ratio.toFixed(1) })
                          : i18nT('closeoutR2.wcagCaptionWarn', { v0: captionWcag.ratio.toFixed(1) })}
                      </span>
                    )}
                    {primaryWcag && (
                      <span
                        data-testid="wcag-primary-badge"
                        className={primaryWcag.pass
                          ? 'rounded-full bg-primary/15 px-2 py-0.5 font-mono text-primary'
                          : 'rounded-full bg-warning/20 px-2 py-0.5 font-mono text-warning'}
                      >
                        {primaryWcag.pass
                          ? i18nT('closeoutR2.wcagPrimaryPass', { v0: primaryWcag.ratio.toFixed(1) })
                          : i18nT('closeoutR2.wcagPrimaryWarn', { v0: primaryWcag.ratio.toFixed(1) })}
                      </span>
                    )}
                    <span
                      className="rounded border border-outline-variant/30 px-2 py-0.5 text-on-surface"
                      style={{ fontFamily: `"${cFont}", "${hFont}", sans-serif`, backgroundColor: surfaceHex, color: captionHex }}
                      data-testid="vd-font-preview"
                    >
                      {i18nT('closeoutR2.fontSample')}
                    </span>
                    {hCheck && hCheck.fallback_used && (
                      <span className="text-warning" data-testid="vd-font-fallback-hint">
                        {i18nT('closeoutR2.fontFallbackHint', {
                          v0: asText(hCheck.requested),
                          v1: asText(hCheck.resolved_name),
                        })}
                      </span>
                    )}
                    {cCheck && cCheck.fallback_used && cFont !== hFont && (
                      <span className="text-warning" data-testid="vd-caption-font-fallback-hint">
                        {i18nT('closeoutR2.fontFallbackHint', {
                          v0: asText(cCheck.requested),
                          v1: asText(cCheck.resolved_name),
                        })}
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
          {isPlanReview && (
            <div className="mb-4" data-testid="plan-harness-summary-section">
              <HarnessPlanSummary />
            </div>
          )}
          {isPlanReview && (
            <div className="mb-4" data-testid="plan-subtitle-chapter-section">
              <SubtitleChapterSettingsPanel
                mode="plan"
                subtitleConfig={subtitleCfg}
                chapterConfig={chapterCfg}
                visualStyleBg={visualDir.color_palette?.surface || '#0D1B14'}
                onChangeSubtitle={(patch) => {
                  setSubtitleCfg((prev) => ({ ...prev, ...patch }));
                  setPlanDirty(true);
                }}
                onChangeChapter={(patch) => {
                  setChapterCfg((prev) => ({ ...prev, ...patch }));
                  setPlanDirty(true);
                }}
              />
            </div>
          )}
          {planView && (
            <div className="mb-4">
              <PlanReviewPanel
                plan={planView}
                brief={(brief as unknown as Record<string, unknown>) ?? undefined}
                onChange={(next) => {
                  setEditedPlanView(next);
                  setPlanDirty(true);
                }}
                hideConfirm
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
