import { effectiveMgParams, withParams, type MgElement, type MgSpec } from '../mgRenderer';
import type { OverlayElementPlan, OverlayFidelity, OverlayKeyframe, OverlayPlan } from './overlayTypes';
import { anchorCss, assertSafeCssValue, cssTiming, has3D, safeImageSrc, transformCss } from './mgLayout';

const asRecord = (v: unknown): Record<string, unknown> => (
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
);

function propsOf(el: MgElement, kf: Record<string, unknown>): Record<string, unknown> {
  return { ...(el as Record<string, unknown>), ...asRecord(kf.properties), ...kf };
}

function cssNum(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function fidelity(reasons: string[], unsupported: string[] = []): OverlayFidelity {
  return { exact: [], approx: reasons, unsupported, reasons };
}

function formatRadius(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return undefined;
    if (s.endsWith('%') || s.endsWith('px')) return assertSafeCssValue(s) ? s : undefined;
    const n = Number(s);
    return Number.isFinite(n) ? `${n}px` : undefined;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return `${v}px`;
  return undefined;
}

export function buildOverlayPlan(
  spec: MgSpec,
  params: Record<string, unknown>,
  timeline: { width: number; height: number; fps: number },
): OverlayPlan {
  const elements: OverlayElementPlan[] = [];
  const specFidelity = fidelity(['css3d:approx']);
  const resolvedParams = effectiveMgParams(spec, params);
  const resolveCssStr = (v: unknown, fallback = ''): string => {
    if (typeof v !== 'string') return fallback;
    const sub = withParams(v, resolvedParams).trim();
    if (!sub) return fallback;
    return assertSafeCssValue(sub) ? sub : fallback;
  };
  const cssNumParam = (v: unknown, fallback: number): number => {
    if (typeof v === 'string' && v.includes('{')) {
      return cssNum(withParams(v, resolvedParams), fallback);
    }
    return cssNum(v, fallback);
  };

  const designW = cssNum(spec.width, 1920);
  const designH = cssNum(spec.height, 1080);
  const duration = Math.max(0.01, cssNum(spec.duration_sec, 0));
  const rawElements = spec.elements ?? [];

  for (let elementIndex = 0; elementIndex < rawElements.length; elementIndex += 1) {
    const el = rawElements[elementIndex];
    const kfs = Array.isArray(el.keyframes) ? el.keyframes : [];
    if (kfs.length < 2) continue;
    const anchor = anchorCss(el, designW, designH);
    const baseStyle: Record<string, string> = {
      position: 'absolute',
      ...anchor.style,
      transformOrigin: '50% 50%',
      pointerEvents: 'none',
    };
    const _legacyProps = asRecord(el.props);
    const specFontFamily = resolveCssStr(spec.style?.font_family, 'sans-serif');
    const font = resolveCssStr(el.font_family) || specFontFamily;

    if (el.type === 'text') {
      baseStyle.fontFamily = font;
      baseStyle.fontSize = `${cssNumParam(el.font_size, cssNumParam(optionsSize(el), 48))}px`;
      if (el.font_italic) baseStyle.fontStyle = 'italic';
      baseStyle.textAlign = typeof el.text_align === 'string'
        ? el.text_align
        : (typeof el.align === 'string' ? el.align : 'left');
      if (el.width !== undefined) {
        baseStyle.width = `${cssNumParam(el.width, 100)}px`;
        baseStyle.whiteSpace = 'pre-wrap';
      } else {
        baseStyle.whiteSpace = 'pre';
      }
      if (el.height !== undefined) baseStyle.height = `${cssNumParam(el.height, 60)}px`;
      baseStyle.fontWeight = String(el.font_weight ?? 'normal');
      if (el.letter_spacing !== undefined) baseStyle.letterSpacing = `${cssNumParam(el.letter_spacing, 0)}px`;
      if (el.line_height !== undefined) baseStyle.lineHeight = String(el.line_height);
      const safeBg = resolveCssStr(el.background);
      if (el.text_gradient && safeBg) {
        baseStyle.background = safeBg;
        baseStyle.WebkitBackgroundClip = 'text';
        baseStyle.backgroundClip = 'text';
        baseStyle.color = 'transparent';
      } else {
        baseStyle.color = resolveCssStr(el.font_color) || resolveCssStr(el.color) || '#fff';
        if (safeBg) baseStyle.background = safeBg;
      }
      const stroke = resolveCssStr(el.text_stroke);
      if (stroke) baseStyle.WebkitTextStroke = stroke;
      const tShadow = resolveCssStr(el.text_shadow);
      if (tShadow) baseStyle.textShadow = tShadow;
      const br = formatRadius(el.border_radius);
      if (br) baseStyle.borderRadius = br;
      if (el.border_width) {
        baseStyle.border = `${cssNumParam(el.border_width, 0)}px solid ${resolveCssStr(el.border_color, 'transparent')}`;
      }
    } else if (el.type === 'bg') {
      baseStyle.background = resolveCssStr(el.background)
        || resolveCssStr(el.color)
        || resolveCssStr(el.fill)
        || '#0e101a';
      if (el.width !== undefined) baseStyle.width = `${cssNumParam(el.width, designW)}px`;
      if (el.height !== undefined) baseStyle.height = `${cssNumParam(el.height, designH)}px`;
    } else if (el.type === 'line') {
      const w = cssNumParam(el.width, 100);
      const h = cssNumParam(el.height, cssNumParam(el.border_width ?? el.stroke_width, 2));
      baseStyle.width = `${w}px`;
      baseStyle.height = `${h}px`;
      baseStyle.background = resolveCssStr(el.background)
        || resolveCssStr(_legacyProps.color)
        || resolveCssStr(el.color)
        || resolveCssStr(el.fill)
        || '#4f8cff';
      const br = formatRadius(el.border_radius);
      if (br) baseStyle.borderRadius = br;
      const bShadow = resolveCssStr(el.box_shadow);
      if (bShadow) baseStyle.boxShadow = bShadow;
    } else if (el.type === 'circle') {
      const w = cssNumParam(el.width, 100);
      const h = cssNumParam(el.height, w);
      baseStyle.width = `${w}px`;
      baseStyle.height = `${h}px`;
      baseStyle.borderRadius = '50%';
      baseStyle.boxSizing = 'border-box';
      baseStyle.background = resolveCssStr(el.background)
        || resolveCssStr(el.color)
        || resolveCssStr(el.fill)
        || '#4f8cff';
      const sw = cssNumParam(el.stroke_width ?? el.border_width, 0);
      if (sw > 0) {
        const sc = resolveCssStr(el.stroke_color) || resolveCssStr(el.border_color) || '#fff';
        baseStyle.border = `${sw}px solid ${sc}`;
      }
      const bShadow = resolveCssStr(el.box_shadow);
      if (bShadow) baseStyle.boxShadow = bShadow;
    } else if (el.type === 'ring') {
      const w = cssNumParam(el.width, 100);
      const h = cssNumParam(el.height, w);
      baseStyle.width = `${w}px`;
      baseStyle.height = `${h}px`;
      baseStyle.borderRadius = '50%';
      baseStyle.background = 'transparent';
      baseStyle.boxSizing = 'border-box';
      const sw = Math.max(1, cssNumParam(el.stroke_width ?? el.border_width, 8));
      const swColor = resolveCssStr(el.stroke_color)
        || resolveCssStr(el.border_color)
        || resolveCssStr(el.color)
        || resolveCssStr(el.background)
        || '#4f8cff';
      baseStyle.border = `${sw}px solid ${swColor}`;
      const bShadow = resolveCssStr(el.box_shadow);
      if (bShadow) baseStyle.boxShadow = bShadow;
    } else if (el.type === 'arc') {
      const w = cssNumParam(el.width, 100);
      const h = cssNumParam(el.height, w);
      baseStyle.width = `${w}px`;
      baseStyle.height = `${h}px`;
      baseStyle.borderRadius = '50%';
      baseStyle.background = 'transparent';
      baseStyle.boxSizing = 'border-box';
      const sw = Math.max(1, cssNumParam(el.stroke_width ?? el.border_width, 10));
      const arcColor = resolveCssStr(el.border_color)
        || resolveCssStr(el.stroke_color)
        || resolveCssStr(el.color)
        || '#4f8cff';
      const sweep = cssNumParam(el.sweep_deg, 270);
      baseStyle.border = `${sw}px solid transparent`;
      baseStyle.borderTopColor = arcColor;
      baseStyle.borderRightColor = sweep >= 135 ? arcColor : 'transparent';
      baseStyle.borderBottomColor = sweep >= 225 ? arcColor : 'transparent';
      baseStyle.borderLeftColor = sweep >= 315 ? arcColor : 'transparent';
      const bShadow = resolveCssStr(el.box_shadow);
      if (bShadow) baseStyle.boxShadow = bShadow;
    } else if (el.type === 'image') {
      baseStyle.width = `${cssNumParam(el.width, 100)}px`;
      baseStyle.height = `${cssNumParam(el.height, 100)}px`;
      baseStyle.objectFit = 'contain';
      if (typeof el.object_position === 'string' && assertSafeCssValue(el.object_position)) {
        baseStyle.objectPosition = el.object_position;
      }
      const br = formatRadius(el.border_radius);
      if (br) baseStyle.borderRadius = br;
    } else {
      // shape and any fallback element
      const w = cssNumParam(el.width, 100);
      const h = cssNumParam(el.height, w);
      baseStyle.width = `${w}px`;
      baseStyle.height = `${h}px`;
      baseStyle.boxSizing = 'border-box';
      const sw = cssNumParam(el.stroke_width ?? el.border_width, 0);
      const explicitBg = resolveCssStr(el.background)
        || resolveCssStr(_legacyProps.color)
        || resolveCssStr(el.color)
        || resolveCssStr(el.fill);
      if (explicitBg) {
        baseStyle.background = explicitBg;
      } else if (sw <= 0) {
        baseStyle.background = '#4f8cff';
      } else {
        baseStyle.background = 'transparent';
      }
      if (el.shape === 'ellipse') {
        baseStyle.borderRadius = '50%';
      } else {
        const br = formatRadius(el.border_radius);
        if (br) baseStyle.borderRadius = br;
      }
      if (sw > 0) {
        const sc = resolveCssStr(el.border_color) || resolveCssStr(el.stroke_color) || '#fff';
        baseStyle.border = `${sw}px solid ${sc}`;
      }
      const bShadow = resolveCssStr(el.box_shadow);
      if (bShadow) baseStyle.boxShadow = bShadow;
    }

    const sortedKfs = [...kfs]
      .filter((k) => k && typeof k.time === 'number' && Number.isFinite(k.time))
      .sort((a, b) => a.time - b.time);

    const frames: OverlayKeyframe[] = sortedKfs.map((k) => {
      const p = propsOf(el, k as Record<string, unknown>);
      const t = transformCss(p);
      const frame: OverlayKeyframe = {
        offset: Math.max(0, Math.min(1, cssNum(k.time, 0) / duration)),
        easing: cssTiming(k.easing ?? (k as Record<string, unknown>).easing),
      };
      if (t) frame.transform = t;
      if (p.opacity !== undefined) frame.opacity = String(Math.max(0, Math.min(1, cssNum(p.opacity, 1))));
      if (p.width !== undefined) frame.width = `${cssNumParam(p.width, 100)}px`;
      if (p.height !== undefined) frame.height = `${cssNumParam(p.height, 100)}px`;
      if (p.font_size !== undefined) frame.fontSize = `${cssNumParam(p.font_size, 48)}px`;
      if (p.letter_spacing !== undefined) frame.letterSpacing = `${cssNumParam(p.letter_spacing, 0)}px`;
      const kfColor = resolveCssStr(p.font_color) || resolveCssStr(p.color);
      if (kfColor && el.type === 'text' && !el.text_gradient) frame.color = kfColor;
      const kfBg = resolveCssStr(p.background);
      if (kfBg && el.type !== 'ring' && el.type !== 'arc' && !(el.type === 'text' && el.text_gradient)) {
        frame.background = kfBg;
      }
      const kfRadius = formatRadius(p.border_radius);
      if (kfRadius) frame.borderRadius = kfRadius;
      const filter = resolveCssStr(p.filter);
      if (filter) frame.filter = filter;
      if (p.blur !== undefined) frame.filter = `blur(${Math.max(0, Math.min(48, cssNum(p.blur, 0)))}px)`;
      if (Array.isArray(p.clip_inset) && p.clip_inset.length === 4) {
        const [ct, cr, cb, cl] = p.clip_inset.map((v) => cssNum(v, 0));
        frame.clipPath = `inset(${ct}px ${cr}px ${cb}px ${cl}px)`;
      } else {
        const mask = asRecord(p.mask);
        if (mask.w !== undefined) {
          const x = cssNum(mask.x, 0) * 100; const y = cssNum(mask.y, 0) * 100;
          const w = cssNum(mask.w, 1) * 100; const h = cssNum(mask.h, 1) * 100;
          frame.clipPath = `inset(${y}% ${100 - x - w}% ${100 - y - h}% ${x}%)`;
        }
      }
      return frame;
    });

    if (frames.length < 2) continue;
    if (frames[0].offset > 0) frames.unshift({ ...frames[0], offset: 0 });
    const last = frames[frames.length - 1];
    if (last.offset < 1) frames.push({ ...last, offset: 1 });
    const elFid = fidelity([...anchor.reasons, 'css3d:approx']);
    let resolvedImgSrc = '';
    if (el.type === 'image') {
      const subSrc = withParams(String(el.src ?? ''), resolvedParams);
      const safe = safeImageSrc(subSrc);
      if (!safe) {
        elFid.unsupported.push('image:external-or-unsafe');
        continue;
      }
      resolvedImgSrc = safe;
    }
    if (kfs.some((k) => has3D(propsOf(el, k as Record<string, unknown>)))) {
      elFid.approx.push('3d:css3d');
    }
    elements.push({
      id: String(el.id ?? `${el.type}_${elementIndex}`),
      elementIndex,
      kind: el.type as OverlayElementPlan['kind'],
      tag: el.type === 'image' ? 'img' : 'div',
      text: el.type === 'text' ? withParams(String(el.content ?? ''), resolvedParams) : undefined,
      attrs: el.type === 'image' ? { src: resolvedImgSrc } : {},
      baseStyle,
      keyframes: frames,
      durationSec: duration,
      fidelity: elFid,
    });
  }
  return {
    key: JSON.stringify({ elements: elements.map((e) => [e.id, e.baseStyle, e.keyframes]), timeline, duration }).slice(0, 4096),
    width: timeline.width, height: timeline.height, durationSec: duration,
    elements, fidelity: specFidelity,
  };
}

function optionsSize(el: MgElement): unknown {
  const style = asRecord(el.style);
  return style.font_size;
}
