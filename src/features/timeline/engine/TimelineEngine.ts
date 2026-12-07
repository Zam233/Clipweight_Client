/**
 * TimelineEngine — Canvas 2D multi-track timeline engine.
 * Manages viewport (zoom/scroll), the render loop, and all pointer interactions
 * (scrub, select, marquee, move, trim, snap, pan).
 */
import type { Track, Clip } from '@/types/timeline';
import { t as i18nT } from '@/i18n';
import type { MotionSpecMarker } from '@/features/textMotion/markers';
import { useTimelineStore } from '@/stores/timelineStore';
import { useVisualCommentStore } from '@/stores/visualCommentStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { usePreviewStore } from '@/stores/previewStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useAgentStore } from '@/stores/agentStore';
import { computeTimelineDiff, type TimelineDiff } from '@/features/agent/timelineDiff';
import { normalizeClipKind } from '@/lib/utils';
import { useHistoryStore } from '@/stores/historyStore';
import {
  makeLayout, xToTime, yToTrackIndex, timeToX, trackToY,
  makeDragState, scrollbarGeom, vScrollbarGeom, MIN_ZOOM, MAX_ZOOM, DEFAULT_ZOOM, TRIM_HANDLE_PX,
  type TimelineLayout, type DragState, type Marker,
} from './types';
import {
  drawBackground, drawTrackLanes, drawRuler, drawTrackHeaders,
  drawSceneBand, drawCommentPins,
  drawClip, drawPlayhead, drawMarkers, drawMotionSpecMarkers, drawSnapGuide, drawMarquee, drawEmptyState,
  drawHorizontalScrollbar, drawVerticalScrollbar, drawInteractionHud, drawTimelineDiffOverlay,
} from './renderers';
import { collectSnapTargets, applySnap } from './snap';
import { clamp } from '@/lib/utils';
import { mediaManager, withMediaToken } from '@/services/media/mediaManager';
import { toast } from '@/stores/toastStore';

export class TimelineEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private cssW = 0;
  private cssH = 0;

  // Viewport
  zoom = DEFAULT_ZOOM;
  scrollX = 0;
  scrollY = 0;

  // Interaction
  private drag: DragState = makeDragState();
  private hoveredClipId: string | null = null;
  private hoveredTrackId: string | null = null;
  private scrollbarHover = false;
  private vScrollbarHover = false;
  private manualScrollUntil = 0;
  private lastClickTime = 0;
  private lastClickX = 0;
  private lastHeaderClickTime = 0;
  private lastHeaderTrackId = '';
  markers: Marker[] = [];
  motionSpecMarkers: MotionSpecMarker[] = [];
  /** M14: 范围工具点击回调（面板接线：两击设置 In/Out 区间） */
  onRangePoint: ((t: number) => void) | null = null;
  /** M8: 标记变更回调（增/删/改名后触发；面板接线写回 timelineStore 持久化） */
  onMarkersChange: ((markers: Marker[]) => void) | null = null;
  /** M8: 双击已有标记触发重命名（面板接线弹出命名输入框） */
  onMarkerRename: ((time: number) => void) | null = null;
  /** WP-2.3: 双击轨道头轨名触发重命名 */
  onTrackRename: ((trackId: string, name: string) => void) | null = null;
  onMotionSpecMarkerClick: ((marker: MotionSpecMarker) => void) | null = null;
  onMotionSpecMarkerDrag: ((marker: MotionSpecMarker, time: number) => void) | null = null;
  private motionDrag: MotionSpecMarker | null = null;
  /** Drop feedback animation: green=placed before/after, red=reject (middle) */
  dropFeedback: { type: 'before' | 'after' | 'reject'; clipId: string; trackId: string; time: number } | null = null;
  private feedbackTimer: ReturnType<typeof setTimeout> | null = null;

  private rafId = 0;
  private dirty = true;
  private disposed = false;
  private unsubscribers: (() => void)[] = [];
  private resizeObserver: ResizeObserver | null = null;
  /** C2: Alt 键当前是否按住（用于悬停光标切换） */
  private altKeyHeld = false;
  private dragAnchorTrackId = '';
  private _keyHandler: ((e: KeyboardEvent) => void) | null = null;
  private _keyUnsubs: (() => void)[] | null = null;
  private diffCache: { cur: unknown; agent: unknown; diff: TimelineDiff } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('TimelineEngine: Canvas 2D context unavailable');
    }
    this.ctx = ctx;

    this.resize();
    this.bindStoreSubscriptions();
    this.bindPointerEvents();
    this.bindWheelEvent();
    this.bindResizeObserver();
    // TL-13：初始渲染一帧后即挂起（无 dirty 不再 60fps 空转）
    this.requestRender();
  }

  // ── lifecycle ────────────────────────────────────────
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    // TL-13：dispose 同时清掉反馈定时器，避免卸载后回调仍写 dropFeedback/触发渲染
    if (this.feedbackTimer) {
      clearTimeout(this.feedbackTimer);
      this.feedbackTimer = null;
    }
    this.dropFeedback = null;
    this.unsubscribers.forEach((u) => u());
    this.removePointerEvents();
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  requestRender() {
    this.dirty = true;
    this.ensureLoop();
  }

  /** Show drop feedback animation (green flash = placed, red shake = rejected) */
  private showDropFeedback(type: 'before' | 'after' | 'reject', clipId: string, trackId: string, time: number) {
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.dropFeedback = { type, clipId, trackId, time };
    this.requestRender();
    this.feedbackTimer = setTimeout(() => {
      this.dropFeedback = null;
      this.requestRender();
    }, 600);
  }

  /** TL-04：锁定/隐藏轨投放被拒时给可读反馈（toast + 既有红色 reject 反馈态）。 */
  private rejectDrop(reason: 'locked' | 'hidden', trackId: string, time: number) {
    this.showDropFeedback('reject', '', trackId, time);
    toast(
      reason === 'locked'
        ? i18nT('feat_timeline.k_c4f662a5')
        : i18nT('feat_timeline.k_3360eefe'),
      'error',
    );
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.cssW = Math.max(1, rect.width);
    this.cssH = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.cssH}px`;
    this.clampScroll();
    this.requestRender();
  }

  private bindResizeObserver() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    this.resizeObserver = new ResizeObserver(() => {
      if (this.disposed) return;
      this.resize();
    });
    this.resizeObserver.observe(parent);
  }

  // ── store subscriptions ──────────────────────────────
  private bindStoreSubscriptions() {
    const mark = () => this.requestRender();
    this.unsubscribers.push(useTimelineStore.subscribe((s, prev) => {
      if (s.timeline !== prev.timeline) mark();
    }));
    this.unsubscribers.push(useSelectionStore.subscribe((s, prev) => {
      if (s.selectedClipIds !== prev.selectedClipIds || s.selectedTrackId !== prev.selectedTrackId || s.toolMode !== prev.toolMode) mark();
    }));
    this.unsubscribers.push(usePreviewStore.subscribe((s, prev) => {
      if (s.currentTimeSec !== prev.currentTimeSec || s.loopRegion !== prev.loopRegion) {
        if (s.isPlaying && Date.now() > this.manualScrollUntil) {
          this.scrollToPlayhead(s.currentTimeSec);
        }
        mark();
      }
    }));
    this.unsubscribers.push(useSettingsStore.subscribe((s, prev) => {
      if (s.showFramesInRuler !== prev.showFramesInRuler || s.snapEnabled !== prev.snapEnabled || s.snapToGrid !== prev.snapToGrid) mark();
    }));
    this.unsubscribers.push(useAgentStore.subscribe((s, prev) => {
      if (s.agentTimeline !== prev.agentTimeline) mark();
    }));
    this.unsubscribers.push(mediaManager.onChange(mark));
  }

  private layout(): TimelineLayout {
    return makeLayout(this.cssW, this.cssH, this.zoom, this.scrollX, this.scrollY);
  }

  // ── render loop ──────────────────────────────────────
  // TL-13（PRD §5C P3）：空闲挂起 rAF。播放头/片段都是纯状态绘制（无扫光动画），
  // 旧实现空闲也 60fps 调度 RAF（每次 render 前只做 clampScroll，白耗电）。
  // dirty（store 变化/拖拽/反馈动画）时启动循环，连续 2 帧无变化即停。
  private loop = () => {
    this.rafId = 0;
    if (this.disposed) return;
    // Always clamp scroll — keeps viewport valid after timeline changes (e.g., all clips deleted)
    this.clampScroll();
    // Keep animating while drop feedback is active
    if (this.dropFeedback) this.dirty = true;
    if (this.dirty) {
      this.dirty = false;
      try {
        this.render();
      } catch (err) {
        // A single bad frame must never kill the render loop permanently —
        // log it and keep the loop alive so the next frame can recover.
        console.error('[TimelineEngine] render error:', err);
      }
      // 有一帧渲染过 → 再排一帧（连续变化如拖拽/动画期间持续重绘）
      this.rafId = requestAnimationFrame(this.loop);
    }
    // dirty=false 时不重排：下一次 store 订阅/feedback 会调用 requestRender 重新启动
  };

  /** TL-13：按需启动渲染循环（幂等——已有循环在跑就不重排）。 */
  private ensureLoop(): void {
    if (this.rafId === 0 && !this.disposed) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  private render() {
    const { ctx, dpr } = this;
    const L = this.layout();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const timeline = useTimelineStore.getState().timeline;
    const selection = useSelectionStore.getState();
    const playhead = usePreviewStore.getState().currentTimeSec;
    const tracks = timeline.tracks;

    drawBackground(ctx, L);
    drawTrackLanes(ctx, L, tracks, selection.selectedTrackId);

    // Clips (with drag ghosts)
    if (tracks.length === 0) {
      drawEmptyState(ctx, L);
    } else {
      const isMoving = this.drag.mode === 'move-clip';
      for (let i = 0; i < tracks.length; i++) {
        if (tracks[i].hidden) continue; // M7: 隐藏轨道不渲染
        for (const clip of tracks[i].clips) {
          const isDragged = isMoving && this.drag.origClips.has(clip.id);
          if (isDragged) continue; // draw ghosts after, on top
          drawClip(ctx, L, tracks[i], i, clip, {
            selected: selection.selectedClipIds.includes(clip.id),
            hovered: clip.id === this.hoveredClipId,
          });
        }
      }
      // Draw dragged ghosts on top
      if (isMoving) {
        for (const [id, orig] of this.drag.origClips) {
          const track = tracks.find((t) => t.clips.some((c) => c.id === id))
            ?? tracks.find((t) => t.id === orig.track_id);
          if (!track) continue;
          const tIdx = tracks.indexOf(track);
          drawClip(ctx, L, track, tIdx, orig, {
            selected: true,
            hovered: false,
            isDragGhost: true,
            ghostDeltaTime: this.drag.deltaTime,
            ghostDeltaTrack: this.drag.deltaTrack,
          });
        }
      }
      // Trim ghost
      if ((this.drag.mode === 'trim-start' || this.drag.mode === 'trim-end') && this.drag.trimOrig) {
        const orig = this.drag.trimOrig;
        const track = tracks.find((t) => t.id === orig.track_id);
        if (track) {
          const tIdx = tracks.indexOf(track);
          const ghost = this.computeTrimGhost();
          if (ghost) {
            drawClip(ctx, L, track, tIdx, ghost, {
              selected: true, hovered: false, isDragGhost: true,
            });
          }
        }
      }
    }

    // D3: 非遮挡 AI 提案差异外框高亮（新增绿 / 修改琥珀 / 删除红）
    const agentTimeline = useAgentStore.getState().agentTimeline;
    if (agentTimeline && tracks.length > 0) {
      if (!this.diffCache || this.diffCache.cur !== timeline || this.diffCache.agent !== agentTimeline) {
        this.diffCache = {
          cur: timeline,
          agent: agentTimeline,
          diff: computeTimelineDiff(timeline, agentTimeline),
        };
      }
      drawTimelineDiffOverlay(ctx, L, tracks, this.diffCache.diff);
    } else {
      this.diffCache = null;
    }

    if (this.drag.snapX !== null) drawSnapGuide(ctx, L, this.drag.snapX);
    if (this.drag.marquee) drawMarquee(ctx, this.drag.marquee);
    drawTrackHeaders(ctx, L, tracks, selection.selectedTrackId, this.hoveredTrackId);
    drawRuler(ctx, L, timeline.fps);
    if (timeline.scenes && timeline.scenes.length > 0) {
      drawSceneBand(ctx, L, timeline.scenes);
    }
    const vcState = useVisualCommentStore.getState();
    if (vcState.drafts.length > 0 || vcState.comments.length > 0) {
      const pins = [
        ...vcState.comments.map((c) => ({
          comment_id: c.comment_id,
          time_sec: c.time_sec,
          status: c.status,
          highlighted: vcState.highlightedCommentId === c.comment_id,
        })),
        ...vcState.drafts.map((d) => ({
          comment_id: d.comment_id,
          time_sec: d.time_sec,
          status: 'draft',
          highlighted: vcState.highlightedCommentId === d.comment_id,
        })),
      ];
      drawCommentPins(ctx, L, pins);
    }
    drawMarkers(ctx, L, this.markers);
    drawMotionSpecMarkers(ctx, L, this.motionSpecMarkers);
    drawPlayhead(ctx, L, playhead);

    // Drop feedback animation
    if (this.dropFeedback) {
      const fb = this.dropFeedback;
      const track = tracks.find((t) => t.id === fb.trackId);
      const clip = track?.clips.find((c) => c.id === fb.clipId);
      if (track && clip) {
        const tIdx = tracks.indexOf(track);
        const x = timeToX(clip.start_sec, L);
        const w = clip.duration_sec * L.zoom;
        const y = trackToY(tIdx, L);
        const h = L.trackH - 6;
        const elapsed = Date.now() % 600;
        if (fb.type === 'reject') {
          // Red shake — oscillate horizontally
          const shake = Math.sin(elapsed / 40) * 4 * (1 - elapsed / 600);
          ctx.save();
          ctx.strokeStyle = 'rgba(244,67,54,0.9)';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(x + shake + 1, y + 4, w - 2, h - 2);
          ctx.restore();
        } else {
          // Green flash — pulse the placed clip outline
          const alpha = 0.9 * (1 - elapsed / 600);
          ctx.save();
          ctx.strokeStyle = `rgba(52,211,153,${alpha})`;
          ctx.lineWidth = 2.5;
          ctx.strokeRect(x + 1, y + 4, w - 2, h - 2);
          ctx.restore();
        }
      }
    }

    // WP-2.3: 滚动修剪与音频增益实时 HUD
    if (this.drag.mode === 'gain' && this.drag.gainClipId) {
      const gClip = useTimelineStore.getState().getClip(this.drag.gainClipId);
      if (gClip) {
        const pct = Math.round(gClip.volume * 100);
        const db = gClip.volume > 0.001 ? `${(20 * Math.log10(gClip.volume)).toFixed(1)} dB` : '-∞ dB';
        drawInteractionHud(ctx, L, this.lastMouse.x, this.lastMouse.y, `${db} · ${pct}%`);
      }
    } else if ((this.drag.mode === 'trim-start' || this.drag.mode === 'trim-end') && this.drag.trimOrig && this.altKeyHeld) {
      const ghost = this.computeTrimGhost();
      if (ghost) {
        const delta = this.drag.mode === 'trim-start'
          ? ghost.start_sec - this.drag.trimOrig.start_sec
          : ghost.duration_sec - this.drag.trimOrig.duration_sec;
        const sign = delta >= 0 ? '+' : '';
        drawInteractionHud(ctx, L, this.lastMouse.x, this.lastMouse.y, `Rolling · ${sign}${delta.toFixed(2)}s`);
      }
    }

    // Horizontal & vertical scrollbars — drawn last so they sit on top
    const sbState = this.drag.mode === 'scrollbar' ? 'drag' : this.scrollbarHover ? 'hover' : 'idle';
    drawHorizontalScrollbar(ctx, L, timeline.duration_sec * L.zoom, sbState);
    const vsbState = this.drag.mode === 'vscrollbar' ? 'drag' : this.vScrollbarHover ? 'hover' : 'idle';
    drawVerticalScrollbar(ctx, L, tracks.length * L.trackH, vsbState);
  }

  // ── pointer interactions ─────────────────────────────
  private onPointerDown = (e: PointerEvent) => {
    this.canvas.setPointerCapture(e.pointerId);
    const L = this.layout();
    const { x, y } = this.localPos(e);
    const timeline = useTimelineStore.getState().timeline;
    const selection = useSelectionStore.getState();
    const preview = usePreviewStore.getState();

    this.drag = makeDragState();
    this.drag.startMouse = { x, y };
    this.drag.startTime = xToTime(x, L);

    // Middle button → pan
    if (e.button === 1) {
      this.drag.mode = 'pan';
      return;
    }

    // Ruler → scrub or double-click to add marker (M8: dblclick on existing marker → rename)
    if (y < L.rulerH) {
      const now = performance.now();
      const clickTime = xToTime(x, L);
      const nearMotion = this.motionSpecMarkers.find(
        (m) => Math.abs(timeToX(m.time, L) - x) < 6,
      );
      if (nearMotion) {
        this.motionDrag = nearMotion;
        this.drag.mode = 'motion-marker';
        this.onMotionSpecMarkerClick?.(nearMotion);
        return;
      }
      if (now - this.lastClickTime < 400 && Math.abs(x - this.lastClickX) < 10) {
        // 命中已有标记（6px 内）→ 触发重命名；否则新增
        const near = this.markers.find((m) => Math.abs(timeToX(m.time, L) - x) < 6);
        if (near) {
          this.onMarkerRename?.(near.time);
        } else {
          this.markers.push({ time: Math.max(0, clickTime) });
          this.markers.sort((a, b) => a.time - b.time);
          this.requestRender();
          this.onMarkersChange?.(this.markers);
        }
        this.drag.mode = 'none';
        return;
      }
      this.lastClickTime = now;
      this.lastClickX = x;
      this.drag.mode = 'scrub';
      // Pause playback so the playhead doesn't fight the user's scrub drag
      preview.setPlaying(false);
      preview.setCurrentTime(Math.max(0, clickTime));
      return;
    }

    // Header → direct M/L/H toggle buttons, double-click rename, or select track (WP-2.3)
    if (x < L.headerW) {
      const tIdx = yToTrackIndex(y, L);
      if (tIdx >= 0 && tIdx < timeline.tracks.length) {
        const tr = timeline.tracks[tIdx];
        const rowY = trackToY(tIdx, L);
        const btnY = rowY + L.trackH / 2 - 9;
        const inBtnY = y >= btnY && y <= btnY + 18;
        if (inBtnY && x >= L.headerW - 60 && x <= L.headerW - 42) {
          useHistoryStore.getState().pushState(timeline, 'track-state');
          useTimelineStore.getState().toggleTrackMute(tr.id);
          return;
        }
        if (inBtnY && x >= L.headerW - 40 && x <= L.headerW - 22) {
          useHistoryStore.getState().pushState(timeline, 'track-state');
          useTimelineStore.getState().toggleTrackLock(tr.id);
          return;
        }
        if (inBtnY && x >= L.headerW - 20 && x <= L.headerW - 2) {
          useHistoryStore.getState().pushState(timeline, 'track-state');
          useTimelineStore.getState().toggleTrackHidden(tr.id);
          return;
        }
        selection.selectTrack(tr.id);
        const now = performance.now();
        if (now - this.lastHeaderClickTime < 400 && this.lastHeaderTrackId === tr.id) {
          this.onTrackRename?.(tr.id, tr.name);
          this.lastHeaderClickTime = 0;
        } else {
          this.lastHeaderClickTime = now;
          this.lastHeaderTrackId = tr.id;
        }
      }
      return;
    }

    // Vertical scrollbar → drag to scroll tracks (WP-2.3)
    const vg = vScrollbarGeom(L, timeline.tracks.length * L.trackH);
    if (vg.maxY > 0 && x >= vg.x && y >= vg.trackY && y < vg.trackY + vg.trackH) {
      this.drag.mode = 'vscrollbar';
      this.manualScrollUntil = Date.now() + 2500;
      if (y >= vg.thumbY && y <= vg.thumbY + vg.thumbH) {
        this.drag.scrollbarGrabOffset = y - vg.thumbY;
      } else {
        this.drag.scrollbarGrabOffset = vg.thumbH / 2;
        this.applyVScrollbarScroll(y);
      }
      return;
    }

    // Horizontal scrollbar → drag to scroll
    if (y >= L.height - L.scrollbarH && x >= L.headerW) {
      const g = this.hScrollbar();
      if (g.maxX > 0) {
        this.drag.mode = 'scrollbar';
        if (x >= g.thumbX && x <= g.thumbX + g.thumbW) {
          // Grab the thumb directly
          this.drag.scrollbarGrabOffset = x - g.thumbX;
        } else {
          // Click on the track → jump so the thumb centres on the click, then drag
          this.drag.scrollbarGrabOffset = g.thumbW / 2;
          this.applyScrollbarScroll(x);
        }
      }
      return;
    }

    const hit = this.hitTestClip(x, y);

    // Razor tool → split
    if (selection.toolMode === 'razor' && hit) {
      const t = xToTime(x, L);
      // P2-12: 先判断切点在片段边界内再推历史——旧实现先 push，
      // splitClip 对边界切分 no-op 时留下幽灵撤销点
      const rel = t - hit.clip.start_sec;
      if (rel <= 0.001 || rel >= hit.clip.duration_sec - 0.001) {
        useTimelineStore.getState().splitClip(hit.clip.id, t); // 边界 no-op，不推历史
        return;
      }
      useHistoryStore.getState().pushState(timeline, 'split');
      useTimelineStore.getState().splitClip(hit.clip.id, t);
      return;
    }

    // M14: 范围工具 → 两击设置区间（回调由面板接线，设置 In/Out loopRegion）
    if (selection.toolMode === 'range') {
      this.onRangePoint?.(xToTime(x, L));
      return;
    }

    if (hit) {
      const { clip, track } = hit;
      // C2: Alt+拖拽音频/波形片段 → 调整增益（音量）
      if (e.altKey && (track.kind === 'audio' || track.kind === 'waveform')) {
        this.altKeyHeld = true;
        this.drag.mode = 'gain';
        this.drag.gainClipId = clip.id;
        this.drag.gainStartVolume = clip.volume;
        // 批C(P0-1)：preSnapshot 引用记录在 drag 上，pointerup 有实际变更才推送
        this.drag.preSnapshot = useTimelineStore.getState().timeline;
        this.drag.preSnapshotLabel = 'gain';
        selection.selectClip(clip.id, e.shiftKey || e.ctrlKey || e.metaKey);
        selection.selectTrack(track.id);
        this.requestRender();
        return;
      }
      // Select (Shift=additive, Ctrl/Meta=toggle)
      if (!selection.selectedClipIds.includes(clip.id)) {
        selection.selectClip(clip.id, e.shiftKey || e.ctrlKey || e.metaKey);
      } else if (e.ctrlKey || e.metaKey) {
        // Ctrl+click selected clip → deselect it, don't start drag
        selection.selectClip(clip.id, true);
        selection.selectTrack(track.id);
        return;
      }
      // Shift+click on already-selected clip → keep selection (no-op for select)
      selection.selectTrack(track.id);

      // Determine move vs trim
      const clipX = timeToX(clip.start_sec, L);
      const clipW = clip.duration_sec * L.zoom;
      const selIds = useSelectionStore.getState().selectedClipIds;

      if (selIds.includes(clip.id) && x - clipX < TRIM_HANDLE_PX) {
        this.drag.mode = 'trim-start';
        this.drag.trimClipId = clip.id;
        this.drag.trimOrig = clip;
        // 批C(P0-1)：preSnapshot 延迟推送
        this.drag.preSnapshot = useTimelineStore.getState().timeline;
        this.drag.preSnapshotLabel = 'trim';
      } else if (selIds.includes(clip.id) && clipX + clipW - x < TRIM_HANDLE_PX) {
        this.drag.mode = 'trim-end';
        this.drag.trimClipId = clip.id;
        this.drag.trimOrig = clip;
        this.drag.preSnapshot = useTimelineStore.getState().timeline;
        this.drag.preSnapshotLabel = 'trim';
      } else {
        // Begin move for all selected clips (M2: 展开同组片段一起移动)
        this.drag.mode = 'move-clip';
        this.dragAnchorTrackId = track.id;
        const tl = useTimelineStore.getState().timeline;
        const store = useTimelineStore.getState();
        const moveIds = new Set(useSelectionStore.getState().selectedClipIds);
        // 组扩散：任一选中片段属于某组 → 整组加入移动集
        for (const id of [...moveIds]) {
          for (const gid of store.getGroupClipIds(id)) moveIds.add(gid);
        }
        for (const id of moveIds) {
          for (const tr of tl.tracks) {
            const c = tr.clips.find((cc) => cc.id === id);
            if (c) this.drag.origClips.set(id, c);
          }
        }
        // 批C(P0-1)：preSnapshot 延迟推送（单击不再产生幽灵历史）
        this.drag.preSnapshot = tl;
        this.drag.preSnapshotLabel = 'move';
      }
    } else {
      // Empty area → marquee
      this.drag.mode = 'marquee';
      this.drag.marquee = { x0: x, y0: y, x1: x, y1: y };
      if (!e.shiftKey) selection.deselectAll();
    }

    this.requestRender();
  };

  private onPointerMove = (e: PointerEvent) => {
    const L = this.layout();
    const { x, y } = this.localPos(e);

    if (this.drag.mode === 'none') {
      this.updateHover(x, y);
      this.updateCursor(x, y);
      return;
    }

    const settings = useSettingsStore.getState();

    switch (this.drag.mode) {
      case 'scrub': {
        usePreviewStore.getState().setCurrentTime(Math.max(0, xToTime(x, L)));
        // 拖动播放头越过画布左右边缘时联动水平滚动（指针已 capture，越界事件仍可达）。
        // 行为边界：滚动仅在 pointermove 事件驱动（指针停在边缘外不动则不继续滚动）。
        const EDGE = 24;
        if (x > L.width - EDGE) {
          this.scrollX += (x - (L.width - EDGE)) * 1.2;
          this.clampScroll();
          this.requestRender();
        } else if (x < L.headerW + EDGE) {
          this.scrollX -= ((L.headerW + EDGE) - x) * 1.2;
          this.clampScroll();
          this.requestRender();
        }
        break;
      }
      case 'motion-marker': {
        const t = Math.max(0, xToTime(x, L));
        usePreviewStore.getState().setCurrentTime(t);
        this.requestRender();
        break;
      }
      case 'pan': {
        const dx = x - this.drag.startMouse.x;
        const dy = y - this.drag.startMouse.y;
        this.scrollX = Math.max(0, this.scrollX - dx);
        this.scrollY = Math.max(0, this.scrollY - dy);
        this.drag.startMouse = { x, y };
        this.clampScroll();
        this.requestRender();
        break;
      }
      case 'scrollbar': {
        this.canvas.style.cursor = 'grabbing';
        this.manualScrollUntil = Date.now() + 2500;
        this.applyScrollbarScroll(x);
        break;
      }
      case 'vscrollbar': {
        this.canvas.style.cursor = 'grabbing';
        this.manualScrollUntil = Date.now() + 2500;
        this.applyVScrollbarScroll(y);
        break;
      }
      case 'marquee': {
        this.drag.marquee = { ...this.drag.marquee!, x1: x, y1: y };
        this.requestRender();
        break;
      }
      case 'move-clip': {
        const rawDelta = xToTime(x, L) - this.drag.startTime;
        const tl = useTimelineStore.getState().timeline;
        const ids = new Set(this.drag.origClips.keys());
        const targets = collectSnapTargets(
          tl.tracks, ids,
          usePreviewStore.getState().currentTimeSec,
          this.markers,
          this.visibleTimeRangePad(L),
        );
        // Candidate edges = min start and max end of dragged clips
        let minStart = Infinity, maxEnd = -Infinity;
        for (const c of this.drag.origClips.values()) {
          minStart = Math.min(minStart, c.start_sec);
          maxEnd = Math.max(maxEnd, c.start_sec + c.duration_sec);
        }
        const snapped = settings.snapEnabled
          ? applySnap([minStart, maxEnd], rawDelta, targets, L, settings.snapThresholdPx)
          : { deltaTime: rawDelta, snapX: null };

        // Prevent moving before 0
        const minDelta = -minStart;
        this.drag.deltaTime = Math.max(minDelta, snapped.deltaTime);
        this.drag.snapX = snapped.snapX;

        // Vertical track delta (Shift constrains horizontal-only)
        if (!e.shiftKey) {
          const startTrackIdx = this.trackIndexOf(
            this.dragAnchorTrackId || this.drag.origClips.values().next().value?.track_id,
          );
          const curTrackIdx = yToTrackIndex(y, L);
          this.drag.deltaTrack = curTrackIdx - startTrackIdx;
        }

        this.requestRender();
        break;
      }
      case 'trim-start':
      case 'trim-end': {
        this.drag.snapX = null;
        this.requestRender();
        break;
      }
      case 'gain': {
        // C2: 垂直拖拽 = 增益变化；向上放大，向下衰减。灵敏度 ~1/120 音量/px。
        const id = this.drag.gainClipId;
        if (id) {
          const dy = this.drag.startMouse.y - y;
          const vol = clamp(this.drag.gainStartVolume + dy / 120, 0, 2);
          useTimelineStore.getState().updateClip(id, { volume: Math.round(vol * 100) / 100 });
        }
        this.requestRender();
        break;
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    const L = this.layout();
    const store = useTimelineStore.getState();

    switch (this.drag.mode) {
      case 'motion-marker': {
        if (this.motionDrag) {
          this.onMotionSpecMarkerDrag?.(this.motionDrag, Math.max(0, xToTime(this.localPos(e).x, L)));
          this.motionDrag = null;
        }
        break;
      }
      case 'move-clip': {
        const dt = this.drag.deltaTime;
        const dtr = this.drag.deltaTrack;
        const draggedIds = new Set(this.drag.origClips.keys());
        let applied = false;
        if (Math.abs(dt) > 0.001 || dtr !== 0) {
          for (const [id, orig] of this.drag.origClips) {
            let targetTrackId = orig.track_id;
            if (dtr !== 0) {
              // 批C(P0-2)：每片落下前重读最新 store 状态（旧实现缓存旧 tl）
              const cur0 = useTimelineStore.getState().timeline;
              const origIdx = this.trackIndexOf(orig.track_id);
              const newIdx = clamp(origIdx + dtr, 0, cur0.tracks.length - 1);
              const candidate = cur0.tracks[newIdx];
              // P1-30: 源轨/目标轨锁定 → 拒绝跨轨移动（hitTestClip 与键盘
              // moveClipUp/Down 均校验锁定，拖拽路径原先不一致）
              const sourceTrack = cur0.tracks[origIdx];
              if (
                candidate && sourceTrack && !candidate.locked && !sourceTrack.locked
                && candidate.kind === sourceTrack.kind
              ) {
                targetTrackId = candidate.id;
              }
            }
            // 批C(P0-2)：每片落下前重读（前一片刚落位，轨道已变化）
            const cur = useTimelineStore.getState().timeline;
            const newStartSec = Math.max(0, orig.start_sec + dt);
            const targetTrack = cur.tracks.find((t) => t.id === targetTrackId);
            if (!targetTrack) continue;

            const dur = orig.duration_sec;
            // 批C(P0-2)：重叠判定排除全部同批拖拽片段（旧实现只排除自己）
            const isFree = (start: number) =>
              start >= 0 && !targetTrack.clips.some(
                (c) => !draggedIds.has(c.id)
                  && c.start_sec < start + dur && c.start_sec + c.duration_sec > start,
              );
            const overlapping = targetTrack.clips.find(
              (c) => !draggedIds.has(c.id)
                && c.start_sec < newStartSec + dur && c.start_sec + c.duration_sec > newStartSec,
            );

            if (!overlapping) {
              store.moveClip(id, targetTrackId, newStartSec);
              applied = true;
              continue;
            }

            // Collision: determine drop zone by position within the overlapping clip
            // 10% front → place before · 80% middle → reject · 10% back → place after
            const clipStart = overlapping.start_sec;
            const clipEnd = overlapping.start_sec + overlapping.duration_sec;
            const clipDur = overlapping.duration_sec;
            const dropCenter = newStartSec + dur / 2;
            const relPos = clipDur > 0 ? (dropCenter - clipStart) / clipDur : 0.5;

            let placeAt: number | null = null;
            let zone: 'before' | 'after' | 'reject' = 'reject';
            if (relPos < 0.1) {
              zone = 'before';
              placeAt = Math.max(0, clipStart - dur);
            } else if (relPos > 0.9) {
              zone = 'after';
              placeAt = clipEnd;
            }

            if (placeAt !== null && isFree(placeAt)) {
              store.moveClip(id, targetTrackId, placeAt);
              applied = true;
              this.showDropFeedback(zone, id, targetTrackId, placeAt);
            } else {
              this.showDropFeedback('reject', id, targetTrackId, newStartSec);
            }
          }
        }
        // 批C(P0-1)：有实际落位才推送 pre-drag 快照（单击不再产生幽灵历史）
        if (applied && this.drag.preSnapshot) {
          useHistoryStore.getState().pushState(this.drag.preSnapshot, this.drag.preSnapshotLabel || 'move');
        }
        break;
      }
      case 'trim-start': {
        const ghost = this.computeTrimGhost();
        if (ghost && this.drag.trimOrig && this.drag.preSnapshot) {
          const orig = this.drag.trimOrig;
          // P0-03：与拖拽前值比较判定实际变更——旧守卫取样自变更前的 store 快照，
          // `store.timeline !== preSnapshot` 恒为 false → 修剪从不进撤销栈
          const changed =
            ghost.start_sec !== orig.start_sec ||
            ghost.duration_sec !== orig.duration_sec ||
            ghost.source_offset_sec !== orig.source_offset_sec;
          if (changed) {
            // M1: Alt+trim-start → rolling 编辑（边界共享，此消彼长）
            if (this.altKeyHeld) {
              store.rollingTrim(orig.id, ghost.start_sec - orig.start_sec, 'start');
            } else {
              store.updateClip(orig.id, {
                start_sec: ghost.start_sec,
                duration_sec: ghost.duration_sec,
                source_offset_sec: ghost.source_offset_sec,
              });
            }
            useHistoryStore.getState().pushState(this.drag.preSnapshot, this.drag.preSnapshotLabel || 'trim');
          }
        }
        break;
      }
      case 'trim-end': {
        const ghost = this.computeTrimGhost();
        if (ghost && this.drag.trimOrig && this.drag.preSnapshot) {
          const orig = this.drag.trimOrig;
          // P0-03：与拖拽前值比较判定实际变更（同 trim-start）
          const changed = ghost.duration_sec !== orig.duration_sec;
          if (changed) {
            // M1: Alt+trim-end → rolling 编辑
            if (this.altKeyHeld) {
              store.rollingTrim(orig.id, ghost.duration_sec - orig.duration_sec, 'end');
            } else {
              store.updateClip(orig.id, { duration_sec: ghost.duration_sec });
            }
            useHistoryStore.getState().pushState(this.drag.preSnapshot, this.drag.preSnapshotLabel || 'trim');
          }
        }
        break;
      }
      case 'gain': {
        // 批C(P0-1)：增益拖拽有实际变化才推送拖拽前快照
        if (this.drag.preSnapshot && store.timeline !== this.drag.preSnapshot) {
          useHistoryStore.getState().pushState(this.drag.preSnapshot, 'gain');
        }
        break;
      }
      case 'marquee': {
        if (this.drag.marquee) {
          const m = this.drag.marquee;
          const t0 = xToTime(Math.min(m.x0, m.x1), L);
          const t1 = xToTime(Math.max(m.x0, m.x1), L);
          const tr0 = yToTrackIndex(Math.min(m.y0, m.y1), L);
          const tr1 = yToTrackIndex(Math.max(m.y0, m.y1), L);
          const tl = store.timeline;
          const trackIds = tl.tracks
            .filter((_, i) => i >= tr0 && i <= tr1)
            .map((t) => t.id);
          useSelectionStore.getState().selectClipsInRange(t0, t1, trackIds);
        }
        break;
      }
    }

    this.drag = makeDragState();
    this.requestRender();
  };

  private onPointerCancel = () => {
    // 系统手势/中断：放弃当前拖拽，不提交任何变更，避免 drag 状态卡死
    this.drag = makeDragState();
    this.requestRender();
  };

  private computeTrimGhost(): Clip | null {
    const orig = this.drag.trimOrig;
    if (!orig) return null;
    const L = this.layout();
    const { x } = this.lastMouse;
    let t = xToTime(x, L);

    // 轮77：修剪边缘吸附——与移动吸附共用目标集/阈值（此前 trim 显式关闭吸附，
    // 对齐到相邻片段边界只能靠像素级微调）
    const settings = useSettingsStore.getState();
    if (settings.snapEnabled) {
      const targets = collectSnapTargets(
        useTimelineStore.getState().timeline.tracks,
        new Set([orig.id]),
        usePreviewStore.getState().currentTimeSec,
        this.markers,
        this.visibleTimeRangePad(L),
      );
      const snapped = applySnap([t], 0, targets, L, settings.snapThresholdPx);
      if (snapped.snapX !== null) {
        // applySnap 返回的是增量（deltaTime），不是绝对时间
        t = t + snapped.deltaTime;
        this.drag.snapX = snapped.snapX;
      } else {
        this.drag.snapX = null;
      }
    } else {
      this.drag.snapX = null;
    }

    if (this.drag.mode === 'trim-start') {
      const end = orig.start_sec + orig.duration_sec;
      // P0-04：与 store.trimClipStart 同语义——左边界不越过同轨上一片段的结尾，
      // 否则拖拽路径可造出同轨重叠（键盘微调路径有钳制，拖拽路径原先没有）
      const { prevEnd } = this.trimNeighborBounds(orig);
      const newStart = clamp(t, prevEnd, end - 0.1);
      const delta = newStart - orig.start_sec;
      return {
        ...orig,
        start_sec: newStart,
        duration_sec: end - newStart,
        source_offset_sec: Math.max(0, orig.source_offset_sec + delta * orig.speed),
      };
    }
    if (this.drag.mode === 'trim-end') {
      // P0-04：与 store.trimClipEnd 同语义——右边界不越过同轨下一片段起点
      const { nextStart } = this.trimNeighborBounds(orig);
      const newEnd = Math.max(orig.start_sec + 0.1, Math.min(t, nextStart));
      return { ...orig, duration_sec: newEnd - orig.start_sec };
    }
    return null;
  }

  /** P0-04：修剪的邻居边界（与 timelineStore.trimClipStart/trimClipEnd 的钳制同语义）。 */
  private trimNeighborBounds(orig: Clip): { prevEnd: number; nextStart: number } {
    const tl = useTimelineStore.getState().timeline;
    const track = tl.tracks.find((tr) => tr.clips.some((c) => c.id === orig.id));
    if (!track) return { prevEnd: 0, nextStart: Infinity };
    const prevEnd = track.clips
      .filter((o) => o.id !== orig.id && o.start_sec + o.duration_sec <= orig.start_sec + 0.001)
      .reduce((m, o) => Math.max(m, o.start_sec + o.duration_sec), 0);
    const nextStart = track.clips
      .filter((o) => o.id !== orig.id && o.start_sec >= orig.start_sec + 0.1)
      .reduce((m, o) => Math.min(m, o.start_sec), Infinity);
    return { prevEnd, nextStart };
  }

  /** P2-07: 视口时间范围（左右各放宽一个视口宽，拖动靠近边缘时吸附稳定）。 */
  private visibleTimeRangePad(L: Parameters<typeof timeToX>[1]): { start: number; end: number } {
    const w = this.canvas.clientWidth || this.canvas.width || 1200;
    const left = xToTime(0, L);
    const right = xToTime(w, L);
    const pad = Math.max(1, right - left);
    return { start: Math.max(0, left - pad), end: right + pad };
  }

  private lastMouse = { x: 0, y: 0 };

  hitTestClip(x: number, y: number): { clip: Clip; track: Track } | null {
    const L = this.layout();
    const tl = useTimelineStore.getState().timeline;
    const tIdx = yToTrackIndex(y, L);
    if (tIdx < 0 || tIdx >= tl.tracks.length) return null;
    const track = tl.tracks[tIdx];
    if (track.locked) return null;
    if (track.hidden) return null; // P1-37：隐藏轨不可被点选
    const t = xToTime(x, L);
    for (const clip of track.clips) {
      if (t >= clip.start_sec && t <= clip.start_sec + clip.duration_sec) {
        return { clip, track };
      }
    }
    return null;
  }

  private trackIndexOf(trackId?: string): number {
    if (!trackId) return 0;
    const idx = useTimelineStore.getState().timeline.tracks.findIndex((t) => t.id === trackId);
    return idx === -1 ? 0 : idx;
  }

  private updateHover(x: number, y: number) {
    const L = this.layout();
    // Don't highlight clips/tracks while the pointer is over the scrollbar
    if (y >= L.height - L.scrollbarH && x >= L.headerW) {
      if (this.hoveredClipId !== null || this.hoveredTrackId !== null) {
        this.hoveredClipId = null;
        this.hoveredTrackId = null;
        this.requestRender();
      }
      return;
    }
    const hit = this.hitTestClip(x, y);
    const newHover = hit?.clip.id ?? null;
    const tIdx = yToTrackIndex(y, L);
    const tl = useTimelineStore.getState().timeline;
    const newTrackHover = tIdx >= 0 && tIdx < tl.tracks.length ? tl.tracks[tIdx].id : null;

    if (newHover !== this.hoveredClipId || newTrackHover !== this.hoveredTrackId) {
      this.hoveredClipId = newHover;
      this.hoveredTrackId = newTrackHover;
      this.requestRender();
    }
  }

  private updateCursor(x: number, y: number) {
    const L = this.layout();
    // Scrollbar hover → brighten thumb + grab cursor
    const tlH = useTimelineStore.getState().timeline.tracks.length * L.trackH;
    const vg = vScrollbarGeom(L, tlH);
    const inVScroll = vg.maxY > 0 && x >= vg.x && y >= vg.trackY && y < vg.trackY + vg.trackH;
    if (inVScroll !== this.vScrollbarHover) {
      this.vScrollbarHover = inVScroll;
      this.requestRender();
    }
    if (inVScroll) {
      this.canvas.style.cursor = 'grab';
      return;
    }
    const inScrollbar = y >= L.height - L.scrollbarH && x >= L.headerW && this.hScrollbar().maxX > 0;
    if (inScrollbar !== this.scrollbarHover) {
      this.scrollbarHover = inScrollbar;
      this.requestRender();
    }
    if (inScrollbar) {
      this.canvas.style.cursor = 'grab';
      return;
    }
    if (y < L.rulerH) {
      this.canvas.style.cursor = 'text';
      return;
    }
    const hit = this.hitTestClip(x, y);
    if (!hit) {
      this.canvas.style.cursor = 'default';
      return;
    }
    // C2: Alt 悬停音频/波形片段 → 增益拖拽光标
    if (this.altKeyHeld && (hit.track.kind === 'audio' || hit.track.kind === 'waveform')) {
      this.canvas.style.cursor = 'ns-resize';
      return;
    }
    const clipX = timeToX(hit.clip.start_sec, L);
    const clipW = hit.clip.duration_sec * L.zoom;
    if (x - clipX < TRIM_HANDLE_PX || clipX + clipW - x < TRIM_HANDLE_PX) {
      this.canvas.style.cursor = 'ew-resize';
    } else {
      this.canvas.style.cursor = 'grab';
    }
  }

  // ── zoom / scroll ─────────────────────────────────────
  private onWheel = (e: WheelEvent) => {
    if (this.disposed) return;
    e.preventDefault();
    const L = this.layout();
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;

    if (e.ctrlKey || e.metaKey || e.altKey) {
      // Ctrl/Cmd/Alt+wheel → zoom to cursor
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const timeAtCursor = xToTime(x, L);
      this.zoom = clamp(this.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      this.scrollX = Math.max(0, timeAtCursor * this.zoom - (x - L.headerW));
    } else if (e.shiftKey) {
      // Shift+wheel → horizontal scroll (browser puts delta in deltaX for Shift+wheel)
      const dx = e.deltaX || e.deltaY;
      this.scrollX = Math.max(0, this.scrollX + dx * 3);
    } else {
      // Plain wheel / trackpad pan: deltaX → horizontal, deltaY → vertical.
      // A mouse wheel emits deltaX=0 (vertical only); a trackpad two-finger
      // swipe emits real deltaX/deltaY, so horizontal swipes scroll sideways.
      if (e.deltaX) this.scrollX = Math.max(0, this.scrollX + e.deltaX);
      if (e.deltaY) this.scrollY = Math.max(0, this.scrollY + e.deltaY);
    }
    this.manualScrollUntil = Date.now() + 2500;
    this.clampScroll();
    this.requestRender();
  };

  private clampScroll() {
    const tl = useTimelineStore.getState().timeline;
    const L = this.layout();
    const maxX = Math.max(0, tl.duration_sec * L.zoom - (L.width - L.headerW));
    const maxY = Math.max(0, tl.tracks.length * L.trackH - (L.height - L.rulerH - L.scrollbarH));
    this.scrollX = clamp(this.scrollX, 0, maxX);
    this.scrollY = clamp(this.scrollY, 0, maxY);
  }

  /** Horizontal scrollbar geometry for the current viewport & timeline. */
  private hScrollbar() {
    const L = this.layout();
    const contentW = useTimelineStore.getState().timeline.duration_sec * L.zoom;
    return scrollbarGeom(L, contentW);
  }

  /** Map a mouse X position to scrollX while dragging the scrollbar thumb. */
  private applyScrollbarScroll(mouseX: number) {
    const g = this.hScrollbar();
    const free = g.trackW - g.thumbW;
    if (free <= 0 || g.maxX <= 0) return;
    const thumbX = mouseX - this.drag.scrollbarGrabOffset - g.trackX;
    this.scrollX = clamp((thumbX / free) * g.maxX, 0, g.maxX);
    this.clampScroll();
    this.requestRender();
  }

  private applyVScrollbarScroll(mouseY: number) {
    const L = this.layout();
    const totalH = useTimelineStore.getState().timeline.tracks.length * L.trackH;
    const g = vScrollbarGeom(L, totalH);
    const free = g.trackH - g.thumbH;
    if (free <= 0 || g.maxY <= 0) return;
    const thumbY = mouseY - this.drag.scrollbarGrabOffset - g.trackY;
    this.scrollY = clamp((thumbY / free) * g.maxY, 0, g.maxY);
    this.clampScroll();
    this.requestRender();
  }

  // ── public API ───────────────────────────────────────
  zoomIn() { this.setZoom(this.zoom * 1.3); }
  zoomOut() { this.setZoom(this.zoom / 1.3); }
  zoomToFit(durationSec: number) {
    if (durationSec <= 0) return;
    const L = this.layout();
    const avail = L.width - L.headerW - 40;
    this.setZoom(avail / durationSec);
  }
  /** Set zoom so that `seconds` worth of timeline fills the viewport. */
  zoomPreset(seconds: number) {
    const L = this.layout();
    const avail = L.width - L.headerW - 40;
    this.setZoom(avail / Math.max(0.1, seconds));
  }
  private setZoom(z: number) {
    const L = this.layout();
    const centerTime = xToTime(L.headerW + (L.width - L.headerW) / 2, L);
    this.zoom = clamp(z, MIN_ZOOM, MAX_ZOOM);
    this.scrollX = Math.max(0, centerTime * this.zoom - (L.width - L.headerW) / 2);
    this.applyThumbCacheLimits();
    this.clampScroll();
    this.requestRender();
  }

  /** V7b: 缩略图缓存上限随缩放级别自适应——缩小（一屏更多 clip）时放宽上限，
   *  放大（可见缩略图更少）时收紧，避免低缩放下 24 上限导致重采、高缩放下
   *  缓存驻留浪费。 */
  private applyThumbCacheLimits(): void {
    const perEntry = Math.round(clamp(24 * (DEFAULT_ZOOM / this.zoom), 16, 96));
    mediaManager.setThumbCacheLimit(perEntry);
    void import('./renderers').then(({ setThumbImageCacheLimit }) =>
      setThumbImageCacheLimit(perEntry * 8),
    );
  }

  addMarkerAtPlayhead() {
    const t = usePreviewStore.getState().currentTimeSec;
    if (!this.markers.some((m) => Math.abs(m.time - t) < 0.01)) {
      this.markers.push({ time: t });
      this.markers.sort((a, b) => a.time - b.time);
      this.requestRender();
      this.onMarkersChange?.(this.markers);
    }
  }

  /** M8: 从外部（store/项目加载）整体设置标记列表。 */
  setMarkers(markers: Marker[]) {
    this.markers = (markers ?? [])
      .map((m) => ({ time: Math.max(0, m.time), name: m.name ?? '' }))
      .sort((a, b) => a.time - b.time);
    this.requestRender();
  }
  setMotionSpecMarkers(markers: MotionSpecMarker[]) {
    this.motionSpecMarkers = markers;
    this.requestRender();
  }


  /** M8: 重命名标记（按 time 定位，不改变时间点）。 */
  renameMarker(time: number, name: string) {
    const m = this.markers.find((x) => Math.abs(x.time - time) < 0.01);
    if (!m) return false;
    m.name = name ?? '';
    this.requestRender();
    this.onMarkersChange?.(this.markers);
    return true;
  }

  /** Remove the marker nearest to the playhead (within 0.5s). */
  removeMarkerNearest() {
    const t = usePreviewStore.getState().currentTimeSec;
    let bestIdx = -1;
    let bestDist = 0.5;
    this.markers.forEach((m, i) => {
      const d = Math.abs(m.time - t);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    });
    if (bestIdx >= 0) {
      this.markers.splice(bestIdx, 1);
      this.requestRender();
      this.onMarkersChange?.(this.markers);
    }
  }

  clearMarkers() {
    this.markers = [];
    this.requestRender();
    this.onMarkersChange?.(this.markers);
  }

  /** Jump to the next marker after the playhead. */
  jumpToNextMarker() {
    const t = usePreviewStore.getState().currentTimeSec;
    const next = this.markers.find((m) => m.time > t + 0.01);
    if (next) usePreviewStore.getState().setCurrentTime(next.time);
  }

  /** Jump to the previous marker before the playhead. */
  jumpToPrevMarker() {
    const t = usePreviewStore.getState().currentTimeSec;
    const prev = [...this.markers].reverse().find((m) => m.time < t - 0.01);
    if (prev) usePreviewStore.getState().setCurrentTime(prev.time);
  }

  /** Jump to the next clip edge (start or end). TL-09：隐藏/锁定轨不参与编辑点跳转。 */
  jumpToNextEdit() {
    const t = usePreviewStore.getState().currentTimeSec;
    const tl = useTimelineStore.getState().timeline;
    let best = Infinity;
    for (const tr of tl.tracks) {
      if (tr.hidden || tr.locked) continue;
      for (const c of tr.clips) {
        if (c.start_sec > t + 0.001 && c.start_sec < best) best = c.start_sec;
        const end = c.start_sec + c.duration_sec;
        if (end > t + 0.001 && end < best) best = end;
      }
    }
    if (best < Infinity) usePreviewStore.getState().setCurrentTime(best);
  }

  /** Jump to the previous clip edge. TL-09：隐藏/锁定轨不参与编辑点跳转。 */
  jumpToPrevEdit() {
    const t = usePreviewStore.getState().currentTimeSec;
    const tl = useTimelineStore.getState().timeline;
    let best = -Infinity;
    for (const tr of tl.tracks) {
      if (tr.hidden || tr.locked) continue;
      for (const c of tr.clips) {
        if (c.start_sec < t - 0.001 && c.start_sec > best) best = c.start_sec;
        const end = c.start_sec + c.duration_sec;
        if (end < t - 0.001 && end > best) best = end;
      }
    }
    if (best > -Infinity) usePreviewStore.getState().setCurrentTime(best);
  }

  get markerCount() {
    return this.markers.length;
  }

  /**
   * Handle an asset dropped from the asset panel.
   * Computes the drop time/track from canvas coordinates and inserts a clip.
   */
  dropAssetAt(
    canvasX: number,
    canvasY: number,
    asset: {
      id: string;
      kind: string;
      filename: string;
      duration: number;
      local_path?: string;
      url?: string;
      startOffsetSec?: number;
    },
  ) {
    const L = this.layout();
    const store = useTimelineStore.getState();
    const dropTime = Math.max(0, xToTime(canvasX, L)) + (asset.startOffsetSec ?? 0);
    const dropTrackIdx = yToTrackIndex(canvasY, L);

    const clipKind = normalizeClipKind(asset.kind);
    const clipDuration = asset.duration || 5;
    // Snap drop time to a sensible grid (0.1s)
    const startSec = Math.round(dropTime * 10) / 10;
    const clipMeta: Record<string, unknown> = {
      title: asset.filename,
      ...(asset.local_path ? { local_path: asset.local_path } : {}),
      ...(asset.url ? { url: asset.url } : {}),
    };
    if ((clipKind === "video" || clipKind === "audio" || clipKind === "image") && !mediaManager.hasRealMedia(asset.id)) {
      if (asset.url) {
        mediaManager.registerUrl(asset.id, asset.url, clipKind);
      } else if (asset.local_path) {
        mediaManager.registerUrl(
          asset.id,
          withMediaToken(`/api/asset/by-path?path=${encodeURIComponent(asset.local_path)}`),
          clipKind,
        );
      }
    }

    // Find existing tracks of the same kind.
    // TL-04：锁定/隐藏轨既不作为投放目标，也不进入自动选轨候选（隐藏轨永不自动选）。
    const tracks = store.timeline.tracks;
    const isDroppable = (t: Track) => !t.locked && !t.hidden;
    const sameKindTracks = tracks.filter((t) => t.kind === clipKind && isDroppable(t));

    // 明确落在某个同类型轨道上：locked 直接拒绝并给反馈；hidden 不成其为投放目标
    const droppedOn = dropTrackIdx >= 0 && dropTrackIdx < tracks.length ? tracks[dropTrackIdx] : undefined;
    if (droppedOn && droppedOn.kind === clipKind && droppedOn.locked) {
      this.rejectDrop('locked', droppedOn.id, startSec);
      return;
    }
    if (droppedOn && droppedOn.kind === clipKind && droppedOn.hidden) {
      this.rejectDrop('hidden', droppedOn.id, startSec);
      return;
    }

    // Prefer the dropped-on track if its kind matches（已排除 locked/hidden）
    let targetTrack: Track | undefined =
      droppedOn && droppedOn.kind === clipKind && isDroppable(droppedOn)
        ? droppedOn
        : undefined;

    // Check overlap on the preferred track
    const hasOverlap = (track: typeof tracks[number]) =>
      track.clips.some((c) => c.start_sec < startSec + clipDuration && c.start_sec + c.duration_sec > startSec);

    if (targetTrack && hasOverlap(targetTrack)) {
      // Overlap on dropped track → append after last clip
      const lastEnd = targetTrack.clips.reduce((m, c) => Math.max(m, c.start_sec + c.duration_sec), 0);
      useHistoryStore.getState().pushState(store.timeline, 'drop');
      const clipId = store.addClip(targetTrack.id, {
        kind: clipKind,
        asset_id: asset.id,
        start_sec: lastEnd,
        duration_sec: clipDuration,
        metadata: clipMeta,
      });
      if (clipId) useSelectionStore.getState().selectClip(clipId);
      this.requestRender();
      return;
    }

    if (!targetTrack) {
      // No preferred track or no overlap on it → try ANY same-kind track without overlap
      targetTrack = sameKindTracks.find((t) => !hasOverlap(t));
      if (!targetTrack) {
        // All same-kind tracks have overlap → create new track
        // Insert at drop position or below existing same-kind tracks
        const insertIdx = dropTrackIdx >= 0 && dropTrackIdx <= tracks.length
          ? dropTrackIdx + 1
          : (sameKindTracks.length > 0 ? tracks.indexOf(sameKindTracks[sameKindTracks.length - 1]) + 1 : tracks.length);
        const tid = store.addTrack(clipKind, undefined, insertIdx);
        targetTrack = useTimelineStore.getState().timeline.tracks.find((t) => t.id === tid);
        if (!targetTrack) return;
      }
    }

    useHistoryStore.getState().pushState(store.timeline, 'drop');
    const clipId = store.addClip(targetTrack.id, {
      kind: clipKind,
      asset_id: asset.id,
      start_sec: startSec,
      duration_sec: clipDuration,
      metadata: clipMeta,
    });
    if (clipId) {
      useSelectionStore.getState().selectClip(clipId);
    } else {
      useSelectionStore.getState().selectTrack(targetTrack.id);
    }
    this.requestRender();
  }

  scrollToPlayhead(explicitT?: number) {
    const L = this.layout();
    const t = explicitT ?? usePreviewStore.getState().currentTimeSec;
    const x = timeToX(t, L);
    if (x < L.headerW || x > L.width - 24) {
      this.scrollX = Math.max(0, t * this.zoom - (L.width - L.headerW) * 0.2);
      this.clampScroll();
      this.requestRender();
    }
  }

  // ── event binding ────────────────────────────────────
  private localPos(e: PointerEvent | MouseEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.lastMouse = { x, y };
    return { x, y };
  }

  private bindPointerEvents() {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    // C2: 跟踪 Alt 键（悬停音频片段时切换增益光标）
    this._keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        this.altKeyHeld = e.type === 'keydown';
        this.requestRender();
      }
    };
    const onBlur = () => {
      if (this.altKeyHeld) {
        this.altKeyHeld = false;
        this.requestRender();
      }
    };
    window.addEventListener('keydown', this._keyHandler);
    window.addEventListener('keyup', this._keyHandler);
    window.addEventListener('blur', onBlur);
    this._keyUnsubs = [
      () => window.removeEventListener('keydown', this._keyHandler!),
      () => window.removeEventListener('keyup', this._keyHandler!),
      () => window.removeEventListener('blur', onBlur),
    ];
  }
  private removePointerEvents() {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this._keyUnsubs?.forEach((u) => u());
    this._keyUnsubs = null;
  }
  private bindWheelEvent() {
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }
}
