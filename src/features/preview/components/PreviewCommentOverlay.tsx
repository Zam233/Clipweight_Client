import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { MessageSquarePlus, Paperclip, Send, X } from 'lucide-react';
import { t as i18nT } from '@/i18n';
import { AnchoredPortal } from '@/components/ui/AnchoredPortal';
import { Button } from '@/components/ui';
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { useProjectStore } from '@/stores/projectStore';
import { useAgentStore } from '@/stores/agentStore';
import { useVisualCommentStore } from '@/stores/visualCommentStore';
import { computePreviewFrameRect } from '@/features/preview/frameGeometry';
import {
  captureCommentFrames,
  clientPointToNormalizedBBox,
  formatCommentTimecode,
  hitTestClipsInBBox,
  normalizedBBoxToFrameRect,
  type FrameRect,
  type Point2D,
} from '@/features/preview/commentCapture';
import { asText } from '@/lib/render';
import { uid } from '@/lib/utils';
import type { Clip } from '@/types/timeline';
import type { NormalizedBBox, VisualCommentDraft } from '@/types/visualComment';

const QUICK_CHIPS = [
  'visualComment.chipReplaceMedia',
  'visualComment.chipFixText',
  'visualComment.chipAdjustLayout',
  'visualComment.chipChangeAnim',
  'visualComment.chipRemoveElement',
] as const;

export interface PreviewCommentOverlayProps {
  wrapRef: RefObject<HTMLDivElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** 立即触发发送（通过自定义事件通知 ComposerBar / Agent 面板） */
  onQuickSend?: () => void;
}

export function PreviewCommentOverlay({ wrapRef, canvasRef, onQuickSend }: PreviewCommentOverlayProps) {
  const mode = useVisualCommentStore((s) => s.mode);
  const drafts = useVisualCommentStore((s) => s.drafts);
  const comments = useVisualCommentStore((s) => s.comments);
  const highlightedId = useVisualCommentStore((s) => s.highlightedCommentId);
  const currentTimeSec = usePreviewStore((s) => s.currentTimeSec);
  const zoomLevel = usePreviewStore((s) => s.zoomLevel);
  const timeline = useTimelineStore((s) => s.timeline);
  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds);

  const [wrapSize, setWrapSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [dragStart, setDragStart] = useState<Point2D | null>(null);
  const [dragEnd, setDragEnd] = useState<Point2D | null>(null);
  const [pendingBox, setPendingBox] = useState<NormalizedBBox | null>(null);
  const [hitClips, setHitClips] = useState<Clip[]>([]);
  const [checkedClipIds, setCheckedClipIds] = useState<string[]>([]);
  const [sceneId, setSceneId] = useState<string>('');
  const [commentText, setCommentText] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [capturing, setCapturing] = useState(false);

  const anchorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const sync = () => {
      const r = el.getBoundingClientRect();
      setWrapSize({ w: r.width, h: r.height });
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wrapRef]);

  // Esc 在无弹窗时退出批注模式（有弹窗时由 AnchoredPortal 优先关闭弹窗）
  useEffect(() => {
    if (mode !== 'comment') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingBox) {
        e.preventDefault();
        useVisualCommentStore.getState().setMode('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, pendingBox]);

  useEffect(() => {
    if (pendingBox) {
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [pendingBox]);

  const frameRect: FrameRect = useMemo(() => {
    const fr = computePreviewFrameRect(wrapSize.w, wrapSize.h, timeline.width, timeline.height, zoomLevel);
    return { x: fr.fx, y: fr.fy, w: fr.fw, h: fr.fh };
  }, [wrapSize.w, wrapSize.h, timeline.width, timeline.height, zoomLevel]);

  // 当前播放头 ±0.5s 内的已有批注（草稿 + 已提交）在画面上回显
  const visibleAnnotations = useMemo(() => {
    const all = [...drafts, ...comments];
    return all
      .map((item, idx) => ({ item, idx: idx + 1 }))
      .filter(({ item }) => Math.abs(item.time_sec - currentTimeSec) <= 0.5 || item.comment_id === highlightedId);
  }, [drafts, comments, currentTimeSec, highlightedId]);

  const draggingBox = useMemo(() => {
    if (!dragStart || !dragEnd) return null;
    return clientPointToNormalizedBBox(dragStart, dragEnd, frameRect);
  }, [dragStart, dragEnd, frameRect]);

  const resetPending = useCallback(() => {
    setPendingBox(null);
    setHitClips([]);
    setCheckedClipIds([]);
    setSceneId('');
    setCommentText('');
    setAttachedFiles([]);
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== 'comment' || e.button !== 0) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    e.stopPropagation();
    const rect = wrap.getBoundingClientRect();
    const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (usePreviewStore.getState().isPlaying) {
      usePreviewStore.getState().setPlaying(false);
    }
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    setPendingBox(null);
    setDragStart(pt);
    setDragEnd(pt);
  }, [mode, wrapRef]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    setDragEnd({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, [dragStart, wrapRef]);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const endPt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    const box = clientPointToNormalizedBBox(dragStart, endPt, frameRect);
    setDragStart(null);
    setDragEnd(null);
    if (!box) return;

    const tl = useTimelineStore.getState().timeline;
    const t = usePreviewStore.getState().currentTimeSec;
    const hit = hitTestClipsInBBox(tl, t, box, selectedClipIds);
    setPendingBox(box);
    setHitClips(hit.clips);
    setCheckedClipIds(hit.clips.slice(0, 2).map((c) => c.id));
    setSceneId(hit.sceneId);
    setCommentText('');
    setAttachedFiles([]);
  }, [dragStart, frameRect, selectedClipIds, wrapRef]);

  const commitDraft = useCallback(async (sendImmediately: boolean) => {
    const trimmed = commentText.trim();
    if (!pendingBox || !trimmed || capturing) return;
    setCapturing(true);
    try {
      const vcStore = useVisualCommentStore.getState();
      const t = usePreviewStore.getState().currentTimeSec;
      const tl = useTimelineStore.getState().timeline;
      const projectId = useProjectStore.getState().projectId || '';
      const sessionId = useAgentStore.getState().requirementsSessionId || '';
      const commentId = uid('vc');
      const badgeIdx = vcStore.drafts.length + vcStore.comments.length + 1;

      const captured = await captureCommentFrames(canvasRef.current, frameRect, pendingBox, badgeIdx);
      const chosenClips = hitClips.filter((c) => checkedClipIds.includes(c.id));
      const assetIds = Array.from(new Set(chosenClips.map((c) => c.asset_id).filter(Boolean)));

      const draft: VisualCommentDraft = {
        comment_id: commentId,
        project_id: projectId,
        session_id: sessionId,
        time_sec: Number(t.toFixed(3)),
        timecode: formatCommentTimecode(t),
        scene_id: sceneId,
        target_clip_ids: checkedClipIds,
        target_asset_ids: assetIds,
        bbox: pendingBox,
        canvas_size: { width: tl.width || 1920, height: tl.height || 1080 },
        comment: trimmed,
        annotated_frame_path: '',
        crop_frame_path: '',
        attached_material_paths: [],
        status: 'draft',
        resolution_note: '',
        annotatedBlob: captured.annotatedBlob,
        cropBlob: captured.cropBlob,
        cropPreviewUrl: captured.cropPreviewUrl,
        attachedFiles: attachedFiles.length > 0 ? [...attachedFiles] : undefined,
      };
      vcStore.addDraft(draft);
      resetPending();
      if (sendImmediately) {
        vcStore.setMode('select');
        onQuickSend?.();
        window.dispatchEvent(new CustomEvent('clipwright:send-visual-comments'));
      }
    } finally {
      setCapturing(false);
    }
  }, [
    attachedFiles, canvasRef, capturing, checkedClipIds, commentText,
    frameRect, hitClips, onQuickSend, pendingBox, resetPending, sceneId,
  ]);

  const activeBoxPixel = useMemo(() => {
    const box = draggingBox || pendingBox;
    if (!box) return null;
    return normalizedBBoxToFrameRect(box, frameRect);
  }, [draggingBox, pendingBox, frameRect]);

  const showLayer = mode === 'comment' || visibleAnnotations.length > 0;
  if (!showLayer) return null;

  return (
    <div
      data-testid="preview-comment-overlay"
      className={`absolute inset-0 z-20 ${mode === 'comment' ? 'cursor-crosshair pointer-events-auto' : 'pointer-events-none'}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      {/* 批注模式顶部提示条 */}
      {mode === 'comment' && (
        <div
          data-testid="preview-comment-banner"
          className="pointer-events-auto absolute top-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-cw-full bg-surface-container-highest/95 border border-primary/50 px-3 py-1 text-caption text-on-surface shadow-lg backdrop-blur"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <MessageSquarePlus className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="whitespace-nowrap">
            {i18nT('visualComment.bannerHint', {
              v0: formatCommentTimecode(currentTimeSec),
              v1: sceneId || (selectedClipIds.length > 0 ? `${selectedClipIds.length}` : ''),
            })}
          </span>
          <button
            type="button"
            onClick={() => useVisualCommentStore.getState().setMode('select')}
            className="ml-1 rounded-cw-xs px-1.5 py-0.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
          >
            {i18nT('visualComment.exitMode')}
          </button>
        </div>
      )}

      {/* 当前时刻已有批注框回显 */}
      {visibleAnnotations.map(({ item, idx }) => {
        const px = normalizedBBoxToFrameRect(item.bbox, frameRect);
        const isResolved = item.status === 'resolved';
        const isHighlighted = item.comment_id === highlightedId;
        const borderCls = isResolved
          ? 'border-success/80 bg-success/10'
          : item.status === 'draft'
            ? 'border-error bg-error/10'
            : 'border-warning bg-warning/10';
        return (
          <div
            key={item.comment_id}
            data-testid={`preview-comment-box-${item.comment_id}`}
            style={{ left: px.x, top: px.y, width: px.w, height: px.h }}
            className={`absolute border-2 border-dashed rounded-cw-xs transition-all pointer-events-none ${borderCls} ${isHighlighted ? 'ring-2 ring-primary' : ''}`}
          >
            <span
              className={`absolute -top-5 left-0 px-1.5 py-0.5 rounded-cw-xs text-[10px] font-semibold text-white shadow ${
                isResolved ? 'bg-success' : item.status === 'draft' ? 'bg-error' : 'bg-warning'
              }`}
            >
              #{idx} {item.scene_id ? `${asText(item.scene_id)} · ` : ''}{item.timecode}
            </span>
          </div>
        );
      })}

      {/* 正在框选 / 待填批注的实时矩形框 */}
      {activeBoxPixel && (
        <div
          ref={anchorRef}
          data-testid="preview-comment-active-box"
          style={{
            left: activeBoxPixel.x,
            top: activeBoxPixel.y,
            width: activeBoxPixel.w,
            height: activeBoxPixel.h,
          }}
          className="absolute border-2 border-error bg-error/15 rounded-cw-xs pointer-events-none shadow-sm"
        />
      )}

      {/* 就地填写批注弹窗（AnchoredPortal 自带 useModalKeybindingGuard 键盘锁） */}
      <AnchoredPortal
        open={Boolean(pendingBox)}
        onClose={resetPending}
        anchorRef={anchorRef}
        width={336}
        estimatedHeight={340}
        testId="preview-comment-popover"
        ariaLabel={i18nT('visualComment.popoverTitle')}
        className="bg-surface-container-high border border-outline-variant/60 rounded-cw-md shadow-2xl p-3 text-on-surface"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded-cw-xs bg-error/15 text-error font-mono text-caption">
              {formatCommentTimecode(currentTimeSec)}
            </span>
            {sceneId && (
              <span className="px-1.5 py-0.5 rounded-cw-xs bg-primary/15 text-primary text-caption font-medium">
                {asText(sceneId)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={resetPending}
            className="p-0.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer"
            aria-label={i18nT('common.cancel')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 命中的场景素材列表（可勾选） */}
        {hitClips.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1 max-h-16 overflow-y-auto">
            {hitClips.slice(0, 6).map((clip) => {
              const checked = checkedClipIds.includes(clip.id);
              const label = (typeof clip.text === 'string' && clip.text.trim())
                ? clip.text.trim().slice(0, 18)
                : `${clip.kind}:${clip.id.slice(0, 8)}`;
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() =>
                    setCheckedClipIds((prev) =>
                      prev.includes(clip.id) ? prev.filter((id) => id !== clip.id) : [...prev, clip.id],
                    )
                  }
                  className={`px-1.5 py-0.5 rounded-cw-full text-[11px] border transition-colors cursor-pointer ${
                    checked
                      ? 'bg-primary/15 border-primary/50 text-primary'
                      : 'bg-surface-container border-outline-variant/40 text-on-surface-variant'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {/* 快捷批注模板芯片 */}
        <div className="flex flex-wrap gap-1 mb-2">
          {QUICK_CHIPS.map((key) => {
            const chipText = i18nT(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => setCommentText((prev) => (prev ? `${prev}；${chipText}` : chipText))}
                className="px-1.5 py-0.5 rounded-cw-xs bg-surface-container hover:bg-surface-container-highest text-[11px] text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                + {chipText}
              </button>
            );
          })}
        </div>

        <textarea
          ref={textareaRef}
          data-testid="preview-comment-input"
          value={commentText}
          onChange={(e) => setCommentText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void commitDraft(true);
            } else if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void commitDraft(false);
            }
          }}
          rows={3}
          placeholder={i18nT('visualComment.placeholder')}
          className="w-full rounded-cw-xs border border-outline-variant/50 bg-surface-container px-2.5 py-1.5 text-body-sm text-on-surface placeholder:text-on-surface-variant/60 outline-none focus:border-primary resize-none"
        />

        {/* 可选局部替换素材附件 */}
        {attachedFiles.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {attachedFiles.map((f, idx) => (
              <span
                key={`${f.name}-${idx}`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-cw-xs bg-surface-container text-[11px] text-on-surface-variant"
              >
                <span className="max-w-[120px] truncate">{f.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachedFiles((prev) => prev.filter((_, i) => i !== idx))}
                  className="hover:text-error cursor-pointer"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="mt-2.5 flex items-center justify-between gap-1.5">
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.mov"
              multiple
              hidden
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []).slice(0, 3);
                if (picked.length > 0) setAttachedFiles((prev) => [...prev, ...picked].slice(0, 3));
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-cw-xs text-caption text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
              title={i18nT('visualComment.attachRefTitle')}
            >
              <Paperclip className="w-3.5 h-3.5" />
              <span>{i18nT('visualComment.attachRef')}</span>
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={!commentText.trim() || capturing}
              onClick={() => void commitDraft(false)}
              data-testid="preview-comment-add-draft"
            >
              {i18nT('visualComment.addDraft')}
            </Button>
            <Button
              size="sm"
              disabled={!commentText.trim() || capturing}
              onClick={() => void commitDraft(true)}
              data-testid="preview-comment-send-now"
            >
              <Send className="w-3 h-3 mr-1" />
              {i18nT('visualComment.sendNow')}
            </Button>
          </div>
        </div>
      </AnchoredPortal>
    </div>
  );
}
