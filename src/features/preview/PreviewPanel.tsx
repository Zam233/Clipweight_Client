import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useTimelineStore } from '@/stores/timelineStore';
import { usePreviewStore } from '@/stores/previewStore';
import { useHistoryStore } from '@/stores/historyStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { Clip, Timeline } from '@/types/timeline';
import { orderTracksForComposite } from './compositeOrder';
import { resetPlaybackStats } from './playbackStats';
import { clearMgImageCache } from './mgRenderer';
import { resetMgFidelity, useMgFidelityStore } from './mgFidelity';
import { MotionSpecOverlay } from './motionSpecOverlay/MotionSpecOverlay';
import { useOverlayStore } from './motionSpecOverlay/overlayStore';
import { computePreviewFrameRect, xToScrubTime, type FrameRect } from './frameGeometry';
import { mediaManager } from '@/services/media/mediaManager';
import { Maximize, Minimize, Shield, Volume2, VolumeX, ZoomIn, ZoomOut, Camera, Repeat, Play, Pause, Gauge } from 'lucide-react';
import { Tooltip, Slider } from '@/components/ui';
import { toast } from '@/stores/toastStore';
import { resolveCanvasClickAction } from './canvasClickAction';
import { getPreviewLayerCache } from './layerCache';
import { createFramePerf, previewPerf } from './perf';
import { PreviewPerfOverlay } from './PreviewPerfOverlay';
import {
  applyTransformDrag, hitTestTransform, transformHandleLayout,
  type DragContext, type SnapGuide,
} from './transformHandles';
import { fidelityBadges } from './previewFidelity';
import { TimecodeDisplay } from './components/TimecodeDisplay';
import { drawTransformOverlay } from './components/TransformOverlay';
import { startPlaybackClock } from './engine/playbackClock';
import { buildAudioClipStates, prebufferUpcomingMedia, syncAudioClips } from './engine/audioEngine';
import {
  applyMaskClip,
  applyTransitionAlpha,
  bumpPreviewMediaVersion,
  compositeTimelineClips,
  drawClipToPreview,
  drawNestedTimeline,
  getClipTransform,
  getPreviewMediaVersion,
  hitTestTextClipForEdit,
  hitTestTopClipAt,
  interpolatedTransformAt,
  IDENTITY_TRANSFORM,
  perfNow,
  transitionGeometry,
  type Transform2D,
  type TransitionGeometry,
} from './engine/compositor';

export {
  applyMaskClip,
  applyTransitionAlpha,
  bumpPreviewMediaVersion,
  compositeTimelineClips,
  getClipTransform,
  getPreviewMediaVersion,
  hitTestTextClipForEdit,
  IDENTITY_TRANSFORM,
  transitionGeometry,
  type Transform2D,
  type TransitionGeometry,
};

/** 同时连续解码的视频路数上限（主画面 + 叠化）。 */
const DECODE_BUDGET = 2;

/**
 * PreviewPanel — Canvas compositor that renders the timeline at the playhead.
 * WP-2.1: Zero 60Hz React re-renders (currentTimeSec isolated to TimecodeDisplay)
 * and event-driven on-demand rAF (0 rAF callbacks when idle/paused).
 */
export function PreviewPanel() {
  useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrubRef = useRef({ startX: 0, startY: 0, dragging: false, raf: 0, targetTime: -1, lastUpWasDouble: false });

  const timeline = useTimelineStore((s) => s.timeline);
  const isPlaying = usePreviewStore((s) => s.isPlaying);
  const showSafeArea = usePreviewStore((s) => s.showSafeArea);
  const isMuted = usePreviewStore((s) => s.isMuted);
  const toggleMute = usePreviewStore((s) => s.toggleMute);
  const toggleSafeArea = usePreviewStore((s) => s.toggleSafeArea);
  const setFullscreen = usePreviewStore((s) => s.setFullscreen);
  const zoomLevel = usePreviewStore((s) => s.zoomLevel);
  const setZoomLevel = usePreviewStore((s) => s.setZoomLevel);
  const playbackSpeed = usePreviewStore((s) => s.playbackSpeed);
  const setPlaybackSpeed = usePreviewStore((s) => s.setPlaybackSpeed);
  const isLooping = usePreviewStore((s) => s.isLooping);
  const toggleLoop = usePreviewStore((s) => s.toggleLoop);
  const volume = usePreviewStore((s) => s.volume);
  const setVolume = usePreviewStore((s) => s.setVolume);
  const showPerfPanel = useSettingsStore((s) => s.showPerfPanel);
  const continuousPlayback = useSettingsStore((s) => s.previewContinuousPlayback);
  const mgFidelityCount = useMgFidelityStore((s) => s.clipCount);
  const fidelityLabels = useMgFidelityStore((s) => s.labels);
  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds);

  const [editingText, setEditingText] = useState<{ clipId: string; text: string; x: number; y: number } | null>(null);
  const editTextRef = useRef<HTMLTextAreaElement>(null);
  const transformDragRef = useRef<{ ctx: DragContext; clipId: string; pushed?: boolean } | null>(null);
  const guidesRef = useRef<SnapGuide[]>([]);
  const scheduleDrawRef = useRef<(() => void) | null>(null);

  const handleDoubleClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    scrubRef.current.lastUpWasDouble = true;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const pst = usePreviewStore.getState();
    const tl = useTimelineStore.getState().timeline;
    const t = pst.currentTimeSec;
    const fr = computePreviewFrameRect(rect.width, rect.height, tl.width, tl.height, pst.zoomLevel);
    if (px < fr.fx || px > fr.fx + fr.fw || py < fr.fy || py > fr.fy + fr.fh) return;
    const hit = hitTestTextClipForEdit(px, py, fr, tl.tracks, t);
    if (hit) setEditingText({ clipId: hit.clip.id, text: hit.clip.text ?? '', x: hit.x, y: hit.y });
  }, []);

  const commitTextEdit = useCallback(() => {
    setEditingText((cur) => {
      if (cur) {
        useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'edit-text');
        useTimelineStore.getState().updateClip(cur.clipId, { text: cur.text });
      }
      return null;
    });
  }, []);

  useEffect(() => {
    if (editingText) {
      const el = editTextRef.current;
      if (el) { el.focus(); el.select(); }
    }
  }, [editingText]);

  // Sync duration & fps from timeline
  useEffect(() => {
    usePreviewStore.getState().setDuration(timeline.duration_sec);
    usePreviewStore.getState().setFps(timeline.fps);
  }, [timeline.duration_sec, timeline.fps]);

  // Audio clip index & sync
  const audioClips = useMemo(() => buildAudioClipStates(timeline), [timeline]);
  const audioClipsRef = useRef(audioClips);
  audioClipsRef.current = audioClips;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const lastPrebufferRef = useRef(0);

  useEffect(() => {
    const pst = usePreviewStore.getState();
    const speed = pst.shuttleSpeed !== 0 ? pst.shuttleSpeed * Math.abs(pst.playbackSpeed) : pst.playbackSpeed;
    syncAudioClips(audioClipsRef.current, pst.currentTimeSec, isPlaying, isMuted, volume, speed);
    if (isPlaying) {
      const now = performance.now();
      if (now - lastPrebufferRef.current >= 300) {
        lastPrebufferRef.current = now;
        prebufferUpcomingMedia(timeline, pst.currentTimeSec, 5);
      }
    }
  }, [isPlaying, isMuted, timeline, volume, playbackSpeed, audioClips]);

  // Playback audio sync & prebuffer rAF (ONLY runs while isPlaying)
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    const tick = () => {
      const pst = usePreviewStore.getState();
      if (!pst.isPlaying) return;
      const speed = pst.shuttleSpeed !== 0 ? pst.shuttleSpeed * Math.abs(pst.playbackSpeed) : pst.playbackSpeed;
      syncAudioClips(audioClipsRef.current, pst.currentTimeSec, true, pst.isMuted, volumeRef.current, speed);
      const now = performance.now();
      if (now - lastPrebufferRef.current >= 300) {
        lastPrebufferRef.current = now;
        prebufferUpcomingMedia(useTimelineStore.getState().timeline, pst.currentTimeSec, 5);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  // Absolute-anchor playback clock (ONLY runs while isPlaying)
  useEffect(() => {
    if (!isPlaying) return;
    return startPlaybackClock();
  }, [isPlaying]);

  // Release decode pool when paused
  useEffect(() => {
    if (isPlaying) return;
    mediaManager.setActiveVideos([], { budget: 1 });
  }, [isPlaying]);

  // Cleanup on unmount
  useEffect(() => () => {
    cancelAnimationFrame(scrubRef.current.raf);
    mediaManager.pauseAll();
    resetPlaybackStats();
    resetMgFidelity();
    clearMgImageCache();
  }, []);

  // Pause when page hidden
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && usePreviewStore.getState().isPlaying) {
        usePreviewStore.getState().setPlaying(false);
        mediaManager.pauseAll();
        toast(i18nT('feat_preview.k_a104c778'), 'info');
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const transformTargetClip = useCallback((): { clip: Clip; frame: FrameRect; dpr: number } | null => {
    const wrap = wrapRef.current;
    if (!wrap) return null;
    const id = selectedClipIds[0];
    if (!id) return null;
    const tl = useTimelineStore.getState().timeline;
    const pst = usePreviewStore.getState();
    if (pst.isPlaying) return null;
    const t = pst.currentTimeSec;
    for (const track of tl.tracks) {
      if (track.hidden) continue;
      for (const clip of track.clips) {
        if (clip.id !== id) continue;
        if (clip.kind !== 'video' && clip.kind !== 'image') return null;
        if (t < clip.start_sec || t >= clip.start_sec + clip.duration_sec) return null;
        const rect = wrap.getBoundingClientRect();
        const frame = computePreviewFrameRect(rect.width, rect.height, tl.width, tl.height, pst.zoomLevel);
        return { clip, frame, dpr: window.devicePixelRatio || 1 };
      }
    }
    return null;
  }, [selectedClipIds]);

  const setGuides = useCallback((list: SnapGuide[]) => {
    guidesRef.current = list;
    scheduleDrawRef.current?.();
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture unavailable */ }
    scrubRef.current.lastUpWasDouble = false;

    const target = transformTargetClip();
    if (target) {
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const tf = interpolatedTransformAt(target.clip, usePreviewStore.getState().currentTimeSec);
      const layout = transformHandleLayout(target.frame, tf);
      const hit = hitTestTransform(px, py, layout);
      if (hit) {
        transformDragRef.current = {
          clipId: target.clip.id,
          pushed: false,
          ctx: {
            kind: hit.kind,
            anchor: hit.anchor,
            startPointer: [px, py],
            startTransform: tf,
            frame: target.frame,
            shiftKey: e.shiftKey,
          },
        };
        return;
      }
    }

    const s = scrubRef.current;
    s.startX = e.clientX;
    s.startY = e.clientY;
    s.dragging = false;
  }, [transformTargetClip]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = transformDragRef.current;
    if (drag) {
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const outcome = applyTransformDrag({ ...drag.ctx, shiftKey: e.shiftKey }, px, py);
      if (!drag.pushed) {
        drag.pushed = true;
        useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'transform');
      }
      const store = useTimelineStore.getState();
      const clip = store.getClip(drag.clipId);
      if (clip) {
        const nextX = Number(outcome.transform.x.toFixed(5));
        const nextY = Number(outcome.transform.y.toFixed(5));
        const nextScale = Number(outcome.transform.scale.toFixed(5));
        const nextRot = Number(outcome.transform.rotation.toFixed(3));
        // WP-2.2：若片段已有变换关键帧，拖手柄时在当前时刻自动更新或插入关键帧
        const hasTransformKf = Array.isArray(clip.keyframes) && clip.keyframes.some(
          (k) => k.properties && ('position_x' in k.properties || 'position_y' in k.properties || 'scale' in k.properties || 'rotation' in k.properties),
        );
        if (hasTransformKf && clip.duration_sec > 0) {
          const nowT = usePreviewStore.getState().currentTimeSec;
          const localT = Math.max(0, Math.min(1, (nowT - clip.start_sec) / clip.duration_sec));
          const roundedT = Math.round(localT * 1000) / 1000;
          store.addKeyframe(drag.clipId, roundedT, {
            position_x: nextX,
            position_y: nextY,
            scale: nextScale,
            rotation: nextRot,
          });
        } else {
          store.updateClip(drag.clipId, {
            metadata: {
              ...(clip.metadata ?? {}),
              transform: { x: nextX, y: nextY, scale: nextScale, rotation: nextRot },
            },
          });
        }
      }
      setGuides(outcome.guides);
      return;
    }

    const s = scrubRef.current;
    const d = Math.abs(e.clientX - s.startX) + Math.abs(e.clientY - s.startY);
    if (d > 5) {
      s.dragging = true;
      if (usePreviewStore.getState().isPlaying) usePreviewStore.getState().setPlaying(false);
    }
    if (!s.dragging) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const tl = useTimelineStore.getState().timeline;
    const zoom = usePreviewStore.getState().zoomLevel;
    const frame = computePreviewFrameRect(rect.width, rect.height, tl.width, tl.height, zoom);
    s.targetTime = xToScrubTime(e.clientX - rect.left, frame, tl.duration_sec);
    if (s.raf === 0) {
      s.raf = requestAnimationFrame(() => {
        scrubRef.current.raf = 0;
        usePreviewStore.getState().setCurrentTime(scrubRef.current.targetTime);
      });
    }
  }, [setGuides]);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (transformDragRef.current) {
      transformDragRef.current = null;
      setGuides([]);
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      }
      return;
    }
    const s = scrubRef.current;
    if (s.raf !== 0) {
      cancelAnimationFrame(s.raf);
      s.raf = 0;
      usePreviewStore.getState().setCurrentTime(s.targetTime);
    }
    if (!s.dragging) {
      const ae = document.activeElement as HTMLElement | null;
      if (ae && ae !== document.body && typeof ae.blur === 'function') ae.blur();
      const wrap = wrapRef.current;
      let hit: Clip | null = null;
      if (wrap) {
        const rect = wrap.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const pst = usePreviewStore.getState();
        const tl = useTimelineStore.getState().timeline;
        const fr = computePreviewFrameRect(rect.width, rect.height, tl.width, tl.height, pst.zoomLevel);
        hit = hitTestTopClipAt(px, py, fr, tl.tracks, pst.currentTimeSec);
      }
      const res = resolveCanvasClickAction({
        hitsText: !!hit,
        isDouble: s.lastUpWasDouble === true,
        dragging: false,
      });
      // WP-2.2：单击画布按 z 序命中选片或点空白取消选中
      if (res.action === 'select' && hit) {
        useSelectionStore.getState().selectClip(hit.id);
      } else if (res.action === 'none' && !s.lastUpWasDouble) {
        useSelectionStore.getState().deselectAll();
      }
    }
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    }
    s.dragging = false;
  }, [setGuides]);

  const handlePointerCancel = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    transformDragRef.current = null;
    setGuides([]);
    const s = scrubRef.current;
    if (s.raf !== 0) {
      cancelAnimationFrame(s.raf);
      s.raf = 0;
    }
    s.dragging = false;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    }
  }, [setGuides]);

  useEffect(() => {
    const onFsChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [setFullscreen]);

  // Event-driven on-demand Canvas compositor (WP-2.1: 0 idle rAF callbacks when paused!)
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let disposed = false;
    let lastW = 0;
    let lastH = 0;

    const applyDecodePool = (tl: Timeline, t: number, playing: boolean) => {
      if (!playing) {
        mediaManager.setActiveVideos([], { budget: 1 });
        return;
      }
      const ids: string[] = [];
      const rates: Record<string, number> = {};
      const speed = usePreviewStore.getState().playbackSpeed || 1;
      const ordered = orderTracksForComposite(tl.tracks).slice().reverse();
      for (const track of ordered) {
        if (track.kind !== 'video' || track.hidden) continue;
        for (const clip of track.clips) {
          if (clip.enabled === false) continue;
          if (t < clip.start_sec || t >= clip.start_sec + clip.duration_sec) continue;
          if (ids.includes(clip.asset_id)) continue;
          ids.push(clip.asset_id);
          rates[clip.asset_id] = clip.speed * speed;
        }
        if (ids.length >= DECODE_BUDGET) break;
      }
      mediaManager.setActiveVideos(ids, { budget: DECODE_BUDGET, rates });
    };

    const draw = () => {
      if (disposed) return;
      const dpr = window.devicePixelRatio || 1;
      const perf = createFramePerf(perfNow());
      const rect = wrap.getBoundingClientRect();
      const W = rect.width;
      const H = rect.height;
      if (W !== lastW || H !== lastH) {
        lastW = W;
        lastH = H;
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        canvas.style.width = `${W}px`;
        canvas.style.height = `${H}px`;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const pst = usePreviewStore.getState();
      const tl = useTimelineStore.getState().timeline;
      const t = tl.duration_sec > 0 ? Math.min(pst.currentTimeSec, tl.duration_sec - 0.001) : 0;
      const continuous = useSettingsStore.getState().previewContinuousPlayback;

      applyDecodePool(tl, pst.currentTimeSec, pst.isPlaying && continuous);

      // Letterbox background
      ctx.fillStyle = '#08090F';
      ctx.fillRect(0, 0, W, H);

      const zoom = pst.zoomLevel;
      const aspect = tl.height > 0 ? tl.width / tl.height : 16 / 9;
      let fw = (W - 32) * zoom;
      let fh = fw / aspect;
      if (fh > (H - 32) * zoom) {
        fh = (H - 32) * zoom;
        fw = fh * aspect;
      }
      const fx = (W - fw) / 2;
      const fy = (H - fh) / 2;

      ctx.fillStyle = '#0E101A';
      ctx.fillRect(fx, fy, fw, fh);

      compositeTimelineClips(ctx, tl, t, { fx, fy, fw, fh }, dpr, perf, continuous && pst.isPlaying);
      useOverlayStore.getState().markCanvasDrawn(useOverlayStore.getState().generation);

      if (tl.tracks.length === 0) {
        ctx.fillStyle = '#46464F';
        ctx.font = "400 13px 'Inter','Noto Sans SC',sans-serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(i18nT('feat_preview.k_ccd53339'), W / 2, H / 2);
        ctx.textAlign = 'left';
      }

      if (pst.showSafeArea) {
        ctx.strokeStyle = 'rgba(255,68,68,0.5)';
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(fx + fw * 0.05, fy + fh * 0.05, fw * 0.9, fh * 0.9);
        ctx.strokeStyle = 'rgba(0,229,255,0.5)';
        ctx.strokeRect(fx + fw * 0.1, fy + fh * 0.1, fw * 0.8, fh * 0.8);
        ctx.setLineDash([]);
      }

      ctx.strokeStyle = 'rgba(141,141,153,0.3)';
      ctx.lineWidth = 1;
      ctx.strokeRect(fx + 0.5, fy + 0.5, fw - 1, fh - 1);

      drawTransformOverlay(
        ctx, tl, t, { fx, fy, fw, fh },
        useSelectionStore.getState().selectedClipIds,
        guidesRef.current,
        pst.isPlaying,
      );

      previewPerf.record(perf);
    };

    const scheduleDraw = () => {
      if (disposed || raf !== 0) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        draw();
      });
    };
    scheduleDrawRef.current = scheduleDraw;

    // Initial synchronous paint (no lingering rAF when idle)
    draw();

    const unsubs = [
      useTimelineStore.subscribe((s, prev) => {
        if (s.timeline !== prev.timeline) scheduleDraw();
      }),
      useSelectionStore.subscribe((s, prev) => {
        if (s.selectedClipIds !== prev.selectedClipIds) scheduleDraw();
      }),
      usePreviewStore.subscribe((s, prev) => {
        if (
          s.currentTimeSec !== prev.currentTimeSec
          || s.isPlaying !== prev.isPlaying
          || s.showSafeArea !== prev.showSafeArea
          || s.zoomLevel !== prev.zoomLevel
        ) {
          scheduleDraw();
        }
      }),
      useSettingsStore.subscribe((s, prev) => {
        if (s.previewContinuousPlayback !== prev.previewContinuousPlayback) scheduleDraw();
      }),
      useOverlayStore.subscribe((s, prev) => {
        if (s.generation !== prev.generation) scheduleDraw();
      }),
      mediaManager.onChange(() => {
        bumpPreviewMediaVersion();
        getPreviewLayerCache().invalidatePrefix('media');
        scheduleDraw();
      }),
    ];

    const ro = new ResizeObserver(() => scheduleDraw());
    ro.observe(wrap);

    return () => {
      disposed = true;
      scheduleDrawRef.current = null;
      if (raf !== 0) cancelAnimationFrame(raf);
      ro.disconnect();
      unsubs.forEach((u) => u());
    };
  }, []);

  return (
    <div className="flex flex-col h-full bg-surface-dim">
      {/* Preview header */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-outline-variant/30 shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="text-label font-medium text-on-surface-variant uppercase tracking-wide">
            {i18nT('feat_preview.k_e8033a57')}
          </span>
          <span
            className="px-1.5 py-0.5 rounded-cw-full bg-surface-container-high border border-outline-variant/40 text-caption text-on-surface-variant cursor-help flex items-center gap-1"
            data-testid="preview-fidelity-badge"
            title={fidelityLabels.length > 0
              ? i18nT('feat_preview.k_63f3814b', { v0: fidelityLabels.join('；') })
              : i18nT('feat_preview.k_d69c6aaf')}
          >
            {i18nT('feat_preview.k_aed2e9b1')}
            {mgFidelityCount > 0 && (
              <span
                className="inline-flex items-center rounded-cw-full bg-error/15 px-1 text-[10px] leading-4 text-error"
                data-testid="preview-fidelity-count"
              >
                {mgFidelityCount} {i18nT('feat_preview.k_bc2fb318')}
              </span>
            )}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Tooltip content={i18nT('feat_preview.k_1e18de1f')}>
            <button onClick={() => setZoomLevel(Math.max(0.25, zoomLevel - 0.25))}
              className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <button onClick={() => setZoomLevel(1)} title={i18nT('feat_preview.k_b5fc5d6b')}
            className="px-1.5 py-0.5 rounded-cw-xs font-mono text-caption text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer min-w-[42px] text-center">
            {Math.round(zoomLevel * 100)}%
          </button>
          <Tooltip content={i18nT('feat_preview.k_d06b61b6')}>
            <button onClick={() => setZoomLevel(Math.min(4, zoomLevel + 0.25))}
              className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <div className="w-px h-4 bg-outline-variant/40 mx-0.5" />
          <Tooltip content={i18nT('feat_preview.k_f8ef7f2a')}>
            <button onClick={() => {
              const speeds = [0.5, 1, 1.5, 2];
              setPlaybackSpeed(nextPlaybackSpeed(playbackSpeed, speeds));
            }}
              className="px-1.5 py-0.5 rounded-cw-xs font-mono text-caption text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer min-w-[38px] text-center">
              {playbackSpeed}×
            </button>
          </Tooltip>
          <Tooltip content={isLooping ? i18nT('feat_preview.k_51f1de4d') : i18nT('feat_preview.k_e2e71769')}>
            <button onClick={toggleLoop}
              className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${isLooping ? 'text-track-video bg-track-video/10' : 'text-on-surface-variant hover:text-on-surface'}`}>
              <Repeat className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <div className="w-px h-4 bg-outline-variant/40 mx-0.5" />
          <Slider label={i18nT('feat_preview.k_1aa999a5')} min={0} max={1} step={0.05} value={volume} onChange={setVolume} className="min-w-[80px] shrink-0" />
          <Tooltip content={isMuted ? i18nT('feat_preview.k_59bc75ca') : i18nT('feat_preview.k_afdbd1dd')}>
            <button onClick={toggleMute}
              className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          </Tooltip>
          <Tooltip content={i18nT('feat_preview.k_488aa39e')}>
            <button onClick={toggleSafeArea}
              className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${showSafeArea ? 'text-snap-guide bg-snap-guide/10' : 'text-on-surface-variant hover:text-on-surface'}`}>
              <Shield className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip content={continuousPlayback ? i18nT('feat_preview.k_7614a2cd') : i18nT('feat_preview.k_7655db81')}>
            <button
              type="button"
              onClick={() => useSettingsStore.getState().setPreviewContinuousPlayback(!continuousPlayback)}
              aria-pressed={continuousPlayback}
              aria-label={i18nT('feat_preview.k_77648917')}
              data-testid="preview-continuous-playback"
              className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${continuousPlayback ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface'}`}>
              <Play className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip content={i18nT('feat_preview.k_24362f7c')}>
            <button
              onClick={() => useSettingsStore.getState().setShowPerfPanel(!showPerfPanel)}
              aria-pressed={showPerfPanel}
              aria-label={i18nT('feat_preview.k_24362f7c')}
              className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${showPerfPanel ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface'}`}>
              <Gauge className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip content={i18nT('feat_preview.k_93c44f6b')}>
            <button onClick={() => {
              wrapRef.current?.requestFullscreen?.()
                .then(() => setFullscreen(true))
                .catch(() => setFullscreen(false));
            }}
              className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
              <Maximize className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip content={i18nT('feat_preview.k_5b77d456')}>
            <button onClick={() => { void (async () => {
              const tl = useTimelineStore.getState().timeline;
              if (tl.width <= 0 || tl.height <= 0) return;
              const t = tl.duration_sec > 0
                ? Math.min(usePreviewStore.getState().currentTimeSec, tl.duration_sec - 0.001)
                : 0;
              const visibleClips = orderTracksForComposite(tl.tracks)
                .filter((track) => !track.hidden)
                .flatMap((track) => track.clips)
                .filter((clip) => !clip.nested_timeline
                  && clip.enabled !== false
                  && t >= clip.start_sec && t < clip.start_sec + clip.duration_sec);
              const prep = await mediaManager.prepareFrameAt(visibleClips, t);
              if (!prep.ready) {
                toast(i18nT('feat_preview.k_dccb91ed'), 'info');
                return;
              }
              const off = document.createElement('canvas');
              off.width = tl.width;
              off.height = tl.height;
              const ctx = off.getContext('2d');
              if (!ctx) return;
              ctx.fillStyle = '#0E101A';
              ctx.fillRect(0, 0, off.width, off.height);
              for (const track of orderTracksForComposite(tl.tracks)) {
                if (track.hidden) continue;
                if (track.muted && (track.kind === 'audio' || track.kind === 'waveform')) continue;
                for (const clip of track.clips) {
                  if (t < clip.start_sec || t >= clip.start_sec + clip.duration_sec) continue;
                  if (clip.enabled === false) continue;
                  if (clip.nested_timeline) {
                    drawNestedTimeline(ctx, clip, track, 0, 0, off.width, off.height, t, 0);
                    continue;
                  }
                  drawClipToPreview(ctx, clip, track, 0, 0, off.width, off.height, t);
                }
              }
              const link = document.createElement('a');
              link.download = `frame_${Math.floor(usePreviewStore.getState().currentTimeSec * 1000)}.png`;
              link.href = off.toDataURL('image/png');
              link.click();
            })(); }}
              className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
              <Camera className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Canvas viewport */}
      <div ref={wrapRef} className="flex-1 relative overflow-hidden min-h-0 group/preview">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 block"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onDoubleClick={handleDoubleClick}
        />
        <MotionSpecOverlay wrapRef={wrapRef} />
        {editingText && (
          <div className="absolute z-20" style={{ left: editingText.x, top: editingText.y, transform: 'translate(-50%, -50%)' }}>
            <textarea
              ref={editTextRef}
              value={editingText.text}
              onChange={(e) => setEditingText({ ...editingText, text: e.target.value })}
              onBlur={commitTextEdit}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitTextEdit(); }
                if (e.key === 'Escape') setEditingText(null);
              }}
              rows={2}
              className="w-64 max-w-[80vw] bg-black/85 text-white text-center rounded-cw-xs
                px-3 py-2 text-body outline-none border-2 border-primary/70 resize-none shadow-2xl"
              aria-label={i18nT('feat_history.k_6528fc46')}
            />
          </div>
        )}
        <PreviewPerfOverlay />
        <FidelityBadges />
        <FullscreenMiniBar />
      </div>

      {/* Resolution / info bar */}
      <div className="flex items-center justify-between px-3 py-1 border-t border-outline-variant/30 text-caption text-on-surface-variant font-mono shrink-0">
        <div className="flex items-center gap-2">
          <span>{timeline.width}×{timeline.height} · {timeline.fps}fps</span>
          <AudioLevelMeter />
        </div>
        <TimecodeDisplay fps={timeline.fps} />
      </div>
    </div>
  );
}

function FidelityBadges() {
  useTranslation();
  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds);
  const timeline = useTimelineStore((s) => s.timeline);
  const clip = useMemo(() => {
    const id = selectedClipIds[0];
    if (!id) return null;
    for (const track of timeline.tracks) {
      for (const c of track.clips) if (c.id === id) return c;
    }
    return null;
  }, [selectedClipIds, timeline]);
  const badges = useMemo(() => fidelityBadges(clip), [clip]);
  if (badges.length === 0) return null;
  return (
    <div className="absolute right-2 top-2 z-30 flex flex-col items-end gap-1 pointer-events-none"
         data-testid="fidelity-badges">
      {badges.map((text) => (
        <span key={text}
          className="rounded-cw-xs border border-warn/40 bg-surface-dim/85 px-1.5 py-0.5 text-caption text-warn backdrop-blur">
          {text}
        </span>
      ))}
    </div>
  );
}

function FullscreenMiniBar() {
  useTranslation();
  const isFullscreen = usePreviewStore((s) => s.isFullscreen);
  const isPlaying = usePreviewStore((s) => s.isPlaying);
  const isMuted = usePreviewStore((s) => s.isMuted);
  const toggleMute = usePreviewStore((s) => s.toggleMute);
  const setFullscreen = usePreviewStore((s) => s.setFullscreen);
  const fps = useTimelineStore((s) => s.timeline.fps);
  if (!isFullscreen) return null;
  return (
    <div
      data-testid="fullscreen-mini-bar"
      className="absolute left-1/2 -translate-x-1/2 bottom-3 z-30 flex items-center gap-2 px-3 py-1.5
        rounded-cw-md bg-black/70 text-white backdrop-blur-sm opacity-0 group-hover/preview:opacity-100
        transition-opacity duration-short3"
    >
      <button
        type="button"
        aria-label={isPlaying ? i18nT('admin_mgPreview.k_130448bc') : i18nT('admin_mgPreview.k_21925350')}
        onClick={() => usePreviewStore.getState().togglePlay()}
        className="p-1 hover:text-primary cursor-pointer"
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
      </button>
      <button
        type="button"
        aria-label={isMuted ? i18nT('feat_preview.k_59bc75ca') : i18nT('feat_preview.k_afdbd1dd')}
        onClick={toggleMute}
        className="p-1 hover:text-primary cursor-pointer"
      >
        {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
      </button>
      <TimecodeDisplay fps={fps} className="font-mono text-caption tabular-nums" />
      <button
        type="button"
        aria-label={i18nT('feat_preview.k_a170c537')}
        onClick={() => {
          try { void document.exitFullscreen?.(); } catch { /* ignore */ }
          setFullscreen(false);
        }}
        className="p-1 hover:text-primary cursor-pointer"
      >
        <Minimize className="w-4 h-4" />
      </button>
    </div>
  );
}

/** WP-2.1: 暂停态完全停止定时器，仅播放态以 rAF 更新电平。 */
export function AudioLevelMeter() {
  useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef(0);
  const isPlaying = usePreviewStore((s) => s.isPlaying);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = (zero = false) => {
      const [left, right] = zero ? [0, 0] : mediaManager.getAudioLevels();
      const w = canvas.width;
      const h = canvas.height;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#1a1a24';
      ctx.fillRect(0, 0, w, h);

      const lw = Math.round(left * (w - 2));
      ctx.fillStyle = left > 0.9 ? '#ef4444' : left > 0.6 ? '#f59e0b' : '#34D399';
      ctx.fillRect(1, 1, lw, h / 2 - 2);

      const rw = Math.round(right * (w - 2));
      ctx.fillStyle = right > 0.9 ? '#ef4444' : right > 0.6 ? '#f59e0b' : '#34D399';
      ctx.fillRect(1, h / 2 + 1, rw, h / 2 - 2);
    };

    if (!isPlaying) {
      draw(true);
      return;
    }

    const tick = () => {
      draw(false);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isPlaying]);

  return (
    <canvas
      ref={canvasRef}
      width={80}
      height={16}
      className="rounded-cw-xs border border-outline-variant/20"
      style={{ imageRendering: 'pixelated' }}
    />
  );
}

export function nextPlaybackSpeed(current: number, speeds: number[]): number {
  if (speeds.length === 0) return current;
  const idx = speeds.indexOf(current);
  const nextIndex = idx === -1 ? 0 : (idx + 1) % speeds.length;
  return speeds[nextIndex];
}
