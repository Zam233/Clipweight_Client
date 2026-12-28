// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearMgImageCache,
  drawMgFrame,
  emptyFidelity,
  fidelityHasIssue,
  onMgImageLoad,
  resolveElementProps,
} from './mgRenderer';

function createMockCtx(opts: { withRoundRect?: boolean; withLetterSpacing?: boolean } = {}) {
  const { withRoundRect = true, withLetterSpacing = false } = opts;
  const calls: Array<{ fn: string; args: unknown[]; fillStyle?: unknown; globalAlpha?: number; font?: string }> = [];
  const stateStack: Array<{ fillStyle: unknown; strokeStyle: unknown; globalAlpha: number; font: string }> = [];
  const ctx: Record<string, unknown> = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineWidth: 1,
    lineJoin: 'miter',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save: vi.fn(() => {
      stateStack.push({
        fillStyle: ctx.fillStyle,
        strokeStyle: ctx.strokeStyle,
        globalAlpha: ctx.globalAlpha as number,
        font: ctx.font as string,
      });
    }),
    restore: vi.fn(() => {
      const top = stateStack.pop();
      if (top) {
        ctx.fillStyle = top.fillStyle;
        ctx.strokeStyle = top.strokeStyle;
        ctx.globalAlpha = top.globalAlpha;
        ctx.font = top.font;
      }
    }),
    beginPath: vi.fn(() => calls.push({ fn: 'beginPath', args: [] })),
    closePath: vi.fn(() => calls.push({ fn: 'closePath', args: [] })),
    rect: vi.fn((...args: unknown[]) => calls.push({ fn: 'rect', args })),
    clip: vi.fn(() => calls.push({ fn: 'clip', args: [] })),
    translate: vi.fn((...args: unknown[]) => calls.push({ fn: 'translate', args })),
    rotate: vi.fn((...args: unknown[]) => calls.push({ fn: 'rotate', args })),
    scale: vi.fn((...args: unknown[]) => calls.push({ fn: 'scale', args })),
    moveTo: vi.fn((...args: unknown[]) => calls.push({ fn: 'moveTo', args })),
    lineTo: vi.fn((...args: unknown[]) => calls.push({ fn: 'lineTo', args })),
    arc: vi.fn((...args: unknown[]) => calls.push({ fn: 'arc', args })),
    arcTo: vi.fn((...args: unknown[]) => calls.push({ fn: 'arcTo', args })),
    ellipse: vi.fn((...args: unknown[]) => calls.push({ fn: 'ellipse', args })),
    fillRect: vi.fn((...args: unknown[]) => calls.push({ fn: 'fillRect', args, fillStyle: ctx.fillStyle })),
    strokeRect: vi.fn((...args: unknown[]) => calls.push({ fn: 'strokeRect', args })),
    fill: vi.fn(() => calls.push({ fn: 'fill', args: [], fillStyle: ctx.fillStyle })),
    stroke: vi.fn(() => calls.push({ fn: 'stroke', args: [] })),
    fillText: vi.fn((...args: unknown[]) =>
      calls.push({ fn: 'fillText', args, fillStyle: ctx.fillStyle, globalAlpha: ctx.globalAlpha as number, font: ctx.font as string }),
    ),
    strokeText: vi.fn((...args: unknown[]) => calls.push({ fn: 'strokeText', args })),
    drawImage: vi.fn((...args: unknown[]) => calls.push({ fn: 'drawImage', args })),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    createLinearGradient: vi.fn((...args: unknown[]) => {
      const grad = {
        args,
        stops: [] as Array<[number, string]>,
        addColorStop: vi.fn((offset: number, color: string) => {
          grad.stops.push([offset, color]);
        }),
      };
      calls.push({ fn: 'createLinearGradient', args });
      return grad;
    }),
  };
  if (withRoundRect) {
    ctx.roundRect = vi.fn((...args: unknown[]) => calls.push({ fn: 'roundRect', args }));
  }
  if (withLetterSpacing) {
    ctx.letterSpacing = '0px';
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

afterEach(() => {
  clearMgImageCache();
  vi.restoreAllMocks();
});

describe('MotionSpec preview primitives', () => {
  it('uses start-frame cubic-bezier easing', () => {
    const f = emptyFidelity();
    const props = resolveElementProps({
      type: 'text', content: 'x',
      keyframes: [
        { time: 0, opacity: 0, easing: 'cubic-bezier(0,0,0.58,1)' },
        { time: 1, opacity: 1 },
      ],
    } as never, 0.5, f);
    expect(Number(props.opacity)).toBeGreaterThan(0.5);
    expect(f.unknownEasings).toEqual([]);
  });

  it('records unsupported props', () => {
    const f = emptyFidelity();
    f.unsupportedProps.push('rotate_x');
    expect(fidelityHasIssue(f)).toBe(true);
  });

  it('preserves prior segment properties during fade-out and supports array bezier easing', () => {
    const f = emptyFidelity();
    const props = resolveElementProps({
      type: 'shape',
      keyframes: [
        { time: 0, opacity: 0, translate_x: 120, scale: 1.5, easing: [0, 0, 0.58, 1] },
        { time: 0.5, opacity: 1 },
        { time: 1.5, opacity: 0 },
      ],
    } as never, 1.0, f);
    expect(Number(props.opacity)).toBeCloseTo(0.5, 4);
    expect(Number(props.translate_x)).toBe(120);
    expect(Number(props.scale)).toBe(1.5);
    expect(f.unknownEasings).toEqual([]);
  });

  it('renders line as a solid rectangular bar rather than diagonal stroke', () => {
    const { ctx, calls } = createMockCtx();
    drawMgFrame(ctx, {
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        {
          type: 'line',
          x: 'center',
          y: 'center',
          width: 200,
          height: 6,
          color: '#ff3366',
          keyframes: [{ time: 0, width: 100 }, { time: 1, width: 200 }],
        },
      ],
    }, 1, { x: 0, y: 0, w: 1920, h: 1080 });
    const barRect = calls.find((c) => c.fn === 'fillRect' && c.args[2] === 200 && c.args[3] === 6);
    expect(barRect).toBeDefined();
    expect(barRect?.args[0]).toBe(860);
    expect(barRect?.args[1]).toBe(537);
    expect(barRect?.fillStyle).toBe('#ff3366');
    expect(calls.some((c) => c.fn === 'moveTo' || c.fn === 'lineTo')).toBe(false);
  });

  it('renders shape.color and rounded stroke via path (and arcTo fallback when roundRect is absent)', () => {
    const { ctx, calls } = createMockCtx({ withRoundRect: true });
    drawMgFrame(ctx, {
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        {
          type: 'shape',
          shape: 'rect',
          x: 100,
          y: 100,
          width: 120,
          height: 80,
          color: '#ff6b00',
          border_radius: 12,
          border_width: 2,
          border_color: '#ffffff',
          box_shadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
          keyframes: [{ time: 0, opacity: 1 }, { time: 1, opacity: 1 }],
        },
      ],
    }, 0.5, { x: 0, y: 0, w: 1920, h: 1080 });
    expect(calls.some((c) => c.fn === 'roundRect')).toBe(true);
    expect(calls.some((c) => c.fn === 'fill' && c.fillStyle === '#ff6b00')).toBe(true);
    expect(calls.some((c) => c.fn === 'stroke')).toBe(true);
    expect(calls.some((c) => c.fn === 'strokeRect')).toBe(false);
    expect((ctx as unknown as { shadowBlur: number }).shadowBlur).toBe(0);

    const noRound = createMockCtx({ withRoundRect: false });
    drawMgFrame(noRound.ctx, {
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        {
          type: 'shape',
          shape: 'rect',
          x: 100,
          y: 100,
          width: 120,
          height: 80,
          color: '#ff6b00',
          border_radius: 12,
          border_width: 2,
          border_color: '#ffffff',
          keyframes: [{ time: 0, opacity: 1 }, { time: 1, opacity: 1 }],
        },
      ],
    }, 0.5, { x: 0, y: 0, w: 1920, h: 1080 });
    expect(noRound.calls.some((c) => c.fn === 'arcTo')).toBe(true);
    expect(noRound.calls.some((c) => c.fn === 'strokeRect')).toBe(false);
  });

  it('parses linear-gradient on shape/bg and computes text_gradient after text anchor', () => {
    const { ctx, calls } = createMockCtx();
    drawMgFrame(ctx, {
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        {
          type: 'shape',
          x: 0,
          y: 0,
          width: 200,
          height: 100,
          background: 'linear-gradient(90deg, #ff0000 0%, #0000ff 100%)',
          keyframes: [{ time: 0, opacity: 1 }, { time: 2, opacity: 1 }],
        },
        {
          type: 'text',
          content: 'GRAD',
          x: 'center',
          y: 'center',
          font_size: 40,
          text_gradient: true,
          background: 'linear-gradient(90deg, #112233, #445566)',
          keyframes: [{ time: 0, opacity: 1 }, { time: 2, opacity: 1 }],
        },
      ],
    }, 1, { x: 0, y: 0, w: 1920, h: 1080 });

    const gradCalls = calls.filter((c) => c.fn === 'createLinearGradient');
    expect(gradCalls.length).toBe(2);
    // Second gradient is centered around designW/2 (960) for the 40px-wide 'GRAD' text
    const [x0, , x1] = gradCalls[1].args as number[];
    expect(x0).toBeGreaterThan(900);
    expect(x1).toBeGreaterThan(x0);
    const createMock = ctx.createLinearGradient as unknown as ReturnType<typeof vi.fn>;
    const firstGrad = createMock.mock.results[0].value;
    expect(firstGrad.addColorStop).toHaveBeenCalledWith(0, '#ff0000');
    expect(firstGrad.addColorStop).toHaveBeenCalledWith(1, '#0000ff');
  });

  it('applies clip_inset with ex/ey and mask with measured text bounds after anchor resolution', () => {
    const { ctx, calls } = createMockCtx();
    drawMgFrame(ctx, {
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        {
          type: 'text',
          content: 'CLIP',
          x: 'center',
          y: 'center',
          font_size: 40,
          line_height: 1.25,
          clip_inset: [5, 10, 5, 10],
          mask: { x: 0.1, y: 0, w: 0.8, h: 1 },
          keyframes: [{ time: 0, opacity: 1 }, { time: 2, opacity: 1 }],
        },
      ],
    }, 1, { x: 0, y: 0, w: 1920, h: 1080 });

    // Measured width of 'CLIP' is 4*10=40, textH=50 => center ex=940, ey=515
    const rects = calls.filter((c) => c.fn === 'rect').map((c) => c.args as number[]);
    // rects[0] is outer viewport clip (0,0,1920,1080)
    // rects[1] is clip_inset: (940+10, 515+5, 40-10-10, 50-5-5) = (950, 520, 20, 40)
    expect(rects[1]).toEqual([950, 520, 20, 40]);
    // rects[2] is mask: (940 + 0.1*40, 515, 0.8*40, 50) = (944, 515, 32, 50)
    expect(rects[2]).toEqual([944, 515, 32, 50]);
  });

  it('handles bold font_weight, letter_spacing, scale_x/scale_y, multiline wrap, and globalAlpha *= opacity', () => {
    const { ctx, calls } = createMockCtx({ withLetterSpacing: false });
    ctx.globalAlpha = 0.5;
    drawMgFrame(ctx, {
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        {
          type: 'text',
          content: 'AB CD EF',
          x: 100,
          y: 100,
          width: 45,
          font_weight: 'bold',
          font_size: 40,
          letter_spacing: 4,
          scale_x: 2,
          scale_y: 0.5,
          keyframes: [{ time: 0, opacity: 0.5 }, { time: 2, opacity: 0.5 }],
        },
      ],
    }, 1, { x: 0, y: 0, w: 1920, h: 1080 });

    const textCalls = calls.filter((c) => c.fn === 'fillText');
    expect(textCalls.length).toBeGreaterThan(2);
    expect(textCalls[0].font).toContain('bold');
    expect(textCalls[0].globalAlpha).toBeCloseTo(0.25, 4);
    expect(calls.some((c) => c.fn === 'scale' && c.args[0] === 2 && c.args[1] === 0.5)).toBe(true);
    // Wrapped onto multiple y lines (different y coordinates)
    const ys = new Set(textCalls.map((c) => c.args[2]));
    expect(ys.size).toBeGreaterThan(1);
  });

  it('notifies onload callbacks and prevents 60fps retry loops on image onerror', () => {
    const instances: Array<{ src: string; complete: boolean; naturalWidth: number; naturalHeight: number; onload?: () => void; onerror?: () => void }> = [];
    class MockImage {
      crossOrigin = '';
      complete = false;
      naturalWidth = 0;
      naturalHeight = 0;
      onload?: () => void;
      onerror?: () => void;
      private _src = '';
      set src(v: string) {
        this._src = v;
        instances.push(this);
      }
      get src() {
        return this._src;
      }
    }
    vi.stubGlobal('Image', MockImage);

    const onAssetLoad = vi.fn();
    const onGlobalLoad = vi.fn();
    const unsub = onMgImageLoad(onGlobalLoad);

    const { ctx, calls } = createMockCtx();
    const spec = {
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        { type: 'image', src: 'assets/ok.png', x: 0, y: 0, width: 100, height: 100, keyframes: [{ time: 0, opacity: 1 }, { time: 2, opacity: 1 }] },
        { type: 'image', src: 'assets/fail.png', x: 0, y: 0, width: 100, height: 100, keyframes: [{ time: 0, opacity: 1 }, { time: 2, opacity: 1 }] },
      ],
    };

    drawMgFrame(ctx, spec, 0.5, { x: 0, y: 0, w: 1920, h: 1080 }, emptyFidelity(), {}, onAssetLoad);
    expect(instances).toHaveLength(2);

    instances[0].complete = true;
    instances[0].naturalWidth = 100;
    instances[0].naturalHeight = 100;
    instances[0].onload?.();
    instances[1].onerror?.();

    expect(onAssetLoad).toHaveBeenCalledTimes(1);
    expect(onGlobalLoad).toHaveBeenCalledTimes(1);

    // Second frame: ok.png draws via cache, fail.png is NOT retried
    drawMgFrame(ctx, spec, 0.6, { x: 0, y: 0, w: 1920, h: 1080 }, emptyFidelity(), {}, onAssetLoad);
    expect(instances).toHaveLength(2);
    expect(calls.some((c) => c.fn === 'drawImage')).toBe(true);
    unsub();
  });

  it('substitutes mg_params and spec.params defaults in text content and element colors', () => {
    const { ctx, calls } = createMockCtx();
    drawMgFrame(ctx, {
      width: 1920,
      height: 1080,
      duration_sec: 2,
      params: { accent: { type: 'color', default: '#00e5ff' } },
      elements: [
        {
          type: 'shape',
          x: 10,
          y: 10,
          width: 80,
          height: 40,
          color: '{accent}',
          keyframes: [{ time: 0, opacity: 1 }, { time: 2, opacity: 1 }],
        },
        {
          type: 'text',
          content: '{title}',
          x: 100,
          y: 100,
          color: '{accent}',
          keyframes: [{ time: 0, opacity: 1 }, { time: 2, opacity: 1 }],
        },
      ],
    }, 1, { x: 0, y: 0, w: 1920, h: 1080 }, emptyFidelity(), { title: '实测标题' });

    expect(calls.some((c) => c.fn === 'fillRect' && c.fillStyle === '#00e5ff')).toBe(true);
    expect(calls.some((c) => c.fn === 'fillText' && c.args[0] === '实测标题' && c.fillStyle === '#00e5ff')).toBe(true);
  });
});
