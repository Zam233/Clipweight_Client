// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createDefaultClip, createEmptyTimeline, type Track } from '@/types/timeline';
import { compositeTimelineClips } from './engine/compositor';
import { getPreviewLayerCache, LayerCache, setPreviewLayerCache } from './layerCache';
import { resetMgFidelity, useMgFidelityStore } from './mgFidelity';
import { analyzeMgFidelity, drawMgFrame, emptyFidelity, type MgSpec } from './mgRenderer';

const box = { x: 0, y: 0, w: 800, h: 400 };
const originalCache = getPreviewLayerCache();
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setPreviewLayerCache(originalCache);
  resetMgFidelity();
});

function canvas() {
  const calls = {
    globalAlpha: 1, beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
    roundRect: vi.fn(), fill: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(), stroke: vi.fn(),
    setLineDash: vi.fn(), lineDashOffset: 0, setTransform: vi.fn(), clearRect: vi.fn(),
    drawImage: vi.fn(), measureText: (s: string) => ({ width: s.length * 10 }),
  };
  return { calls, ctx: calls as unknown as CanvasRenderingContext2D };
}

it('animates the compact camera, stroke, percentage insets and implicit countdown on the same clock', () => {
  vi.stubGlobal('Path2D', class { constructor(public d: string) {} });
  const { ctx, calls } = canvas();
  const spec: MgSpec = {
    duration_sec: 8, width: 800, height: 400,
    camera: { zoom_from: 1, zoom_to: 1.2, pan_x: -60, pan_y: 30, easing: 'linear' },
    elements: [
      { type: 'backdrop_card', width: 320, height: 100, border_radius: 12 },
      { type: 'svg_path', d: 'M0 5 Q40 0 80 5', stroke_width: 3, keyframes: [
        { time: 0, stroke_dashoffset: 90 }, { time: 8, stroke_dashoffset: 0 },
      ] },
      { type: 'clip_wipe', x: 10, y: 20, width: 320, height: 100, keyframes: [
        { time: 0, clip_inset: [20, 100, 0, 0] }, { time: 8, clip_inset: [0, 0, 0, 0] },
      ] },
      { type: 'group', x: 25, y: 15, rotate: 90, scale: 2, children: [
        { type: 'counter', from_val: 5, to_val: -10, decimals: 2, prefix: 'Δ', suffix: '%',
          keyframes: [{ time: 0, opacity: 0 }, { time: 1, opacity: 1 }, { time: 8, opacity: 1 }] },
      ] },
    ],
  };
  const fidelity = emptyFidelity();
  drawMgFrame(ctx, spec, 4, box, fidelity);
  expect(calls.translate).toHaveBeenCalledWith(370, 215);
  expect(calls.scale).toHaveBeenCalledWith(1.1, 1.1);
  expect(calls.roundRect).toHaveBeenCalledWith(0, 0, 320, 100, 12);
  expect(calls.setLineDash).toHaveBeenCalledWith([90, 90]);
  expect(calls.lineDashOffset).toBe(45);
  expect(calls.stroke).toHaveBeenCalledWith(expect.objectContaining({ d: 'M0 5 Q40 0 80 5' }));
  expect(calls.rect).toHaveBeenCalledWith(10, 30, 160, 90);
  expect(calls.rotate).toHaveBeenCalledWith(Math.PI / 2);
  expect(calls.scale).toHaveBeenCalledWith(2, 2);
  expect(calls.translate).toHaveBeenCalledWith(25, 15);
  expect(calls.fillText.mock.calls[0][0]).toBe('Δ-2.50%');
  expect(calls.save.mock.calls.length).toBe(calls.restore.mock.calls.length);
  expect(fidelity).toEqual({ ...emptyFidelity(), approxProps: ['backdrop_blur'] });
  expect(analyzeMgFidelity(spec, 4)).toEqual(fidelity);
});

it('uses independent camera keyframes and explicit reveal progress', () => {
  const { ctx, calls } = canvas();
  drawMgFrame(ctx, { width: 800, height: 400, duration_sec: 8,
    camera: { keyframes: [{ time: 0, zoom: 1 }, { time: 4, zoom: 2, pan_x: 40 }] },
    elements: [
      { type: 'clip_wipe', direction: 'bottom_to_top', width: 200, height: 80, progress: 0.75 },
      { type: 'counter', from_val: 10, to_val: 60, keyframes: [
        { time: 0, properties: { progress: 0 } }, { time: 4, properties: { progress: 0.8 } },
      ] },
    ],
  }, 2, box);
  expect(calls.translate).toHaveBeenCalledWith(420, 200);
  expect(calls.scale).toHaveBeenCalledWith(1.5, 1.5);
  expect(calls.rect).toHaveBeenCalledWith(0, 20, 200, 60);
  expect(calls.fillText.mock.calls[0][0]).toBe('30');
});

it('rejects external images inside nested groups and reports unsupported descendants', () => {
  const image = vi.fn();
  vi.stubGlobal('Image', image);
  const spec = { elements: [{ type: 'group', children: [{ type: 'group', children: [
    { type: 'image', src: '//example.invalid/p.png' }, { type: 'image', src: 'HTTPS://example.invalid/a' },
    { type: 'unknown' },
  ] }] }] };
  const fidelity = emptyFidelity();
  drawMgFrame(canvas().ctx, spec, 0, box, fidelity);
  expect(image).not.toHaveBeenCalled();
  expect(fidelity.blockedResources).toHaveLength(2);
  expect(fidelity.unsupportedTypes).toEqual(['unknown']);
  expect(analyzeMgFidelity(spec)).toEqual(fidelity);
});

it('composites semantic layers and captions despite conflicting track indices', () => {
  const { ctx, calls } = canvas();
  setPreviewLayerCache(new LayerCache({ createCanvas: (width, height) =>
    ({ width, height, getContext: () => ctx }) as unknown as HTMLCanvasElement }));
  function track(index: number, text: string, kind: Track['kind'] = 'animation', layer?: string): Track {
    const id = String(index);
    const clip = createDefaultClip({ id, track_id: id, kind, duration_sec: 14, text,
      metadata: kind === 'caption' ? {} : { mg_def: { duration_sec: 14,
        elements: [{ type: 'group', children: [{ type: 'text', content: text }] }] } },
    });
    return { id, index, kind, name: text, clips: [clip], locked: false, muted: false, metadata: { layer } };
  }
  const cap = track(0, '字幕', 'caption');
  const timeline = { ...createEmptyTimeline('layers'), duration_sec: 14,
    tracks: [track(2, '强调', 'animation', 'accent_anim'), cap,
      track(8, '底图', 'animation', 'bg_anim'), track(4, '主体'),
      { ...track(9, '静音'), muted: true }] };
  for (const t of [1, 9]) {
    cap.clips[0].metadata = { style: { offset_x: t } };
    calls.fillText.mockClear();
    compositeTimelineClips(ctx, timeline, t, { fx: 0, fy: 0, fw: 800, fh: 400 });
    expect(calls.fillText.mock.calls.map(([text]) => text)).toEqual(['底图', '主体', '强调', '字幕']);
    expect(calls.translate).toHaveBeenCalledWith(400 + t, expect.any(Number));
    expect(useMgFidelityStore.getState().clipCount).toBe(0);
  }
});

it('keeps compiler percentage units on groups and clips child strokes inside wipes', () => {
  vi.stubGlobal('Path2D', class { constructor(public d: string) {} });
  const { ctx, calls } = canvas();
  const spec: MgSpec = { duration_sec: 2, width: 800, height: 400, elements: [{
    type: 'group', width: 360, height: 80, keyframes: [
      { time: 0, clip_inset: [0, '100%', 0, 0] }, { time: 2, clip_inset: [0, '0%', 0, 0] },
    ], children: [{ type: 'clip_wipe', width: 300, height: 80, direction: 'right_to_left',
      children: [{ type: 'svg_path', d: 'M0 0 L300 0', stroke_dasharray: 300,
        keyframes: [{ time: 0, progress: 0 }, { time: 2, progress: 1 }] }],
    }],
  }] };
  const fid = emptyFidelity();
  drawMgFrame(ctx, spec, 1, box, fid);
  expect(calls.rect).toHaveBeenCalledWith(0, 0, 180, 80);
  expect(calls.rect).toHaveBeenCalledWith(150, 0, 150, 80);
  expect(calls.lineDashOffset).toBe(150);
  expect(calls.fillRect).not.toHaveBeenCalled();
  expect(fid).toEqual(emptyFidelity());
  expect(analyzeMgFidelity(spec, 1)).toEqual(fid);
});


it('paints overlapping children opaquely and applies the group opacity once', () => {
  const { ctx, calls } = canvas();
  const target = document.createElement('canvas');
  Object.assign(ctx, { canvas: target, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) });
  const isolated = canvas();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(isolated.ctx);
  const childAlpha: number[] = [];
  isolated.calls.fillText.mockImplementation(() => { childAlpha.push(isolated.calls.globalAlpha); });
  const groupAlpha: number[] = [];
  calls.drawImage.mockImplementation(() => { groupAlpha.push(calls.globalAlpha); });
  const spec: MgSpec = { elements: [{ type: 'group', opacity: 0.5, children: [
    { type: 'text', content: 'first' }, { type: 'text', content: 'second' },
  ] }] };
  const fidelity = emptyFidelity();
  drawMgFrame(ctx, spec, 0, box, fidelity);
  expect(childAlpha).toEqual([1, 1]);
  expect(groupAlpha).toEqual([0.5]);
  expect(calls.fillText).not.toHaveBeenCalled();
  expect(fidelity).toEqual(emptyFidelity());
  expect(analyzeMgFidelity({ elements: [{ type: 'backdrop_card', backdrop_blur: 0 }] }))
    .toEqual(emptyFidelity());
});
