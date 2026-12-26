// @vitest-environment jsdom
/**
 * M4 / F4.1-F4.2：口播视频 framing_keyframes 自主构图运镜预览回归。
 *
 * 覆盖：
 *  - framing_keyframes 缓动插值（easing / camelCase / cubic-bezier / 未知退化 linear）；
 *  - compositor 对 video clip 的缩放/平移侧移分屏与圆角裁切；
 *  - 与 MG 动画叠加层共存且不污染叠加层变换；
 *  - undefined / 空数组 / 后续 standard clip 复位 identity。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IDENTITY_FRAMING,
  compositeTimelineClips,
  interpolateFramingAt,
  resolveClipFraming,
} from './engine/compositor';
import {
  LayerCache,
  getPreviewLayerCache,
  setPreviewLayerCache,
} from './layerCache';
import { resetMgFidelity } from './mgFidelity';
import { clearMgImageCache } from './mgRenderer';
import { mediaManager } from '@/services/media/mediaManager';
import {
  EasingFunctions,
  cubicBezierEase,
} from '@/features/timeline/engine/easing';
import {
  createDefaultClip,
  createEmptyTimeline,
  type Clip,
  type FramingKeyframe,
  type Timeline,
  type Track,
} from '@/types/timeline';

type Matrix2D = [number, number, number, number, number, number];

interface RecordedCommand {
  op: string;
  args: unknown[];
  layerCanvas: boolean;
  matrix: Matrix2D;
}

function mulMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function makeRecorder() {
  const commands: RecordedCommand[] = [];
  const makeContext = (layerCanvas: boolean): CanvasRenderingContext2D => {
    let matrix: Matrix2D = [1, 0, 0, 1, 0, 0];
    const stack: Matrix2D[] = [];
    const state: Record<string, unknown> = {
      globalAlpha: 1,
      fillStyle: '#000000',
      strokeStyle: '#000000',
      filter: 'none',
      font: '10px sans-serif',
      lineWidth: 1,
      lineJoin: 'miter',
      lineCap: 'butt',
      globalCompositeOperation: 'source-over',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      letterSpacing: '0px',
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      lineDashOffset: 0,
    };
    const record = (op: string, args: unknown[]) => {
      commands.push({ op, args, layerCanvas, matrix: [...matrix] as Matrix2D });
    };
    const methods: Record<string, unknown> = {
      save: () => {
        stack.push([...matrix] as Matrix2D);
      },
      restore: () => {
        const top = stack.pop();
        if (top) matrix = top;
      },
      translate: (tx: number, ty: number) => {
        matrix = mulMatrix(matrix, [1, 0, 0, 1, tx, ty]);
      },
      scale: (sx: number, sy: number) => {
        matrix = mulMatrix(matrix, [sx, 0, 0, sy, 0, 0]);
      },
      rotate: (rad: number) => {
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        matrix = mulMatrix(matrix, [c, s, -s, c, 0, 0]);
      },
      setTransform: (a: number, b: number, c: number, d: number, e: number, f: number) => {
        matrix = [a, b, c, d, e, f];
      },
      beginPath: () => {},
      closePath: () => {},
      rect: (...args: unknown[]) => record('rect', args),
      roundRect: (...args: unknown[]) => record('roundRect', args),
      clip: (...args: unknown[]) => record('clip', args),
      fillRect: (...args: unknown[]) => record('fillRect', args),
      strokeRect: () => {},
      clearRect: () => {},
      fill: () => {},
      stroke: () => {},
      fillText: (...args: unknown[]) => record('fillText', args),
      strokeText: () => {},
      drawImage: (...args: unknown[]) => record('drawImage', args),
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      arcTo: () => {},
      ellipse: () => {},
      bezierCurveTo: () => {},
      setLineDash: () => {},
      measureText: (text: string) => ({ width: String(text).length * 10 }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
    };
    Object.assign(state, methods);
    return state as unknown as CanvasRenderingContext2D;
  };
  return { commands, makeContext };
}

function readyVideoElement(width = 1920, height = 1080): HTMLVideoElement {
  return {
    readyState: 3,
    videoWidth: width,
    videoHeight: height,
    currentTime: 0,
    paused: true,
    muted: true,
    playbackRate: 1,
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as HTMLVideoElement;
}

function makeClip(
  overrides: Partial<Clip> & { id: string; kind: Clip['kind']; track_id: string },
): Clip {
  return createDefaultClip({ start_sec: 0, duration_sec: 4, ...overrides });
}

function makeTrack(kind: Track['kind'], index: number, clips: Clip[]): Track {
  return {
    id: `tr-${index}`,
    name: `${kind}-${index}`,
    kind,
    index,
    locked: false,
    muted: false,
    clips,
  };
}

const originalCache = getPreviewLayerCache();

beforeEach(() => {
  resetMgFidelity();
  clearMgImageCache();
});

afterEach(() => {
  setPreviewLayerCache(originalCache);
  resetMgFidelity();
  clearMgImageCache();
  vi.restoreAllMocks();
});

describe('framing_keyframes interpolation (M4 / F4.2)', () => {
  it('interpolates scale/translate/radius/crop_rect linearly and clamps at keyframe bounds', () => {
    const kfs: FramingKeyframe[] = [
      {
        time_sec: 0,
        scale: 1,
        translate_x: 0,
        translate_y: 0,
        border_radius: 0,
        crop_rect: { x: 0, y: 0, w: 1, h: 1 },
      },
      {
        time_sec: 2,
        scale: 0.6,
        translate_x: -0.25,
        translate_y: 0.05,
        border_radius: 24,
        crop_rect: { x: 0.2, y: 0.1, w: 0.6, h: 0.8 },
      },
    ];

    const mid = interpolateFramingAt(kfs, 1);
    expect(mid.active).toBe(true);
    expect(mid.scale).toBeCloseTo(0.8, 5);
    expect(mid.translateX).toBeCloseTo(-0.125, 5);
    expect(mid.translateY).toBeCloseTo(0.025, 5);
    expect(mid.borderRadius).toBeCloseTo(12, 5);
    expect(mid.cropRect?.x).toBeCloseTo(0.1, 5);
    expect(mid.cropRect?.y).toBeCloseTo(0.05, 5);
    expect(mid.cropRect?.w).toBeCloseTo(0.8, 5);
    expect(mid.cropRect?.h).toBeCloseTo(0.9, 5);

    const before = interpolateFramingAt(kfs, -1);
    expect(before.scale).toBe(1);
    expect(before.translateX).toBe(0);
    expect(before.borderRadius).toBe(0);

    const after = interpolateFramingAt(kfs, 5);
    expect(after.scale).toBe(0.6);
    expect(after.translateX).toBe(-0.25);
    expect(after.translateY).toBe(0.05);
    expect(after.borderRadius).toBe(24);
  });

  it('applies named easing (snake/camel/cubic-bezier) and falls back to linear for unknown easing', () => {
    const linear = interpolateFramingAt(
      [
        { time_sec: 0, scale: 1 },
        { time_sec: 2, scale: 0.5 },
      ],
      0.5,
    );
    expect(linear.scale).toBeCloseTo(0.875, 5);

    const eased = interpolateFramingAt(
      [
        { time_sec: 0, scale: 1, easing: 'ease_in_out' },
        { time_sec: 2, scale: 0.5 },
      ],
      0.5,
    );
    const easeInOut = EasingFunctions['ease-in-out'];
    expect(eased.scale).toBeCloseTo(1 + (0.5 - 1) * easeInOut(0.25), 5);
    expect(eased.scale).toBeGreaterThan(linear.scale);

    const camel = interpolateFramingAt(
      [
        { time_sec: 0, scale: 1, easing: 'easeInOut' },
        { time_sec: 2, scale: 0.5 },
      ],
      0.5,
    );
    expect(camel.scale).toBeCloseTo(eased.scale, 5);

    const bezier = interpolateFramingAt(
      [
        { time_sec: 0, scale: 1, easing: 'cubic-bezier(0.42, 0, 0.58, 1)' },
        { time_sec: 2, scale: 0.5 },
      ],
      0.5,
    );
    const bez = cubicBezierEase(0.25, { x1: 0.42, y1: 0, x2: 0.58, y2: 1 });
    expect(bezier.scale).toBeCloseTo(1 + (0.5 - 1) * bez, 5);

    const unknown = interpolateFramingAt(
      [
        { time_sec: 0, scale: 1, easing: 'definitely-not-an-easing' },
        { time_sec: 2, scale: 0.5 },
      ],
      0.5,
    );
    expect(unknown.scale).toBeCloseTo(linear.scale, 5);
  });

  it('resolves clip-local timing and resets identity for undefined/empty/dirty keyframes', () => {
    const clip = makeClip({
      id: 'framed-clip',
      kind: 'video',
      track_id: 'tr-0',
      start_sec: 2,
      duration_sec: 3,
      framing_keyframes: [
        { time_sec: 0, scale: 1, translate_x: 0, translate_y: 0 },
        { time_sec: 2, scale: 0.6, translate_x: -0.25, translate_y: 0.05 },
      ],
    });

    expect(resolveClipFraming(clip, 1).scale).toBe(1);
    expect(resolveClipFraming(clip, 3).scale).toBeCloseTo(0.8, 5);
    expect(resolveClipFraming(clip, 4).scale).toBeCloseTo(0.6, 5);

    const legacy = makeClip({ id: 'legacy', kind: 'video', track_id: 'tr-0' });
    expect(legacy.framing_keyframes).toBeUndefined();
    expect(resolveClipFraming(legacy, 1)).toEqual(IDENTITY_FRAMING);
    expect(interpolateFramingAt([], 1)).toEqual(IDENTITY_FRAMING);
    expect(interpolateFramingAt(null, 1)).toEqual(IDENTITY_FRAMING);
    expect(interpolateFramingAt('broken', 1)).toEqual(IDENTITY_FRAMING);

    const dirty = interpolateFramingAt(
      [
        { time_sec: 'bad', scale: 0.2 },
        { time_sec: 1, scale: 0 },
        { time_sec: 2.5, translate_x: 'oops' },
      ],
      1.5,
    );
    expect(dirty.active).toBe(true);
    expect(dirty.scale).toBe(1);
    expect(dirty.translateX).toBe(0);
    expect(dirty.translateY).toBe(0);
    expect(dirty.cropRect).toBeNull();
    expect(dirty.borderRadius).toBe(0);
  });
});

describe('compositor video framing_keyframes (M4 / F4.1)', () => {
  const FRAME = { fx: 0, fy: 0, fw: 960, fh: 540 };

  it('renders eased pan/scale/rounded crop, layers MG overlay independently, and resets standard clips to identity', () => {
    const recorder = makeRecorder();
    const mainCtx = recorder.makeContext(false);
    setPreviewLayerCache(
      new LayerCache({
        maxEntries: 64,
        createCanvas: (width, height) =>
          ({
            width,
            height,
            getContext: () => recorder.makeContext(true),
          }) as unknown as HTMLCanvasElement,
      }),
    );

    const video = readyVideoElement(1920, 1080);
    vi.spyOn(mediaManager, 'get').mockImplementation((assetId: string) => {
      if (assetId === 'th-asset' || assetId === 'std-asset') {
        return {
          url: `blob:${assetId}`,
          kind: 'video',
          videoEl: video,
          durationSec: 6,
          thumbnails: new Map(),
          thumbLru: [],
        };
      }
      return undefined;
    });

    const framedClip = makeClip({
      id: 'th-clip',
      kind: 'video',
      track_id: 'tr-0',
      asset_id: 'th-asset',
      start_sec: 0,
      duration_sec: 3,
      framing_keyframes: [
        {
          time_sec: 0,
          scale: 1,
          translate_x: 0,
          translate_y: 0,
          border_radius: 0,
          crop_rect: { x: 0, y: 0, w: 1, h: 1 },
        },
        {
          time_sec: 2,
          scale: 0.6,
          translate_x: -0.25,
          translate_y: 0.05,
          border_radius: 24,
          crop_rect: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
        },
      ],
    });
    const standardClip = makeClip({
      id: 'std-clip',
      kind: 'video',
      track_id: 'tr-0',
      asset_id: 'std-asset',
      start_sec: 3,
      duration_sec: 3,
    });
    const overlayClip = makeClip({
      id: 'overlay-clip',
      kind: 'animation',
      track_id: 'tr-1',
      asset_id: 'mg-overlay',
      start_sec: 0,
      duration_sec: 6,
      metadata: {
        mg_def: {
          animation_id: 'sidebar-overlay',
          width: 1920,
          height: 1080,
          duration_sec: 6,
          elements: [
            {
              type: 'text',
              content: 'SIDEBAR_CARD',
              x: 'center',
              y: 'center',
              font_size: 64,
              keyframes: [
                { time: 0, opacity: 1 },
                { time: 6, opacity: 1 },
              ],
            },
          ],
        },
      },
    });
    const timeline: Timeline = {
      ...createEmptyTimeline('tl-framing'),
      duration_sec: 6,
      tracks: [
        makeTrack('video', 0, [framedClip, standardClip]),
        makeTrack('animation', 1, [overlayClip]),
      ],
    };

    const sample = (t: number) => {
      recorder.commands.length = 0;
      getPreviewLayerCache().clear();
      compositeTimelineClips(mainCtx, timeline, t, FRAME, 1, undefined, false);
      return [...recorder.commands];
    };

    // t=0：identity 帧（scale=1, translate=0）与标准视频矩阵一致
    const commands0 = sample(0);
    const videoDraw0 = commands0.find((c) => c.op === 'drawImage' && c.layerCanvas);
    expect(videoDraw0).toBeDefined();
    expect(videoDraw0!.matrix).toEqual([1, 0, 0, 1, 480, 270]);
    const overlayAt0 = commands0.find(
      (c) => c.op === 'fillText' && c.args[0] === 'SIDEBAR_CARD',
    );
    expect(overlayAt0).toBeDefined();

    // t=1：scale 0.8，左移 -0.125 画幅宽，下移 +0.025 画幅高
    const commands1 = sample(1);
    const videoDraw1 = commands1.find((c) => c.op === 'drawImage' && c.layerCanvas);
    expect(videoDraw1).toBeDefined();
    expect(videoDraw1!.matrix[0]).toBeCloseTo(0.8, 5);
    expect(videoDraw1!.matrix[3]).toBeCloseTo(0.8, 5);
    expect(videoDraw1!.matrix[4]).toBeCloseTo(480 - 0.125 * 960, 2);
    expect(videoDraw1!.matrix[5]).toBeCloseTo(270 + 0.025 * 540, 2);

    // t=2：scale 0.6，侧移 -0.25 / +0.05，圆角 24px（折算本地半径 40），源裁切 0.8x0.8
    const commands2 = sample(2);
    const videoDraw2 = commands2.find((c) => c.op === 'drawImage' && c.layerCanvas);
    expect(videoDraw2).toBeDefined();
    expect(videoDraw2!.matrix[0]).toBeCloseTo(0.6, 5);
    expect(videoDraw2!.matrix[3]).toBeCloseTo(0.6, 5);
    expect(videoDraw2!.matrix[4]).toBeCloseTo(480 - 0.25 * 960, 2);
    expect(videoDraw2!.matrix[5]).toBeCloseTo(270 + 0.05 * 540, 2);

    const rounded = commands2.filter((c) => c.op === 'roundRect' && c.layerCanvas);
    expect(rounded.length).toBeGreaterThan(0);
    expect(rounded[0].args[4]).toBeCloseTo(40, 3);
    expect(rounded[0].args[2]).toBeCloseTo(960, 1);
    expect(rounded[0].args[3]).toBeCloseTo(540, 1);
    expect(commands2.some((c) => c.op === 'clip' && c.layerCanvas)).toBe(true);

    // src 裁切：0.1/0.1/0.8/0.8 of 1920x1080 = 192,108,1536,864；dest 以中心原点绘制
    expect(videoDraw2!.args.slice(1, 5).map(Number)).toEqual([192, 108, 1536, 864]);
    expect(videoDraw2!.args.slice(5, 9).map(Number)).toEqual([-480, -270, 960, 540]);

    // 动画叠加层绘制在视频层之后，且不受视频 framing 缩放影响
    const overlayIndex = commands2.findIndex(
      (c) => c.op === 'fillText' && c.args[0] === 'SIDEBAR_CARD',
    );
    const videoBlitIndex = commands2.findIndex((c) => c.op === 'drawImage' && !c.layerCanvas);
    expect(overlayIndex).toBeGreaterThan(-1);
    expect(videoBlitIndex).toBeGreaterThan(-1);
    expect(overlayIndex).toBeGreaterThan(videoBlitIndex);
    // 叠加层只携带自身设计分辨率缩放（1920→960 的 0.5），不跟随视频 framing 的 0.6
    expect(commands2[overlayIndex].matrix).toEqual(overlayAt0!.matrix);
    expect(commands2[overlayIndex].matrix[0]).toBeCloseTo(0.5, 5);
    expect(commands2[overlayIndex].matrix[3]).toBeCloseTo(0.5, 5);

    // 后续 standard video clip 复位 identity（scale=1 / translate 0 / 无圆角）
    const commandsStd = sample(4);
    const stdDraw = commandsStd.filter((c) => c.op === 'drawImage' && c.layerCanvas);
    expect(stdDraw).toHaveLength(1);
    expect(stdDraw[0].matrix).toEqual([1, 0, 0, 1, 480, 270]);
    expect(stdDraw[0].args.slice(1, 5).map(Number)).toEqual([0, 0, 1920, 1080]);
    expect(stdDraw[0].args.slice(5, 9).map(Number)).toEqual([-480, -270, 960, 540]);
    expect(commandsStd.some((c) => c.op === 'roundRect')).toBe(false);

    // 显式空 framing_keyframes 也保持 identity
    standardClip.framing_keyframes = [];
    const commandsEmpty = sample(4);
    const emptyDraw = commandsEmpty.find((c) => c.op === 'drawImage' && c.layerCanvas);
    expect(emptyDraw).toBeDefined();
    expect(emptyDraw!.matrix).toEqual([1, 0, 0, 1, 480, 270]);
  });
});


it('resolves legacy metadata framing when top-level frames are absent or empty', () => {
  const clip = createDefaultClip({ id: 'legacy-frame', track_id: 'video', kind: 'video', start_sec: 5, duration_sec: 3,
    metadata: { framing_keyframes: [{ time_sec: 0, scale: 0.8, translate_x: 0.2 }] },
  });
  expect(resolveClipFraming(clip, 6)).toMatchObject({ active: true, scale: 0.8, translateX: 0.2 });
  expect(resolveClipFraming({ ...clip, framing_keyframes: [] }, 6)).toMatchObject({ scale: 0.8 });
  expect(resolveClipFraming({ ...clip, framing_keyframes: [{ time_sec: 0, scale: 1.2 }] }, 6))
    .toMatchObject({ scale: 1.2 });
});
