/**
 * compositor — Canvas 2D 多轨预览合成引擎（WP-2.1 拆出，WP-2.2 保真升级）。
 *
 * WP-2.2 升级项：
 * 1. `transition_in` + `transition_out` 同设时双向叠加（不再覆盖入场）；
 * 2. 动效文字/字幕旁路静态离屏缓存；Ken Burns 缩放移至合成矩阵阶段（不击穿 48-entry LRU）；
 * 3. `applyMaskClip` 羽化补齐 `strokeStyle`；
 * 4. `image_fit`（`cover`/`contain`/`free`）与 `image_rect` 真实绘制；
 * 5. `shape` 片段遵循 `clip.shape`（rect/rounded_rect/circle/ellipse/triangle/star/line）与完整变换矩阵；
 * 6. 变速关键帧改为分段线性积分 `integrateSpeed(keyframes, localT, durationSec, baseSpeed)`，单调不倒跳；
 * 7. 提供 `hitTestTopClipAt` 供画布单击选片/取消选中。
 */
import { t as i18nT } from '@/i18n';
import { TRACK_COLORS } from '@/types/timeline';
import type { Clip, Keyframe, MaskRect, Timeline, Track } from '@/types/timeline';
import { captionFontSize, textLayout } from '../captionLayout';
import { drawChapterOverlays, drawProductionCaption } from './subtitleOverlayRenderer';
import { drawMgFrame, emptyFidelity, mgParamsOf, mgSpecOf } from '../mgRenderer';
import { motionPreviewState } from '@/features/textMotion/adapter';
import { reportMgFidelity } from '../mgFidelity';
import { useOverlayStore } from '../motionSpecOverlay/overlayStore';
import type { FrameRect } from '../frameGeometry';
import { clamp } from '@/lib/utils';
import { secondsToFrame } from '@/lib/mediaTime';
import { mediaManager } from '@/services/media/mediaManager';
import {
  EasingFunctions,
  cubicBezierEase,
  interpolateProperties,
  normalizeBezier,
  type EasingName,
} from '@/features/timeline/engine/easing';
import { contentKey, getPreviewLayerCache, quantize, type Layer2DContext } from '../layerCache';
import type { FramePerf } from '../perf';

export interface Transform2D {
  /** Position offset from frame center, normalized (-1..1 of frame size) */
  x: number;
  y: number;
  scale: number;
  /** Rotation in degrees */
  rotation: number;
}

export const IDENTITY_TRANSFORM: Transform2D = { x: 0, y: 0, scale: 1, rotation: 0 };

/** 纯动画 / 无视频时间线兜底画布底色（与既有监视器保持一致）。 */
export const DEFAULT_PREVIEW_BACKGROUND = '#0E101A';

const CSS_NAMED_COLOR_RE = /^[a-zA-Z]{3,20}$/;

/** 把后端/草稿传入的颜色收敛为可安全赋给 Canvas fillStyle 的 CSS 颜色；非法值返回 null。 */
function normalizePreviewColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (lower === 'transparent' || lower === 'none') return null;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 4) h = h.slice(0, 3);
    else if (h.length === 8) h = h.slice(0, 6);
    else if (h.length !== 3 && h.length !== 6) return null;
    return `#${h}`;
  }
  if (/^(?:rgba?|hsla?)\([^()]*\)$/i.test(s)) return s;
  if (CSS_NAMED_COLOR_RE.test(s)) return lower;
  return null;
}

function mgDefBackgroundColor(metadata: Record<string, unknown> | undefined): string | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const rawSpec = metadata.mg_def ?? metadata.mg_spec;
  if (!rawSpec || typeof rawSpec !== 'object' || Array.isArray(rawSpec)) return null;
  const spec = rawSpec as Record<string, unknown>;
  const elements = Array.isArray(spec.elements) ? spec.elements : [];
  for (const rawEl of elements) {
    if (!rawEl || typeof rawEl !== 'object' || Array.isArray(rawEl)) continue;
    const el = rawEl as Record<string, unknown>;
    const type = String(el.type ?? '').trim().toLowerCase();
    if (type !== 'bg' && type !== 'background') continue;
    for (const key of ['background', 'background_color', 'color', 'fill']) {
      const color = normalizePreviewColor(el[key]);
      if (color) return color;
    }
  }
  const style = spec.style;
  if (style && typeof style === 'object' && !Array.isArray(style)) {
    const color = normalizePreviewColor((style as Record<string, unknown>).background);
    if (color) return color;
  }
  return null;
}

const OVERLAY_LAYER_RANK: Readonly<Record<string, number>> = {
  bg_anim: 0, main_anim: 1, accent_anim: 2, text_mg: 3, text: 3, caption: 3,
};

function overlayLayer(track: Track, clip: Clip): string {
  for (const value of [clip.metadata?.layer, track.metadata?.layer]) {
    if (typeof value === 'string' && value.trim()) return value.trim().toLowerCase();
  }
  for (const value of [track.name, track.id]) {
    const layer = value.trim().toLowerCase();
    if (Object.hasOwn(OVERLAY_LAYER_RANK, layer)) return layer;
  }
  return clip.kind === 'text' || track.kind === 'text' ? 'text' : 'main_anim';
}

function isCaption(track: Track, clip: Clip): boolean {
  return track.kind === 'caption' || clip.kind === 'caption' || clip.metadata?.category === 'caption';
}

function isOverlay(track: Track, clip: Clip): boolean {
  return isCaption(track, clip) || track.kind === 'text' || clip.kind === 'text'
    || track.kind === 'animation' || clip.kind === 'animation';
}

function isVisibleClip(track: Track, clip: Clip): boolean {
  if (track.hidden || clip.enabled === false) return false;
  if (isOverlay(track, clip)) {
    return !track.muted && track.metadata?.visible !== false && track.metadata?.hidden !== true
      && track.metadata?.invisible !== true && clip.metadata?.visible !== false
      && clip.metadata?.invisible !== true;
  }
  return !track.muted || (track.kind !== 'audio' && track.kind !== 'waveform');
}

function activeCompositeClips(tracks: Track[], t: number) {
  const rankOf = (track: Track, clip: Clip) => {
    if (isCaption(track, clip)) return 4;
    if (!isOverlay(track, clip)) return -1;
    const layer = overlayLayer(track, clip);
    return Object.hasOwn(OVERLAY_LAYER_RANK, layer) ? OVERLAY_LAYER_RANK[layer] : 1;
  };
  return tracks.flatMap((track) => track.clips
    .filter((clip) => t >= clip.start_sec && t < clip.start_sec + clip.duration_sec
      && isVisibleClip(track, clip))
    .map((clip) => ({ track, clip, rank: rankOf(track, clip) })))
    .sort((a, b) => a.rank - b.rank || a.track.index - b.track.index
      || (a.rank >= 0 ? a.clip.start_sec - b.clip.start_sec : 0));
}

function findBgAnimClip(timeline: Timeline, t: number): Clip | undefined {
  let fallback: Clip | undefined;
  for (const track of timeline.tracks ?? []) {
    for (const clip of track.clips ?? []) {
      if (!isOverlay(track, clip) || !isVisibleClip(track, clip) || overlayLayer(track, clip) !== 'bg_anim') continue;
      fallback ??= clip;
      if (t >= clip.start_sec && t < clip.start_sec + clip.duration_sec) return clip;
    }
  }
  return fallback;
}

/**
 * M3/F3.1：解析纯动画（无 video 轨）时间线的画布底色。
 *
 * 与后端 `RenderService._resolve_pure_animation_bg_color` 对齐：
 * `metadata.style_bible.palette.background` → 项目底色（metadata）→ `bg_anim` mg_def → 默认底色。
 * 颜色只写入 Canvas `fillStyle`，非法/透明值安全回退，不让脏元数据阻塞预览。
 */
export function resolveTimelineBackgroundColor(timeline: Timeline, t = 0): string {
  const meta: Record<string, unknown> =
    timeline.metadata && typeof timeline.metadata === 'object' && !Array.isArray(timeline.metadata)
      ? timeline.metadata
      : {};
  const styleBible = meta.style_bible;
  if (styleBible && typeof styleBible === 'object' && !Array.isArray(styleBible)) {
    const sb = styleBible as Record<string, unknown>;
    const palette = sb.palette;
    if (palette && typeof palette === 'object' && !Array.isArray(palette)) {
      const p = palette as Record<string, unknown>;
      for (const key of ['background', 'bg']) {
        const color = normalizePreviewColor(p[key]);
        if (color) return color;
      }
    }
    const direct = normalizePreviewColor(sb.background);
    if (direct) return direct;
  }
  for (const key of ['background_color', 'bg_color', 'canvas_background', 'project_background']) {
    const color = normalizePreviewColor(meta[key]);
    if (color) return color;
  }
  const bgClip = findBgAnimClip(timeline, t);
  const fromBgAnim = bgClip ? mgDefBackgroundColor(bgClip.metadata) : null;
  if (fromBgAnim) return fromBgAnim;
  return DEFAULT_PREVIEW_BACKGROUND;
}

export interface TransitionGeometry {
  /** 水平位移（像素）：slide 转场用 */
  dx: number;
  /** 可见宽度（像素）：wipe 转场用；null = 不裁剪 */
  clipW: number | null;
}

/** M4：解析后的视频构图运镜状态（identity 见 `IDENTITY_FRAMING`）。 */
export interface ResolvedFraming {
  /** 是否存在可用的 framing_keyframes（缺省/空数组/非法输入时为 false） */
  active: boolean;
  /** 缩放倍率（identity = 1） */
  scale: number;
  /** 相对画面中心的归一化水平平移（identity = 0） */
  translateX: number;
  /** 相对画面中心的归一化垂直平移（identity = 0） */
  translateY: number;
  /** 归一化源裁切框（x/y/w/h，0..1；null = 不裁切） */
  cropRect: MaskRect | null;
  /** 输出画幅像素的圆角半径（identity = 0） */
  borderRadius: number;
}

export const IDENTITY_FRAMING: ResolvedFraming = {
  active: false,
  scale: 1,
  translateX: 0,
  translateY: 0,
  cropRect: null,
  borderRadius: 0,
};

const FRAMING_EASING_ALIASES: Record<string, EasingName> = {
  ease: 'ease-in-out',
  'ease-in-out': 'ease-in-out',
  easeinout: 'ease-in-out',
  smooth: 'ease-in-out',
  smoothstep: 'ease-in-out',
  'ease-in': 'ease-in',
  easein: 'ease-in',
  'ease-out': 'ease-out',
  easeout: 'ease-out',
  'back-out': 'ease-out-back',
  'elastic-out': 'ease-out-elastic',
  bounce: 'ease-out-bounce',
};

function framingNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function framingCropRect(raw: unknown): MaskRect | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const x = framingNumber(rec.x);
  const y = framingNumber(rec.y);
  const w = framingNumber(rec.w);
  const h = framingNumber(rec.h);
  if (x == null || y == null || w == null || h == null) return null;
  const cx = clamp(x, 0, 0.999);
  const cy = clamp(y, 0, 0.999);
  const cw = clamp(w, 0.001, 1 - cx);
  const ch = clamp(h, 0.001, 1 - cy);
  if (!(cw > 0 && ch > 0)) return null;
  return { x: cx, y: cy, w: cw, h: ch };
}

function resolveFramingEasing(raw: unknown): (progress: number) => number {
  if (Array.isArray(raw) && raw.length === 4) {
    const handles = normalizeBezier({ x1: raw[0], y1: raw[1], x2: raw[2], y2: raw[3] });
    if (handles) return (progress) => cubicBezierEase(progress, handles);
  }
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return EasingFunctions.linear;
    const cubic = /^cubic-bezier\(([^)]+)\)$/i.exec(s);
    if (cubic) {
      const parts = cubic[1].split(',').map((v) => Number(v.trim()));
      if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
        const handles = normalizeBezier({ x1: parts[0], y1: parts[1], x2: parts[2], y2: parts[3] });
        if (handles) return (progress) => cubicBezierEase(progress, handles);
      }
    }
    const normalized = s
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .toLowerCase()
      .replace(/[\s_]+/g, '-');
    const mapped = FRAMING_EASING_ALIASES[normalized] ?? normalized;
    const fns = EasingFunctions as Record<string, (progress: number) => number>;
    if (Object.prototype.hasOwnProperty.call(fns, mapped)) return fns[mapped];
  }
  return EasingFunctions.linear;
}

interface NormalizedFramingKeyframe {
  timeSec: number;
  scale: number;
  translateX: number;
  translateY: number;
  cropRect: MaskRect | null;
  borderRadius: number;
  easing: unknown;
}

function normalizeFramingKeyframes(raw: unknown): NormalizedFramingKeyframe[] {
  if (!Array.isArray(raw)) return [];
  const out: NormalizedFramingKeyframe[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const timeSec = framingNumber(rec.time_sec);
    if (timeSec == null) continue;
    const scaleRaw = framingNumber(rec.scale);
    const scale = scaleRaw != null && scaleRaw > 0 ? scaleRaw : 1;
    const radiusRaw = framingNumber(rec.border_radius);
    const borderRadius = radiusRaw != null && radiusRaw > 0 ? radiusRaw : 0;
    out.push({
      timeSec,
      scale,
      translateX: framingNumber(rec.translate_x) ?? 0,
      translateY: framingNumber(rec.translate_y) ?? 0,
      cropRect: framingCropRect(rec.crop_rect),
      borderRadius,
      easing: rec.easing,
    });
  }
  out.sort((a, b) => a.timeSec - b.timeSec);
  return out;
}

function framingFromKeyframe(kf: NormalizedFramingKeyframe): ResolvedFraming {
  return {
    active: true,
    scale: kf.scale,
    translateX: kf.translateX,
    translateY: kf.translateY,
    cropRect: kf.cropRect ? { ...kf.cropRect } : null,
    borderRadius: kf.borderRadius,
  };
}

/**
 * M4/F4.1：对 framing_keyframes 按 clip-local 秒做平滑插值。
 *
 * 缺省/空数组/全非法条目时返回 identity（scale=1、translate=0、无裁切/圆角），
 * 保证 legacy clip 与 standard video 行为完全不变。
 */
export function interpolateFramingAt(rawKeyframes: unknown, timeSec: number): ResolvedFraming {
  const kfs = normalizeFramingKeyframes(rawKeyframes);
  if (kfs.length === 0) return { ...IDENTITY_FRAMING };
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  if (t <= kfs[0].timeSec) return framingFromKeyframe(kfs[0]);
  const last = kfs[kfs.length - 1];
  if (t >= last.timeSec) return framingFromKeyframe(last);

  let lo = 0;
  let hi = kfs.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (kfs[mid].timeSec <= t) lo = mid; else hi = mid;
  }
  const prev = kfs[lo];
  const next = kfs[hi];
  const span = next.timeSec - prev.timeSec;
  const rawProgress = span > 0 ? clamp((t - prev.timeSec) / span, 0, 1) : 1;
  const ease = resolveFramingEasing(prev.easing ?? next.easing);
  const eased = ease(rawProgress);
  const lerp = (a: number, b: number) => a + (b - a) * eased;
  const scale = Math.max(0.01, lerp(prev.scale, next.scale));
  const translateX = lerp(prev.translateX, next.translateX);
  const translateY = lerp(prev.translateY, next.translateY);
  const borderRadius = Math.max(0, lerp(prev.borderRadius, next.borderRadius));
  let cropRect: MaskRect | null = null;
  if (prev.cropRect || next.cropRect) {
    const a = prev.cropRect ?? { x: 0, y: 0, w: 1, h: 1 };
    const b = next.cropRect ?? { x: 0, y: 0, w: 1, h: 1 };
    cropRect = {
      x: clamp(lerp(a.x, b.x), 0, 1),
      y: clamp(lerp(a.y, b.y), 0, 1),
      w: clamp(lerp(a.w, b.w), 0.001, 1),
      h: clamp(lerp(a.h, b.h), 0.001, 1),
    };
  }
  return { active: true, scale, translateX, translateY, cropRect, borderRadius };
}

/** 从视频 clip 顶层 framing_keyframes 解析 timeline 时间点的 framing（clip-local 时间）。 */
export function resolveClipFraming(clip: Clip, timelineTimeSec: number): ResolvedFraming {
  const localTimeSec = timelineTimeSec - (clip.start_sec || 0);
  const resolved = interpolateFramingAt(clip.framing_keyframes, localTimeSec);
  return resolved.active ? resolved : interpolateFramingAt(clip.metadata?.framing_keyframes, localTimeSec);
}

/** 预览循环时钟（performance.now 优先） */
export function perfNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

let previewMediaVersion = 0;

/** 素材状态变化时递增媒体版本（供缓存键失效） */
export function bumpPreviewMediaVersion(): number {
  previewMediaVersion += 1;
  return previewMediaVersion;
}

/** 当前媒体版本（诊断/测试用） */
export function getPreviewMediaVersion(): number {
  return previewMediaVersion;
}

/**
 * WP-2.2：变速关键帧分段积分（单位：源素材秒数）。
 *
 * 旧实现用 `(t - clip.start_sec) * speed(t)` 直接相乘——当速度从 2x 降到 0.5x 时，
 * 乘积突然变小导致源画面时间倒跳。改为对速度函数 `v(u) >= 0` 做分段梯形积分
 * `∫[0..localT] v(u) * durationSec du`，保证非负速度下源时间严格单调递增。
 */
export function integrateSpeed(
  keyframes: Keyframe[] | undefined,
  localT: number,
  durationSec: number,
  baseSpeed: number,
): number {
  const clampedT = clamp(localT, 0, 1);
  if (durationSec <= 0 || clampedT <= 0) return 0;
  const kfs = Array.isArray(keyframes) ? keyframes : [];
  const hasSpeedKf = kfs.some((k) => k.properties && typeof k.properties.speed === 'number');
  if (!hasSpeedKf) {
    return clampedT * durationSec * Math.max(0, baseSpeed);
  }
  // 分段采样（含所有关键帧节点 + 均匀细分，兼容贝塞尔/非线性缓动）
  const STEPS = 32;
  const ptsSet = new Set<number>([0, clampedT]);
  for (let i = 1; i < STEPS; i += 1) {
    const u = (i / STEPS) * clampedT;
    ptsSet.add(u);
  }
  for (const k of kfs) {
    if (k.time > 0 && k.time < clampedT) ptsSet.add(k.time);
  }
  const pts = [...ptsSet].sort((a, b) => a - b);
  let integral = 0;
  let prevU = pts[0];
  let prevV = Math.max(0, interpolateProperties(kfs, prevU).speed ?? baseSpeed);
  for (let i = 1; i < pts.length; i += 1) {
    const curU = pts[i];
    const curV = Math.max(0, interpolateProperties(kfs, curU).speed ?? baseSpeed);
    integral += 0.5 * (prevV + curV) * (curU - prevU) * durationSec;
    prevU = curU;
    prevV = curV;
  }
  return integral;
}

/** Read a clip's base transform from metadata (static edit) — keyframes animate on top. */
export function getClipTransform(clip: Clip): Transform2D {
  const t = (clip.metadata?.transform ?? {}) as Partial<Transform2D>;
  return {
    x: t.x ?? 0,
    y: t.y ?? 0,
    scale: t.scale ?? 1,
    rotation: t.rotation ?? 0,
  };
}

/** 取片段在时刻 t 的插值后变换（与画面渲染、变换手柄保持同源）。 */
export function interpolatedTransformAt(clip: Clip, t: number): Transform2D {
  const localT = clip.duration_sec > 0 ? (t - clip.start_sec) / clip.duration_sec : 0;
  const tf: Transform2D = { ...getClipTransform(clip) };
  const kfs = Array.isArray(clip.keyframes) ? clip.keyframes : [];
  if (kfs.length > 0) {
    const props = interpolateProperties(kfs, localT);
    tf.scale = props.scale ?? tf.scale;
    tf.x = props.position_x ?? tf.x;
    tf.y = props.position_y ?? tf.y;
    tf.rotation = props.rotation ?? tf.rotation;
  }
  return tf;
}

/** 判断文字/字幕片段是否带时间动态效果（带动画时必须旁路离屏静态缓存）。 */
export function hasAnimatedTextMotion(clip: Clip): boolean {
  if (mgSpecOf(clip.metadata)) return true;
  const m = (clip.metadata?.motion as Record<string, unknown> | undefined)
    || (((clip.metadata?.text_animation as Record<string, unknown> | undefined)?.motion) as Record<string, unknown> | undefined);
  const type = m ? String(m.type || '') : '';
  return type === 'typewriter'
    || type === 'word_by_word'
    || type === 'fade_in'
    || type === 'fade_out'
    || type === 'slide_in'
    || type === 'scale_in';
}

/**
 * M11: 转场可见性 — 在进/出转场窗口内调制透明度，让淡入淡出/溶解类转场在预览中可见。
 */
export function applyTransitionAlpha(opacity: number, clip: Clip, localT: number): number {
  const dur = Math.max(0.05, clip.transition_duration_sec ?? 0.5);
  const fadeKinds = new Set(['fade', 'dissolve', 'pixel_dissolve', 'glitch']);
  if (clip.transition_in && clip.transition_in !== 'hard_cut' && fadeKinds.has(clip.transition_in)) {
    const windowFrac = clamp(localT / (dur / clip.duration_sec), 0, 1);
    opacity *= windowFrac;
  }
  if (clip.transition_out && clip.transition_out !== 'hard_cut' && fadeKinds.has(clip.transition_out)) {
    const windowFrac = clamp((1 - localT) / (dur / clip.duration_sec), 0, 1);
    opacity *= windowFrac;
  }
  return clamp(opacity, 0, 1);
}

/**
 * 几何转场预览 —— slide 位移 / wipe 擦除。
 * WP-2.2：transition_in 与 transition_out 同时存在时叠加生效，互不覆盖。
 */
export function transitionGeometry(
  clip: Clip, localT: number, fw: number, _fh: number,
): TransitionGeometry {
  const dur = Math.max(0.05, clip.transition_duration_sec ?? 0.5);
  const w = clamp(dur / clip.duration_sec, 0, 1);
  const geo: TransitionGeometry = { dx: 0, clipW: null };
  if (clip.transition_in === 'slide') {
    geo.dx += (1 - clamp(localT / w, 0, 1)) * fw;
  } else if (clip.transition_in === 'wipe') {
    geo.clipW = clamp(localT / w, 0, 1) * fw;
  }
  if (clip.transition_out === 'slide') {
    geo.dx += -(1 - clamp((1 - localT) / w, 0, 1)) * fw;
  } else if (clip.transition_out === 'wipe') {
    const outW = clamp((1 - localT) / w, 0, 1) * fw;
    geo.clipW = geo.clipW === null ? outW : Math.min(geo.clipW, outW);
  }
  return geo;
}

/**
 * 蒙版裁剪：支持 rect / ellipse / polygon / star / heart + rotation / inverted / feather。
 */
export function applyMaskClip(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  fx: number, fy: number, fw: number, fh: number,
): void {
  if (!clip.mask_type || clip.mask_type === 'none') return;
  const r = clip.mask_rect ?? { x: 0, y: 0, w: 1, h: 1 };
  const x = clamp(r.x, 0, 1);
  const y = clamp(r.y, 0, 1);
  const w = clamp(r.w, 0.01, 1 - x);
  const h = clamp(r.h, 0.01, 1 - y);
  const mx = fx + x * fw;
  const my = fy + y * fh;
  const mw = w * fw;
  const mh = h * fh;
  const cx = mx + mw / 2;
  const cy = my + mh / 2;
  const rx = mw / 2;
  const ry = mh / 2;
  const rotation = ((clip.mask_rotation ?? 0) * Math.PI) / 180;
  const feather = Math.max(0, Math.min(50, clip.mask_feather ?? 0));

  const traceShape = () => {
    ctx.beginPath();
    switch (clip.mask_type) {
      case 'ellipse':
        ctx.ellipse(cx, cy, rx, ry, rotation, 0, Math.PI * 2);
        break;
      case 'polygon': {
        const sides = Math.max(3, Math.min(12, clip.mask_points ?? 5));
        for (let i = 0; i < sides; i += 1) {
          const a = rotation + (2 * Math.PI * i) / sides - Math.PI / 2;
          const px = cx + rx * Math.cos(a);
          const py = cy + ry * Math.sin(a);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        break;
      }
      case 'star': {
        const points = Math.max(3, Math.min(12, clip.mask_points ?? 5));
        const inner = 0.45;
        for (let i = 0; i < points * 2; i += 1) {
          const radius = i % 2 === 0 ? 1 : inner;
          const a = rotation + (Math.PI * i) / points - Math.PI / 2;
          const px = cx + rx * radius * Math.cos(a);
          const py = cy + ry * radius * Math.sin(a);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        break;
      }
      case 'heart': {
        const topY = cy - ry * 0.45;
        ctx.moveTo(cx, cy + ry * 0.9);
        ctx.bezierCurveTo(cx - rx * 1.1, cy + ry * 0.1, cx - rx * 0.7, topY - ry * 0.7, cx, topY);
        ctx.bezierCurveTo(cx + rx * 0.7, topY - ry * 0.7, cx + rx * 1.1, cy + ry * 0.1, cx, cy + ry * 0.9);
        ctx.closePath();
        break;
      }
      default:
        ctx.rect(mx, my, mw, mh);
    }
  };

  if (clip.mask_inverted) {
    ctx.beginPath();
    ctx.rect(fx - 2, fy - 2, fw + 4, fh + 4);
    traceShape();
    ctx.clip('evenodd');
    return;
  }

  if (feather > 0) {
    const steps = 4;
    for (let i = steps; i >= 1; i -= 1) {
      const t = i / steps;
      ctx.save();
      ctx.globalAlpha = t * 0.25;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.lineWidth = feather * 2 * (1 - t + 1 / steps);
      traceShape();
      ctx.stroke();
      ctx.restore();
    }
  }

  traceShape();
  ctx.clip();
}

/** 嵌套序列合成（深度上限 4 防止循环嵌套）。 */
export function drawNestedTimeline(
  ctx: CanvasRenderingContext2D,
  parent: Clip,
  _parentTrack: Track,
  fx: number, fy: number, fw: number, fh: number,
  t: number,
  depth: number,
  dpr = 1,
  perf?: FramePerf,
): void {
  if (depth >= 4 || !parent.nested_timeline) return;
  compositeTimelineAt(ctx, parent.nested_timeline, t - parent.start_sec,
    { fx, fy, fw, fh }, dpr, perf, false, depth + 1);
}

/** Collect video seeks in each nested timeline's local clock. */
export function snapshotVideoGroups(timeline: Timeline, t: number): Map<number, Clip[]> {
  const groups = new Map<number, Clip[]>([[t, []]]);
  function collect(current: Timeline, time: number, depth: number) {
    for (const { clip } of activeCompositeClips(current.tracks, time)) {
      if (clip.nested_timeline) {
        if (depth < 4) collect(clip.nested_timeline, time - clip.start_sec, depth + 1);
      } else if (clip.kind === 'video') {
        const clips = groups.get(time);
        if (clips) clips.push(clip);
        else groups.set(time, [clip]);
      }
    }
  }
  collect(timeline, t, 0);
  return groups;
}

/** Composite one frame, painting captions after all animation layers. */
export function compositeTimelineClips(
  ctx: CanvasRenderingContext2D,
  timeline: Timeline,
  t: number,
  geom: FrameRect,
  dpr = 1,
  perf?: FramePerf,
  playing = false,
  includeEditingText = false,
): number {
  return compositeTimelineAt(ctx, timeline, t, geom, dpr, perf, playing, 0,
    includeEditingText ? [] : useOverlayStore.getState().activeClipIds);
}

function compositeTimelineAt(
  ctx: CanvasRenderingContext2D, timeline: Timeline, t: number, geom: FrameRect,
  dpr: number, perf: FramePerf | undefined, playing: boolean, depth: number,
  overlayIds: readonly string[] = [],
): number {
  const { fx, fy, fw, fh } = geom;
  let drawn = 0;
  for (const { track, clip } of activeCompositeClips(timeline.tracks, t)) {
    if (track.kind === 'text' && overlayIds.includes(clip.id)) continue;
    const captionConfig = isCaption(track, clip) ? timeline.subtitle_config : undefined;
    if (captionConfig?.enabled === false) continue;
    if (clip.nested_timeline) {
      if (depth >= 4) continue;
      compositeTimelineAt(ctx, clip.nested_timeline, t - clip.start_sec, geom,
        dpr, perf, playing, depth + 1, overlayIds);
    } else if (captionConfig && !clip.metadata?.mg_def && !clip.metadata?.motion_spec) {
      drawProductionCaption(ctx, clip, captionConfig, fx, fy, fw, fh, t);
    } else {
      drawClipToPreview(ctx, clip, track, fx, fy, fw, fh, t, dpr, perf, playing);
    }
    drawn += 1;
  }
  if (timeline.chapter_config) {
    drawChapterOverlays(ctx, timeline.chapter_config, fx, fy, fw, fh, t);
  }
  return drawn;
}

interface ClipPaintEnv {
  tf: Transform2D;
  localT: number;
  speed: number;
  sourceTimeSec: number;
  color: string;
  opacity: number;
  entry: ReturnType<typeof mediaManager.get>;
  perf?: FramePerf;
  now: () => number;
  playing?: boolean;
  framing?: ResolvedFraming | null;
}

function paintClipContent(
  ctx: Layer2DContext,
  clip: Clip,
  track: Track,
  fx: number, fy: number, fw: number, fh: number,
  t: number,
  env: ClipPaintEnv,
): boolean {
  const { tf, localT, speed, sourceTimeSec, color } = env;

  switch (track.kind) {
    case 'video':
    case 'image': {
      const entry = env.entry;
      const videoEl = entry?.videoEl;

      if (entry?.error) {
        drawErrorPlaceholder(ctx, fx, fy, fw, fh);
        return false;
      }

      let drewReal = false;

      if (track.kind === 'image' && entry?.img) {
        const img = entry.img;
        if (img.complete && img.naturalWidth > 0) {
          drawMediaFit(ctx, img, fx, fy, fw, fh, tf, clip.image_fit ?? 'cover', clip.image_rect ?? null);
          drewReal = true;
        }
      } else if (videoEl && videoEl.readyState >= 2) {
        const sourceT = sourceTimeSec + clip.source_offset_sec;
        if (env.playing) {
          if (Math.abs(videoEl.currentTime - sourceT) > 0.25) {
            const seekStart = env.now();
            mediaManager.seekVideo(clip.asset_id, sourceT);
            if (env.perf) env.perf.resolveMs += env.now() - seekStart;
          }
        } else {
          const seekStart = env.now();
          mediaManager.seekVideo(clip.asset_id, sourceT);
          if (env.perf) env.perf.resolveMs += env.now() - seekStart;
        }
        drawMediaFit(
          ctx,
          videoEl,
          fx, fy, fw, fh,
          tf,
          clip.image_fit ?? 'cover',
          clip.image_rect ?? null,
          env.framing,
        );
        drewReal = true;
      }

      if (!drewReal) {
        const g = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
        g.addColorStop(0, shadeColor(color, -0.5));
        g.addColorStop(0.5, shadeColor(color, -0.2));
        g.addColorStop(1, shadeColor(color, -0.6));
        ctx.fillStyle = g;
        ctx.fillRect(fx, fy, fw, fh);
        const sheenX = fx + ((localT * 2) % 1.4 - 0.2) * fw;
        const sg = ctx.createLinearGradient(sheenX - 80, 0, sheenX + 80, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0)');
        sg.addColorStop(0.5, 'rgba(255,255,255,0.08)');
        sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(fx, fy, fw, fh);
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.font = "500 14px 'Inter','Noto Sans SC',sans-serif";
        ctx.textBaseline = 'top';
        const label = (clip.metadata?.title as string) || clip.asset_id || track.kind;
        ctx.fillText(label, fx + 16, fy + 14);
        return false;
      }
      return true;
    }
    case 'text':
    case 'caption': {
      const text = clip.text || '文字';
      const _motionState = motionPreviewState(clip);
      if (_motionState === 'spec_without_artifact' || _motionState === 'invalid_spec') {
        ctx.save();
        ctx.globalAlpha = clamp(env.opacity, 0, 1);
        ctx.fillStyle = 'rgba(255,90,90,0.95)';
        ctx.font = "600 16px 'Inter','Noto Sans SC',sans-serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          _motionState === 'invalid_spec' ? 'MotionSpec 无效，预览已阻止' : 'MotionSpec 待编译',
          fx + fw / 2, fy + fh / 2,
        );
        ctx.restore();
        return false;
      }
      const _textMg = mgSpecOf(clip.metadata);
      const _ops = clip.metadata?.preview_ops;
      const _hasMgOp = !Array.isArray(_ops) || _ops.length === 0
        || _ops.some((op) => op && typeof op === 'object' && op.kind === 'mg_def');
      if (_textMg && _hasMgOp) {
        const _mgFid = emptyFidelity();
        const _mgLocal = Math.max(0, sourceTimeSec + clip.source_offset_sec);
        ctx.save();
        ctx.globalAlpha = clamp(env.opacity, 0, 1);
        if (tf.x !== 0 || tf.y !== 0) {
          ctx.translate(tf.x * fw, tf.y * fh);
        }
        if (tf.rotation !== 0 || tf.scale !== 1) {
          ctx.translate(fx + fw / 2, fy + fh / 2);
          if (tf.rotation !== 0) ctx.rotate((tf.rotation * Math.PI) / 180);
          if (tf.scale !== 1) ctx.scale(tf.scale, tf.scale);
          ctx.translate(-(fx + fw / 2), -(fy + fh / 2));
        }
        drawMgFrame(ctx, _textMg, _mgLocal, { x: fx, y: fy, w: fw, h: fh }, _mgFid,
          mgParamsOf(clip.metadata));
        ctx.restore();
        reportMgFidelity(clip.id || clip.asset_id || 'unknown', _mgFid);
        return false;
      }
      const fontSize = captionFontSize(clip.font_size ?? 48, fw, fh, tf.scale);
      const fontStyle = clip.font_italic ? 'italic' : 'normal';
      const fontWeight = clip.font_weight || 'normal';
      ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${quoteFontFamily(clip.font)}`;
      const hasLetterSpacing = 'letterSpacing' in ctx;
      const letterSpacingPx = clip.letter_spacing ?? 0;
      if (hasLetterSpacing && letterSpacingPx !== 0) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${letterSpacingPx}px`;
      }
      const isCaptionClip = track.kind === 'caption' || clip.kind === 'caption';
      const stackIndex = track.clips
        .slice(0, track.clips.indexOf(clip))
        .filter((c) => (c.kind === 'text' || c.kind === 'caption') && !c.metadata?.position)
        .length;
      const layout = textLayout({
        position: (clip.metadata?.position as string) ?? (clip.metadata?.style as { position?: string } | undefined)?.position ?? null,
        textAlign: clip.text_align,
        isCaption: isCaptionClip,
        stackIndex,
        fontSize,
        fw,
        fh,
        trackIndex: track.index,
      });
      ctx.textAlign = layout.align;
      ctx.textBaseline = 'middle';
      const _style = (clip.metadata?.style as Record<string, unknown> | undefined) || {};
      const _motion = (clip.metadata?.motion as Record<string, unknown> | undefined)
        || (((clip.metadata?.text_animation as Record<string, unknown> | undefined)?.motion) as Record<string, unknown> | undefined)
        || {};
      const _fill = String(_style.fill || clip.font_color || '#FFFFFF');
      ctx.fillStyle = _fill;
      const baseY = fy + layout.y;
      const baseX = fx + layout.x + Number(_style.offset_x || 0);
      const maxWidth = fw * 0.9;
      const _local = Math.max(0, (t - clip.start_sec) * speed);
      const _motionType = String(_motion.type || '');
      const _sceneDur = Math.max(0.01, clip.duration_sec || 1);
      let _visible = text;
      let _alpha = 1;
      if (_motionType === 'typewriter' || _motionType === 'word_by_word') {
        const _reveal = Math.max(0.1, Number(_motion.reveal_sec) || Math.min(2, Math.max(0.6, text.length * 0.08)));
        const _n = Math.max(1, Array.from(text).length);
        const _shown = Math.max(1, Math.min(_n, Math.ceil((_local / _reveal) * _n)));
        _visible = Array.from(text).slice(0, _shown).join('');
      }
      if (_motionType === 'fade_in' || _motionType === 'fade_out') {
        _alpha = Math.max(0, Math.min(1, _local / 0.3));
      }
      if (_motionType === 'fade_out') {
        _alpha = Math.max(0, Math.min(1, (_sceneDur - _local) / 0.3));
      }
      ctx.save();
      ctx.translate(baseX + tf.x * fw, baseY + tf.y * fh);
      if (tf.rotation !== 0) ctx.rotate((tf.rotation * Math.PI) / 180);
      ctx.globalAlpha *= _alpha;

      const _fullWidth = ctx.measureText(text).width;
      const _revealSec = Math.max(0.1, Number(_motion.reveal_sec) || 0.4);
      const _p = Math.max(0, Math.min(1, _local / _revealSec));
      const _motionDX = 0;
      let _motionDY = 0;
      let _motionScale = 1;
      if (_motionType === 'slide_in') {
        _motionDY = (1 - _p) * 80;
      } else if (_motionType === 'scale_in') {
        _motionScale = 0.7 + 0.3 * _p;
      }
      ctx.translate(_motionDX, _motionDY);
      if (_motionScale !== 1) ctx.scale(_motionScale, _motionScale);
      const _drawX = (_motionType === 'typewriter' || _motionType === 'word_by_word')
        ? -_fullWidth / 2
        : 0;
      if ((_motionType === 'typewriter' || _motionType === 'word_by_word')) {
        ctx.textAlign = 'left';
      }
      if (_style.box) {
        const padX = Number(_style.box_padding_x) || 18;
        const padY = Number(_style.box_padding_y) || 8;
        const radius = Number(_style.box_radius) || 6;
        ctx.save();
        ctx.fillStyle = String(_style.box_color || 'rgba(0,0,0,0.55)');
        const bx = _drawX - padX;
        const by = -fontSize / 2 - padY;
        const bw = _fullWidth + padX * 2;
        const bh = fontSize + padY * 2;
        ctx.beginPath();
        if (typeof (ctx as CanvasRenderingContext2D & { roundRect?: unknown }).roundRect === 'function') {
          (ctx as CanvasRenderingContext2D & { roundRect: (x: number, y: number, w: number, h: number, r: number) => void })
            .roundRect(bx, by, bw, bh, radius);
        } else {
          ctx.rect(bx, by, bw, bh);
        }
        ctx.fill();
        ctx.restore();
      }

      const shadowColor = clip.shadow_color || '';
      const shadowX = clip.shadow_x ?? 0;
      const shadowY = clip.shadow_y ?? 0;
      const shadowBlur = clip.shadow_blur ?? 0;
      if (shadowBlur > 0 && shadowColor) {
        ctx.shadowColor = shadowColor;
        ctx.shadowOffsetX = shadowX;
        ctx.shadowOffsetY = shadowY;
        ctx.shadowBlur = shadowBlur;
      }

      const glowColor = clip.glow_color || '';
      const glowWidth = clip.glow_width ?? 0;
      if (glowWidth > 0 && glowColor) {
        ctx.save();
        ctx.shadowColor = glowColor;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.shadowBlur = glowWidth;
        ctx.fillText(_visible, _drawX, 0, maxWidth);
        ctx.restore();
      }

      const strokeColor = clip.stroke_color || '#000000';
      const strokeWidth = clip.stroke_width ?? 0;
      if (strokeWidth > 0 && strokeColor) {
        ctx.lineWidth = strokeWidth * 2;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = strokeColor;
        ctx.strokeText(_visible, _drawX, 0, maxWidth);
      }
      ctx.fillText(_visible, _drawX, 0, maxWidth);
      ctx.restore();

      if (hasLetterSpacing && letterSpacingPx !== 0) {
        (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
      }
      ctx.textAlign = 'left';
      return !hasAnimatedTextMotion(clip);
    }
    case 'animation': {
      const spec = mgSpecOf(clip.metadata);
      if (spec) {
        const mgFidelity = emptyFidelity();
        const specLocal = Math.max(0, sourceTimeSec + clip.source_offset_sec);
        ctx.save();
        ctx.globalAlpha = clamp(env.opacity, 0, 1);
        if (tf.x !== 0 || tf.y !== 0) {
          ctx.translate(tf.x * fw, tf.y * fh);
        }
        if (tf.rotation !== 0 || tf.scale !== 1) {
          ctx.translate(fx + fw / 2, fy + fh / 2);
          if (tf.rotation !== 0) ctx.rotate((tf.rotation * Math.PI) / 180);
          if (tf.scale !== 1) ctx.scale(tf.scale, tf.scale);
          ctx.translate(-(fx + fw / 2), -(fy + fh / 2));
        }
        drawMgFrame(ctx, spec, specLocal, { x: fx, y: fy, w: fw, h: fh }, mgFidelity, mgParamsOf(clip.metadata));
        ctx.restore();
        reportMgFidelity(clip.id || clip.asset_id || 'unknown', mgFidelity);
        return false;
      }
      const cx = fx + fw / 2 + tf.x * fw;
      const cy = fy + fh / 2 + tf.y * fh;
      const pulse = clip.keyframes.length > 0 ? 1 : 0.8 + 0.2 * Math.sin(localT * Math.PI * 2);
      const size = (fh * 0.15) * tf.scale * pulse;
      const shape = (typeof clip.metadata?.shape === 'string' && clip.metadata.shape) || clip.shape || 'rect';
      ctx.save();
      ctx.globalAlpha = clamp(env.opacity, 0, 1) * 0.85;
      ctx.translate(cx, cy);
      ctx.font = "500 12px 'Inter','Noto Sans SC',sans-serif";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const badge = '未渲染预览';
      const badgeW = ctx.measureText(badge).width + 12;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(-badgeW / 2, size + 8, badgeW, 18);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(badge, 0, size + 11);
      if (tf.rotation !== 0) ctx.rotate((tf.rotation * Math.PI) / 180);
      ctx.fillStyle = color;
      ctx.beginPath();
      if (shape === 'ellipse' || shape === 'circle') {
        ctx.arc(0, 0, size, 0, Math.PI * 2);
      } else {
        const rr = Math.min(size, fw * 0.05);
        ctx.moveTo(-size + rr, -size);
        ctx.arcTo(size, -size, size, size, rr);
        ctx.arcTo(size, size, -size, size, rr);
        ctx.arcTo(-size, size, -size, -size, rr);
        ctx.arcTo(-size, -size, size, -size, rr);
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
      reportMgFidelity(clip.id || clip.asset_id || 'unknown', { ...emptyFidelity(), missingSpec: true });
      return false;
    }
    case 'shape': {
      // WP-2.2：shape 遵循 clip.shape 与完整变换矩阵
      const shape = (typeof clip.metadata?.shape === 'string' && clip.metadata.shape) || clip.shape || 'rect';
      const cx = fx + fw / 2 + tf.x * fw;
      const cy = fy + fh / 2 + tf.y * fh;
      const bw = fw * 0.4 * tf.scale;
      const bh = fh * 0.4 * tf.scale;
      const halfW = bw / 2;
      const halfH = bh / 2;

      ctx.save();
      ctx.translate(cx, cy);
      if (tf.rotation !== 0) ctx.rotate((tf.rotation * Math.PI) / 180);
      ctx.fillStyle = clip.fill || color;
      ctx.beginPath();
      if (shape === 'circle') {
        const r = Math.min(halfW, halfH);
        ctx.arc(0, 0, r, 0, Math.PI * 2);
      } else if (shape === 'ellipse') {
        ctx.ellipse(0, 0, halfW, halfH, 0, 0, Math.PI * 2);
      } else if (shape === 'triangle') {
        ctx.moveTo(0, -halfH);
        ctx.lineTo(halfW, halfH);
        ctx.lineTo(-halfW, halfH);
        ctx.closePath();
      } else if (shape === 'star') {
        const pts = 5;
        const rOut = Math.min(halfW, halfH);
        const rIn = rOut * 0.45;
        for (let i = 0; i < pts * 2; i += 1) {
          const r = i % 2 === 0 ? rOut : rIn;
          const a = (Math.PI * i) / pts - Math.PI / 2;
          const sx = r * Math.cos(a);
          const sy = r * Math.sin(a);
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
      } else if (shape === 'line') {
        ctx.moveTo(-halfW, 0);
        ctx.lineTo(halfW, 0);
      } else if (shape === 'rounded_rect') {
        const rr = Math.min(halfW, halfH, 16);
        ctx.moveTo(-halfW + rr, -halfH);
        ctx.arcTo(halfW, -halfH, halfW, halfH, rr);
        ctx.arcTo(halfW, halfH, -halfW, halfH, rr);
        ctx.arcTo(-halfW, halfH, -halfW, -halfH, rr);
        ctx.arcTo(-halfW, -halfH, halfW, -halfH, rr);
        ctx.closePath();
      } else {
        ctx.rect(-halfW, -halfH, bw, bh);
      }
      if (shape !== 'line') ctx.fill();
      const sw = clip.stroke_width ?? (shape === 'line' ? 4 : 0);
      if (sw > 0) {
        ctx.strokeStyle = clip.stroke_color || clip.fill || color;
        ctx.lineWidth = sw;
        ctx.stroke();
      }
      ctx.restore();
      return true;
    }
    default:
      return false;
  }
}

function isCacheableTrack(track: Track, clip: Clip): boolean {
  if (track.kind === 'caption' || clip.kind === 'caption') {
    // A plain line needs only one fillText. Reserve full-frame textures for costly
    // multi-pass captions. Live style overrides are not part of the media key.
    const multiPass = (clip.stroke_width ?? 0) > 0 || (clip.glow_width ?? 0) > 0
      || (clip.shadow_blur ?? 0) > 0;
    return multiPass && !clip.metadata?.style && !hasAnimatedTextMotion(clip);
  }
  if (track.kind === 'text') {
    // WP-2.2：动效文字/字幕与 MG 旁路静态离屏缓存
    return !hasAnimatedTextMotion(clip);
  }
  return track.kind === 'video' || track.kind === 'image' || track.kind === 'shape';
}

export function drawClipToPreview(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  track: Track,
  fx: number, fy: number, fw: number, fh: number,
  t: number,
  dpr = 1,
  perf?: FramePerf,
  playing = false,
): void {
  const localT = clip.duration_sec > 0 ? (t - clip.start_sec) / clip.duration_sec : 0;
  const color = TRACK_COLORS[track.kind] ?? '#4F8CFF';

  let opacity = clip.opacity;
  const tf: Transform2D = { ...getClipTransform(clip) };
  let speed = clip.speed;
  const _hasMotionSpec = !!clip.metadata?.motion_spec;
  if (!_hasMotionSpec && clip.keyframes.length > 0) {
    const props = interpolateProperties(clip.keyframes, localT);
    opacity = props.opacity ?? opacity;
    tf.scale = props.scale ?? tf.scale;
    tf.x = props.position_x ?? tf.x;
    tf.y = props.position_y ?? tf.y;
    tf.rotation = props.rotation ?? tf.rotation;
    if (props.speed !== undefined) speed = props.speed;
  }

  opacity = applyTransitionAlpha(opacity, clip, localT);

  // WP-2.2：Ken Burns 缩放移至外层合成矩阵，不再进入 tf.scale 缓存键（避免每帧击穿 48-entry LRU）
  const kenBurnsZoom = clip.kind === 'image'
    && (clip.metadata as { kenburns?: boolean } | undefined)?.kenburns !== false
    ? 1 + 0.10 * clamp(localT, 0, 1)
    : 1;

  // WP-2.2：分段线性积分计算源素材时间（消除减速关键帧倒跳）
  const sourceTimeSec = integrateSpeed(
    _hasMotionSpec ? undefined : clip.keyframes,
    localT,
    clip.duration_sec,
    clip.speed,
  );

  const resolveStart = perfNow();
  const entry = mediaManager.get(clip.asset_id);
  if (perf) {
    perf.resolveMs += perfNow() - resolveStart;
    perf.layers += 1;
  }

  // M4/F4.1：仅 video clip 消费顶层 framing_keyframes；undefined/空即 identity
  const framing = track.kind === 'video' ? resolveClipFraming(clip, t) : null;

  const env: ClipPaintEnv = {
    tf, localT, speed, sourceTimeSec, color, opacity, entry, perf, now: perfNow, playing, framing,
  };

  ctx.save();
  ctx.globalAlpha = clamp(opacity, 0, 1);
  if (clip.blend_mode && clip.blend_mode !== 'normal') {
    (ctx as CanvasRenderingContext2D).globalCompositeOperation = clip.blend_mode as GlobalCompositeOperation;
  }

  const geo = transitionGeometry(clip, localT, fw, fh);
  if (geo.clipW !== null) {
    ctx.beginPath();
    ctx.rect(fx, fy, Math.max(0, geo.clipW), fh);
    ctx.clip();
  }
  if (geo.dx) ctx.translate(geo.dx, 0);

  applyMaskClip(ctx, clip, fx, fy, fw, fh);

  // Ken Burns 仅缩放合成矩阵（裁剪在帧矩形内，不溢出黑边）
  if (kenBurnsZoom !== 1) {
    ctx.beginPath();
    ctx.rect(fx, fy, fw, fh);
    ctx.clip();
    const cx = fx + fw / 2;
    const cy = fy + fh / 2;
    ctx.translate(cx, cy);
    ctx.scale(kenBurnsZoom, kenBurnsZoom);
    ctx.translate(-cx, -cy);
  }

  const fxStr = buildFilter(clip);
  if (fxStr) {
    ctx.filter = fxStr;
  }

  if (isCacheableTrack(track, clip)) {
    const sourceFps = (clip.metadata?.source_fps as number | undefined) || 30;
    const sourceFrame = track.kind === 'video' && entry?.videoEl
      ? secondsToFrame(sourceTimeSec + clip.source_offset_sec, sourceFps)
      : -1;
    const framingKey = framing?.active
      ? [
          quantize(framing.scale, 4),
          quantize(framing.translateX, 4),
          quantize(framing.translateY, 4),
          quantize(framing.borderRadius, 2),
          framing.cropRect
            ? `${quantize(framing.cropRect.x, 4)},${quantize(framing.cropRect.y, 4)},${quantize(framing.cropRect.w, 4)},${quantize(framing.cropRect.h, 4)}`
            : '',
        ].join(',')
      : '';
    const key = contentKey('media', [
      track.kind, clip.asset_id, clip.id, sourceFrame, previewMediaVersion,
      quantize(fx, 1), quantize(fy, 1), quantize(fw, 1), quantize(fh, 1), quantize(dpr, 2),
      quantize(tf.x), quantize(tf.y), quantize(tf.scale), quantize(tf.rotation),
      framingKey,
      clip.image_fit ?? 'cover',
      clip.image_rect ? `${clip.image_rect.x},${clip.image_rect.y},${clip.image_rect.w},${clip.image_rect.h}` : '',
      clip.text ?? '', clip.font ?? '', clip.font_size ?? '', clip.font_weight ?? '',
      clip.font_italic ? 1 : 0, clip.letter_spacing ?? 0, clip.font_color ?? '',
      clip.text_align ?? '', clip.stroke_width ?? 0, clip.stroke_color ?? '',
      clip.shadow_blur ?? 0, clip.shadow_color ?? '', clip.shadow_x ?? 0, clip.shadow_y ?? 0,
      clip.glow_width ?? 0, clip.glow_color ?? '', clip.fill ?? '',
      (clip.metadata?.position as string) ?? '', (clip.metadata?.shape as string) ?? clip.shape ?? '',
      clip.kind,
    ]);
    const painted = getPreviewLayerCache().draw(
      ctx, key, { x: fx, y: fy, w: fw, h: fh }, dpr,
      (layerCtx) => paintClipContent(layerCtx, clip, track, fx, fy, fw, fh, t, env),
    );
    if (perf) {
      if (painted.hit) perf.cacheHits += 1; else perf.cacheMisses += 1;
    }
  } else {
    paintClipContent(ctx, clip, track, fx, fy, fw, fh, t, env);
  }

  ctx.restore();
}

/** WP-2.2：画布单击命中测试（按渲染 z 序从上往下找最顶层可见片段）。 */
export function hitTestTopClipAt(
  px: number, py: number,
  frame: FrameRect,
  tracks: Track[],
  t: number,
): Clip | null {
  if (px < frame.fx || px > frame.fx + frame.fw || py < frame.fy || py > frame.fy + frame.fh) {
    return null;
  }
  for (const { track, clip } of activeCompositeClips(tracks, t).reverse()) {
    if (track.kind === 'audio' || track.kind === 'waveform') continue;
    if (track.kind === 'text' || track.kind === 'caption') {
      const hit = hitTestTextClipForEdit(px, py, frame, [{ ...track, clips: [clip] }], t);
      if (hit && hit.clip.id === clip.id) return clip;
      continue;
    }
    const tf = interpolatedTransformAt(clip, t);
    const cx = frame.fx + frame.fw / 2 + tf.x * frame.fw;
    const cy = frame.fy + frame.fh / 2 + tf.y * frame.fh;
    const dx = px - cx;
    const dy = py - cy;
    const rad = (-tf.rotation * Math.PI) / 180;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    const scaleW = track.kind === 'shape' ? 0.4 : 1;
    const scaleH = track.kind === 'shape' ? 0.4 : 1;
    const halfW = (frame.fw * scaleW * tf.scale) / 2;
    const halfH = (frame.fh * scaleH * tf.scale) / 2;
    if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfH) {
      return clip;
    }
  }
  return null;
}

export function hitTestTextClipForEdit(
  px: number, py: number,
  frame: FrameRect,
  tracks: Track[],
  t: number,
): { clip: Clip; x: number; y: number } | null {
  for (const { track, clip } of activeCompositeClips(tracks, t).reverse()) {
    if (track.kind !== 'text' && track.kind !== 'caption') continue;
    const stackIndex = track.clips
      .slice(0, track.clips.indexOf(clip))
      .filter((c) => (c.kind === 'text' || c.kind === 'caption') && !c.metadata?.position)
      .length;
    const layout = textLayout({
      position: (clip.metadata?.position as string) ?? (clip.metadata?.style as { position?: string } | undefined)?.position ?? null,
      textAlign: clip.text_align,
      isCaption: track.kind === 'caption' || clip.kind === 'caption',
      stackIndex,
      fontSize: captionFontSize(clip.font_size ?? 48, frame.fw, frame.fh, 1),
      fw: frame.fw,
      fh: frame.fh,
      trackIndex: track.index,
    });
    const tf = getClipTransform(clip);
    const ax = frame.fx + layout.x + tf.x * frame.fw;
    const ay = frame.fy + layout.y + tf.y * frame.fh;
    if (Math.abs(px - ax) < frame.fw * 0.45 && Math.abs(py - ay) < frame.fh * 0.3) {
      return { clip, x: ax, y: ay };
    }
  }
  return null;
}

function quoteFontFamily(family: string | null | undefined): string {
  if (!family) return "'Noto Sans SC','PingFang SC',sans-serif";
  if (/^['"]/.test(family)) return family;
  return family.includes(' ') ? `'${family}'` : family;
}

function drawErrorPlaceholder(
  ctx: CanvasRenderingContext2D,
  fx: number, fy: number, fw: number, fh: number,
): void {
  ctx.fillStyle = '#16181F';
  ctx.fillRect(fx, fy, fw, fh);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = "500 14px 'Inter','Noto Sans SC',sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(i18nT('feat_preview.k_93fd4a76'), fx + fw / 2, fy + fh / 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function clipRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, radius: number,
): void {
  const rr = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  const roundedCtx = ctx as CanvasRenderingContext2D & {
    roundRect?: (rx: number, ry: number, rw: number, rh: number, rr: number) => void;
  };
  if (typeof roundedCtx.roundRect === 'function') {
    roundedCtx.roundRect(x, y, w, h, rr);
  } else if (typeof ctx.arcTo === 'function') {
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.clip();
}

/**
 * M4/F4.1：把视频按 framing_keyframes 解析结果平滑缩放/平移/圆角裁切。
 *
 * 坐标系约定（与 Suite 5 及后端 framing 语义一致）：
 * 1. 先平移到 `画面中心 + (translate_x + tf.x) * fw/fh`（平移不随缩放缩放）；
 * 2. 再 `scale(framing.scale * tf.scale)`，让画布矩阵直接携带 scale / 平移；
 * 3. 在缩放后的本地坐标以 `(0,0)` 为中心绘制拟合后的画面，圆角半径按输出像素折算回本地坐标；
 * 4. crop_rect 为归一化源裁切框，先裁源再按 cover/contain/free 拟合到画幅。
 */
function drawMediaFitWithFraming(
  ctx: CanvasRenderingContext2D,
  src: HTMLVideoElement | HTMLImageElement,
  sw: number,
  sh: number,
  fx: number, fy: number, fw: number, fh: number,
  tf: Transform2D,
  fit: 'cover' | 'contain' | 'free',
  imageRect: { x: number; y: number; w: number; h: number } | null,
  framing: ResolvedFraming,
): void {
  const tfScale = tf.scale > 0 ? tf.scale : 1;
  const totalScale = Math.max(0.01, framing.scale * tfScale);
  const centerX = fx + fw / 2;
  const centerY = fy + fh / 2;
  const offsetX = (framing.translateX + tf.x) * fw;
  const offsetY = (framing.translateY + tf.y) * fh;

  const crop = framing.cropRect ?? { x: 0, y: 0, w: 1, h: 1 };
  const cropX = clamp(crop.x, 0, 0.999) * sw;
  const cropY = clamp(crop.y, 0, 0.999) * sh;
  const cropW = Math.max(1, clamp(crop.w, 0.001, 1) * sw);
  const cropH = Math.max(1, clamp(crop.h, 0.001, 1) * sh);

  let destX = -fw / 2;
  let destY = -fh / 2;
  let destW = fw;
  let destH = fh;
  let srcX = cropX;
  let srcY = cropY;
  let srcW = cropW;
  let srcH = cropH;

  if (fit === 'free' && imageRect) {
    destW = Math.max(1, imageRect.w * fw);
    destH = Math.max(1, imageRect.h * fh);
    destX = (imageRect.x + imageRect.w / 2 - 0.5) * fw - destW / 2;
    destY = (imageRect.y + imageRect.h / 2 - 0.5) * fh - destH / 2;
  } else if (fit === 'contain') {
    const subAspect = cropW / cropH;
    const dstAspect = fw / fh;
    let dw = fw;
    let dh = fh;
    if (subAspect > dstAspect) {
      dh = fw / subAspect;
    } else {
      dw = fh * subAspect;
    }
    destW = dw;
    destH = dh;
    destX = -dw / 2;
    destY = -dh / 2;
  } else {
    const subAspect = cropW / cropH;
    const dstAspect = fw / fh;
    if (subAspect > dstAspect) {
      srcW = cropH * dstAspect;
      srcX = cropX + (cropW - srcW) / 2;
      srcY = cropY;
      srcH = cropH;
    } else {
      srcH = cropW / dstAspect;
      srcY = cropY + (cropH - srcH) / 2;
      srcX = cropX;
      srcW = cropW;
    }
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(fx, fy, fw, fh);
  ctx.clip();

  ctx.translate(centerX + offsetX, centerY + offsetY);
  if (tf.rotation !== 0) ctx.rotate((tf.rotation * Math.PI) / 180);
  ctx.scale(totalScale, totalScale);

  if (framing.borderRadius > 0) {
    clipRoundedRect(ctx, destX, destY, destW, destH, framing.borderRadius / totalScale);
  }

  try {
    ctx.drawImage(src, srcX, srcY, srcW, srcH, destX, destY, destW, destH);
  } catch { /* frame not ready */ }
  ctx.restore();
}

/** WP-2.2：支持 cover / contain / free（配合 image_rect）的统一媒体绘制。 */
export function drawMediaFit(
  ctx: CanvasRenderingContext2D,
  src: HTMLVideoElement | HTMLImageElement,
  fx: number, fy: number, fw: number, fh: number,
  tf: Transform2D,
  fit: 'cover' | 'contain' | 'free' = 'cover',
  imageRect: { x: number; y: number; w: number; h: number } | null = null,
  framing?: ResolvedFraming | null,
): void {
  const sw = (src as HTMLVideoElement).videoWidth || (src as HTMLImageElement).naturalWidth;
  const sh = (src as HTMLVideoElement).videoHeight || (src as HTMLImageElement).naturalHeight;
  if (!sw || !sh) return;

  if (framing?.active) {
    drawMediaFitWithFraming(ctx, src, sw, sh, fx, fy, fw, fh, tf, fit, imageRect, framing);
    return;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(fx, fy, fw, fh);
  ctx.clip();

  if (fit === 'free' && imageRect) {
    const rx = fx + imageRect.x * fw;
    const ry = fy + imageRect.y * fh;
    const rw = Math.max(1, imageRect.w * fw) * tf.scale;
    const rh = Math.max(1, imageRect.h * fh) * tf.scale;
    const cx = rx + rw / 2 + tf.x * fw;
    const cy = ry + rh / 2 + tf.y * fh;
    ctx.translate(cx, cy);
    if (tf.rotation !== 0) ctx.rotate((tf.rotation * Math.PI) / 180);
    try {
      ctx.drawImage(src, 0, 0, sw, sh, -rw / 2, -rh / 2, rw, rh);
    } catch { /* frame not ready */ }
    ctx.restore();
    return;
  }

  const srcAspect = sw / sh;
  const dstAspect = fw / fh;
  const centerX = fx + fw / 2;
  const centerY = fy + fh / 2;

  if (fit === 'contain') {
    let dw = fw;
    let dh = fh;
    if (srcAspect > dstAspect) {
      dh = fw / srcAspect;
    } else {
      dw = fh * srcAspect;
    }
    dw *= tf.scale;
    dh *= tf.scale;
    ctx.translate(centerX + tf.x * fw, centerY + tf.y * fh);
    if (tf.rotation !== 0) ctx.rotate((tf.rotation * Math.PI) / 180);
    try {
      ctx.drawImage(src, 0, 0, sw, sh, -dw / 2, -dh / 2, dw, dh);
    } catch { /* frame not ready */ }
    ctx.restore();
    return;
  }

  // Default: cover
  let cw = sw, ch = sh, cx = 0, cy = 0;
  if (srcAspect > dstAspect) {
    cw = sh * dstAspect;
    cx = (sw - cw) / 2;
  } else {
    ch = sw / dstAspect;
    cy = (sh - ch) / 2;
  }
  const dw = fw * tf.scale;
  const dh = fh * tf.scale;
  ctx.translate(centerX + tf.x * fw, centerY + tf.y * fh);
  if (tf.rotation !== 0) ctx.rotate((tf.rotation * Math.PI) / 180);
  try {
    ctx.drawImage(src, cx, cy, cw, ch, -dw / 2, -dh / 2, dw, dh);
  } catch { /* frame not ready */ }
  ctx.restore();
}

export function drawCover(
  ctx: CanvasRenderingContext2D,
  src: HTMLVideoElement | HTMLImageElement,
  fx: number, fy: number, fw: number, fh: number,
  tf: Transform2D,
): void {
  drawMediaFit(ctx, src, fx, fy, fw, fh, tf, 'cover', null);
}

export function buildFilter(clip: Clip): string {
  const parts: string[] = [];
  if (clip.fx_brightness != null && clip.fx_brightness !== 1) parts.push(`brightness(${clip.fx_brightness})`);
  if (clip.fx_contrast != null && clip.fx_contrast !== 1) parts.push(`contrast(${clip.fx_contrast})`);
  if (clip.fx_saturation != null && clip.fx_saturation !== 1) parts.push(`saturate(${clip.fx_saturation})`);
  if (clip.fx_blur != null && clip.fx_blur > 0) parts.push(`blur(${clip.fx_blur}px)`);
  if (clip.fx_hue != null && clip.fx_hue !== 0) parts.push(`hue-rotate(${clip.fx_hue}deg)`);
  return parts.join(' ');
}

function shadeColor(hex: string, amt: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const f = (v: number) => clamp(Math.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt)), 0, 255);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
