/**
 * Timeline renderers — pure Canvas 2D drawing functions.
 * Aesthetic: Premiere Pro density + Material You color science.
 */
import type { Track, Clip, ClipKind, TimelineSceneSpan } from '@/types/timeline';
import { t as i18nT } from '@/i18n';
import { TRACK_COLORS } from '@/types/timeline';
import type { TimelineLayout, Marker } from './types';
import type { MotionSpecMarker } from '@/features/textMotion/markers';
import type { TimelineDiff } from '@/features/agent/timelineDiff';
import { timeToX, trackToY, scrollbarGeom, vScrollbarGeom } from './types';
import { mediaManager } from '@/services/media/mediaManager';
import { secondsToFrame } from '@/lib/mediaTime';
import { useSettingsStore } from '@/stores/settingsStore';
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';

const MONO = "'JetBrains Mono','SF Mono','Consolas',monospace";
const SANS = "'Inter','Noto Sans SC',sans-serif";

// ── color helpers ──────────────────────────────────────
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}
function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function lighten(hex: string, amt: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (v: number) => Math.min(255, Math.round(v + (255 - v) * amt));
  return rgbToHex(f(r), f(g), f(b));
}
function shade(hex: string, amt: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (v: number) => Math.round(v * (1 - amt));
  return rgbToHex(f(r), f(g), f(b));
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// ── Background & grid ──────────────────────────────────
export function drawBackground(ctx: CanvasRenderingContext2D, L: TimelineLayout) {
  ctx.fillStyle = '#0B0D15';
  ctx.fillRect(0, 0, L.width, L.height);
}

export function drawTrackLanes(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  tracks: Track[],
  selectedTrackId: string | null,
) {
  for (let i = 0; i < tracks.length; i++) {
    const y = trackToY(i, L);
    if (y + L.trackH < L.rulerH || y > L.height) continue;
    const track = tracks[i];

    // Lane background (alternating, tinted by kind)
    const base = i % 2 === 0 ? '#10121C' : '#0E1019';
    ctx.fillStyle = base;
    ctx.fillRect(L.headerW, y, L.width - L.headerW, L.trackH);

    // Subtle kind tint
    const color = TRACK_COLORS[track.kind] ?? '#4F8CFF';
    ctx.fillStyle = rgba(color, 0.03);
    ctx.fillRect(L.headerW, y, L.width - L.headerW, L.trackH);

    // Selected track highlight
    if (track.id === selectedTrackId) {
      ctx.fillStyle = rgba('#4F8CFF', 0.06);
      ctx.fillRect(L.headerW, y, L.width - L.headerW, L.trackH);
    }

    // Lane bottom border
    ctx.strokeStyle = 'rgba(70,70,79,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(L.headerW, y + L.trackH - 0.5);
    ctx.lineTo(L.width, y + L.trackH - 0.5);
    ctx.stroke();

    // Muted / hidden overlay（WP-2.3：隐藏轨绘制斜纹指示）
    if (track.muted || track.hidden) {
      ctx.fillStyle = track.hidden ? 'rgba(11,13,21,0.68)' : 'rgba(11,13,21,0.55)';
      ctx.fillRect(L.headerW, y, L.width - L.headerW, L.trackH);
      if (track.hidden) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(L.headerW, y, L.width - L.headerW, L.trackH);
        ctx.clip();
        ctx.strokeStyle = 'rgba(141,141,153,0.16)';
        ctx.lineWidth = 1;
        for (let sx = L.headerW - L.trackH; sx < L.width; sx += 14) {
          ctx.beginPath();
          ctx.moveTo(sx, y + L.trackH);
          ctx.lineTo(sx + L.trackH, y);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }
}

// ── Ruler ──────────────────────────────────────────────
const NICE_INTERVALS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];

export function drawRuler(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  fps: number,
) {
  // Ruler background
  ctx.fillStyle = '#14161F';
  ctx.fillRect(0, 0, L.width, L.rulerH);
  ctx.strokeStyle = 'rgba(70,70,79,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, L.rulerH - 0.5);
  ctx.lineTo(L.width, L.rulerH - 0.5);
  ctx.stroke();

  // Choose major interval so labels are >= 70px apart
  let major = NICE_INTERVALS[NICE_INTERVALS.length - 1];
  for (const iv of NICE_INTERVALS) {
    if (iv * L.zoom >= 70) { major = iv; break; }
  }
  const minor = major / 5;

  const t0 = Math.max(0, (L.scrollX) / L.zoom - major);
  const t1 = (L.scrollX + L.width) / L.zoom + major;

  ctx.font = `400 9px ${MONO}`;
  ctx.textBaseline = 'top';

  // Minor ticks
  ctx.strokeStyle = 'rgba(70,70,79,0.55)';
  ctx.beginPath();
  for (let t = Math.floor(t0 / minor) * minor; t <= t1; t += minor) {
    const x = Math.round(timeToX(t, L)) + 0.5;
    if (x < L.headerW) continue;
    ctx.moveTo(x, L.rulerH - 6);
    ctx.lineTo(x, L.rulerH);
  }
  ctx.stroke();

  // Major ticks + labels
  ctx.strokeStyle = 'rgba(141,141,153,0.8)';
  ctx.fillStyle = '#8D8D99';
  const showFrames = useSettingsStore.getState().showFramesInRuler;
  for (let t = Math.floor(t0 / major) * major; t <= t1; t += major) {
    const x = Math.round(timeToX(t, L)) + 0.5;
    if (x < L.headerW) continue;
    ctx.beginPath();
    ctx.moveTo(x, L.rulerH - 12);
    ctx.lineTo(x, L.rulerH);
    ctx.stroke();
    const label = showFrames
      ? `${secondsToFrame(t, fps)}` // O1：帧号走整数 tick（与播放头/质检同一套换算）
      : major >= 60
        ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`
        : major >= 1
          ? `${t.toFixed(0)}s`
          : `${t.toFixed(1)}s`;
    ctx.fillText(label, x + 4, 6);
  }

  // Grid lines (when snapToGrid is enabled)
  const settings = useSettingsStore.getState();
  if (settings.snapToGrid && settings.snapGridSec > 0) {
    ctx.strokeStyle = 'rgba(79,139,237,0.18)';
    ctx.setLineDash([2, 6]);
    ctx.beginPath();
    for (let t = settings.snapGridSec; t <= t1; t += settings.snapGridSec) {
      const x = Math.round(timeToX(t, L)) + 0.5;
      if (x < L.headerW) continue;
      ctx.moveTo(x, L.rulerH);
      ctx.lineTo(x, L.height);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Loop region highlight
  const pst = usePreviewStore.getState();
  if (pst.isLooping && pst.loopRegion) {
    const lx0 = timeToX(pst.loopRegion.start, L);
    const lx1 = timeToX(pst.loopRegion.end, L);
    ctx.fillStyle = 'rgba(79,139,237,0.08)';
    ctx.fillRect(Math.max(L.headerW, lx0), 0, Math.min(L.width, lx1) - Math.max(L.headerW, lx0), L.rulerH);
  }

  // Phase 2.3 可视化：NEL 配音事件刻度（读时间轴旁白轨 metadata.nel）
  try {
    const _tl = useTimelineStore.getState().timeline;
    const nel: { t: number; type: string }[] = [];
    for (const trk of _tl?.tracks ?? []) {
      const md = (trk as { metadata?: Record<string, unknown> }).metadata;
      if (md?.nel && Array.isArray(md.nel)) {
        for (const ev of md.nel as { t?: unknown; type?: unknown }[]) {
          if (typeof ev?.t === 'number' && typeof ev?.type === 'string') nel.push({ t: ev.t, type: ev.type });
        }
      }
    }
    if (nel.length > 0) {
      const NEL_COLORS: Record<string, string> = {
        number: '#4F6BED', emphasis: '#F5A623', turn: '#8B5CF6',
        question: '#22C55E', enum: '#94A3B8',
      };
      ctx.setLineDash([]);
      for (const ev of nel) {
        const x = Math.round(timeToX(ev.t, L)) + 0.5;
        if (x < L.headerW || x > L.width) continue;
        const c = NEL_COLORS[ev.type] ?? '#94A3B8';
        ctx.strokeStyle = c;
        ctx.fillStyle = c;
        ctx.lineWidth = 1.5;
        // 事件刻度线（标尺底部向上伸出 + 底部色块）
        ctx.beginPath();
        ctx.moveTo(x, L.rulerH - 18);
        ctx.lineTo(x, L.rulerH - 9);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, L.rulerH - 6, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.lineWidth = 1;
    }
  } catch {
    /* NEL 绘制失败不影响标尺 */
  }
}

// ── Track headers ──────────────────────────────────────
export function drawTrackHeaders(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  tracks: Track[],
  selectedTrackId: string | null,
  hoveredTrackId: string | null,
) {
  // Header column background
  ctx.fillStyle = '#12141E';
  ctx.fillRect(0, L.rulerH, L.headerW, L.height - L.rulerH);
  // Right border
  ctx.strokeStyle = 'rgba(70,70,79,0.5)';
  ctx.beginPath();
  ctx.moveTo(L.headerW - 0.5, L.rulerH);
  ctx.lineTo(L.headerW - 0.5, L.height);
  ctx.stroke();

  for (let i = 0; i < tracks.length; i++) {
    const y = trackToY(i, L);
    if (y + L.trackH < L.rulerH || y > L.height) continue;
    const track = tracks[i];
    const color = TRACK_COLORS[track.kind] ?? '#4F8CFF';

    if (track.id === selectedTrackId) {
      ctx.fillStyle = rgba('#4F8CFF', 0.10);
      ctx.fillRect(0, y, L.headerW, L.trackH);
    } else if (track.id === hoveredTrackId) {
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.fillRect(0, y, L.headerW, L.trackH);
    }

    // Kind color bar
    ctx.fillStyle = color;
    ctx.fillRect(0, y + 8, 3, L.trackH - 16);

    // Track name
    ctx.fillStyle = track.muted || track.hidden ? '#5A5A66' : '#C4C4D0';
    ctx.font = `500 10px ${SANS}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(track.name, 12, y + L.trackH / 2 - 6, L.headerW - 72);

    // Kind label
    ctx.fillStyle = rgba(color, 0.8);
    ctx.font = `500 8px ${SANS}`;
    ctx.fillText(track.kind.toUpperCase(), 12, y + L.trackH / 2 + 8);

    // WP-2.3: 轨道头直接可点击的 静音(M) / 锁定(L) / 隐藏(H) 控件（右对齐 3 个 18x18 命中盒）
    const btnY = y + L.trackH / 2 - 9;
    const drawHeaderBtn = (bx: number, label: string, active: boolean, activeColor: string) => {
      ctx.fillStyle = active ? rgba(activeColor, 0.24) : 'rgba(255,255,255,0.04)';
      roundRect(ctx, bx, btnY, 18, 18, 4);
      ctx.fill();
      ctx.strokeStyle = active ? rgba(activeColor, 0.7) : 'rgba(141,141,153,0.18)';
      ctx.lineWidth = 1;
      roundRect(ctx, bx + 0.5, btnY + 0.5, 17, 17, 4);
      ctx.stroke();
      ctx.fillStyle = active ? activeColor : '#6B6B78';
      ctx.font = `600 9px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + 9, btnY + 9.5);
      ctx.textAlign = 'left';
    };
    drawHeaderBtn(L.headerW - 60, 'M', !!track.muted, '#EF4444');
    drawHeaderBtn(L.headerW - 40, track.locked ? '🔒' : 'L', !!track.locked, '#F59E0B');
    drawHeaderBtn(L.headerW - 20, track.hidden ? '✕' : '👁', !!track.hidden, '#94A3B8');

    // Bottom border
    ctx.strokeStyle = 'rgba(70,70,79,0.25)';
    ctx.beginPath();
    ctx.moveTo(0, y + L.trackH - 0.5);
    ctx.lineTo(L.headerW, y + L.trackH - 0.5);
    ctx.stroke();
  }

  // Corner box (top-left)
  ctx.fillStyle = '#14161F';
  ctx.fillRect(0, 0, L.headerW, L.rulerH);
  ctx.strokeStyle = 'rgba(70,70,79,0.5)';
  ctx.strokeRect(0.5, 0.5, L.headerW - 1, L.rulerH - 1);
}

// ── Clips ──────────────────────────────────────────────
/** Deterministic pseudo-random for stable waveforms */
function seededRand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}
function hashStr(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  return Math.abs(h) || 1;
}

export function drawClip(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  track: Track,
  trackIndex: number,
  clip: Clip,
  opts: {
    selected: boolean;
    hovered: boolean;
    isDragGhost?: boolean;
    ghostDeltaTime?: number;
    ghostDeltaTrack?: number;
  },
) {
  const baseColor = clip.label_color || (TRACK_COLORS[track.kind] ?? '#4F8CFF');
  const color = baseColor;
  const dt = opts.ghostDeltaTime ?? 0;
  const dtr = opts.ghostDeltaTrack ?? 0;

  const x = timeToX(clip.start_sec + dt, L);
  const w = clip.duration_sec * L.zoom;
  const y = trackToY(trackIndex + dtr, L) + 3;
  const h = L.trackH - 6;

  // Cull offscreen
  if (x + w < L.headerW || x > L.width) return;

  // Clip body
  const dimmed = clip.enabled === false ? 0.35 : 1;
  const bodyAlpha = (opts.isDragGhost ? 0.55 : 1) * dimmed;
  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, rgba(lighten(color, 0.12), 0.95 * bodyAlpha));
  grad.addColorStop(0.12, rgba(color, 0.88 * bodyAlpha));
  grad.addColorStop(1, rgba(shade(color, 0.35), 0.92 * bodyAlpha));
  ctx.fillStyle = grad;
  roundRect(ctx, x, y, w, h, 5);
  ctx.fill();

  // Inner content by kind
  ctx.save();
  roundRect(ctx, x, y, w, h, 5);
  ctx.clip();

  if (track.kind === 'audio' || track.kind === 'waveform') {
    drawWaveform(ctx, clip, x, y, w, h);
  } else if (track.kind === 'video' || track.kind === 'image') {
    drawVideoContent(ctx, clip, x, y, w, h);
  } else if (track.kind === 'text' || track.kind === 'caption') {
    drawTextLines(ctx, clip, x, y, w, h);
  }

  // Top highlight
  ctx.fillStyle = `rgba(255,255,255,${0.10 * bodyAlpha})`;
  ctx.fillRect(x, y, w, 1.5);
  ctx.restore();

  // Label
  if (w > 34) {
    ctx.fillStyle = `rgba(255,255,255,${0.92 * bodyAlpha})`;
    ctx.font = `500 9px ${SANS}`;
    ctx.textBaseline = 'top';
    const label = clipLabel(clip, track.kind);
    ctx.fillText(label, x + 6, y + 5, w - 12);
    // Duration sublabel
    if (w > 60) {
      ctx.fillStyle = `rgba(255,255,255,${0.55 * bodyAlpha})`;
      ctx.font = `400 8px ${MONO}`;
      ctx.fillText(`${clip.duration_sec.toFixed(1)}s`, x + 6, y + 17, w - 12);
    }
  }

  // Border
  if (opts.selected) {
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 5);
    ctx.stroke();
    // Glow
    ctx.strokeStyle = rgba(color, 0.5);
    ctx.lineWidth = 3;
    roundRect(ctx, x - 1, y - 1, w + 2, h + 2, 6);
    ctx.stroke();
  } else {
    ctx.strokeStyle = rgba(lighten(color, 0.25), (opts.hovered ? 0.9 : 0.45) * bodyAlpha);
    ctx.lineWidth = 1;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 5);
    ctx.stroke();
  }

  // Hover brighten
  if (opts.hovered && !opts.selected) {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(ctx, x, y, w, h, 5);
    ctx.fill();
  }

  // Trim handles when selected
  if (opts.selected && w > 20) {
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, x + 1, y + h / 2 - 8, 3, 16, 1.5);
    ctx.fill();
    roundRect(ctx, x + w - 4, y + h / 2 - 8, 3, 16, 1.5);
    ctx.fill();
  }

  // Keyframe dots
  if (clip.keyframes.length > 0) {
    for (const kf of clip.keyframes) {
      const kx = x + kf.time * w;
      const ky = y + h - 6;
      ctx.fillStyle = '#FBBF24';
      ctx.beginPath();
      ctx.moveTo(kx, ky - 3);
      ctx.lineTo(kx + 3, ky);
      ctx.lineTo(kx, ky + 3);
      ctx.lineTo(kx - 3, ky);
      ctx.closePath();
      ctx.fill();
    }
  }

  // M11: 转场可见性 — 在片段首/尾绘制转场徽标（双三角形 + 转场时长）
  drawTransitionBadges(ctx, clip, x, y, w, h, bodyAlpha);
}

const TRANSITION_LABEL: Record<string, string> = {
  get fade() { return i18nT('feat_properties.k_31f825ff'); }, get dissolve() { return i18nT('feat_properties.k_854e15b9'); }, get glitch() { return i18nT('feat_properties.k_5e3fe540'); }, get pixel_dissolve() { return i18nT('feat_properties.k_46386cd3'); },
  get slide() { return i18nT('feat_properties.k_3723aab5'); }, get wipe() { return i18nT('feat_timeline.k_29d02eac'); }, get hard_cut() { return i18nT('admin_typeMaker.k_96180841'); },
};

/** M11: 在片段边缘绘制转场指示（进/出转场）。 */
function drawTransitionBadges(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  x: number, y: number, w: number, h: number,
  bodyAlpha: number,
) {
  const dur = clip.transition_duration_sec ?? 0.5;
  const drawBadge = (edgeX: number, type: string, side: 'in' | 'out') => {
    const bw = Math.min(14, Math.max(6, w / 3));
    const bx = side === 'in' ? edgeX : edgeX - bw;
    if (bx < 0 || bx + bw > x + w + 1) return;
    ctx.save();
    ctx.globalAlpha = 0.9 * bodyAlpha;
    // 深色底条
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(bx, y + h / 2 - 7, bw, 14);
    // 双三角形（◀▶ 合并形）
    ctx.fillStyle = '#FFD700';
    ctx.beginPath();
    if (side === 'in') {
      ctx.moveTo(bx + 3, y + h / 2);
      ctx.lineTo(bx + bw - 3, y + h / 2 - 4);
      ctx.lineTo(bx + bw - 3, y + h / 2 + 4);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.moveTo(bx + bw - 3, y + h / 2);
      ctx.lineTo(bx + 3, y + h / 2 - 4);
      ctx.lineTo(bx + 3, y + h / 2 + 4);
      ctx.closePath();
      ctx.fill();
    }
    // 转场时长标签（宽度足够时）
    const label = TRANSITION_LABEL[type] ?? type;
    if (w > 70) {
      ctx.font = `400 8px ${MONO}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(`${dur.toFixed(1)}s`, bx + bw / 2, y + h / 2 - 9);
      ctx.fillText(label, bx + bw / 2, y + h / 2 + 9);
      ctx.textAlign = 'left';
    }
    ctx.restore();
  };

  if (clip.transition_in && clip.transition_in !== 'hard_cut') drawBadge(x, clip.transition_in, 'in');
  if (clip.transition_out && clip.transition_out !== 'hard_cut') drawBadge(x + w, clip.transition_out, 'out');
}

function clipLabel(clip: Clip, kind: ClipKind): string {
  if ((kind === 'text' || kind === 'caption') && clip.text) return clip.text;
  if (clip.asset_id) return clip.asset_id;
  if (clip.metadata && typeof clip.metadata.title === 'string') return clip.metadata.title as string;
  return kind;
}

/** WP-2.2：按 [source_offset_sec, source_offset_sec + duration_sec * speed] / assetDuration 截取波形峰值窗口。 */
export function waveformPeakWindow(
  peaksLength: number,
  sourceOffsetSec: number,
  durationSec: number,
  speed: number,
  assetDurationSec: number,
): { startFrac: number; endFrac: number } {
  if (peaksLength <= 0 || assetDurationSec <= 0) {
    return { startFrac: 0, endFrac: 1 };
  }
  const effSpeed = speed > 0 ? speed : 1;
  const startFrac = Math.max(0, Math.min(1, sourceOffsetSec / assetDurationSec));
  const endFrac = Math.max(startFrac, Math.min(1, (sourceOffsetSec + durationSec * effSpeed) / assetDurationSec));
  return { startFrac, endFrac };
}

function drawWaveform(
  ctx: CanvasRenderingContext2D, clip: Clip,
  x: number, y: number, w: number, h: number,
) {
  const barW = 2.5;
  const gap = 1.5;
  const mid = y + h / 2 + 4;
  const maxAmp = h / 2 - 8;

  // Try real decoded peaks first
  const peaks = mediaManager.getCachedWaveform(clip.asset_id);
  if (peaks && peaks.length > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    const n = peaks.length;
    const assetDur = mediaManager.getDuration(clip.asset_id);
    const { startFrac, endFrac } = waveformPeakWindow(
      n, clip.source_offset_sec, clip.duration_sec, clip.speed, assetDur,
    );
    const spanFrac = Math.max(1e-6, endFrac - startFrac);
    const usable = Math.max(1, Math.floor(w / (barW + gap)));
    for (let i = 0; i < usable; i++) {
      const frac = usable > 1 ? i / (usable - 1) : 0;
      const peakFrac = startFrac + frac * spanFrac;
      const pIdx = Math.min(n - 1, Math.max(0, Math.floor(peakFrac * n)));
      const amp = Math.max(1.5, peaks[pIdx] * maxAmp);
      ctx.fillRect(x + 4 + i * (barW + gap), mid - amp, barW, amp * 2);
    }
    return;
  }

  // Trigger async decode for next frame, fall back to pseudo waveform now
  mediaManager.ensureWaveform(clip.asset_id);
  const rand = seededRand(hashStr(clip.id));
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  for (let bx = x + 4; bx < x + w - 3; bx += barW + gap) {
    const amp = (0.15 + rand() * 0.75) * maxAmp;
    ctx.fillRect(bx, mid - amp, barW, amp * 2);
  }
}

/** Image cache for thumbnail dataURLs (so drawImage can use them).
 *  V10: LRU 驱逐——时间轴大量 clip × 多 bucket 时 dataURL 解码图无界增长会
 *  吃满内存；上限随缩放级别可调（V7b，默认 256 张约数十 MB 上限）。 */
const thumbImageCache = new Map<string, HTMLImageElement>();
let thumbImageCacheLimit = 256;
export function setThumbImageCacheLimit(n: number): void {
  thumbImageCacheLimit = Math.max(32, Math.min(1024, Math.round(n)));
}
function getThumbImage(dataUrl: string): HTMLImageElement {
  let img = thumbImageCache.get(dataUrl);
  if (img) {
    // LRU touch：删了重插，Map 保持访问序
    thumbImageCache.delete(dataUrl);
    thumbImageCache.set(dataUrl, img);
    return img;
  }
  img = new Image();
  img.src = dataUrl;
  thumbImageCache.set(dataUrl, img);
  while (thumbImageCache.size > thumbImageCacheLimit) {
    const oldest = thumbImageCache.keys().next().value;
    if (oldest === undefined) break;
    thumbImageCache.delete(oldest);
  }
  return img;
}

/**
 * Draw video clip content: real thumbnail frames tiled across the clip when
 * decoded, filmstrip placeholder otherwise (kicks off async frame capture).
 */
function drawVideoContent(ctx: CanvasRenderingContext2D, clip: Clip, x: number, y: number, w: number, h: number) {
  const tileW = 56;
  const contentTop = y + 16;
  const contentH = h - 26;
  let anyReal = false;

  // Tile thumbnails across the clip
  for (let tx = x; tx < x + w; tx += tileW) {
    const tw = Math.min(tileW, x + w - tx);
    if (tw <= 0) break;
    const frac = w > 0 ? (tx - x + tw / 2) / w : 0;
    const clipLocalTime = frac * clip.duration_sec;
    const sourceT = clip.source_offset_sec + clipLocalTime * clip.speed;

    const dataUrl = mediaManager.getCachedThumbnailAt(clip.asset_id, sourceT);
    if (dataUrl) {
      const img = getThumbImage(dataUrl);
      if (img.complete && img.naturalWidth > 0) {
        // cover-fit the frame into the tile
        const sa = img.naturalWidth / img.naturalHeight;
        const da = tw / contentH;
        let sw = img.naturalWidth, sh = img.naturalHeight, sx = 0, sy = 0;
        if (sa > da) { sw = img.naturalHeight * da; sx = (img.naturalWidth - sw) / 2; }
        else { sh = img.naturalWidth / da; sy = (img.naturalHeight - sh) / 2; }
        ctx.save();
        roundRect(ctx, tx, contentTop, tw, contentH, 2);
        ctx.clip();
        ctx.globalAlpha = 0.9;
        ctx.drawImage(img, sx, sy, sw, sh, tx, contentTop, tw, contentH);
        ctx.restore();
        anyReal = true;
        continue;
      }
    }

    // Placeholder for this tile + kick off capture
    mediaManager.ensureThumbnail(clip.asset_id, sourceT);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(tx, contentTop, tw, contentH);
  }

  // Frame dividers between tiles
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  for (let fx = x + tileW; fx < x + w - 2; fx += tileW) {
    ctx.beginPath();
    ctx.moveTo(fx + 0.5, contentTop);
    ctx.lineTo(fx + 0.5, contentTop + contentH);
    ctx.stroke();
  }

  // Sprocket holes along bottom (film identity)
  ctx.fillStyle = anyReal ? 'rgba(0,0,0,0.4)' : 'rgba(0,0,0,0.28)';
  const holeY = y + h - 8;
  for (let hx = x + 5; hx < x + w - 6; hx += 14) {
    roundRect(ctx, hx, holeY, 7, 4.5, 1);
    ctx.fill();
  }
}

function drawTextLines(ctx: CanvasRenderingContext2D, clip: Clip, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  const lineY = y + h / 2 + 6;
  const maxW = Math.min(w - 16, 90);
  roundRect(ctx, x + 6, lineY, maxW, 3, 1.5);
  ctx.fill();
  roundRect(ctx, x + 6, lineY + 7, maxW * 0.6, 3, 1.5);
  ctx.fill();
}

// ── Playhead ───────────────────────────────────────────
export function drawPlayhead(ctx: CanvasRenderingContext2D, L: TimelineLayout, timeSec: number) {
  const x = Math.round(timeToX(timeSec, L)) + 0.5;
  if (x < L.headerW - 1 || x > L.width + 1) return;

  // Glow line
  ctx.strokeStyle = 'rgba(255,68,68,0.25)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x, L.rulerH);
  ctx.lineTo(x, L.height);
  ctx.stroke();

  // Main line
  ctx.strokeStyle = '#FF4444';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, L.height);
  ctx.stroke();

  // Handle cap
  ctx.fillStyle = '#FF4444';
  ctx.beginPath();
  ctx.moveTo(x - 5, 0);
  ctx.lineTo(x + 5, 0);
  ctx.lineTo(x + 5, 10);
  ctx.lineTo(x, 16);
  ctx.lineTo(x - 5, 10);
  ctx.closePath();
  ctx.fill();

  // Timecode on cap
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `500 7px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(timeSec.toFixed(1), x, 2);
  ctx.textAlign = 'left';
}

// ── Markers ────────────────────────────────────────────
export function drawMarkers(ctx: CanvasRenderingContext2D, L: TimelineLayout, markers: Marker[]) {
  for (const m of markers) {
    const x = Math.round(timeToX(m.time, L)) + 0.5;
    if (x < L.headerW || x > L.width) continue;
    ctx.fillStyle = '#FFD700';
    ctx.beginPath();
    ctx.moveTo(x, L.rulerH - 10);
    ctx.lineTo(x + 4, L.rulerH - 5);
    ctx.lineTo(x, L.rulerH);
    ctx.lineTo(x - 4, L.rulerH - 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,0,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, L.rulerH);
    ctx.lineTo(x, L.height);
    ctx.stroke();
    if (m.name && m.name.trim()) {
      ctx.fillStyle = '#FFD700';
      ctx.font = `400 9px ${SANS}`;
      ctx.textBaseline = 'bottom';
      ctx.fillText(m.name, x + 6, L.rulerH - 6);
    }
  }
}

// ── Snap guide ─────────────────────────────────────────
export function drawSnapGuide(ctx: CanvasRenderingContext2D, L: TimelineLayout, x: number) {
  ctx.strokeStyle = '#00E5FF';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(Math.round(x) + 0.5, L.rulerH);
  ctx.lineTo(Math.round(x) + 0.5, L.height);
  ctx.stroke();
  ctx.setLineDash([]);
}

// ── Marquee selection ──────────────────────────────────
export function drawMarquee(
  ctx: CanvasRenderingContext2D,
  rect: { x0: number; y0: number; x1: number; y1: number },
) {
  const x = Math.min(rect.x0, rect.x1);
  const y = Math.min(rect.y0, rect.y1);
  const w = Math.abs(rect.x1 - rect.x0);
  const h = Math.abs(rect.y1 - rect.y0);
  ctx.fillStyle = 'rgba(79,140,255,0.12)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(79,140,255,0.7)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  ctx.setLineDash([]);
}

// ── Empty state ────────────────────────────────────────
export function drawEmptyState(ctx: CanvasRenderingContext2D, L: TimelineLayout) {
  ctx.fillStyle = '#5A5A66';
  ctx.font = `400 12px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = L.headerW + (L.width - L.headerW) / 2;
  const cy = L.rulerH + (L.height - L.rulerH) / 2;
  ctx.fillText(i18nT('feat_timeline.k_bd7393a4'), cx, cy - 10);
  ctx.font = `400 10px ${SANS}`;
  ctx.fillStyle = '#46464F';
  ctx.fillText(i18nT('feat_timeline.k_26a5137b'), cx, cy + 10);
  ctx.textAlign = 'left';
}

// ── Horizontal scrollbar ───────────────────────────────
export function drawHorizontalScrollbar(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  contentW: number,
  state: 'idle' | 'hover' | 'drag',
) {
  const g = scrollbarGeom(L, contentW);
  if (g.trackW <= 0) return;

  // Track bed + top hairline separator
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.fillRect(g.trackX, g.y, g.trackW, g.h);
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.fillRect(g.trackX, g.y, g.trackW, 1);

  // Thumb (fills the track when all content is visible)
  const inset = 2;
  const ty = g.y + inset;
  const th = g.h - inset * 2;
  const tw = Math.max(8, g.thumbW);

  const grad = ctx.createLinearGradient(0, ty, 0, ty + th);
  if (state === 'drag') {
    grad.addColorStop(0, 'rgba(110,155,255,0.95)');
    grad.addColorStop(1, 'rgba(79,140,255,0.95)');
  } else if (state === 'hover') {
    grad.addColorStop(0, 'rgba(150,165,205,0.85)');
    grad.addColorStop(1, 'rgba(120,135,175,0.85)');
  } else {
    grad.addColorStop(0, 'rgba(125,135,165,0.55)');
    grad.addColorStop(1, 'rgba(100,110,140,0.55)');
  }
  ctx.fillStyle = grad;
  roundRect(ctx, g.thumbX, ty, tw, th, th / 2);
  ctx.fill();
}


/** MotionSpec keyframes：只读标记，不参与 Marker 持久化/拖动。 */
export function drawMotionSpecMarkers(
  ctx: CanvasRenderingContext2D, L: TimelineLayout, markers: MotionSpecMarker[],
) {
  for (const m of markers) {
    const x = Math.round(timeToX(m.time, L)) + 0.5;
    if (x < L.headerW || x > L.width) continue;
    ctx.fillStyle = '#4F8CFF';
    ctx.beginPath();
    ctx.arc(x, L.rulerH - 5, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(79,140,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, L.rulerH);
    ctx.lineTo(x, L.height);
    ctx.stroke();
  }
}

/** D3: AI 时间线提案差异叠层（新增=绿、修改=琥珀、删除=红，不遮挡监视器/时间线操作）。 */
export function drawTimelineDiffOverlay(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  tracks: Track[],
  diff: TimelineDiff,
) {
  if (diff.isEmpty || tracks.length === 0) return;
  const trackIndexById = new Map<string, number>();
  for (let i = 0; i < tracks.length; i++) trackIndexById.set(tracks[i].id, i);

  const drawOutline = (
    clip: Clip,
    color: string,
    fillAlpha: number,
    dashed: boolean,
    strike = false,
  ) => {
    const tIdx = trackIndexById.get(clip.track_id) ?? 0;
    const x = timeToX(clip.start_sec, L);
    const w = Math.max(4, clip.duration_sec * L.zoom);
    const y = trackToY(tIdx, L) + 2;
    const h = L.trackH - 4;
    if (x + w < L.headerW || x > L.width || y + h < L.rulerH || y > L.height) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.headerW, L.rulerH, L.width - L.headerW, L.height - L.rulerH);
    ctx.clip();
    roundRect(ctx, x, y, w, h, 5);
    ctx.fillStyle = rgba(color, fillAlpha);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    if (dashed) ctx.setLineDash([5, 3]);
    roundRect(ctx, x + 0.5, y + 0.5, Math.max(2, w - 1), h - 1, 5);
    ctx.stroke();
    if (strike) {
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x + 4, y + h / 2);
      ctx.lineTo(x + w - 4, y + h / 2);
      ctx.stroke();
    }
    ctx.restore();
  };

  for (const clip of diff.addedClips) {
    drawOutline(clip, '#34D399', 0.22, true);
  }
  for (const m of diff.modifiedClips) {
    drawOutline(m.proposed, '#F59E0B', 0.14, false);
  }
  for (const clip of diff.removedClips) {
    drawOutline(clip, '#EF4444', 0.18, true, true);
  }
}

/** WP-2.3：右侧纵向滚动条（仅多轨溢出视口时绘制）。 */
export function drawVerticalScrollbar(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  totalTracksH: number,
  state: 'idle' | 'hover' | 'drag',
) {
  const g = vScrollbarGeom(L, totalTracksH);
  if (g.maxY <= 0 || g.trackH <= 0) return;
  ctx.fillStyle = 'rgba(14,16,26,0.75)';
  ctx.fillRect(g.x, g.trackY, g.w, g.trackH);
  const pad = 2;
  ctx.fillStyle = state === 'drag'
    ? 'rgba(110,155,255,0.95)'
    : state === 'hover'
      ? 'rgba(150,165,205,0.85)'
      : 'rgba(125,135,165,0.55)';
  roundRect(ctx, g.x + pad, g.thumbY + pad, g.w - pad * 2, Math.max(16, g.thumbH - pad * 2), 3);
  ctx.fill();
}

/** WP-2.3：实时交互 HUD（Alt+修剪滚动编辑 / Alt+拖音频增益 dB·%）。 */
export function drawInteractionHud(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  x: number,
  y: number,
  text: string,
) {
  if (!text) return;
  ctx.save();
  ctx.font = `600 10px ${MONO}`;
  const w = ctx.measureText(text).width + 14;
  const h = 20;
  const bx = Math.max(L.headerW + 4, Math.min(L.width - w - 6, x + 10));
  const by = Math.max(L.rulerH + 4, Math.min(L.height - L.scrollbarH - h - 4, y - h - 8));
  ctx.fillStyle = 'rgba(14,16,26,0.92)';
  roundRect(ctx, bx, by, w, h, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(79,140,255,0.65)';
  ctx.lineWidth = 1;
  roundRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, 4);
  ctx.stroke();
  ctx.fillStyle = '#E5E7EB';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + 7, by + h / 2);
  ctx.restore();
}

const SCENE_BAND_COLORS = ['#4F8CFF', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#06B6D4'];

/** M2-FE-2：标尺下方 18px 幕/章节色带（仅当 timeline.scenes 非空时绘制）。 */
export function drawSceneBand(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  scenes?: TimelineSceneSpan[],
) {
  if (!scenes || scenes.length === 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(L.headerW, L.rulerH - 18, L.width - L.headerW, 18);
  ctx.clip();

  ctx.font = `600 10px ${SANS}`;
  ctx.textBaseline = 'middle';

  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i];
    const x1 = timeToX(sc.start_sec, L);
    const x2 = timeToX(sc.end_sec, L);
    const w = Math.max(2, x2 - x1);
    if (x2 < L.headerW || x1 > L.width) continue;

    const color = SCENE_BAND_COLORS[i % SCENE_BAND_COLORS.length];
    const y = L.rulerH - 17;
    const h = 15;
    ctx.fillStyle = rgba(color, 0.22);
    roundRect(ctx, x1 + 1, y, Math.max(2, w - 2), h, 3);
    ctx.fill();
    ctx.strokeStyle = rgba(color, 0.6);
    ctx.lineWidth = 1;
    roundRect(ctx, x1 + 1.5, y + 0.5, Math.max(1, w - 3), h - 1, 3);
    ctx.stroke();

    if (w >= 34) {
      ctx.fillStyle = '#E5E7EB';
      const label = sc.title ? `${sc.scene_id} ${sc.title}` : sc.scene_id;
      const maxChars = Math.max(3, Math.floor((w - 10) / 7));
      const trimmed = label.length > maxChars ? `${label.slice(0, maxChars - 1)}…` : label;
      ctx.fillText(trimmed, Math.max(L.headerW + 4, x1 + 5), y + h / 2 + 0.5);
    }
  }
  ctx.restore();
}

export interface TimelineCommentPin {
  comment_id: string;
  time_sec: number;
  status?: string;
  highlighted?: boolean;
}

/** M1-FE-3：时间轴标尺上的预览批注气泡图钉。 */
export function drawCommentPins(
  ctx: CanvasRenderingContext2D,
  L: TimelineLayout,
  pins: TimelineCommentPin[],
) {
  if (!pins || pins.length === 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(L.headerW, 0, L.width - L.headerW, L.rulerH);
  ctx.clip();

  for (let i = 0; i < pins.length; i++) {
    const pin = pins[i];
    const x = timeToX(pin.time_sec, L);
    if (x < L.headerW - 8 || x > L.width + 8) continue;
    const isResolved = pin.status === 'resolved';
    const fill = pin.highlighted ? '#F59E0B' : isResolved ? '#10B981' : '#EF4444';
    const cy = 9;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, cy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 8px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), x, cy + 0.5);
  }
  ctx.textAlign = 'left';
  ctx.restore();
}
