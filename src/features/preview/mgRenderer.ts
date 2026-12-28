/**
 * MG 动画的前端渲染层（devplan M2 T2.1/T2.2）。
 *
 * 为什么要在浏览器里渲染：动画的中间表示本来就是 **JSON**（后端 `mg/validator.py` 校验、
 * `mg/generator.py` 产出），而时间线上每一个 animation clip 的 `metadata.mg_def` 里
 * 就存着这份 spec。既然 spec 已经在手上，预览再往后端要一张已渲染的图/视频就纯属绕路
 * ——直接把它画进预览 canvas 即可（后端渲染仍是最终成片的唯一权威，见
 * `docs/frontend-preview-and-library-prd-2026-11-02.md` §5）。
 *
 * 三条纪律：
 * 1. **白名单渲染**：只画 `mg/validator.py` 声明过的元素类型与可动画属性；不认识的东西
 *    记进 `fidelity.unsupported`，不猜、不静默画错。
 * 2. **不执行模型生成的 HTML**（AGENTS #19/#21 的同一精神）：这里只消费结构化 JSON，
 *    `metadata.mg_html` 一律不碰。
 * 3. **图片只认同源或 blob**：spec 里的 `src` 若指向外部域名直接跳过并记 fidelity，
 *    避免「LLM 写个 URL 就把预览变成任意请求器」，也避免 canvas 被污染。
 */
import { canvasBlurRadius } from './motionSpecOverlay/blurModel';
import {
  EasingFunctions,
  normalizeBezier,
  cubicBezierEase,
  type EasingName,
} from '@/features/timeline/engine/easing';

/** 后端 `mg/validator.py:VALID_ELEMENT_TYPES` 的镜像（少一个就记 unsupported）。 */
const V2_TYPES = ['svg_path', 'counter', 'clip_wipe', 'backdrop_card', 'group'] as const;
export const MG_ELEMENT_TYPES = [
  ...V2_TYPES,
  'text', 'shape', 'line', 'circle', 'ring', 'arc', 'bg', 'image',
] as const;
export type MgElementType = (typeof MG_ELEMENT_TYPES)[number];

/** 前端只做**能对的**属性插值；字符串型（color/background/font）按段首值吸附。 */
const NUMBER_PROPS = new Set([
  'opacity', 'scale', 'scale_x', 'scale_y', 'translate_x', 'translate_y', 'rotate', 'rotate_z',
  'width', 'height', 'font_size', 'border_radius', 'border_width',
  'letter_spacing', 'font_weight', 'line_height',
]);

export const UNSUPPORTED_PROPS = ['translate_z', 'rotate_x', 'rotate_y', 'perspective'] as const;
export const APPROX_PROPS = [
  'font_stretch', 'background_size', 'background_position', 'blur', 'clip_inset', 'mask',
] as const;

const ANIMATABLE_STATIC_KEYS = [
  'progress', 'stroke_dashoffset', 'zoom', 'pan_x', 'pan_y',
  'opacity', 'scale', 'scale_x', 'scale_y', 'rotate', 'rotate_z',
  'translate_x', 'translate_y', 'width', 'height',
  'font_size', 'font_weight', 'letter_spacing', 'line_height',
  'color', 'font_color', 'background', 'border_radius', 'border_width', 'border_color',
  'stroke_width', 'stroke_color', 'box_shadow', 'text_shadow', 'blur', 'clip_inset', 'mask',
  'translate_z', 'rotate_x', 'rotate_y', 'perspective',
] as const;

/** 后端 easing 名 → 前端曲线名。对不上就退化 linear（并记 fidelity）。 */
const EASING_MAP: Record<string, EasingName> = {
  linear: 'linear',
  ease: 'ease-in-out',
  'ease-in': 'ease-in',
  'ease-out': 'ease-out',
  'ease-in-out': 'ease-in-out',
  'back-out': 'ease-out-back',
  'elastic-out': 'ease-out-elastic',
  bounce: 'ease-out-bounce',
};

export interface MgKeyframe {
  time: number;
  properties?: Record<string, unknown>;
  easing?: string;
  /** 兼容后端把属性平铺在 keyframe 上（validator 允许 `properties` 缺省） */
  [key: string]: unknown;
}

export interface MgElement {
  type: string;
  content?: string;
  shape?: string;
  src?: string;
  /** 关键帧（后端要求至少 2 个） */
  keyframes?: MgKeyframe[];
  /** 元素级静态样式（部分模板只给静态值 + 少量关键帧） */
  [key: string]: unknown;
}

export interface MgSpec {
  animation_id?: string;
  duration_sec?: number;
  width?: number;
  height?: number;
  style?: { background?: string; font_family?: string };
  elements?: MgElement[];
  [key: string]: unknown;
}

/** DOM overlay cannot represent nested Canvas primitives or a scene camera. */
export function requiresMgCanvas(spec: MgSpec): boolean {
  return !!spec.camera || !!spec.elements?.some(el => (V2_TYPES as readonly string[]).includes(el?.type));
}

export interface MgFidelity {
  /** 不认识的元素类型 */
  unsupportedTypes: string[];
  /** 被拒绝的资源（外链图片等） */
  blockedResources: string[];
  /** 不认识的 easing（已退化 linear） */
  unknownEasings: string[];
  /** 缺 spec：只能画占位 */
  missingSpec: boolean;
  /** Canvas 无等价语义的属性（3D 等） */
  unsupportedProps: string[];
  /** Canvas 只能近似的属性（blur 等） */
  approxProps: string[];
}

export function emptyFidelity(): MgFidelity {
  return {
    unsupportedTypes: [], blockedResources: [], unknownEasings: [], missingSpec: false,
    unsupportedProps: [], approxProps: [],
  };
}

function hasFidelityIssue(f: MgFidelity): boolean {
  return f.missingSpec || f.unsupportedTypes.length > 0
    || f.blockedResources.length > 0 || f.unknownEasings.length > 0
    || (f.unsupportedProps?.length ?? 0) > 0 || (f.approxProps?.length ?? 0) > 0;
}

export function fidelityHasIssue(f: MgFidelity): boolean {
  return hasFidelityIssue(f);
}

/** 从 clip.metadata 里取 spec（后端写入 `mg_def`；也接受直接挂在 metadata 上的旧格式）。 */
/** 取后端写入的 mg_params（占位符实际值）。 */
export function mgParamsOf(metadata: Record<string, unknown> | undefined): Record<string, unknown> {
  const raw = metadata?.mg_params;
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

/** 合并 spec.params 默认值与外部传入的 mg_params。 */
export function effectiveMgParams(
  spec: MgSpec | null | undefined,
  params: Record<string, unknown> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const declared = spec?.params;
  if (declared && typeof declared === 'object' && !Array.isArray(declared)) {
    for (const [k, v] of Object.entries(declared as Record<string, unknown>)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && 'default' in v) {
        const def = (v as { default?: unknown }).default;
        if (def !== undefined && def !== null) out[k] = def;
      }
    }
  }
  return { ...out, ...params };
}

/** 替换 `{key}` 占位符：预览此前直接画 `{title}`，看起来像模板占位符。 */
export function withParams(value: string, params: Record<string, unknown>): string {
  if (!value || value.indexOf('{') < 0) return value;
  return value.replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (whole, key: string) => {
    if (!(key in params)) return whole;
    const v = params[key];
    return v === null || v === undefined ? '' : String(v);
  });
}

export function mgSpecOf(metadata: Record<string, unknown> | undefined): MgSpec | null {
  if (!metadata) return null;
  const raw = metadata.mg_def ?? metadata.mg_spec;
  if (!raw || typeof raw !== 'object') return null;
  const spec = raw as MgSpec;
  if (!Array.isArray(spec.elements) || spec.elements.length === 0) return null;
  return spec;
}

/** 图片源只允许同源相对路径 / blob / data（外链→拒绝并记 fidelity）。 */
function isAllowedImageSrc(src: string): boolean {
  const s = src.trim();
  if (!s) return false;
  if (/^blob:|^data:image\/(png|jpeg|webp|gif);base64,/i.test(s)) return true;
  return !/^[a-z][\w+.-]*:|^\/\/|[\\\x00-\x1f]/i.test(s);
}

/** 颜色插值：只处理 #rgb/#rrggbb 与 rgb()/rgba() 及常见命名色；其它按段首吸附。 */
function parseColor(value: string): [number, number, number, number] | null {
  const v = value.trim();
  const lower = v.toLowerCase();
  if (lower === 'transparent') return [0, 0, 0, 0];
  if (lower === 'white') return [255, 255, 255, 1];
  if (lower === 'black') return [0, 0, 0, 1];
  if (v.startsWith('#')) {
    const hex = v.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return [r, g, b, a];
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return [r, g, b, a];
    }
    return null;
  }
  const m = /^rgba?\(([^)]+)\)$/i.exec(v);
  if (m) {
    const parts = m[1].split(',').map((x) => parseFloat(x.trim()));
    if (parts.length >= 3) return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
  }
  return null;
}

function mixColor(a: string, b: string, t: number): string | null {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return null;
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * t);
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * t);
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * t);
  const al = ca[3] + (cb[3] - ca[3]) * t;
  return `rgba(${r}, ${g}, ${bl}, ${Number(al.toFixed(3))})`;
}

/** 取 keyframe 的动画属性（兼容 `properties` 与平铺两种写法）。 */
function propsOf(kf: MgKeyframe): Record<string, unknown> {
  if (kf.properties && typeof kf.properties === 'object') return kf.properties;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(kf)) {
    if (k === 'time' || k === 'properties' || k === 'easing' || k === 'bezier') continue;
    out[k] = v;
  }
  return out;
}

function staticElementProps(el: MgElement): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of ANIMATABLE_STATIC_KEYS) {
    if (el[k] !== undefined && el[k] !== null) out[k] = el[k];
  }
  return out;
}

function sortedKeyframes(el: MgElement): MgKeyframe[] {
  const kfs = Array.isArray(el.keyframes) ? el.keyframes : [];
  return [...kfs]
    .filter((k) => k && typeof k.time === 'number')
    .sort((a, b) => a.time - b.time);
}

/** 在 localSec 处解析元素属性（跨段继承 + 数字插值 + 颜色插值 + 其余吸附）。 */
export function resolveElementProps(
  el: MgElement,
  localSec: number,
  fidelity: MgFidelity,
): Record<string, unknown> {
  const kfs = sortedKeyframes(el);
  if (kfs.length === 0) {
    // 没有关键帧：用元素静态值（部分模板元素是完全静态的）
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(el)) {
      if (v !== undefined && v !== null) out[k] = v;
    }
    return out;
  }
  if (kfs.length === 1) {
    return { ...staticElementProps(el), ...propsOf(kfs[0]) };
  }
  const t = Math.max(kfs[0].time, Math.min(localSec, kfs[kfs.length - 1].time));
  let lo = 0;
  for (let i = 0; i < kfs.length - 1; i += 1) {
    if (kfs[i].time <= t && t <= kfs[i + 1].time) { lo = i; break; }
    if (t > kfs[i + 1].time) lo = i + 1;
  }
  const prev = kfs[lo];
  const next = kfs[Math.min(lo + 1, kfs.length - 1)];
  const span = next.time - prev.time;
  const raw = span > 0 ? (t - prev.time) / span : 0;
  // MotionSpec 契约：easing 属于起始帧→下一帧；旧 MG 兼容读取结束帧。
  const rawEasing = prev.easing ?? next.easing;
  let handles = normalizeBezier((prev as { bezier?: unknown }).bezier)
    ?? normalizeBezier((next as { bezier?: unknown }).bezier);
  if (
    !handles
    && Array.isArray(rawEasing)
    && rawEasing.length === 4
    && rawEasing.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    handles = normalizeBezier({ x1: rawEasing[0], y1: rawEasing[1], x2: rawEasing[2], y2: rawEasing[3] });
  }
  const easingName = Array.isArray(rawEasing) ? 'linear' : String(rawEasing || 'linear');
  const cubic = /^cubic-bezier\(([^)]+)\)$/.exec(easingName.trim());
  if (!handles && cubic) {
    const parts = cubic[1].split(',').map((v) => Number(v.trim()));
    if (parts.length === 4 && parts.every((v) => Number.isFinite(v))) {
      handles = { x1: parts[0], y1: parts[1], x2: parts[2], y2: parts[3] };
    }
  }
  let eased: number;
  const curve = CSS_CURVES[easingName];
  if (!handles && Array.isArray(curve) && (el.type === 'camera' || (V2_TYPES as readonly string[]).includes(el.type))) {
    handles = { x1: curve[0], y1: curve[1], x2: curve[2], y2: curve[3] };
  }
  if (handles) {
    eased = cubicBezierEase(raw, handles);
  } else {
    const mapped = EASING_MAP[easingName] ?? EASING_MAP[easingName.toLowerCase()];
    if (!mapped) {
      if (!fidelity.unknownEasings.includes(easingName)) fidelity.unknownEasings.push(easingName);
      eased = raw;
    } else {
      eased = (EasingFunctions[mapped] ?? EasingFunctions.linear)(raw);
    }
  }
  const accumulated: Record<string, unknown> = { ...staticElementProps(el) };
  for (let i = 0; i <= lo; i += 1) {
    Object.assign(accumulated, propsOf(kfs[i]));
  }
  const a = accumulated;
  const b = { ...accumulated, ...propsOf(next) };
  const out: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (key === 'easing' || key === 'filter' || key === 'transform_origin' || key === 'time' || key === 'bezier') continue;
    const av = a[key] ?? b[key];
    const bv = b[key] ?? a[key];
    if (av === bv && av !== undefined) {
      out[key] = av;
      continue;
    }
    if (typeof av === 'number' && typeof bv === 'number') {
      out[key] = av + (bv - av) * eased;
    } else if (key === 'clip_inset' && Array.isArray(av) && Array.isArray(bv)
      && av.length === 4 && bv.length === 4) {
      out[key] = av.map((v, i) => {
        const value = num(v, 0) + (num(bv[i], 0) - num(v, 0)) * eased;
        return str(v).endsWith('%') || str(bv[i]).endsWith('%') ? value + '%' : value;
      });
    } else if (NUMBER_PROPS.has(key)) {
      if (key === 'font_weight' && (typeof av === 'string' && !Number.isFinite(Number(av)))) {
        out[key] = av;
        continue;
      }
      const an = typeof av === 'number' ? av : parseFloat(String(av));
      const bn = typeof bv === 'number' ? bv : parseFloat(String(bv));
      out[key] = Number.isFinite(an) && Number.isFinite(bn)
        ? an + (bn - an) * eased
        : av;
    } else if (typeof av === 'string' && typeof bv === 'string') {
      const mixed = mixColor(av, bv, eased);
      out[key] = mixed ?? av;   // 颜色能插值就插，其它（如 font_family）吸附段首
    } else if (av !== undefined) {
      out[key] = av;
    }
  }
  return out;
}

function recordElementFidelity(
  el: MgElement,
  p: Record<string, unknown>,
  fidelity: MgFidelity,
): void {
  for (const key of UNSUPPORTED_PROPS) {
    if (key in p || key in el) {
      if (!fidelity.unsupportedProps.includes(key)) fidelity.unsupportedProps.push(key);
    }
  }
  for (const key of ['font_stretch', 'background_size', 'background_position'] as const) {
    if (key in el && !fidelity.approxProps.includes(key)) fidelity.approxProps.push(key);
  }
  if (el.type === 'backdrop_card' && num(el.backdrop_blur, 12) > 0
    && !fidelity.approxProps.includes('backdrop_blur')) {
    fidelity.approxProps.push('backdrop_blur');
  }
  for (const key of ['blur', 'clip_inset', 'mask'] as const) {
    if (key === 'clip_inset' && (el.type === 'clip_wipe' || el.type === 'group') && Array.isArray(p.clip_inset)
      && p.clip_inset.length === 4) continue;
    if (key in p || key in el) {
      if (!fidelity.approxProps.includes(key)) fidelity.approxProps.push(key);
    }
  }
}

// Measure only numeric SVG geometry, never attach a node or parse markup.
const pathLengths = new WeakMap<MgElement, { d: string; length: number }>();
function pathLength(el: MgElement, d: string): number {
  const known = pathLengths.get(el);
  if (known?.d === d) return known.length;
  if (typeof document === 'undefined') return 0;
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  if (!path.getTotalLength) return 0;
  path.setAttribute('d', d);
  try {
    const length = path.getTotalLength();
    pathLengths.set(el, { d, length });
    return length;
  } catch {
    return 0;
  }
}

const MAX_GROUP_DEPTH = 32;

function childrenOf(el: MgElement, depth: number, fidelity: MgFidelity): MgElement[] {
  if (!Array.isArray(el.children)) return [];
  if (depth < MAX_GROUP_DEPTH) return el.children;
  if (!fidelity.unsupportedProps.includes('group.depth')) fidelity.unsupportedProps.push('group.depth');
  return [];
}

// CSS timing curves used by the backend WAAPI renderer.
const CSS_CURVES: Record<string, number[]> = {
  ease: [.25, .1, .25, 1], 'ease-in': [.42, 0, 1, 1], 'ease-out': [0, 0, .58, 1],
  'ease-in-out': [.42, 0, .58, 1], 'back-out': [.175, .885, .32, 1.275],
  'elastic-out': [.68, -.55, .265, 1.55], bounce: [.25, .46, .45, .94],
};

function cameraAt(spec: MgSpec, local: number, fidelity: MgFidelity) {
  if (!spec.camera || typeof spec.camera !== 'object') return null;
  const camera = spec.camera as Record<string, unknown>;
  const duration = num(spec.duration_sec, 0);
  const easing = str(camera.easing, 'linear');
  const keyframes: MgKeyframe[] = Array.isArray(camera.keyframes) && camera.keyframes.length
    ? camera.keyframes.map(k => ({ easing: 'linear', ...k }))
    : [
      { time: 0, zoom: num(camera.zoom_from, 1), pan_x: 0, pan_y: 0, easing },
      { time: duration, zoom: num(camera.zoom_to, 1), pan_x: num(camera.pan_x, 0), pan_y: num(camera.pan_y, 0) },
    ];
  return resolveElementProps({ type: 'camera', zoom: 1, pan_x: 0, pan_y: 0, keyframes }, local, fidelity);
}

function progressAt(p: Record<string, unknown>, local: number, duration: number): number {
  return Math.max(0, Math.min(1, num(p.progress, duration > 0 ? local / duration : 1)));
}

function counterText(el: MgElement, progress: number): string {
  const from = num(el.from_val, 0);
  const value = (1 - progress) * from + num(el.to_val, 0) * progress;
  const decimals = Math.max(0, Math.min(10, Math.trunc(num(el.decimals, 0))));
  return str(el.prefix) + value.toFixed(decimals) + str(el.suffix);
}

export function analyzeMgFidelity(
  spec: MgSpec | null | undefined,
  localSec = 0,
  params: Record<string, unknown> = {},
): MgFidelity {
  const fidelity = emptyFidelity();
  const elements = Array.isArray(spec?.elements) ? spec.elements : [];
  if (!spec || elements.length === 0) {
    fidelity.missingSpec = true;
    return fidelity;
  }
  const duration = num(spec.duration_sec, 0);
  const effParams = effectiveMgParams(spec, params);
  cameraAt(spec, localSec, fidelity);
  function visit(elements: MgElement[], depth: number) {
    for (const el of elements) {
      if (!el) continue;
      if (el.type === 'group' || el.type === 'clip_wipe') visit(childrenOf(el, depth, fidelity), depth + 1);
      const type = str(el.type) as MgElementType;
      if (!MG_ELEMENT_TYPES.includes(type)) {
        if (!fidelity.unsupportedTypes.includes(type)) fidelity.unsupportedTypes.push(type);
        continue;
      }
      const local = duration > 0 ? Math.max(0, Math.min(localSec, duration)) : Math.max(0, localSec);
      const p = resolveElementProps(el, local, fidelity);
      recordElementFidelity(el, p, fidelity);
      if (type === 'image') {
        const src = withParams(str(el.src, ''), effParams);
        if (src && !isAllowedImageSrc(src) && !fidelity.blockedResources.includes(src)) {
          fidelity.blockedResources.push(src);
        }
      }
    }
  }
  visit(elements, 0);
  return fidelity;
}

function num(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : fallback;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(input.slice(start).trim());
  return parts.filter(Boolean);
}

function parseDirectionAngle(token: string): number | null {
  const t = token.trim().toLowerCase();
  const degM = /^(-?\d+(?:\.\d+)?)deg$/.exec(t);
  if (degM) return Number(degM[1]);
  const toM = /^to\s+(.+)$/.exec(t);
  if (!toM) return null;
  const dirs = new Set(toM[1].trim().split(/\s+/));
  const hasTop = dirs.has('top');
  const hasBottom = dirs.has('bottom');
  const hasLeft = dirs.has('left');
  const hasRight = dirs.has('right');
  if (hasTop && hasRight) return 45;
  if (hasBottom && hasRight) return 135;
  if (hasBottom && hasLeft) return 225;
  if (hasTop && hasLeft) return 315;
  if (hasTop) return 0;
  if (hasRight) return 90;
  if (hasBottom) return 180;
  if (hasLeft) return 270;
  return null;
}

function resolveFillStyle(
  ctx: CanvasRenderingContext2D,
  raw: string,
  x: number,
  y: number,
  w: number,
  h: number,
): string | CanvasGradient {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'transparent' || trimmed === 'none') return '';
  if (!/^linear-gradient\s*\(/i.test(trimmed)) return trimmed;
  const openIdx = trimmed.indexOf('(');
  const closeIdx = trimmed.lastIndexOf(')');
  if (openIdx < 0 || closeIdx <= openIdx) return trimmed;
  const inner = trimmed.slice(openIdx + 1, closeIdx);
  const parts = splitTopLevelCommas(inner);
  if (parts.length < 2) return trimmed;

  let deg = 180;
  let stopStartIdx = 0;
  const dirAngle = parseDirectionAngle(parts[0]);
  if (dirAngle !== null) {
    deg = dirAngle;
    stopStartIdx = 1;
  }
  const stopTokens = parts.slice(stopStartIdx);
  if (stopTokens.length === 0) return trimmed;

  const stops: Array<{ color: string; pos: number | null }> = [];
  for (const tok of stopTokens) {
    const pctM = /^(.*?)\s+(-?\d+(?:\.\d+)?)%\s*$/.exec(tok);
    if (pctM) {
      stops.push({ color: pctM[1].trim(), pos: Number(pctM[2]) / 100 });
    } else {
      stops.push({ color: tok.trim(), pos: null });
    }
  }
  if (stops.length === 1) return stops[0].color || trimmed;
  if (stops[0].pos === null) stops[0].pos = 0;
  if (stops[stops.length - 1].pos === null) stops[stops.length - 1].pos = 1;

  // Fill intermediate omitted stop positions evenly
  let prevDefined = 0;
  for (let i = 1; i < stops.length; i += 1) {
    if (stops[i].pos !== null) {
      const span = i - prevDefined;
      if (span > 1) {
        const p0 = stops[prevDefined].pos as number;
        const p1 = stops[i].pos as number;
        for (let j = 1; j < span; j += 1) {
          stops[prevDefined + j].pos = p0 + ((p1 - p0) * j) / span;
        }
      }
      prevDefined = i;
    }
  }

  if (typeof ctx.createLinearGradient !== 'function') {
    return stops[0].color || trimmed;
  }
  const safeW = Math.max(1, Math.abs(w));
  const safeH = Math.max(1, Math.abs(h));
  const rad = (deg * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const half = (Math.abs(safeW * dx) + Math.abs(safeH * dy)) / 2;
  const cx = x + safeW / 2;
  const cy = y + safeH / 2;
  const grad = ctx.createLinearGradient(
    cx - dx * half,
    cy - dy * half,
    cx + dx * half,
    cy + dy * half,
  );
  let lastPos = 0;
  for (const s of stops) {
    const pos = Math.max(lastPos, Math.min(1, s.pos ?? 0));
    lastPos = pos;
    try {
      grad.addColorStop(pos, s.color);
    } catch {
      return stops[0].color || trimmed;
    }
  }
  return grad;
}

function parseRadius(raw: unknown, w: number, h: number): number {
  if (typeof raw === 'string' && raw.trim().endsWith('%')) {
    const pct = parseFloat(raw);
    if (Number.isFinite(pct)) {
      return Math.max(0, (pct / 100) * Math.min(Math.abs(w), Math.abs(h)));
    }
    return 0;
  }
  return Math.max(0, num(raw, 0));
}

function traceShapePath(
  ctx: CanvasRenderingContext2D,
  shape: string,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  ctx.beginPath();
  if (shape === 'ellipse') {
    if (typeof ctx.ellipse === 'function') {
      ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
    } else {
      ctx.arc(x + w / 2, y + h / 2, Math.min(Math.abs(w), Math.abs(h)) / 2, 0, Math.PI * 2);
    }
    return;
  }
  if (radius > 0) {
    const r = Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2);
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    if (typeof ctx.arcTo === 'function') {
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
      return;
    }
  }
  ctx.rect(x, y, w, h);
}

interface ParsedShadow {
  offsetX: number;
  offsetY: number;
  blur: number;
  color: string;
}

function parseCssShadow(raw: string): ParsedShadow | null {
  if (!raw || !raw.trim() || raw.trim() === 'none') return null;
  const layers = splitTopLevelCommas(raw);
  for (const layer of layers) {
    if (/\binset\b/i.test(layer)) continue;
    let rest = layer.trim();
    let color = '';
    const colorMatch = /(rgba?\([^)]+\)|#[0-9a-fA-F]{3,8})/.exec(rest);
    if (colorMatch) {
      color = colorMatch[1];
      rest = `${rest.slice(0, colorMatch.index)} ${rest.slice(colorMatch.index + colorMatch[0].length)}`.trim();
    } else {
      const tokens = rest.split(/\s+/);
      const last = tokens[tokens.length - 1] ?? '';
      if (/^[a-zA-Z]+$/.test(last) && !/px$/i.test(last)) {
        color = last;
        tokens.pop();
        rest = tokens.join(' ');
      }
    }
    if (!color) continue;
    const lengths = [...rest.matchAll(/(-?\d+(?:\.\d+)?)(?:px)?/gi)].map((m) => Number(m[1]));
    if (lengths.length < 2) continue;
    return {
      offsetX: lengths[0],
      offsetY: lengths[1],
      blur: Math.max(0, lengths[2] ?? 0),
      color,
    };
  }
  return null;
}

function applyShadow(ctx: CanvasRenderingContext2D, shadow: ParsedShadow | null): void {
  if (!shadow) return;
  ctx.shadowColor = shadow.color;
  ctx.shadowOffsetX = shadow.offsetX;
  ctx.shadowOffsetY = shadow.offsetY;
  ctx.shadowBlur = shadow.blur;
}

function clearShadow(ctx: CanvasRenderingContext2D): void {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function parseFontWeight(raw: unknown, fallback = 600): string | number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(100, Math.min(900, Math.round(raw)));
  }
  if (typeof raw === 'string') {
    const t = raw.trim().toLowerCase();
    if (t === 'bold' || t === 'normal' || t === 'lighter' || t === 'bolder') return t;
    const n = Number(t);
    if (Number.isFinite(n) && n > 0) return Math.max(100, Math.min(900, Math.round(n)));
  }
  return fallback;
}

function measureTextWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  letterSpacing: number,
): number {
  if (!text) return 0;
  if (letterSpacing === 0) return ctx.measureText(text).width;
  if ('letterSpacing' in (ctx as object)) {
    const lsCtx = ctx as CanvasRenderingContext2D & { letterSpacing: string };
    const prev = lsCtx.letterSpacing;
    lsCtx.letterSpacing = `${letterSpacing}px`;
    const w = ctx.measureText(text).width;
    lsCtx.letterSpacing = prev || '0px';
    return w;
  }
  const chars = Array.from(text);
  let sum = 0;
  for (const ch of chars) sum += ctx.measureText(ch).width;
  return sum + letterSpacing * Math.max(0, chars.length - 1);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  content: string,
  maxWidth: number,
  letterSpacing: number,
): string[] {
  const paragraphs = content.split('\n');
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) return paragraphs;
  const out: string[] = [];
  for (const para of paragraphs) {
    if (!para) {
      out.push('');
      continue;
    }
    if (measureTextWidth(ctx, para, letterSpacing) <= maxWidth) {
      out.push(para);
      continue;
    }
    const tokens = para.match(/\s+|[A-Za-z0-9_.,!?;:'"-]+|./gu) ?? [para];
    let cur = '';
    for (const tok of tokens) {
      const candidate = cur + tok;
      if (cur === '' || measureTextWidth(ctx, candidate, letterSpacing) <= maxWidth) {
        cur = candidate;
      } else {
        out.push(cur.trimEnd());
        const next = tok.trimStart();
        if (next && measureTextWidth(ctx, next, letterSpacing) > maxWidth) {
          let chunk = '';
          for (const ch of Array.from(next)) {
            if (chunk && measureTextWidth(ctx, chunk + ch, letterSpacing) > maxWidth) {
              out.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          cur = chunk;
        } else {
          cur = next;
        }
      }
    }
    if (cur) out.push(cur.trimEnd());
  }
  return out.length > 0 ? out : [''];
}

export interface MgDrawBox {
  x: number; y: number; w: number; h: number;
}

/**
 * 把 MG spec 在 `localSec` 时刻画进 `ctx` 的 box。
 *
 * 坐标系：spec 的 width/height 是设计分辨率，这里按 box 等比缩放——
 * 与后端渲染的 `width/height` 语义一致，避免"预览里偏左上角"这种错位。
 */
// Reuse backing stores by target and nesting level, with a per-target memory bound.
const groupOpacityLayers = new WeakMap<HTMLCanvasElement, HTMLCanvasElement[]>();

function groupOpacityLayer(target: HTMLCanvasElement | undefined, level: number) {
  if (!target?.width || !target.height || typeof document === 'undefined'
    || (level + 1) * target.width * target.height > 16_777_216) return null;
  let layers = groupOpacityLayers.get(target);
  if (!layers) {
    layers = [];
    groupOpacityLayers.set(target, layers);
  }
  const canvas = layers[level] ??= document.createElement('canvas');
  if (canvas.width !== target.width) canvas.width = target.width;
  if (canvas.height !== target.height) canvas.height = target.height;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

/** 复刻后端 mg_renderer 的锚点语义：center/left/right/top/bottom + offset。 */
function resolveAnchor(
  x: unknown, y: unknown, xOff: number, yOff: number,
  ew: number, eh: number, designW: number, designH: number,
): { x: number; y: number } {
  let px: number;
  if (x === 'center') px = designW / 2 + xOff - ew / 2;
  else if (x === 'left') px = 20 + xOff;
  else if (x === 'right') px = designW - 20 - xOff - ew;
  else px = num(x, 0);
  let py: number;
  if (y === 'center') py = designH / 2 + yOff - eh / 2;
  else if (y === 'top') py = 20 + yOff;
  else if (y === 'bottom') py = designH - 60 - yOff - eh;
  else py = num(y, 0);
  return { x: px, y: py };
}

export function drawMgFrame(
  ctx: CanvasRenderingContext2D,
  spec: MgSpec,
  localSec: number,
  box: MgDrawBox,
  fidelity: MgFidelity = emptyFidelity(),
  params: Record<string, unknown> = {},
  onAssetLoad?: () => void,
): void {
  const elements = Array.isArray(spec.elements) ? spec.elements : [];
  if (elements.length === 0) {
    fidelity.missingSpec = true;
    return;
  }
  const designW = num(spec.width, 1920) || 1920;
  const designH = num(spec.height, 1080) || 1080;
  const sx = box.w / designW;
  const sy = box.h / designH;
  const effParams = effectiveMgParams(spec, params);
  const specBg = withParams(str(spec.style?.background, ''), effParams);
  const fontFamily = str(spec.style?.font_family, 'sans-serif');
  const duration = num(spec.duration_sec, 0);

  ctx.save();
  // 只在 box 内绘制：MG 元素可能按设计稿坐标画到边界外
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.translate(box.x, box.y);
  ctx.scale(sx, sy);

  if (specBg && specBg !== 'transparent' && specBg !== 'none') {
    ctx.fillStyle = resolveFillStyle(ctx, specBg, 0, 0, designW, designH);
    ctx.fillRect(0, 0, designW, designH);
  }

  const camera = cameraAt(spec, localSec, fidelity);
  if (camera) {
    const zoom = num(camera.zoom, 1);
    ctx.translate(designW / 2 + num(camera.pan_x, 0), designH / 2 + num(camera.pan_y, 0));
    ctx.scale(zoom, zoom);
    ctx.translate(-designW / 2, -designH / 2);
  }

  // Groups share the scene clock, camera and viewport. Only the anchor space changes.
  const targetCanvas = ctx.canvas;
  function drawElements(ctx: CanvasRenderingContext2D, elements: MgElement[], designW: number,
    designH: number, depth: number, isolationLevel: number) {
    for (const el of elements) {
      if (!el) continue;
      const type = str(el.type) as MgElementType;
      if (!MG_ELEMENT_TYPES.includes(type)) {
        if (!fidelity.unsupportedTypes.includes(type)) fidelity.unsupportedTypes.push(type);
        continue;
      }
      const local = duration > 0 ? Math.max(0, Math.min(localSec, duration)) : Math.max(0, localSec);
      const p = resolveElementProps(el, local, fidelity);
      recordElementFidelity(el, p, fidelity);

      const opacity = Math.max(0, Math.min(1, num(p.opacity, num(el.opacity, 1))));
      if (opacity <= 0.001) continue;

      const baseScale = num(p.scale, num(el.scale, 1));
      const sxEl = baseScale * num(p.scale_x, num(el.scale_x, 1));
      const syEl = baseScale * num(p.scale_y, num(el.scale_y, 1));
      if (Math.abs(sxEl) < 1e-4 || Math.abs(syEl) < 1e-4) continue;
      const rot = num(p.rotate, num(el.rotate, num(p.rotate_z, num(el.rotate_z, 0))));
      const tx = num(p.translate_x, 0);
      const ty = num(p.translate_y, 0);

      const hasWidth = p.width != null || el.width != null;
      const hasHeight = p.height != null || el.height != null;
      let w: number;
      let h: number;
      if (type === 'line') {
        w = num(p.width, num(el.width, 100));
        h = num(p.height, num(el.height, num(p.border_width, num(el.border_width, 4))));
      } else if (type === 'bg') {
        w = num(p.width, num(el.width, designW));
        h = num(p.height, num(el.height, designH));
      } else if (type === 'text' || type === 'counter') {
        w = num(p.width, num(el.width, designW));
        h = num(p.height, num(el.height, designH));
      } else {
        w = num(p.width, num(el.width, 100));
        h = num(p.height, num(el.height, 100));
      }

      // 统一先算 text 测量框与锚点，确保 clip_inset / mask / transform / text_gradient 全用真实 (ex, ey, elemW, elemH)
      let textContent = '';
      let textFontSize = 48;
      let textFontStr = '';
      let textLetterSpacing = 0;
      let textLines: string[] = [];
      let textLineHeight = 60;
      let elemW = w;
      let elemH = h;
      if (type === 'text' || type === 'counter') {
        const content = type === 'counter' ? counterText(el, progressAt(p, local, duration)) : str(el.content);
        textContent = withParams(content, effParams);
        if (!textContent) continue;
        textFontSize = num(p.font_size, num(el.font_size, hasHeight ? Math.max(24, h * 0.5) : 48));
        const weight = parseFontWeight(p.font_weight ?? el.font_weight, type === 'counter' ? 400 : 600);
        const elFontFamily = str(el.font_family, fontFamily);
        const italic = Boolean(el.font_italic);
        textFontStr = `${italic ? 'italic ' : ''}${weight} ${Math.round(textFontSize)}px ${elFontFamily}`;
        ctx.font = textFontStr;
        textLetterSpacing = num(p.letter_spacing, num(el.letter_spacing, 0));
        textLines = type === 'counter' ? textContent.split('\n')
          : wrapTextLines(ctx, textContent, hasWidth && w > 0 ? w : Infinity, textLetterSpacing);
        textLineHeight = num(p.line_height, num(el.line_height, type === 'counter' ? 1.3 : 1.25)) * textFontSize;
        const measured = Math.max(...textLines.map((ln) => measureTextWidth(ctx, ln, textLetterSpacing)), 1);
        elemW = hasWidth ? Math.max(w, measured) : measured;
        elemH = hasHeight ? Math.max(h, textLineHeight * textLines.length) : textLineHeight * textLines.length;
      }

      const anchorPos = type === 'bg' && el.x == null && el.y == null
        ? { x: 0, y: 0 }
        : resolveAnchor(el.x, el.y, num(el.x_offset, 0), num(el.y_offset, 0), elemW, elemH, designW, designH);
      const ex = anchorPos.x + tx;
      const ey = anchorPos.y + ty;

      ctx.save();
      ctx.globalAlpha *= opacity;
      const _blend = str(el.mix_blend_mode, '');
      if (_blend) {
        const m: Record<string, GlobalCompositeOperation> = {
          multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten',
          'color-dodge': 'color-dodge', 'color-burn': 'color-burn', 'hard-light': 'hard-light',
          'soft-light': 'soft-light', difference: 'difference', exclusion: 'exclusion',
          hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity',
        };
        if (m[_blend]) ctx.globalCompositeOperation = m[_blend];
      }
      // 近似原语：blur 用 Canvas filter；clip/mask 用矩形裁剪；3D 已记 unsupported。
      if (typeof p.blur === 'number' || typeof el.blur === 'number') {
        const _designBlur = num(p.blur, num(el.blur, 0));
        const _scale = sx;
        const _dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
        const _cal = canvasBlurRadius(_designBlur, _scale, _dpr >= 2 ? 2 : 1);
        ctx.filter = `blur(${_cal ?? _designBlur}px)`;
      }
      if (sxEl !== 1 || syEl !== 1 || rot !== 0) {
        const cx = ex + elemW / 2;
        const cy = ey + elemH / 2;
        ctx.translate(cx, cy);
        if (sxEl !== 1 || syEl !== 1) ctx.scale(sxEl, syEl);
        if (rot !== 0) ctx.rotate((rot * Math.PI) / 180);
        ctx.translate(-cx, -cy);
      }
      let _clip = p.clip_inset ?? el.clip_inset;
      if (type === 'clip_wipe') {
        // v2 insets are percentages. Legacy MotionSpec always uses design pixels.
        if (!Array.isArray(_clip)) {
          const hidden = 100 * (1 - progressAt(p, local, duration));
          switch (el.direction) {
            case 'right_to_left': _clip = [0, 0, 0, hidden]; break;
            case 'top_to_bottom': _clip = [0, 0, hidden, 0]; break;
            case 'bottom_to_top': _clip = [hidden, 0, 0, 0]; break;
            default: _clip = [0, hidden, 0, 0];
          }
        }
      }
      if (Array.isArray(_clip) && _clip.length === 4) {
        const [ct, cr, cb, cl] = _clip.map((v, i) =>
          type === 'clip_wipe' || str(v).endsWith('%')
            ? num(v, 0) * (i % 2 ? elemW : elemH) / 100 : num(v, 0));
        ctx.beginPath();
        ctx.rect(ex + cl, ey + ct, Math.max(0, elemW - cl - cr), Math.max(0, elemH - ct - cb));
        ctx.clip();
      }
      const _maskRaw = p.mask ?? el.mask;
      if (_maskRaw && typeof _maskRaw === 'object') {
        const _mask = _maskRaw as Record<string, unknown>;
        const mx = num(_mask.x, 0); const my = num(_mask.y, 0);
        const mw = num(_mask.w, 1); const mh = num(_mask.h, 1);
        ctx.beginPath();
        ctx.rect(ex + mx * elemW, ey + my * elemH, mw * elemW, mh * elemH);
        ctx.clip();
      }

      // 颜色/背景/描边中的 {accent} 等占位符也要从 mg_params 替换；否则
      // parseColor('{accent}') 返回 null，线条/描边直接画不出来。
      const color = withParams(str(p.color, str(el.color, str(el.font_color, '#FFFFFF'))), effParams);
      const background = withParams(str(p.background, str(el.background, '')), effParams);
      const card = type === 'backdrop_card';
      const radius = parseRadius(p.border_radius ?? el.border_radius ?? (card ? 16 : 0), elemW, elemH);
      const boxShadow = parseCssShadow(withParams(str(p.box_shadow, str(el.box_shadow, card ? '0px 6px 18px rgba(0,0,0,0.22)' : '')), effParams));

      switch (type) {
        case 'group': {
          const children = childrenOf(el, depth, fidelity);
          const paintGroup = (surface: CanvasRenderingContext2D, level: number) => {
            if (background && background !== 'transparent' && background !== 'none') {
              surface.fillStyle = resolveFillStyle(surface, background, ex, ey, elemW, elemH);
              traceShapePath(surface, 'rect', ex, ey, elemW, elemH, radius);
              surface.fill();
            }
            surface.translate(ex, ey);
            drawElements(surface, children, elemW, elemH, depth + 1, level);
          };
          // CSS applies group opacity once after children have been composited together.
          // Keep the current transform on the isolated surface and the current clip on its destination.
          const layer = opacity < 1 && typeof ctx.getTransform === 'function'
            ? groupOpacityLayer(targetCanvas, isolationLevel) : null;
          if (layer) {
            layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
            layer.ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
            layer.ctx.save();
            try {
              layer.ctx.setTransform(ctx.getTransform());
              paintGroup(layer.ctx, isolationLevel + 1);
            } finally {
              layer.ctx.restore();
            }
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(layer.canvas, 0, 0);
          } else {
            if (opacity < 1 && !fidelity.approxProps.includes('group.opacity')) {
              fidelity.approxProps.push('group.opacity');
            }
            paintGroup(ctx, isolationLevel);
          }
          break;
        }
        case 'svg_path': {
          const d = str(el.d).trim();
          if (d.length > 65536 || !/^[Mm][MmZzLlHhVvCcSsQqTtAaEe0-9.,+\s-]+$/.test(d) || typeof Path2D === 'undefined') {
            if (!fidelity.unsupportedProps.includes('d')) fidelity.unsupportedProps.push('d');
            break;
          }
          ctx.translate(ex, ey);
          ctx.strokeStyle = withParams(str(p.stroke_color, str(el.stroke_color, color)), effParams);
          ctx.lineWidth = num(p.stroke_width, num(el.stroke_width, 2));
          const path = new Path2D(d);
          const fill = withParams(str(el.fill_color), effParams);
          if (fill && fill !== 'none') {
            ctx.fillStyle = fill;
            ctx.fill(path);
          }
          const peak = sortedKeyframes(el).reduce((max, k) =>
            Math.max(max, Math.abs(num(propsOf(k).stroke_dashoffset, 0))), Math.abs(num(el.stroke_dashoffset, 0)));
          // SVG pathLength normalizes authored dash units. Canvas uses geometric lengths.
          const units = num(el.stroke_dasharray, 0) || peak || 1;
          const length = pathLength(el, d) || units;
          const offset = p.progress != null || p.stroke_dashoffset == null
            ? 1 - progressAt(p, local, duration) : num(p.stroke_dashoffset, 0) / units;
          ctx.lineCap = 'round';
          ctx.setLineDash([length, length]);
          ctx.lineDashOffset = length * offset;
          ctx.stroke(path);
          break;
        }
        case 'counter':
        case 'text': {
          ctx.font = textFontStr;
          const align = str(el.text_align, str(el.align, 'left'));
          // 渐变文字（后端 MGRenderer 用 background-clip:text 输出）
          const gradientBg = withParams(str(p.background, str(el.background, '')), effParams);
          if (Boolean(el.text_gradient) && gradientBg.trim().toLowerCase().startsWith('linear-gradient')) {
            ctx.fillStyle = resolveFillStyle(ctx, gradientBg, ex, ey, elemW, elemH) || color;
          } else {
            ctx.fillStyle = color;
          }
          // 投影/霓虹/glitch：后端把多层 text-shadow 存在 text_shadow；canvas 只取第一层做主投影。
          const shadowRaw = withParams(str(p.text_shadow, str(el.text_shadow, '')), effParams);
          const textShadow = parseCssShadow(shadowRaw);
          applyShadow(ctx, textShadow);
          ctx.textBaseline = 'top';
          const strokeRaw = withParams(str(el.text_stroke, ''), effParams);
          const strokeMatch = strokeRaw.match(/(\d+(?:\.\d+)?)(?:px)?\s+(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|[a-zA-Z]+)/);
          const hasNativeLS = 'letterSpacing' in (ctx as object);
          const lsCtx = ctx as CanvasRenderingContext2D & { letterSpacing: string };
          const prevLS = hasNativeLS ? lsCtx.letterSpacing : '';
          if (hasNativeLS && textLetterSpacing !== 0) {
            lsCtx.letterSpacing = `${textLetterSpacing}px`;
          }
          textLines.forEach((line, i) => {
            let textX = ex;
            if (align === 'center') textX = ex + elemW / 2;
            else if (align === 'right') textX = ex + elemW;
            const lineY = ey + i * textLineHeight;
            if (textLetterSpacing !== 0 && !hasNativeLS) {
              const lw = measureTextWidth(ctx, line, textLetterSpacing);
              let charX = align === 'center' ? textX - lw / 2 : align === 'right' ? textX - lw : textX;
              ctx.textAlign = 'left';
              for (const ch of Array.from(line)) {
                if (strokeMatch) {
                  ctx.lineWidth = Number(strokeMatch[1]) * 2;
                  ctx.strokeStyle = strokeMatch[2];
                  ctx.lineJoin = 'round';
                  ctx.strokeText(ch, charX, lineY);
                }
                ctx.fillText(ch, charX, lineY);
                charX += ctx.measureText(ch).width + textLetterSpacing;
              }
            } else {
              ctx.textAlign = align === 'center' ? 'center' : (align === 'right' ? 'right' : 'left');
              if (strokeMatch) {
                ctx.lineWidth = Number(strokeMatch[1]) * 2;
                ctx.strokeStyle = strokeMatch[2];
                ctx.lineJoin = 'round';
                ctx.strokeText(line, textX, lineY);
              }
              ctx.fillText(line, textX, lineY);
            }
          });
          if (hasNativeLS && textLetterSpacing !== 0) {
            lsCtx.letterSpacing = prevLS || '0px';
          }
          if (textShadow) clearShadow(ctx);
          break;
        }
        case 'backdrop_card':
        case 'clip_wipe':
        case 'shape': {
          const shape = str(el.shape, 'rect');
          const propsObj = (el.props && typeof el.props === 'object' && !Array.isArray(el.props))
            ? (el.props as Record<string, unknown>)
            : {};
          const hasExplicitColor = p.color != null || el.color != null || propsObj.color != null;
          const explicitColor = withParams(str(p.color, str(el.color, str(propsObj.color, ''))), effParams);
          const bw = num(p.border_width, num(el.border_width, num(el.stroke_width, 0)));
          const container = type === 'clip_wipe' && Array.isArray(el.children);
          const fallback = card ? 'rgba(15,23,42,0.72)' : (bw > 0 || container ? '' : color);
          const fillRaw = background || (hasExplicitColor ? explicitColor : fallback);
          if (fillRaw && fillRaw !== 'transparent' && fillRaw !== 'none') {
            applyShadow(ctx, boxShadow);
            ctx.fillStyle = resolveFillStyle(ctx, fillRaw, ex, ey, elemW, elemH);
            if (shape !== 'ellipse' && radius <= 0) {
              ctx.fillRect(ex, ey, elemW, elemH);
            } else {
              traceShapePath(ctx, shape, ex, ey, elemW, elemH, radius);
              ctx.fill();
            }
            clearShadow(ctx);
          }
          if (bw > 0) {
            if (!fillRaw || fillRaw === 'transparent' || fillRaw === 'none') {
              applyShadow(ctx, boxShadow);
            }
            ctx.strokeStyle = withParams(str(p.border_color, str(el.border_color, str(el.stroke_color, color))), effParams);
            ctx.lineWidth = bw;
            if (shape !== 'ellipse' && radius <= 0) {
              ctx.strokeRect(ex, ey, elemW, elemH);
            } else {
              traceShapePath(ctx, shape, ex, ey, elemW, elemH, radius);
              ctx.stroke();
            }
            clearShadow(ctx);
          }
          if (container) {
            ctx.translate(ex, ey);
            drawElements(ctx, childrenOf(el, depth, fidelity), elemW, elemH, depth + 1, isolationLevel);
          }
          break;
        }
        case 'line': {
          const hasEndpoints = typeof el.x1 === 'number' && typeof el.y1 === 'number'
            && typeof el.x2 === 'number' && typeof el.y2 === 'number';
          if (hasEndpoints) {
            applyShadow(ctx, boxShadow);
            ctx.strokeStyle = color;
            ctx.lineWidth = Math.max(1, num(p.border_width, num(el.border_width, 4)));
            ctx.beginPath();
            ctx.moveTo(el.x1 as number, el.y1 as number);
            ctx.lineTo(el.x2 as number, el.y2 as number);
            ctx.stroke();
            clearShadow(ctx);
          } else {
            const lineFill = background || color;
            if (lineFill && lineFill !== 'transparent' && lineFill !== 'none') {
              applyShadow(ctx, boxShadow);
              ctx.fillStyle = resolveFillStyle(ctx, lineFill, ex, ey, elemW, elemH);
              if (radius > 0) {
                traceShapePath(ctx, 'rect', ex, ey, elemW, elemH, radius);
                ctx.fill();
              } else {
                ctx.fillRect(ex, ey, elemW, elemH);
              }
              clearShadow(ctx);
            }
            const lineBw = num(p.border_width, num(el.border_width, 0));
            const lineBc = withParams(str(p.border_color, str(el.border_color, '')), effParams);
            if (lineBw > 0 && lineBc) {
              ctx.strokeStyle = lineBc;
              ctx.lineWidth = lineBw;
              traceShapePath(ctx, 'rect', ex, ey, elemW, elemH, radius);
              ctx.stroke();
            }
          }
          break;
        }
        case 'circle':
        case 'ring': {
          const cx = ex + elemW / 2;
          const cy = ey + elemH / 2;
          applyShadow(ctx, boxShadow);
          ctx.beginPath();
          ctx.arc(cx, cy, Math.min(Math.abs(elemW), Math.abs(elemH)) / 2, 0, Math.PI * 2);
          if (type === 'ring') {
            ctx.strokeStyle = withParams(
              str(p.stroke_color, str(el.stroke_color, str(p.border_color, str(el.border_color, color)))),
              effParams,
            );
            ctx.lineWidth = Math.max(1, num(p.border_width, num(el.border_width, num(el.stroke_width, 8))));
            ctx.stroke();
          } else {
            const circleFill = background || color;
            if (circleFill && circleFill !== 'transparent' && circleFill !== 'none') {
              ctx.fillStyle = resolveFillStyle(ctx, circleFill, ex, ey, elemW, elemH);
              ctx.fill();
            }
            const circleBw = num(p.border_width, num(el.border_width, num(el.stroke_width, 0)));
            const circleBc = withParams(str(p.border_color, str(el.border_color, str(el.stroke_color, ''))), effParams);
            if (circleBw > 0 && circleBc) {
              ctx.strokeStyle = circleBc;
              ctx.lineWidth = circleBw;
              ctx.stroke();
            }
          }
          clearShadow(ctx);
          break;
        }
        case 'arc': {
          const cx = ex + elemW / 2;
          const cy = ey + elemH / 2;
          const start = (num(el.start_deg, -90) * Math.PI) / 180;
          const sweep = (num(el.sweep_deg, 270) * Math.PI) / 180;
          applyShadow(ctx, boxShadow);
          ctx.beginPath();
          ctx.arc(cx, cy, Math.min(Math.abs(elemW), Math.abs(elemH)) / 2, start, start + sweep);
          ctx.strokeStyle = withParams(
            str(p.border_color, str(el.border_color, str(el.stroke_color, color))),
            effParams,
          );
          ctx.lineWidth = Math.max(1, num(p.border_width, num(el.border_width, num(el.stroke_width, 10))));
          ctx.stroke();
          clearShadow(ctx);
          break;
        }
        case 'bg': {
          const bgFill = background || color;
          if (bgFill && bgFill !== 'transparent' && bgFill !== 'none') {
            ctx.fillStyle = resolveFillStyle(ctx, bgFill, ex, ey, elemW || designW, elemH || designH);
            ctx.fillRect(ex, ey, elemW || designW, elemH || designH);
          }
          break;
        }
        case 'image': {
          const src = withParams(str(el.src, ''), effParams);
          if (!src || !isAllowedImageSrc(src)) {
            if (src && !fidelity.blockedResources.includes(src)) fidelity.blockedResources.push(src);
            break;
          }
          const img = imageCache.get(src);
          if (img && img.complete && img.naturalWidth > 0) {
            const nw = img.naturalWidth || elemW; const nh = img.naturalHeight || elemH;
            const fit = Math.min(Math.abs(elemW) / nw, Math.abs(elemH) / nh);
            const dw = nw * fit; const dh = nh * fit;
            const op = str(el.object_position, 'center');
            const ox = op.includes('left') ? 0 : op.includes('right') ? elemW - dw : (elemW - dw) / 2;
            const oy = op.includes('top') ? 0 : op.includes('bottom') ? elemH - dh : (elemH - dh) / 2;
            applyShadow(ctx, boxShadow);
            ctx.drawImage(img, ex + ox, ey + oy, dw, dh);
            clearShadow(ctx);
          } else {
            // 首帧还没解码完：登记异步加载，加载完成回调重绘
            requestSpecImage(src, onAssetLoad);
          }
          break;
        }
        default:
          break;
      }
      ctx.restore();
    }
  }
  drawElements(ctx, elements, designW, designH, 0, 0);
  ctx.restore();
}

/**
 * spec 图片的进程内缓存。
 *
 * 为什么允许缓存外链以外的图：这些图来自工作区（相对路径，同源），重复 new Image()
 * 会在拖动播放头时反复发起请求；缓存 + `complete` 即可。
 */
const imageCache = new Map<string, HTMLImageElement>();
const imagePending = new Set<string>();
const imageFailed = new Set<string>();
const mgImageListeners = new Set<() => void>();
const pendingSrcCallbacks = new Map<string, Set<() => void>>();

/** 订阅 MG spec 图片加载完成事件，用于暂停态按需重绘。 */
export function onMgImageLoad(cb: () => void): () => void {
  mgImageListeners.add(cb);
  return () => {
    mgImageListeners.delete(cb);
  };
}

function requestSpecImage(src: string, onAssetLoad?: () => void): void {
  if (imageFailed.has(src)) return;
  if (onAssetLoad) {
    let set = pendingSrcCallbacks.get(src);
    if (!set) {
      set = new Set();
      pendingSrcCallbacks.set(src, set);
    }
    set.add(onAssetLoad);
  }
  if (imagePending.has(src) || imageCache.has(src)) return;
  imagePending.add(src);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    imageCache.set(src, img);
    imagePending.delete(src);
    const cbs = pendingSrcCallbacks.get(src);
    pendingSrcCallbacks.delete(src);
    cbs?.forEach((cb) => cb());
    mgImageListeners.forEach((cb) => cb());
  };
  img.onerror = () => {
    imagePending.delete(src);
    imageFailed.add(src);
    pendingSrcCallbacks.delete(src);
  };
  img.src = src;
}

/** 测试/切项目时清空 spec 图片缓存（避免跨项目串图）。 */
export function clearMgImageCache(): void {
  imageCache.clear();
  imagePending.clear();
  imageFailed.clear();
  pendingSrcCallbacks.clear();
}
