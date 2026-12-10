/**
 * 需求对话输入栏（WP-1.3 抽离）：
 * - 推理强度选择器（B5）
 * - 意图确认卡插槽（R6）
 * - 选区片段胶囊 + In/Out 范围胶囊 + 显式「选区编辑 / 普通对话」模式切换
 * - 附件上传、Enter / 点击发送均重置 textarea 高度、运行中提供停止按钮
 */
import { useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { MessageSquare, Paperclip, Send, Sparkles, Square, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { AnchoredPortal } from '@/components/ui/AnchoredPortal';
import { useAgentStore } from '@/stores/agentStore';
import { usePreviewStore } from '@/stores/previewStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useVisualCommentStore } from '@/stores/visualCommentStore';
import { asText } from '@/lib/render';
import { toast } from '@/stores/toastStore';
import type { Clip, ClipKind } from '@/types/timeline';
import type { ContextRefItem } from '@/services/api/requirements';
import { buildSelectionSnapshot, selectionHint, type SelectionSnapshot } from './selectionSnapshot';
import { IntentCard, type IntentPreview } from './IntentCard';
import {
  MentionPopover,
  collectTimelineMentionCandidates,
  extractActiveMentionQuery,
  type MentionCandidate,
} from './MentionPopover';

export type IntentPreviewPayload = {
  intent: string;
  intent_raw?: unknown;
  blocked: boolean;
  resolution?: {
    preview?: string[];
    affected_clip_ids?: string[];
    questions?: { code: string; text: string; options: { value: string; label: string }[]; op_index: number }[];
    problems?: string[];
  };
  problems?: { level: string; where: string; message: string }[];
};

export interface PendingIntentState {
  sid: string;
  message: string;
  preview: IntentPreviewPayload;
  selection: SelectionSnapshot;
}

export const toIntentCardData = (payload: IntentPreviewPayload): IntentPreview => ({
  intent: payload.intent,
  blocked: payload.blocked,
  preview: payload.resolution?.preview ?? [],
  affected_clip_ids: payload.resolution?.affected_clip_ids ?? [],
  questions: payload.resolution?.questions ?? [],
  problems: payload.resolution?.problems ?? [],
  hardProblems: payload.problems ?? [],
});

/** 选中素材标签的显示文案：文字/字幕取 text，否则 metadata.title 或 asset_id。 */
export function clipDisplayText(clip: Clip, kind: string): string {
  if ((kind === 'text' || kind === 'caption') && clip.text) return clip.text;
  if (clip.metadata && typeof clip.metadata.title === 'string') return clip.metadata.title as string;
  if (clip.asset_id) return clip.asset_id;
  return kind;
}

export interface ComposerBarProps {
  busy: boolean;
  selectedClips: Array<{ clip: Clip; kind: ClipKind }>;
  intentPending: PendingIntentState | null;
  onConfirmIntent: (pending: PendingIntentState, answers: Record<string, string>) => void;
  onCancelIntent: () => void;
  onSendChat: (sessionId: string, message: string, attachedFiles?: File[], contextRefs?: ContextRefItem[]) => void;
  onSendEdit: (sessionId: string, message: string) => void;
  onCancelInFlight: () => void;
  onUploadFile: (file: File) => void;
}

export function ComposerBar({
  busy,
  selectedClips,
  intentPending,
  onConfirmIntent,
  onCancelIntent,
  onSendChat,
  onSendEdit,
  onCancelInFlight,
  onUploadFile,
}: ComposerBarProps) {
  useTranslation();
  const [input, setInput] = useState('');
  // 选中片段时默认走「选区编辑」，但用户可显式切到「普通对话」避免误改片段
  const [forceChatMode, setForceChatMode] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const commentPillRef = useRef<HTMLButtonElement>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  // M3-FE-2：多图批量暂存队列（支持多选、拖拽、Ctrl+V 粘贴）
  const [stagedImages, setStagedImages] = useState<Array<{ id: string; file: File; previewUrl: string }>>([]);
  const [dragActive, setDragActive] = useState(false);
  // R4-FE-1（#5）：@显式上下文引用状态（候选仅在弹层打开时懒计算，0 额外重绘）
  const [contextRefs, setContextRefs] = useState<ContextRefItem[]>([]);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionTriggerStart, setMentionTriggerStart] = useState(-1);
  const [mentionCandidates, setMentionCandidates] = useState<MentionCandidate[]>([]);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [quickOpen, setQuickOpen] = useState(false);
  const stagedRef = useRef(stagedImages);
  stagedRef.current = stagedImages;

  useEffect(() => {
    return () => {
      stagedRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  const stageImageFiles = (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name));
    if (imgs.length === 0) return;
    setStagedImages((prev) => {
      const remaining = Math.max(0, 20 - prev.length);
      const next = imgs.slice(0, remaining).map((file, idx) => ({
        id: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      return [...prev, ...next];
    });
  };

  const removeStagedImage = (id: string) => {
    setStagedImages((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((x) => x.id !== id);
    });
  };

  const clearStagedImages = () => {
    setStagedImages((prev) => {
      prev.forEach((x) => URL.revokeObjectURL(x.previewUrl));
      return [];
    });
  };

  const reasoningEffort = useProjectStore((s) => s.reasoningEffort);
  const setReasoningEffort = useProjectStore((s) => s.setReasoningEffort);
  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds);
  const rangeStart = useSelectionStore((s) => s.rangeStart);
  const rangeEnd = useSelectionStore((s) => s.rangeEnd);
  const commentDrafts = useVisualCommentStore((s) => s.drafts);

  const effectiveEditMode = selectedClips.length > 0 && !forceChatMode;

  const selectMention = (item: MentionCandidate) => {
    setContextRefs((prev) =>
      prev.some((r) => r.kind === item.kind && r.id === item.id)
        ? prev
        : [...prev, { kind: item.kind, id: item.id, label: item.label }],
    );
    if (mentionTriggerStart >= 0) {
      setInput((prev) => `${prev.slice(0, mentionTriggerStart)}@${item.label} `);
    }
    setMentionOpen(false);
    setMentionTriggerStart(-1);
    setMentionIdx(0);
    textareaRef.current?.focus();
  };

  const quickTemplates = (() => {
    const tl = useTimelineStore.getState().timeline;
    const hasTimeline = Boolean(tl && (tl.tracks?.length ?? 0) > 0);
    const hasScenes = Boolean(tl && (tl.scenes?.length ?? 0) > 0);
    const hasCaptionTrack = Boolean(tl?.tracks?.some((tr) => tr.kind === 'caption'));
    const list: string[] = [];
    if (!hasTimeline) {
      list.push(i18nT('closeoutR4.quickPlan3Min'));
      list.push(i18nT('closeoutR4.quickScriptOutline'));
    } else {
      if (hasScenes) list.push(i18nT('closeoutR4.quickOptimizeHook'));
      if (hasCaptionTrack) list.push(i18nT('closeoutR4.quickUnifySubtitles'));
      list.push(i18nT('closeoutR4.quickPolishPacing'));
    }
    return list;
  })();

  const submitMessage = () => {
    const sid = useAgentStore.getState().requirementsSessionId;
    const hasDraftComments = useVisualCommentStore.getState().drafts.length > 0;
    const filesToSend = stagedImages.map((x) => x.file);
    const refsToSend = contextRefs.slice();
    if ((!input.trim() && !hasDraftComments && filesToSend.length === 0) || !sid || busy) return;
    const message = input.trim()
      || (hasDraftComments
        ? i18nT('visualComment.defaultSendMessage', {
          v0: useVisualCommentStore.getState().drafts.length,
        })
        : i18nT('composer.defaultImagesMessage', { v0: filesToSend.length }));
    setInput('');
    setCommentsOpen(false);
    setMentionOpen(false);
    setQuickOpen(false);
    setContextRefs([]);
    clearStagedImages();
    if (textareaRef.current) textareaRef.current.style.height = 'auto';

    // 有预览框选批注、批量待归幕图片或显式 @引用 时优先走对话/续跑流
    if (hasDraftComments || filesToSend.length > 0 || refsToSend.length > 0 || forceChatMode) {
      onSendChat(
        sid,
        message,
        filesToSend.length > 0 ? filesToSend : undefined,
        refsToSend.length > 0 ? refsToSend : undefined,
      );
      return;
    }

    // PRD W3.4：按有效选区路由（快照里真能在这条时间线找到的片段）
    const snap = buildSelectionSnapshot(
      useSelectionStore.getState().selectedClipIds,
      useTimelineStore.getState().timeline,
    );
    if (snap.ids.length > 0) {
      if (snap.truncated) toast(selectionHint(snap), 'info');
      onSendEdit(sid, message);
    } else {
      if (selectedClipIds.length > 0) {
        toast(i18nT('feat_agent.k_abe8a5a5'), 'info');
      }
      onSendChat(sid, message);
    }
  };

  // M1-FE-3：监听预览画布弹窗里的「立即发送」快捷事件
  useEffect(() => {
    const handler = () => {
      const sid = useAgentStore.getState().requirementsSessionId;
      const count = useVisualCommentStore.getState().drafts.length;
      if (!sid || busy || count === 0) return;
      const msg = input.trim() || i18nT('visualComment.defaultSendMessage', { v0: count });
      setInput('');
      setCommentsOpen(false);
      onSendChat(sid, msg);
    };
    window.addEventListener('clipwright:send-visual-comments', handler);
    return () => window.removeEventListener('clipwright:send-visual-comments', handler);
  }, [busy, input, onSendChat]);

  const hasContextPills =
    selectedClips.length > 0
    || (rangeStart != null && rangeEnd != null)
    || commentDrafts.length > 0
    || contextRefs.length > 0;

  return (
    <div
      className={`p-3 border-t shrink-0 transition-colors ${
        dragActive ? 'border-primary bg-primary/5' : 'border-outline-variant/20'
      }`}
      data-testid="composer-bar"
      onDragOver={(e) => {
        if (busy) return;
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (busy) return;
        const dropped = Array.from(e.dataTransfer?.files || []);
        const imgs = dropped.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name));
        const others = dropped.filter((f) => !imgs.includes(f));
        if (imgs.length > 0) stageImageFiles(imgs);
        if (others.length > 0) onUploadFile(others[0]);
      }}
    >
      {/* B5：推理强度入口 */}
      <div className="mb-2 flex items-center gap-2 flex-wrap">
        <label className="text-caption text-on-surface-variant/70" htmlFor="reasoning-effort">
          {i18nT('feat_agent.k_66778fde')}
        </label>
        <select
          id="reasoning-effort"
          data-testid="reasoning-effort"
          className="rounded-cw-sm border border-outline-variant/40 bg-surface-container px-2 py-1 text-caption text-on-surface"
          value={reasoningEffort}
          onChange={(e) => setReasoningEffort(e.target.value as '' | 'low' | 'medium' | 'high')}
        >
          <option value="">{i18nT('feat_agent.k_57029b9c')}</option>
          <option value="low">{i18nT('persona.k_b9ee259b')}</option>
          <option value="medium">{i18nT('persona.k_0869071c')}</option>
          <option value="high">{i18nT('persona.k_b096b3f5')}</option>
        </select>
        {reasoningEffort !== '' && (
          <span className="text-caption text-on-surface-variant/60">
            {i18nT('feat_agent.k_dc017a25')}
          </span>
        )}
        {selectedClips.length > 0 && (
          <div
            className="ml-auto flex items-center rounded-cw-xs border border-outline-variant/40 bg-surface-container p-0.5 text-caption"
            data-testid="composer-mode-switch"
          >
            <button
              type="button"
              data-composer-mode="edit"
              aria-pressed={effectiveEditMode}
              onClick={() => setForceChatMode(false)}
              className={`rounded-cw-xs px-1.5 py-0.5 cursor-pointer transition-colors ${
                effectiveEditMode ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {i18nT('feat_agent.modeSelectionEdit')}
            </button>
            <button
              type="button"
              data-composer-mode="chat"
              aria-pressed={!effectiveEditMode}
              onClick={() => setForceChatMode(true)}
              className={`rounded-cw-xs px-1.5 py-0.5 cursor-pointer transition-colors ${
                !effectiveEditMode ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {i18nT('feat_agent.modeNormalChat')}
            </button>
          </div>
        )}
      </div>

      {/* R6：意图确认卡 */}
      {intentPending && (
        <div className="mb-2">
          <IntentCard
            data={toIntentCardData(intentPending.preview)}
            onConfirm={(answers) => onConfirmIntent(intentPending, answers)}
            onCancel={onCancelIntent}
          />
        </div>
      )}

      {/* 选中片段 / In-Out 范围 / 预览框选批注胶囊 */}
      {hasContextPills && (
        <div className="flex flex-wrap items-center gap-1.5 mb-2">
          {commentDrafts.length > 0 && (
            <>
              <button
                ref={commentPillRef}
                type="button"
                data-testid="composer-comment-pill"
                onClick={() => setCommentsOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-cw-full bg-error/15 border border-error/40 text-caption font-medium text-error hover:bg-error/20 cursor-pointer transition-colors"
              >
                <MessageSquare className="w-3 h-3" />
                <span>{i18nT('visualComment.pillCount', { v0: commentDrafts.length })}</span>
              </button>
              <AnchoredPortal
                open={commentsOpen}
                onClose={() => setCommentsOpen(false)}
                anchorRef={commentPillRef}
                width={320}
                estimatedHeight={280}
                testId="composer-comment-popover"
                ariaLabel={i18nT('visualComment.pillCount', { v0: commentDrafts.length })}
                className="bg-surface-container-high border border-outline-variant/60 rounded-cw-md shadow-2xl p-2.5 text-on-surface"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-label font-semibold">
                    {i18nT('visualComment.pillCount', { v0: commentDrafts.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      useVisualCommentStore.getState().clearDrafts();
                      setCommentsOpen(false);
                    }}
                    className="text-caption text-on-surface-variant hover:text-error cursor-pointer"
                  >
                    {i18nT('visualComment.clearAll')}
                  </button>
                </div>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {commentDrafts.map((d, i) => (
                    <div
                      key={d.comment_id}
                      className="flex items-start gap-2 p-1.5 rounded-cw-xs bg-surface-container hover:bg-surface-container-highest transition-colors"
                    >
                      {d.cropPreviewUrl ? (
                        <img
                          src={d.cropPreviewUrl}
                          alt={d.timecode}
                          className="w-12 h-9 object-cover rounded-cw-xs border border-outline-variant/40 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-9 rounded-cw-xs bg-surface-container-high border border-outline-variant/40 flex items-center justify-center text-[10px] font-mono text-on-surface-variant shrink-0">
                          #{i + 1}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          usePreviewStore.getState().setPlaying(false);
                          usePreviewStore.getState().setCurrentTime(d.time_sec);
                          useVisualCommentStore.getState().setHighlightedCommentId(d.comment_id);
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1 text-[11px] font-mono text-on-surface-variant">
                          <span>#{i + 1}</span>
                          <span>{d.timecode}</span>
                          {d.scene_id && (
                            <span className="px-1 rounded bg-primary/15 text-primary font-sans">
                              {asText(d.scene_id)}
                            </span>
                          )}
                        </div>
                        <p className="text-caption text-on-surface line-clamp-2 break-words">
                          {asText(d.comment)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => useVisualCommentStore.getState().removeDraft(d.comment_id)}
                        className="p-1 text-on-surface-variant hover:text-error cursor-pointer shrink-0"
                        aria-label={i18nT('common.delete')}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </AnchoredPortal>
            </>
          )}
          {selectedClips.length > 0 && (
            <>
              <span className="text-caption text-on-surface-variant/60">{i18nT('feat_agent.k_63e8c5f8')}</span>
              {selectedClips.map(({ clip, kind }) => (
                <span
                  key={clip.id}
                  className="flex items-center gap-1.5 px-2 py-0.5 rounded-cw-full bg-primary-container/60 text-label-sm text-on-primary-container"
                >
                  <span className="text-caption text-primary uppercase">{kind}</span>
                  <span className="max-w-[130px] truncate">{clipDisplayText(clip, kind)}</span>
                  <button
                    type="button"
                    onClick={() => useSelectionStore.getState().selectClip(clip.id, true)}
                    className="hover:text-error cursor-pointer"
                    title={i18nT('feat_agent.k_420c29ee')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => useSelectionStore.getState().deselectAll()}
                className="text-caption text-on-surface-variant/60 hover:text-error cursor-pointer"
              >
                {i18nT('feat_agent.k_2e9ab493')}
              </button>
            </>
          )}
          {contextRefs.map((ref) => (
            <span
              key={`${ref.kind}:${ref.id}`}
              data-testid={`composer-mention-pill-${ref.kind}-${ref.id}`}
              className="flex items-center gap-1 px-2 py-0.5 rounded-cw-full bg-primary/15 text-caption text-primary font-mono"
            >
              <span>@{asText(ref.label)}</span>
              <button
                type="button"
                aria-label={i18nT('common.delete')}
                onClick={() => setContextRefs((prev) => prev.filter((x) => !(x.kind === ref.kind && x.id === ref.id)))}
                className="hover:text-error cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          {rangeStart != null && rangeEnd != null && (
            <span
              data-testid="composer-range-pill"
              className="flex items-center gap-1 px-2 py-0.5 rounded-cw-full bg-secondary-container/60 text-caption text-on-surface"
            >
              <span>
                {i18nT('feat_agent.rangeScope', {
                  v0: rangeStart.toFixed(1),
                  v1: rangeEnd.toFixed(1),
                })}
              </span>
              <button
                type="button"
                onClick={() => useSelectionStore.getState().setRange(null, null)}
                className="hover:text-error cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
        </div>
      )}

      {stagedImages.length > 0 && (
        <div
          data-testid="composer-staged-images"
          className="mb-2 rounded-cw-sm border border-outline-variant/30 bg-surface-container p-2"
        >
          <div className="mb-1.5 flex items-center justify-between text-caption">
            <span className="text-on-surface-variant">
              {i18nT('composer.stagedImagesCount', { v0: stagedImages.length })}
            </span>
            <button
              type="button"
              onClick={clearStagedImages}
              className="text-on-surface-variant hover:text-error cursor-pointer"
            >
              {i18nT('visualComment.clearAll')}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {stagedImages.map((img) => (
              <div
                key={img.id}
                className="relative h-12 w-12 overflow-hidden rounded-cw-xs border border-outline-variant/40 bg-surface"
              >
                <img
                  src={img.previewUrl}
                  alt={img.file.name}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeStagedImage(img.id)}
                  aria-label={i18nT('common.delete')}
                  className="absolute right-0.5 top-0.5 rounded-full bg-surface/85 p-0.5 text-on-surface hover:text-error cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mb-1.5 flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          data-testid="composer-quick-toggle"
          onClick={() => setQuickOpen((v) => !v)}
          className="inline-flex items-center gap-1 rounded-cw-xs border border-outline-variant/35 bg-surface-container px-2 py-0.5 text-[11px] text-on-surface-variant hover:text-primary cursor-pointer"
        >
          <Sparkles className="w-3 h-3 text-primary" />
          <span>{i18nT('closeoutR4.quickPromptsToggle')}</span>
        </button>
        {quickOpen && (
          <div className="flex flex-wrap gap-1" data-testid="composer-quick-prompts">
            {quickTemplates.map((tpl) => (
              <button
                key={tpl}
                type="button"
                onClick={() => {
                  setInput(tpl);
                  setQuickOpen(false);
                  textareaRef.current?.focus();
                }}
                className="rounded-cw-full border border-outline-variant/30 bg-surface-container-high/70 px-2 py-0.5 text-[11px] text-on-surface hover:border-primary hover:text-primary cursor-pointer"
              >
                {tpl}
              </button>
            ))}
          </div>
        )}
      </div>

      <MentionPopover
        open={mentionOpen}
        anchorRef={textareaRef}
        candidates={mentionCandidates}
        activeIndex={mentionIdx}
        onSelect={selectMention}
        onClose={() => setMentionOpen(false)}
      />

      <div className="flex gap-2">
        <input
          ref={uploadInputRef}
          type="file"
          multiple
          accept=".txt,.md,.pdf,.docx,.png,.jpg,.jpeg,.webp,.gif,.srt"
          hidden
          onChange={(e) => {
            const list = Array.from(e.target.files || []);
            const imgs = list.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name));
            const others = list.filter((f) => !imgs.includes(f));
            if (imgs.length > 0) stageImageFiles(imgs);
            if (others.length > 0) onUploadFile(others[0]);
            e.target.value = '';
          }}
        />
        <Button
          size="icon"
          variant="outline"
          disabled={busy}
          onClick={() => uploadInputRef.current?.click()}
          title={i18nT('feat_agent.k_9bda6b94')}
        >
          <Paperclip className="w-3.5 h-3.5" />
        </Button>
        <textarea
          ref={textareaRef}
          value={input}
          rows={1}
          onPaste={(e) => {
            const items = Array.from(e.clipboardData?.items || []);
            const pastedFiles: File[] = [];
            for (const item of items) {
              if (item.kind === 'file' && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) pastedFiles.push(file);
              }
            }
            if (pastedFiles.length > 0) {
              e.preventDefault();
              stageImageFiles(pastedFiles);
            }
          }}
          onChange={(e) => {
            const val = e.target.value;
            setInput(val);
            const trigger = extractActiveMentionQuery(val);
            if (trigger) {
              const cands = collectTimelineMentionCandidates(trigger.query);
              setMentionCandidates(cands);
              setMentionTriggerStart(trigger.startIndex);
              setMentionIdx(0);
              setMentionOpen(true);
            } else if (mentionOpen) {
              setMentionOpen(false);
            }
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
          }}
          onKeyDown={(e) => {
            if (mentionOpen) {
              if (e.key === 'Escape') {
                e.preventDefault();
                setMentionOpen(false);
                return;
              }
              if (e.key === 'ArrowDown' && mentionCandidates.length > 0) {
                e.preventDefault();
                setMentionIdx((i) => (i + 1) % mentionCandidates.length);
                return;
              }
              if (e.key === 'ArrowUp' && mentionCandidates.length > 0) {
                e.preventDefault();
                setMentionIdx((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && mentionCandidates.length > 0) {
                e.preventDefault();
                selectMention(mentionCandidates[mentionIdx] ?? mentionCandidates[0]);
                return;
              }
            }
            if (e.key !== 'Enter' || e.shiftKey) return;
            if (e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (busy) return;
            submitMessage();
          }}
          placeholder={
            effectiveEditMode
              ? i18nT('feat_agent.k_0e891247')
              : i18nT('feat_agent.k_cf2c8c9f')
          }
          className="flex-1 bg-surface-container rounded-cw-sm px-3 py-2 text-body-sm text-on-surface resize-none
            outline-none border border-outline-variant/30 focus:border-primary placeholder:text-on-surface-variant/50"
        />
        {busy ? (
          <Button
            size="icon"
            variant="outline"
            onClick={onCancelInFlight}
            title={i18nT('feat_agent.k_76349aa6')}
          >
            <Square className="w-3.5 h-3.5" />
          </Button>
        ) : (
          <Button
            size="icon"
            onClick={submitMessage}
            disabled={!input.trim() && commentDrafts.length === 0 && stagedImages.length === 0}
          >
            <Send className="w-3.5 h-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}
