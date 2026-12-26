// @vitest-environment jsdom
/**
 * M3 / F3.1 纯动画（无 video 轨）实时预览与导出快照回归：
 * - style_bible / 项目底色 + 多层 MGDef / text / audio 时间线可正常渲染与暂停 seek；
 * - 导出快照只等待真正的 video 片段，不对 animation / text / audio 请求视频帧；
 * - 快照底色与实时预览一致并正常触发下载。
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
}));

import { PreviewPanel } from './PreviewPanel';
import {
  DEFAULT_PREVIEW_BACKGROUND,
  resolveTimelineBackgroundColor,
} from './engine/compositor';
import {
  LayerCache,
  getPreviewLayerCache,
  setPreviewLayerCache,
} from './layerCache';
import { resetMgFidelity } from './mgFidelity';
import { clearMgImageCache } from './mgRenderer';
import { useOverlayStore } from './motionSpecOverlay/overlayStore';
import { mediaManager } from '@/services/media/mediaManager';
import { usePreviewStore } from '@/stores/previewStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTimelineStore } from '@/stores/timelineStore';
import {
  createDefaultClip,
  createEmptyTimeline,
  type Clip,
  type ClipKind,
  type Timeline,
  type Track,
} from '@/types/timeline';

interface RecordedEvent {
  tag: string;
  op: string;
  args: unknown[];
  fillStyle?: unknown;
  strokeStyle?: unknown;
  font?: string;
}

const events: RecordedEvent[] = [];
const canvasContexts: Array<{
  canvas: HTMLCanvasElement;
  tag: string;
  events: RecordedEvent[];
}> = [];
let ctxSeq = 0;
let clickedLink: HTMLAnchorElement | null = null;
let dataUrlCanvas: HTMLCanvasElement | null = null;

function rememberClickedLink(link: HTMLAnchorElement) {
  clickedLink = link;
}

function rememberDataUrlCanvas(canvas: HTMLCanvasElement) {
  dataUrlCanvas = canvas;
}

function createFakeContext(canvas: HTMLCanvasElement, tag: string) {
  const localEvents: RecordedEvent[] = [];
  const state: Record<string, unknown> = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalAlpha: 1,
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
    canvas,
  };
  const record = (op: string, args: unknown[]) => {
    const ev: RecordedEvent = {
      tag,
      op,
      args,
      fillStyle: state.fillStyle,
      strokeStyle: state.strokeStyle,
      font: String(state.font),
    };
    localEvents.push(ev);
    events.push(ev);
  };
  const methods: Record<string, unknown> = {
    save: () => {},
    restore: () => {},
    translate: () => {},
    scale: () => {},
    rotate: () => {},
    setTransform: () => {},
    clearRect: () => {},
    beginPath: () => {},
    closePath: () => {},
    rect: () => {},
    roundRect: () => {},
    clip: () => {},
    fill: () => {},
    stroke: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    arcTo: () => {},
    ellipse: () => {},
    bezierCurveTo: () => {},
    setLineDash: () => {},
    strokeRect: () => {},
    fillRect: (...args: unknown[]) => record('fillRect', args),
    strokeText: (...args: unknown[]) => record('strokeText', args),
    fillText: (...args: unknown[]) => record('fillText', args),
    drawImage: (...args: unknown[]) => record('drawImage', args),
    measureText: (text: string) => ({ width: String(text).length * 10 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
  };
  Object.assign(state, methods);
  return {
    ctx: state as unknown as CanvasRenderingContext2D,
    localEvents,
  };
}

function fakeLayerCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = {
    width,
    height,
    getContext: () =>
      createFakeContext({ width, height } as unknown as HTMLCanvasElement, 'layer').ctx,
  };
  return canvas as unknown as HTMLCanvasElement;
}

function makeClip(
  overrides: Partial<Clip> & { id: string; kind: ClipKind; track_id: string },
): Clip {
  return createDefaultClip({
    start_sec: 0,
    duration_sec: 4,
    ...overrides,
  });
}

function makeTrack(
  kind: ClipKind,
  index: number,
  clips: Clip[],
  metadata?: Record<string, unknown>,
): Track {
  return {
    id: `tr-${index}`,
    name: `${kind}-${index}`,
    kind,
    index,
    locked: false,
    muted: false,
    clips,
    metadata,
  };
}

function textMgDef(animationId: string, durationSec: number, content: string) {
  return {
    animation_id: animationId,
    width: 1920,
    height: 1080,
    duration_sec: durationSec,
    elements: [
      {
        type: 'text',
        content,
        x: 'center',
        y: 'center',
        font_size: 64,
        keyframes: [
          { time: 0, opacity: 1 },
          { time: durationSec, opacity: 1 },
        ],
      },
    ],
  };
}

function buildPureAnimationTimeline(): Timeline {
  return {
    ...createEmptyTimeline('tl-pure-bg'),
    width: 1920,
    height: 1080,
    fps: 30,
    duration_sec: 8,
    tracks: [
      makeTrack(
        'animation',
        0,
        [
          makeClip({
            id: 'pa-bg',
            kind: 'animation',
            track_id: 'tr-0',
            asset_id: 'mg-bg-1',
            duration_sec: 8,
            metadata: {
              layer: 'bg_anim',
              mg_def: textMgDef('pa-bg-spec', 8, 'LAYER_BG'),
            },
          }),
        ],
        { layer: 'bg_anim' },
      ),
      makeTrack(
        'animation',
        1,
        ['纯动画主层前半', '纯动画主层后半'].map((content, index) =>
          makeClip({
            id: `pa-main-${index}`,
            kind: 'animation',
            track_id: 'tr-1',
            asset_id: `mg-main-${index}`,
            start_sec: index * 4,
            duration_sec: 4,
            metadata: {
              layer: 'main_anim',
              mg_def: textMgDef(`pa-main-spec-${index}`, 4, content),
            },
          }),
        ),
        { layer: 'main_anim' },
      ),
      makeTrack(
        'animation',
        2,
        [
          makeClip({
            id: 'pa-accent',
            kind: 'animation',
            track_id: 'tr-2',
            asset_id: 'mg-accent-1',
            duration_sec: 8,
            metadata: {
              layer: 'accent_anim',
              mg_def: textMgDef('pa-accent-spec', 8, 'LAYER_ACCENT'),
            },
          }),
        ],
        { layer: 'accent_anim' },
      ),
      makeTrack('text', 3, [
        makeClip({
          id: 'pa-text',
          kind: 'text',
          track_id: 'tr-3',
          duration_sec: 8,
          text: '纯动画文字轨',
          font_color: '#111111',
          font_size: 48,
        }),
      ]),
      makeTrack('audio', 4, [
        makeClip({
          id: 'pa-audio',
          kind: 'audio',
          track_id: 'tr-4',
          asset_id: 'aud-1',
          duration_sec: 8,
        }),
      ]),
    ],
    metadata: {
      mode: 'full_animation',
      style_bible: {
        palette: { background: '#f5efe6', primary: '#1e293b', accent: '#38bdf8' },
        typography: { font_family: 'sans-serif' },
      },
    },
  };
}

beforeEach(() => {
  events.length = 0;
  canvasContexts.length = 0;
  ctxSeq = 0;
  clickedLink = null;
  dataUrlCanvas = null;

  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  if (typeof globalThis.Path2D === 'undefined') {
    vi.stubGlobal(
      'Path2D',
      class {
        d: string;
        constructor(d = '') {
          this.d = d;
        }
      },
    );
  }

  const ctxByCanvas = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    let existing = ctxByCanvas.get(this);
    if (!existing) {
      const tag = `canvas#${ctxSeq++}`;
      const fake = createFakeContext(this, tag);
      existing = fake.ctx;
      ctxByCanvas.set(this, existing);
      canvasContexts.push({ canvas: this, tag, events: fake.localEvents });
    }
    return existing as never;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext);

  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    rememberDataUrlCanvas(this);
    return 'data:image/png;base64,iVBORw0KGgo=';
  });

  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 960,
    height: 540,
    top: 0,
    left: 0,
    right: 960,
    bottom: 540,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    rememberClickedLink(this);
  });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});

  setPreviewLayerCache(
    new LayerCache({
      maxEntries: 32,
      createCanvas: (width, height) => fakeLayerCanvas(width, height),
    }),
  );
  resetMgFidelity();
  clearMgImageCache();
  mediaManager.clear();
  useOverlayStore.getState().clear();
  useSettingsStore.setState({ previewContinuousPlayback: true });
  usePreviewStore.setState({
    isPlaying: false,
    currentTimeSec: 0,
    durationSec: 8,
    fps: 30,
    zoomLevel: 1,
    playbackSpeed: 1,
    shuttleSpeed: 0,
    showSafeArea: false,
  });
  useTimelineStore.getState().setTimeline(createEmptyTimeline('tl-init'));
});

afterEach(() => {
  cleanup();
  mediaManager.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setPreviewLayerCache(new LayerCache({ maxEntries: 48 }));
  resetMgFidelity();
  clearMgImageCache();
  useOverlayStore.getState().clear();
});

describe('resolveTimelineBackgroundColor (M3 / F3.1)', () => {
  it('prefers style_bible.palette.background, then project metadata, then bg_anim mg_def, then default', () => {
    const withBgAnim: Timeline = {
      ...createEmptyTimeline('tl-bg'),
      tracks: [
        makeTrack(
          'animation',
          0,
          [
            makeClip({
              id: 'bg',
              kind: 'animation',
              track_id: 'tr-0',
              metadata: {
                layer: 'bg_anim',
                mg_def: {
                  elements: [
                    {
                      type: 'bg',
                      background: '#102030',
                      keyframes: [
                        { time: 0, opacity: 1 },
                        { time: 4, opacity: 1 },
                      ],
                    },
                  ],
                },
              },
            }),
          ],
          { layer: 'bg_anim' },
        ),
      ],
    };

    expect(
      resolveTimelineBackgroundColor({
        ...withBgAnim,
        metadata: {
          background_color: '#111111',
          style_bible: { palette: { background: '#f5efe6' } },
        },
      }),
    ).toBe('#f5efe6');

    expect(
      resolveTimelineBackgroundColor({
        ...withBgAnim,
        metadata: { background_color: '#345678' },
      }),
    ).toBe('#345678');

    expect(resolveTimelineBackgroundColor(withBgAnim)).toBe('#102030');

    const styleOnly: Timeline = {
      ...createEmptyTimeline('tl-style-bg'),
      tracks: [
        makeTrack(
          'animation',
          0,
          [
            makeClip({
              id: 'bg-style',
              kind: 'animation',
              track_id: 'tr-0',
              metadata: { mg_def: { elements: [], style: { background: '#223344' } } },
            }),
          ],
          { layer: 'bg_anim' },
        ),
      ],
    };
    expect(resolveTimelineBackgroundColor(styleOnly)).toBe('#223344');

    expect(resolveTimelineBackgroundColor(createEmptyTimeline('tl-default'))).toBe(
      DEFAULT_PREVIEW_BACKGROUND,
    );
  });

  it('selects the active bg_anim clip color and safely falls back on dirty/transparent colors', () => {
    const perScene: Timeline = {
      ...createEmptyTimeline('tl-bg-scenes'),
      tracks: [
        makeTrack(
          'animation',
          0,
          [
            makeClip({
              id: 'bg-a',
              kind: 'animation',
              track_id: 'tr-0',
              start_sec: 0,
              duration_sec: 4,
              metadata: {
                layer: 'bg_anim',
                mg_def: {
                  elements: [
                    {
                      type: 'bg',
                      background: '#121212',
                      keyframes: [
                        { time: 0, opacity: 1 },
                        { time: 4, opacity: 1 },
                      ],
                    },
                  ],
                },
              },
            }),
            makeClip({
              id: 'bg-b',
              kind: 'animation',
              track_id: 'tr-0',
              start_sec: 4,
              duration_sec: 4,
              metadata: {
                layer: 'bg_anim',
                mg_def: {
                  elements: [
                    {
                      type: 'bg',
                      background: '#343434',
                      keyframes: [
                        { time: 0, opacity: 1 },
                        { time: 4, opacity: 1 },
                      ],
                    },
                  ],
                },
              },
            }),
          ],
          { layer: 'bg_anim' },
        ),
      ],
    };
    expect(resolveTimelineBackgroundColor(perScene, 1)).toBe('#121212');
    expect(resolveTimelineBackgroundColor(perScene, 5)).toBe('#343434');

    const dirty: Timeline = {
      ...createEmptyTimeline('tl-dirty-bg'),
      metadata: {
        style_bible: { palette: { background: { name: 'not-a-color' } } },
        background_color: 'transparent',
      },
      tracks: [
        makeTrack(
          'animation',
          0,
          [
            makeClip({
              id: 'dirty-bg',
              kind: 'animation',
              track_id: 'tr-0',
              metadata: {
                layer: 'bg_anim',
                mg_def: { elements: [{ type: 'bg', background: 'url(evil)' }] },
              },
            }),
          ],
          { layer: 'bg_anim' },
        ),
      ],
    };
    expect(resolveTimelineBackgroundColor(dirty)).toBe(DEFAULT_PREVIEW_BACKGROUND);
  });
});

describe('PreviewPanel pure-animation standalone mode (M3 / F3.1)', () => {
  it('renders style_bible background + multi-layer MGDef, seeks cleanly, and exports snapshot without requesting video frames', async () => {
    const pureAnimTl = buildPureAnimationTimeline();
    useTimelineStore.getState().setTimeline(pureAnimTl);
    usePreviewStore.setState({
      currentTimeSec: 1.5,
      durationSec: 8.0,
      isPlaying: false,
    });

    render(<PreviewPanel />);

    // 主画布按 style_bible 底色填充画幅（不再硬编码 #0E101A）
    const mainEntry = canvasContexts.find(
      (entry) =>
        entry.canvas.isConnected
        && entry.events.some(
          (ev) => ev.op === 'fillRect' && ev.fillStyle === '#08090F',
        ),
    );
    expect(mainEntry).toBeTruthy();
    const mainFillEvents = mainEntry!.events.filter((ev) => ev.op === 'fillRect');
    expect(
      mainFillEvents.map((ev) => ({ fillStyle: ev.fillStyle, args: ev.args })),
    ).toContainEqual({
      fillStyle: '#f5efe6',
      args: [
        expect.closeTo(28.444, 1),
        expect.closeTo(16, 1),
        expect.closeTo(903.111, 1),
        expect.closeTo(508, 1),
      ],
    });
    expect(mainFillEvents.some((ev) => ev.fillStyle === '#0E101A')).toBe(false);

    // 多层 MGDef 按轨序绘制；text 轨跟随；不出现空时间线提示
    const fillTexts = events
      .filter((ev) => ev.op === 'fillText')
      .map((ev) => String(ev.args[0]));
    const iBg = fillTexts.indexOf('LAYER_BG');
    const iMain = fillTexts.indexOf('纯动画主层前半');
    const iAccent = fillTexts.indexOf('LAYER_ACCENT');
    const iText = fillTexts.indexOf('纯动画文字轨');
    expect(iBg).toBeGreaterThanOrEqual(0);
    expect(iMain).toBeGreaterThan(iBg);
    expect(iAccent).toBeGreaterThan(iMain);
    expect(iText).toBeGreaterThan(iAccent);
    expect(fillTexts.some((text) => text.includes('空'))).toBe(false);

    // 暂停态 seek：切到后半段只渲染第二个主层片段
    events.length = 0;
    getPreviewLayerCache().clear();
    act(() => usePreviewStore.getState().setCurrentTime(5.5));
    await waitFor(() => {
      const scrubbed = events
        .filter((ev) => ev.op === 'fillText')
        .map((ev) => String(ev.args[0]));
      expect(scrubbed).toContain('纯动画主层后半');
      expect(scrubbed).not.toContain('纯动画主层前半');
    });

    // 导出快照：无 video 轨时不得对 animation/text/audio 请求视频帧，正常触发下载
    const prepareSpy = vi.spyOn(mediaManager, 'prepareFrameAt');
    const seekWaitSpy = vi.spyOn(mediaManager, 'seekVideoAndWait');
    const controls = screen.getByTestId('preview-controls');
    const snapBtn = controls.querySelector('button svg.lucide-camera')?.closest('button');
    expect(snapBtn).toBeTruthy();
    fireEvent.click(snapBtn as HTMLButtonElement);

    await waitFor(() => expect(clickedLink).toBeTruthy());
    expect(prepareSpy).toHaveBeenCalledTimes(1);
    expect(prepareSpy).toHaveBeenCalledWith([], expect.closeTo(5.5, 3));
    expect(seekWaitSpy).not.toHaveBeenCalled();
    expect(clickedLink?.download).toBe('frame_5500.png');
    expect(clickedLink?.href).toContain('data:image/png;base64,');

    // 离屏快照底色与实时预览一致，且绘制了当前时刻的 MGDef 内容
    expect(dataUrlCanvas).toBeTruthy();
    expect(dataUrlCanvas?.width).toBe(1920);
    expect(dataUrlCanvas?.height).toBe(1080);
    const offscreenEntry = canvasContexts.find((entry) => entry.canvas === dataUrlCanvas);
    expect(offscreenEntry).toBeTruthy();
    const offEvents = offscreenEntry!.events;
    expect(
      offEvents.some(
        (ev) =>
          ev.op === 'fillRect'
          && ev.fillStyle === '#f5efe6'
          && ev.args[0] === 0
          && ev.args[1] === 0
          && ev.args[2] === 1920
          && ev.args[3] === 1080,
      ),
    ).toBe(true);
    expect(
      offEvents.some(
        (ev) => ev.op === 'fillText' && String(ev.args[0]) === '纯动画主层后半',
      ),
    ).toBe(true);
  });

  it('still requests frame readiness only for visible video clips in mixed video + animation timelines', async () => {
    const mixedTl: Timeline = {
      ...createEmptyTimeline('tl-mixed'),
      width: 1280,
      height: 720,
      fps: 30,
      duration_sec: 4,
      tracks: [
        makeTrack('video', 0, [
          makeClip({
            id: 'v1',
            kind: 'video',
            track_id: 'tr-0',
            asset_id: 'asset-v1',
            duration_sec: 4,
          }),
        ]),
        makeTrack('animation', 1, [
          makeClip({
            id: 'mg1',
            kind: 'animation',
            track_id: 'tr-1',
            asset_id: 'mg-only-1',
            duration_sec: 4,
            metadata: {
              mg_def: textMgDef('mixed-mg', 4, 'MIXED_MG'),
            },
          }),
        ]),
        makeTrack('audio', 2, [
          makeClip({
            id: 'aud1',
            kind: 'audio',
            track_id: 'tr-2',
            asset_id: 'aud-only-1',
            duration_sec: 4,
          }),
        ]),
      ],
    };
    useTimelineStore.getState().setTimeline(mixedTl);
    usePreviewStore.setState({ currentTimeSec: 1.5, durationSec: 4, isPlaying: false });
    const prepareSpy = vi
      .spyOn(mediaManager, 'prepareFrameAt')
      .mockResolvedValue({ ready: true, missing: [] });

    render(<PreviewPanel />);
    const controls = screen.getByTestId('preview-controls');
    const snapBtn = controls.querySelector('button svg.lucide-camera')?.closest('button');
    expect(snapBtn).toBeTruthy();
    fireEvent.click(snapBtn as HTMLButtonElement);

    await waitFor(() => expect(clickedLink).toBeTruthy());
    expect(prepareSpy).toHaveBeenCalledTimes(1);
    const requested = prepareSpy.mock.calls[0][0] as Array<{ asset_id?: string; kind?: string }>;
    expect(requested.map((clip) => clip.asset_id)).toEqual(['asset-v1']);
    expect(requested.every((clip) => clip.kind === 'video')).toBe(true);
  });
});
