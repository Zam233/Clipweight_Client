// @vitest-environment jsdom
/**
 * Frontend Animation E2E Integration Suite
 *
 * Covers PROJECT.md Features & Invariants:
 *  - Suite 1 (M0): Feature #14 — mgRenderer / mgLayout / mgDomPlan / MotionSpecOverlay / compositor / mgFidelity
 *  - Suite 2 (M1, progressively gated): Feature #16 — MGDef v2 primitives (svg_path, counter, clip_wipe, backdrop_card, group, camera) & parity
 *  - Suite 3 (M1, progressively gated): Feature #19 — 4-track bg_anim < main_anim < accent_anim < caption Z-order & duration_sec > 6s
 *  - Suite 4 (M3, progressively gated): Feature #24 — Pure-animation standalone mode (video_segments == []) in <PreviewPanel />
 *  - Suite 5 (M4, progressively gated): Feature #27 — Talking-head framing_keyframes interpolation in compositor.ts
 *  - Suite 6 (M0): Security Invariant #22 — Zero mg_html execution & external http/https image URL blocking
 */
import React, { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
}));

import { PreviewPanel, compositeTimelineClips } from './PreviewPanel';
import { MotionSpecOverlay } from './motionSpecOverlay/MotionSpecOverlay';
import { anchorCss, safeImageSrc, transformCss } from './motionSpecOverlay/mgLayout';
import { buildOverlayPlan } from './motionSpecOverlay/mgDomPlan';
import { useOverlayStore } from './motionSpecOverlay/overlayStore';
import {
  MG_ELEMENT_TYPES,
  analyzeMgFidelity,
  clearMgImageCache,
  drawMgFrame,
  emptyFidelity,
  fidelityHasIssue,
  onMgImageLoad,
  resolveElementProps,
  type MgSpec,
} from './mgRenderer';
import { reportMgFidelity, resetMgFidelity, useMgFidelityStore } from './mgFidelity';
import { LayerCache, getPreviewLayerCache, setPreviewLayerCache } from './layerCache';
import { createFramePerf } from './perf';
import { mediaManager } from '@/services/media/mediaManager';
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import {
  createDefaultClip,
  createEmptyTimeline,
  type Clip,
  type ClipKind,
  type Timeline,
  type Track,
} from '@/types/timeline';

type Matrix2D = [number, number, number, number, number, number];

export interface DrawCommand {
  op:
    | 'fillRect'
    | 'strokeRect'
    | 'clearRect'
    | 'fillText'
    | 'strokeText'
    | 'fill'
    | 'stroke'
    | 'clip'
    | 'drawImage'
    | 'rect'
    | 'roundRect'
    | 'arc'
    | 'ellipse'
    | 'moveTo'
    | 'lineTo'
    | 'bezierCurveTo'
    | 'arcTo'
    | 'createLinearGradient';
  args: unknown[];
  layerCanvas: boolean;
  alpha: number;
  fillStyle: unknown;
  strokeStyle: unknown;
  filter: string;
  font: string;
  lineWidth: number;
  lineJoin: string;
  compositeOp: string;
  matrix: Matrix2D;
}

export interface RecordedClipRect {
  x: number;
  y: number;
  w: number;
  h: number;
  matrix: Matrix2D;
  layerCanvas: boolean;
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

interface SavedState {
  matrix: Matrix2D;
  globalAlpha: number;
  fillStyle: unknown;
  strokeStyle: unknown;
  filter: string;
  font: string;
  lineWidth: number;
  lineJoin: string;
  globalCompositeOperation: string;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}

interface RecordingHarness {
  mainCtx: CanvasRenderingContext2D;
  commands: DrawCommand[];
  clipRects: RecordedClipRect[];
  gradients: Array<{ args: unknown[]; stops: Array<[number, string]> }>;
  makeContext: (layerCanvas: boolean) => CanvasRenderingContext2D;
  resetLogs: () => void;
}

function createRecordingCanvasHarness(): RecordingHarness {
  const commands: DrawCommand[] = [];
  const clipRects: RecordedClipRect[] = [];
  const gradients: Array<{ args: unknown[]; stops: Array<[number, string]> }> = [];

  const makeContext = (layerCanvas: boolean): CanvasRenderingContext2D => {
    let matrix: Matrix2D = [1, 0, 0, 1, 0, 0];
    const stack: SavedState[] = [];
    let lastRect: [number, number, number, number] | null = null;

    const state: Record<string, unknown> = {
      globalAlpha: 1,
      fillStyle: '#000000',
      strokeStyle: '#000000',
      filter: 'none',
      font: '10px sans-serif',
      lineWidth: 1,
      lineJoin: 'miter',
      globalCompositeOperation: 'source-over',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      canvas: { width: 1920, height: 1080, clientWidth: 960, clientHeight: 540 },
    };

    const record = (op: DrawCommand['op'], args: unknown[]) => {
      commands.push({
        op,
        args,
        layerCanvas,
        alpha: state.globalAlpha as number,
        fillStyle: state.fillStyle,
        strokeStyle: state.strokeStyle,
        filter: String(state.filter ?? 'none'),
        font: String(state.font ?? ''),
        lineWidth: Number(state.lineWidth ?? 1),
        lineJoin: String(state.lineJoin ?? 'miter'),
        compositeOp: String(state.globalCompositeOperation ?? 'source-over'),
        matrix: [...matrix] as Matrix2D,
      });
    };

    const methods: Record<string, unknown> = {
      save: () => {
        stack.push({
          matrix: [...matrix] as Matrix2D,
          globalAlpha: state.globalAlpha as number,
          fillStyle: state.fillStyle,
          strokeStyle: state.strokeStyle,
          filter: String(state.filter ?? 'none'),
          font: String(state.font ?? ''),
          lineWidth: Number(state.lineWidth ?? 1),
          lineJoin: String(state.lineJoin ?? 'miter'),
          globalCompositeOperation: String(state.globalCompositeOperation ?? 'source-over'),
          shadowColor: String(state.shadowColor ?? 'transparent'),
          shadowBlur: Number(state.shadowBlur ?? 0),
          shadowOffsetX: Number(state.shadowOffsetX ?? 0),
          shadowOffsetY: Number(state.shadowOffsetY ?? 0),
        });
      },
      restore: () => {
        const top = stack.pop();
        if (!top) return;
        matrix = top.matrix;
        state.globalAlpha = top.globalAlpha;
        state.fillStyle = top.fillStyle;
        state.strokeStyle = top.strokeStyle;
        state.filter = top.filter;
        state.font = top.font;
        state.lineWidth = top.lineWidth;
        state.lineJoin = top.lineJoin;
        state.globalCompositeOperation = top.globalCompositeOperation;
        state.shadowColor = top.shadowColor;
        state.shadowBlur = top.shadowBlur;
        state.shadowOffsetX = top.shadowOffsetX;
        state.shadowOffsetY = top.shadowOffsetY;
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
      getTransform: () => ({
        a: matrix[0],
        b: matrix[1],
        c: matrix[2],
        d: matrix[3],
        e: matrix[4],
        f: matrix[5],
      }),
      beginPath: () => {
        lastRect = null;
      },
      closePath: () => {},
      setLineDash: () => {},
      rect: (x: number, y: number, w: number, h: number) => {
        lastRect = [x, y, w, h];
        record('rect', [x, y, w, h]);
      },
      roundRect: (...args: unknown[]) => record('roundRect', args),
      arc: (...args: unknown[]) => record('arc', args),
      ellipse: (...args: unknown[]) => record('ellipse', args),
      moveTo: (...args: unknown[]) => record('moveTo', args),
      lineTo: (...args: unknown[]) => record('lineTo', args),
      bezierCurveTo: (...args: unknown[]) => record('bezierCurveTo', args),
      arcTo: (...args: unknown[]) => record('arcTo', args),
      clip: (...args: unknown[]) => {
        record('clip', args);
        if (lastRect) {
          clipRects.push({
            x: lastRect[0],
            y: lastRect[1],
            w: lastRect[2],
            h: lastRect[3],
            matrix: [...matrix] as Matrix2D,
            layerCanvas,
          });
        }
      },
      fillRect: (...args: unknown[]) => record('fillRect', args),
      strokeRect: (...args: unknown[]) => record('strokeRect', args),
      clearRect: (...args: unknown[]) => record('clearRect', args),
      fill: (...args: unknown[]) => record('fill', args),
      stroke: (...args: unknown[]) => record('stroke', args),
      fillText: (...args: unknown[]) => record('fillText', args),
      strokeText: (...args: unknown[]) => record('strokeText', args),
      drawImage: (...args: unknown[]) => record('drawImage', args),
      measureText: (text: string) => ({ width: String(text).length * 10 }),
      createLinearGradient: (...args: unknown[]) => {
        const grad = {
          args,
          stops: [] as Array<[number, string]>,
          addColorStop: (pos: number, color: string) => {
            grad.stops.push([pos, color]);
          },
        };
        gradients.push(grad);
        record('createLinearGradient', args);
        return grad;
      },
    };

    Object.assign(state, methods);
    return state as unknown as CanvasRenderingContext2D;
  };

  const mainCtx = makeContext(false);
  return {
    mainCtx,
    commands,
    clipRects,
    gradients,
    makeContext,
    resetLogs: () => {
      commands.length = 0;
      clipRects.length = 0;
      gradients.length = 0;
    },
  };
}

class MockResizeObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}

class MockPath2D {
  d: string;
  constructor(d = '') {
    this.d = d;
  }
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

function makeClip(overrides: Partial<Clip> & { id: string; kind: ClipKind; track_id: string }): Clip {
  return createDefaultClip({
    start_sec: 0,
    duration_sec: 4,
    ...overrides,
  });
}

function makeTrack(kind: ClipKind, index: number, clips: Clip[], metadata?: Record<string, unknown>): Track {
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

function requireMilestoneFeature(
  ctx: { skip: () => void; task?: { meta?: object } },
  milestone: string,
  ready: boolean,
  reason: string,
): void {
  if (!ready && process.env.CLIPWRIGHT_E2E_REQUIRE_ALL_MILESTONES !== '1') {
    if (ctx.task?.meta) {
      (ctx.task.meta as Record<string, unknown>).skipReason = `[${milestone}] pending: ${reason}`;
    }
    ctx.skip();
  }
}

function assertValidMgDefV2Invariants(spec: MgSpec): void {
  expect(spec.animation_id).toBeTruthy();
  expect(typeof spec.duration_sec).toBe('number');
  expect((spec.duration_sec ?? 0) > 0).toBe(true);
  const dur = spec.duration_sec ?? 0;
  expect(Array.isArray(spec.elements) && spec.elements.length > 0).toBe(true);

  const checkElements = (elements: Array<Record<string, unknown>>) => {
    for (const el of elements) {
      const kfs = el.keyframes as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(kfs) && kfs.length > 0) {
        expect(kfs[0].time).toBe(0);
        expect(kfs[kfs.length - 1].time).toBe(dur);
        for (let i = 1; i < kfs.length; i += 1) {
          expect(Number(kfs[i].time)).toBeGreaterThan(Number(kfs[i - 1].time));
        }
      }
      if (Array.isArray(el.children)) {
        checkElements(el.children as Array<Record<string, unknown>>);
      }
    }
  };
  checkElements((spec.elements ?? []) as Array<Record<string, unknown>>);
}

let harness: RecordingHarness;

beforeEach(() => {
  harness = createRecordingCanvasHarness();
  vi.stubGlobal('ResizeObserver', MockResizeObserver);
  if (typeof globalThis.Path2D === 'undefined') {
    vi.stubGlobal('Path2D', MockPath2D);
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => harness.makeContext(false)) as unknown as typeof HTMLCanvasElement.prototype.getContext,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,iVBORw0KGgo=');
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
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
  setPreviewLayerCache(
    new LayerCache({
      maxEntries: 64,
      createCanvas: (w, h) => ({
        width: w,
        height: h,
        getContext: () => harness.makeContext(true),
      }) as unknown as HTMLCanvasElement,
    }),
  );
  resetMgFidelity();
  clearMgImageCache();
  mediaManager.clear();
  useOverlayStore.getState().clear();
  useProjectStore.setState({ projectId: 'proj-e2e' });
  useSettingsStore.setState({ previewContinuousPlayback: true });
  usePreviewStore.setState({
    isPlaying: false,
    currentTimeSec: 0,
    durationSec: 10,
    fps: 30,
    zoomLevel: 1,
    playbackSpeed: 1,
    shuttleSpeed: 0,
    showSafeArea: false,
  });
  useTimelineStore.getState().setTimeline(createEmptyTimeline('tl-e2e'));
  delete (window as unknown as { __MG_HTML_RAN__?: unknown }).__MG_HTML_RAN__;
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
  delete (window as unknown as { __MG_HTML_RAN__?: unknown }).__MG_HTML_RAN__;
});

describe('Suite 1 (M0): Feature #14 — mgRenderer, mgLayout, mgDomPlan, MotionSpecOverlay, compositor & mgFidelity', () => {
  it('offsets clip_inset by resolved (ex, ey) and computes text_gradient after resolveAnchor', () => {
    const spec: MgSpec = {
      animation_id: 'f14-clip-grad',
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
          text_gradient: true,
          background: 'linear-gradient(90deg, #112233 0%, #445566 100%)',
          clip_inset: [6, 12, 6, 12],
          keyframes: [
            { time: 0, opacity: 1 },
            { time: 2, opacity: 1 },
          ],
        },
      ],
    };

    const fidelity = emptyFidelity();
    drawMgFrame(harness.mainCtx, spec, 1, { x: 0, y: 0, w: 1920, h: 1080 }, fidelity);

    // 'CLIP' width = 4*10=40, height = 50 -> center anchor ex=940, ey=515
    // clipRects[0] is outer viewport (0,0,1920,1080), clipRects[1] is clip_inset
    expect(harness.clipRects.length).toBeGreaterThanOrEqual(2);
    expect(harness.clipRects[1]).toMatchObject({
      x: 940 + 12,
      y: 515 + 6,
      w: 40 - 24,
      h: 50 - 12,
    });

    // Gradient must be centered around resolved anchor (ex=940..980), NOT (0..40)
    expect(harness.gradients.length).toBe(1);
    const [gx0, , gx1] = harness.gradients[0].args as number[];
    expect(gx0).toBeGreaterThanOrEqual(939);
    expect(gx1).toBeGreaterThan(gx0);
    expect(fidelity.approxProps).toContain('clip_inset');
  });

  it('draws rounded shape border via path and line as filled rectangular bar', () => {
    const spec: MgSpec = {
      animation_id: 'f14-shape-line',
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        {
          type: 'shape',
          shape: 'rect',
          x: 120,
          y: 160,
          width: 240,
          height: 100,
          color: '#ff6b00',
          border_radius: 14,
          border_width: 3,
          border_color: '#ffffff',
          keyframes: [
            { time: 0, opacity: 1 },
            { time: 2, opacity: 1 },
          ],
        },
        {
          type: 'line',
          x: 'center',
          y: 'center',
          width: 320,
          height: 8,
          color: '#22d3ee',
          keyframes: [
            { time: 0, width: 160 },
            { time: 2, width: 320 },
          ],
        },
      ],
    };

    drawMgFrame(harness.mainCtx, spec, 1, { x: 0, y: 0, w: 1920, h: 1080 });

    const roundPaths = harness.commands.filter((c) => c.op === 'roundRect' || c.op === 'arcTo');
    expect(roundPaths.length).toBeGreaterThan(0);
    expect(harness.commands.some((c) => c.op === 'stroke' && c.strokeStyle === '#ffffff')).toBe(true);
    expect(harness.commands.some((c) => c.op === 'strokeRect')).toBe(false);

    // At t=1 (midpoint), line width = 240, height = 8, centered at (960-120, 540-4) = (840, 536)
    const barFill = harness.commands.find(
      (c) => c.op === 'fillRect' && c.fillStyle === '#22d3ee' && c.args[2] === 240 && c.args[3] === 8,
    );
    expect(barFill).toBeDefined();
    expect(barFill?.args[0]).toBe(840);
    expect(barFill?.args[1]).toBe(536);
    expect(harness.commands.some((c) => c.op === 'moveTo' || c.op === 'lineTo')).toBe(false);
  });

  it('handles bold text, letter_spacing, text_stroke, globalAlpha multiplication, and fade-out inheritance', () => {
    const f = emptyFidelity();
    const resolvedFadeOut = resolveElementProps(
      {
        type: 'text',
        content: '渐隐测试',
        keyframes: [
          { time: 0, opacity: 0, translate_x: 150, scale: 1.25 },
          { time: 0.5, opacity: 1 },
          { time: 1.5, opacity: 0 },
        ],
      },
      1.0,
      f,
    );
    expect(Number(resolvedFadeOut.opacity)).toBeCloseTo(0.5, 4);
    expect(Number(resolvedFadeOut.translate_x)).toBe(150);
    expect(Number(resolvedFadeOut.scale)).toBe(1.25);

    harness.mainCtx.globalAlpha = 0.4;
    drawMgFrame(
      harness.mainCtx,
      {
        animation_id: 'f14-text-style',
        width: 1920,
        height: 1080,
        duration_sec: 2,
        elements: [
          {
            type: 'text',
            content: 'AB CD EF',
            x: 100,
            y: 120,
            width: 45,
            font_weight: 'bold',
            font_size: 40,
            letter_spacing: 4,
            text_stroke: '2px #111111',
            keyframes: [
              { time: 0, opacity: 0.5 },
              { time: 2, opacity: 0.5 },
            ],
          },
        ],
      },
      1.0,
      { x: 0, y: 0, w: 1920, h: 1080 },
    );

    const fillTexts = harness.commands.filter((c) => c.op === 'fillText');
    const strokeTexts = harness.commands.filter((c) => c.op === 'strokeText');
    expect(fillTexts.length).toBeGreaterThan(2);
    expect(strokeTexts.length).toBeGreaterThan(2);
    expect(fillTexts[0].font).toContain('bold');
    // 0.4 outer * 0.5 element = 0.2
    expect(fillTexts[0].alpha).toBeCloseTo(0.2, 4);
    expect(strokeTexts[0].strokeStyle).toBe('#111111');
  });

  it('handles async image onload redraw notification and prevents infinite onerror retry loops', () => {
    const instances: Array<{
      src: string;
      complete: boolean;
      naturalWidth: number;
      naturalHeight: number;
      onload?: () => void;
      onerror?: () => void;
    }> = [];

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

    const spec: MgSpec = {
      animation_id: 'f14-img-async',
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        {
          type: 'image',
          src: 'materials/chart.png',
          x: 40,
          y: 40,
          width: 200,
          height: 120,
          keyframes: [
            { time: 0, opacity: 1 },
            { time: 2, opacity: 1 },
          ],
        },
        {
          type: 'image',
          src: 'materials/missing.png',
          x: 300,
          y: 40,
          width: 200,
          height: 120,
          keyframes: [
            { time: 0, opacity: 1 },
            { time: 2, opacity: 1 },
          ],
        },
      ],
    };

    drawMgFrame(harness.mainCtx, spec, 0.5, { x: 0, y: 0, w: 1920, h: 1080 }, emptyFidelity(), {}, onAssetLoad);
    expect(instances).toHaveLength(2);

    instances[0].complete = true;
    instances[0].naturalWidth = 200;
    instances[0].naturalHeight = 120;
    instances[0].onload?.();
    instances[1].onerror?.();

    expect(onAssetLoad).toHaveBeenCalledTimes(1);
    expect(onGlobalLoad).toHaveBeenCalledTimes(1);

    // Next composite pass draws loaded image and does NOT retry failed image
    drawMgFrame(harness.mainCtx, spec, 1.0, { x: 0, y: 0, w: 1920, h: 1080 }, emptyFidelity(), {}, onAssetLoad);
    expect(instances).toHaveLength(2);
    expect(harness.commands.some((c) => c.op === 'drawImage')).toBe(true);
    unsub();
  });

  it('syncs mgLayout, mgDomPlan, MotionSpecOverlay WAAPI pause-mode, and mgFidelity labels', async () => {
    // 1. mgLayout right/bottom omits -50% shift and applies x_offset/y_offset
    const rb = anchorCss({ type: 'text', x: 'right', y: 'bottom', x_offset: 30, y_offset: 10 }, 1920, 1080);
    expect(rb.style.right).toBe('50px');
    expect(rb.style.bottom).toBe('70px');
    expect(rb.style.transform ?? '').not.toContain('translateX(-50%)');
    expect(rb.style.transform ?? '').not.toContain('translateY(-50%)');

    // 2. mgDomPlan substitutes mg_params and keeps original elementIndex after filtering
    const plan = buildOverlayPlan(
      {
        width: 1920,
        height: 1080,
        duration_sec: 3,
        params: { author: { default: '默认作者' } },
        elements: [
          { type: 'shape', width: 50, height: 50, keyframes: [{ time: 0, opacity: 1 }] }, // filtered (<2 kfs)
          {
            id: 'title-3d',
            type: 'text',
            content: '{text} · {author}',
            x: 'center',
            y: 'center',
            font_size: 48,
            keyframes: [
              { time: 0, opacity: 0, rotate_x: 20, translate_z: 30 },
              { time: 3, opacity: 1, rotate_x: 0, translate_z: 0 },
            ],
          },
        ],
      },
      { text: '三维标题' },
      { width: 1920, height: 1080, fps: 30 },
    );
    expect(plan.elements).toHaveLength(1);
    expect(plan.elements[0].text).toBe('三维标题 · 默认作者');
    expect(plan.elements[0].elementIndex).toBe(1);
    expect(transformCss({ perspective: 800, rotate_x: 15 })).toContain('perspective(800px)');

    // 3. MotionSpecOverlay pause-mode WAAPI sync + activeClipIds hides canvas clip
    const animMocks: Array<{ currentTime: number; pause: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> }> = [];
    HTMLElement.prototype.animate = vi.fn(() => {
      const a = { currentTime: 0, pause: vi.fn(), cancel: vi.fn() };
      animMocks.push(a);
      return a as unknown as Animation;
    });

    const clip3d = makeClip({
      id: 'c-3d',
      kind: 'text',
      track_id: 'tr-0',
      duration_sec: 3,
      metadata: {
        mg_params: { text: '三维标题' },
        mg_def: {
          animation_id: '3d-text',
          width: 1920,
          height: 1080,
          duration_sec: 3,
          params: { author: { default: '默认作者' } },
          elements: [
            {
              type: 'text',
              content: '{text} · {author}',
              x: 'center',
              y: 'center',
              font_size: 48,
              keyframes: [
                { time: 0, opacity: 0, rotate_x: 20, translate_z: 30 },
                { time: 3, opacity: 1, rotate_x: 0, translate_z: 0 },
              ],
            },
          ],
        },
      },
    });
    const tl: Timeline = {
      ...createEmptyTimeline('tl-3d'),
      duration_sec: 3,
      tracks: [makeTrack('text', 0, [clip3d])],
    };
    useTimelineStore.getState().setTimeline(createEmptyTimeline('tl-init'));
    usePreviewStore.setState({ isPlaying: false, currentTimeSec: 1.5, durationSec: 3 });

    const wrapRef = createRef<HTMLDivElement>();
    render(
      React.createElement(
        'div',
        { ref: wrapRef },
        React.createElement(MotionSpecOverlay, { wrapRef }),
      ),
    );

    // Load timeline after mount (matching editor lifecycle where frame rect initializes before timeline loads)
    act(() => {
      useTimelineStore.getState().setTimeline(tl);
    });

    await waitFor(() => expect(screen.getByTestId('mg-overlay')).toBeTruthy());
    expect(screen.getByText('三维标题 · 默认作者')).toBeTruthy();
    expect(useOverlayStore.getState().activeClipIds).toContain('c-3d');
    await waitFor(() => expect(animMocks.length).toBeGreaterThanOrEqual(1));
    expect(animMocks[0].pause).toHaveBeenCalled();
    expect(animMocks[0].currentTime).toBeCloseTo(1500, 1);

    // Seeking while paused updates WAAPI currentTime and compositor skips activeClipIds
    act(() => {
      usePreviewStore.getState().setCurrentTime(2.25);
    });
    await waitFor(() => expect(animMocks[0].currentTime).toBeCloseTo(2250, 1));

    const drawn = compositeTimelineClips(harness.mainCtx, tl, 2.25, { fx: 0, fy: 0, fw: 960, fh: 540 }, 1, createFramePerf(0), false);
    expect(drawn).toBe(0);

    // 4. mgFidelity emits non-empty labels when unsupportedProps/approxProps are populated & isolates per clip
    const f1 = emptyFidelity();
    f1.unsupportedProps.push('rotate_x');
    const f2 = emptyFidelity();
    f2.approxProps.push('blur');
    reportMgFidelity('clip-a', f1);
    reportMgFidelity('clip-b', f2);
    const fidState = useMgFidelityStore.getState();
    expect(fidState.clipCount).toBe(2);
    expect(fidState.labels.length).toBeGreaterThanOrEqual(2);
    expect(fidelityHasIssue(f1)).toBe(true);
    expect(fidelityHasIssue(f2)).toBe(true);
  });
});

describe('Suite 2 (M1, progressively gated): Feature #16 — MGDef v2 primitives & payload parity', () => {
  const hasV2Primitives = ['svg_path', 'counter', 'clip_wipe', 'backdrop_card', 'group'].every((t) =>
    (MG_ELEMENT_TYPES as readonly string[]).includes(t),
  );

  it('renders MGDef v2 primitives (svg_path, counter, clip_wipe, backdrop_card, group, camera) with zero unsupportedTypes', (ctx) => {
    requireMilestoneFeature(
      ctx,
      'M1',
      hasV2Primitives,
      'MGDef v2 primitives not yet added to MG_ELEMENT_TYPES',
    );

    const v2Spec: MgSpec = {
      animation_id: 'v2-full-parity',
      duration_sec: 4.0,
      width: 1920,
      height: 1080,
      camera: {
        keyframes: [
          { time: 0.0, zoom: 1.0, pan_x: 0, pan_y: 0 },
          { time: 4.0, zoom: 1.15, pan_x: -40, pan_y: 20 },
        ],
      },
      elements: [
        {
          id: 'bg-card',
          type: 'backdrop_card',
          x: 120,
          y: 120,
          width: 680,
          height: 360,
          background: 'rgba(16, 24, 40, 0.82)',
          border_radius: 16,
          keyframes: [
            { time: 0.0, opacity: 0 },
            { time: 0.8, opacity: 1 },
            { time: 4.0, opacity: 1 },
          ],
        },
        {
          id: 'path-arrow',
          type: 'svg_path',
          x: 160,
          y: 180,
          width: 300,
          height: 120,
          d: 'M 0 60 L 150 20 L 300 60',
          stroke_color: '#38bdf8',
          stroke_width: 4,
          keyframes: [
            { time: 0.0, stroke_dashoffset: 320, opacity: 1 },
            { time: 2.0, stroke_dashoffset: 0, opacity: 1 },
            { time: 4.0, stroke_dashoffset: 0, opacity: 1 },
          ],
        },
        {
          id: 'kpi-num',
          type: 'counter',
          x: 200,
          y: 240,
          from_val: 0,
          to_val: 128.5,
          decimals: 1,
          suffix: '万',
          font_size: 64,
          font_color: '#facc15',
          keyframes: [
            { time: 0.0, opacity: 1, progress: 0 },
            { time: 2.0, opacity: 1, progress: 0.5 },
            { time: 4.0, opacity: 1, progress: 1 },
          ],
        },
        {
          id: 'wipe-banner',
          type: 'clip_wipe',
          x: 860,
          y: 200,
          width: 500,
          height: 120,
          direction: 'left_to_right',
          background: '#1e293b',
          keyframes: [
            { time: 0.0, progress: 0, opacity: 1 },
            { time: 2.0, progress: 0.5, opacity: 1 },
            { time: 4.0, progress: 1, opacity: 1 },
          ],
        },
        {
          id: 'nested-grp',
          type: 'group',
          x: 900,
          y: 400,
          width: 400,
          height: 200,
          keyframes: [
            { time: 0.0, translate_x: 0, opacity: 0.5 },
            { time: 4.0, translate_x: 100, opacity: 0.5 },
          ],
          children: [
            {
              id: 'grp-child',
              type: 'text',
              content: '分组子元素',
              x: 20,
              y: 20,
              font_size: 36,
              keyframes: [
                { time: 0.0, opacity: 0.5 },
                { time: 4.0, opacity: 0.5 },
              ],
            },
          ],
        },
      ],
    };

    assertValidMgDefV2Invariants(v2Spec);

    for (const sampleT of [0.0, 1.0, 2.0, 4.0]) {
      harness.resetLogs();
      const fid = emptyFidelity();
      drawMgFrame(harness.mainCtx, v2Spec, sampleT, { x: 0, y: 0, w: 1920, h: 1080 }, fid);
      expect(fid.unsupportedTypes).toEqual([]);
      expect(fid.missingSpec).toBe(false);
    }

    // Check counter & nested group compound opacity (0.5 * 0.5 = 0.25) at t=2.0
    harness.resetLogs();
    drawMgFrame(harness.mainCtx, v2Spec, 2.0, { x: 0, y: 0, w: 1920, h: 1080 }, emptyFidelity());
    const texts = harness.commands.filter((c) => c.op === 'fillText');
    expect(texts.some((c) => String(c.args[0]).includes('万'))).toBe(true);
    const childText = texts.find((c) => c.args[0] === '分组子元素');
    expect(childText).toBeDefined();
    // Isolated group surfaces paint opaque children at their own alpha, then apply
    // group alpha once when compositing the layer. Fallback contexts multiply inline.
    const groupLayerDraw = harness.commands.find((c) => c.op === 'drawImage');
    if (groupLayerDraw) {
      expect(childText?.alpha).toBeCloseTo(0.5, 2);
      expect(groupLayerDraw.alpha).toBeCloseTo(0.5, 2);
    } else {
      expect(childText?.alpha).toBeCloseTo(0.25, 2);
    }
  });

  it('reports non-empty fidelity labels whenever unsupportedProps or approxProps are present on v2 specs', (ctx) => {
    requireMilestoneFeature(
      ctx,
      'M1',
      hasV2Primitives,
      'MGDef v2 primitives not yet added to MG_ELEMENT_TYPES',
    );

    const fid = analyzeMgFidelity(
      {
        animation_id: 'v2-fid-check',
        duration_sec: 2.0,
        width: 1920,
        height: 1080,
        elements: [
          {
            type: 'backdrop_card',
            x: 100,
            y: 100,
            width: 300,
            height: 200,
            blur: 12,
            keyframes: [
              { time: 0.0, opacity: 1, rotate_x: 15 },
              { time: 2.0, opacity: 1, rotate_x: 0 },
            ],
          },
        ],
      },
      1.0,
    );
    expect(fid.unsupportedTypes).toEqual([]);
    expect(fid.approxProps).toContain('blur');
    expect(fid.unsupportedProps).toContain('rotate_x');
    reportMgFidelity('v2-clip-1', fid);
    const st = useMgFidelityStore.getState();
    expect(st.clipCount).toBe(1);
    expect(st.labels.length).toBeGreaterThan(0);
  });
});

describe('Suite 3 (M1, progressively gated): Feature #19 — Multi-layer animation tracks (bg_anim < main_anim < accent_anim < caption) & >6s duration', () => {
  const hasV2Layers = ['backdrop_card', 'svg_path', 'clip_wipe'].every((t) =>
    (MG_ELEMENT_TYPES as readonly string[]).includes(t),
  );

  it('composites bg_anim -> main_anim -> accent_anim -> caption in strict ascending Z-order past 6s', (ctx) => {
    requireMilestoneFeature(
      ctx,
      'M1',
      hasV2Layers,
      'Multi-layer MGDef v2 track rendering not yet implemented',
    );

    const mkLayerClip = (id: string, trackId: string, elementType: string, markerText: string): Clip =>
      makeClip({
        id,
        kind: 'animation',
        track_id: trackId,
        duration_sec: 12.0,
        metadata: {
          mg_def: {
            animation_id: id,
            duration_sec: 12.0,
            width: 1920,
            height: 1080,
            elements: [
              {
                type: elementType,
                content: markerText,
                d: 'M 0 0 L 100 100',
                x: 100,
                y: 100,
                width: 400,
                height: 200,
                backdrop_blur: 0,
                color: '#4f8cff',
                keyframes: [
                  { time: 0.0, opacity: 1 },
                  { time: 12.0, opacity: 1 },
                ],
              },
              {
                type: 'text',
                content: markerText,
                x: 100,
                y: 100,
                keyframes: [
                  { time: 0.0, opacity: 1 },
                  { time: 12.0, opacity: 1 },
                ],
              },
            ],
          },
        },
      });

    const bgTrack = makeTrack('animation', 0, [mkLayerClip('c-bg', 'tr-0', 'backdrop_card', 'LAYER_BG')], { layer: 'bg_anim' });
    const mainTrack = makeTrack('animation', 1, [mkLayerClip('c-main', 'tr-1', 'svg_path', 'LAYER_MAIN')], { layer: 'main_anim' });
    const accentTrack = makeTrack('animation', 2, [mkLayerClip('c-acc', 'tr-2', 'clip_wipe', 'LAYER_ACCENT')], { layer: 'accent_anim' });
    const captionTrack = makeTrack('caption', 3, [
      makeClip({ id: 'c-cap', kind: 'caption', track_id: 'tr-3', duration_sec: 12.0, text: 'LAYER_CAPTION' }),
    ]);

    // Intentionally scramble input track array order
    const tl: Timeline = {
      ...createEmptyTimeline('tl-multilayer'),
      duration_sec: 12.0,
      tracks: [captionTrack, accentTrack, mainTrack, bgTrack],
    };

    for (const sampleT of [1.5, 6.5, 10.5]) {
      harness.resetLogs();
      resetMgFidelity();
      const drawn = compositeTimelineClips(
        harness.mainCtx,
        tl,
        sampleT,
        { fx: 0, fy: 0, fw: 960, fh: 540 },
        1,
        createFramePerf(0),
        false,
      );
      expect(drawn).toBe(4);
      expect(useMgFidelityStore.getState().clipCount).toBe(0);

      const textOrder = harness.commands
        .filter((c) => c.op === 'fillText')
        .map((c) => String(c.args[0]));
      const iBg = textOrder.indexOf('LAYER_BG');
      const iMain = textOrder.indexOf('LAYER_MAIN');
      const iAcc = textOrder.indexOf('LAYER_ACCENT');
      const iCap = textOrder.indexOf('LAYER_CAPTION');
      expect(iBg).toBeGreaterThanOrEqual(0);
      expect(iMain).toBeGreaterThan(iBg);
      expect(iAcc).toBeGreaterThan(iMain);
      expect(iCap).toBeGreaterThan(iAcc);
    }
  });
});

describe('Suite 4 (M3, progressively gated): Feature #24 — Pure-animation standalone mode (video_segments == [])', () => {
  const hasV2 = ['backdrop_card', 'svg_path', 'clip_wipe'].every((t) =>
    (MG_ELEMENT_TYPES as readonly string[]).includes(t),
  );

  function previewPanelFiltersVideoForSnapshot(): boolean {
    const src = readFileSync(resolve(__dirname, 'PreviewPanel.tsx'), 'utf-8');
    return /visibleClips[\s\S]{0,400}kind\s*===\s*['"]video['"]/.test(src);
  }

  it('plays, scrubs, and exports snapshot cleanly in <PreviewPanel /> with zero video tracks', async (ctx) => {
    const probeReady = await mediaManager.prepareFrameAt(
      [{ asset_id: 'mg-probe-only', start_sec: 0, duration_sec: 4 } as unknown as Clip],
      1.0,
    );
    const m3Ready = hasV2 && (probeReady.ready || previewPanelFiltersVideoForSnapshot());
    requireMilestoneFeature(
      ctx,
      'M3',
      m3Ready,
      'full_animation standalone snapshot/playback without video tracks not yet complete',
    );

    // jsdom lacks media playback and its rAF clock can differ from Vitest's performance origin.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    const scheduleFrame = window.requestAnimationFrame.bind(window);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      scheduleFrame(() => callback(performance.now())),
    );
    const setActiveSpy = vi.spyOn(mediaManager, 'setActiveVideos');
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const pureAnimTl: Timeline = {
      ...createEmptyTimeline('tl-pure-anim'),
      duration_sec: 8.0,
      tracks: [
        makeTrack('animation', 0, [
          makeClip({
            id: 'pa-bg',
            kind: 'animation',
            track_id: 'tr-0',
            asset_id: 'mg-bg-1',
            duration_sec: 8.0,
            metadata: {
              mg_def: {
                animation_id: 'pa-bg',
                duration_sec: 8.0,
                width: 1920,
                height: 1080,
                elements: [
                  {
                    type: 'backdrop_card',
                    x: 0,
                    y: 0,
                    width: 1920,
                    height: 1080,
                    background: '#0f172a',
                    keyframes: [
                      { time: 0.0, opacity: 1 },
                      { time: 8.0, opacity: 1 },
                    ],
                  },
                ],
              },
            },
          }),
        ]),
        makeTrack('animation', 1, [
          ...['纯动画成片标题', '纯动画后半段'].map((content, index) => makeClip({
            id: `pa-main-${index}`,
            kind: 'animation',
            track_id: 'tr-1',
            asset_id: `mg-main-${index}`,
            start_sec: index * 4,
            duration_sec: 4.0,
            metadata: {
              mg_def: {
                animation_id: `pa-main-${index}`,
                duration_sec: 4.0,
                width: 1920,
                height: 1080,
                elements: [
                  {
                    type: 'text',
                    content,
                    x: 'center',
                    y: 'center',
                    font_size: 64,
                    keyframes: [
                      { time: 0.0, opacity: 1 },
                      { time: 4.0, opacity: 1 },
                    ],
                  },
                ],
              },
            },
          })),
        ]),
        makeTrack('caption', 2, [
          makeClip({ id: 'pa-cap', kind: 'caption', track_id: 'tr-2', duration_sec: 8.0, text: '纯动画旁白字幕' }),
        ]),
        makeTrack('audio', 3, [
          makeClip({ id: 'pa-aud', kind: 'audio', track_id: 'tr-3', asset_id: 'aud-1', duration_sec: 8.0 }),
        ]),
      ],
    };

    useTimelineStore.getState().setTimeline(pureAnimTl);
    usePreviewStore.setState({ currentTimeSec: 2.0, durationSec: 8.0, isPlaying: false });

    render(React.createElement(PreviewPanel));

    // Must render MG content & frame background without empty-timeline text
    expect(harness.commands.some((c) => c.op === 'fillText' && c.args[0] === '纯动画成片标题')).toBe(true);
    expect(harness.commands.some((c) => c.op === 'fillText' && String(c.args[0]).includes('空'))).toBe(false);

    // The initial paused paint also deactivates videos. Only count playback calls.
    setActiveSpy.mockClear();
    fireEvent.click(screen.getByTestId('preview-play-toggle'));
    await waitFor(() => {
      expect(usePreviewStore.getState().isPlaying).toBe(true);
      expect(usePreviewStore.getState().currentTimeSec).toBeGreaterThan(2);
      expect(setActiveSpy).toHaveBeenLastCalledWith([], expect.objectContaining({ rates: {} }));
    });
    expect(setActiveSpy.mock.calls.every(([ids]) => ids.length === 0)).toBe(true);
    fireEvent.click(screen.getByTestId('preview-play-toggle'));
    expect(usePreviewStore.getState().isPlaying).toBe(false);

    harness.resetLogs();
    getPreviewLayerCache().clear();
    act(() => usePreviewStore.getState().setCurrentTime(6.5));
    await waitFor(() => {
      expect(usePreviewStore.getState().currentTimeSec).toBeCloseTo(6.5, 3);
      const drawn = harness.commands.filter((c) => c.op === 'fillText').map((c) => c.args[0]);
      expect(drawn).toContain('纯动画后半段');
      expect(drawn).not.toContain('纯动画成片标题');
    });

    // Snapshot button works cleanly with zero video tracks
    const controls = screen.getByTestId('preview-controls');
    const snapBtn = controls.querySelector('button svg.lucide-camera')?.closest('button');
    expect(snapBtn).toBeTruthy();
    fireEvent.click(snapBtn as HTMLButtonElement);

    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
  });
});

describe('Suite 5 (M4, progressively gated): Feature #27 — Talking-head framing_keyframes interpolation & identity reset', () => {
  function probeFramingReadiness(): boolean {
    const vid = readyVideoElement(1920, 1080);
    vi.spyOn(mediaManager, 'get').mockReturnValue({
      url: 'blob:probe-th',
      kind: 'video',
      videoEl: vid,
      durationSec: 4,
      thumbnails: new Map(),
      thumbLru: [],
    });
    const probeClip = makeClip({
      id: 'probe-th',
      kind: 'video',
      track_id: 'tr-0',
      asset_id: 'probe-th-asset',
      duration_sec: 4,
    }) as Clip & { framing_keyframes?: unknown[] };
    probeClip.framing_keyframes = [
      { time_sec: 0, scale: 1, translate_x: 0, translate_y: 0 },
      { time_sec: 2, scale: 0.6, translate_x: -0.25, translate_y: 0.05 },
    ];
    const tl: Timeline = {
      ...createEmptyTimeline('tl-probe-th'),
      duration_sec: 4,
      tracks: [makeTrack('video', 0, [probeClip])],
    };

    harness.resetLogs();
    getPreviewLayerCache().clear();
    compositeTimelineClips(harness.mainCtx, tl, 0, { fx: 0, fy: 0, fw: 960, fh: 540 }, 1, createFramePerf(0), false);
    const at0 = harness.commands.find((c) => c.op === 'drawImage' && c.layerCanvas);

    harness.resetLogs();
    getPreviewLayerCache().clear();
    compositeTimelineClips(harness.mainCtx, tl, 2.0, { fx: 0, fy: 0, fw: 960, fh: 540 }, 1, createFramePerf(0), false);
    const at2 = harness.commands.find((c) => c.op === 'drawImage' && c.layerCanvas);

    if (!at0 || !at2) return false;
    return JSON.stringify(at0.matrix) !== JSON.stringify(at2.matrix) || JSON.stringify(at0.args) !== JSON.stringify(at2.args);
  }

  it('interpolates framing_keyframes smoothly across t=0..2s, resets identity, and preserves standard video clips', (ctx) => {
    const framingReady = probeFramingReadiness();
    requireMilestoneFeature(
      ctx,
      'M4',
      framingReady,
      'framing_keyframes interpolation not yet implemented in compositor.ts',
    );

    const vid = readyVideoElement(1920, 1080);
    vi.spyOn(mediaManager, 'get').mockImplementation((assetId: string) => {
      if (assetId === 'talking-head-asset' || assetId === 'std-video-asset') {
        return {
          url: `blob:${assetId}`,
          kind: 'video',
          videoEl: vid,
          durationSec: 6,
          thumbnails: new Map(),
          thumbLru: [],
        };
      }
      return undefined;
    });

    const framingKfs = [
      { time_sec: 0, scale: 1.0, translate_x: 0, translate_y: 0, border_radius: 0 },
      { time_sec: 2, scale: 0.6, translate_x: -0.25, translate_y: 0.05, border_radius: 24 },
    ];
    const thClip = makeClip({
      id: 'th-1',
      kind: 'video',
      track_id: 'tr-0',
      asset_id: 'talking-head-asset',
      start_sec: 0,
      duration_sec: 3,
    }) as Clip & { framing_keyframes?: unknown[] };
    thClip.framing_keyframes = framingKfs;

    const stdClip = makeClip({
      id: 'std-1',
      kind: 'video',
      track_id: 'tr-0',
      asset_id: 'std-video-asset',
      start_sec: 3,
      duration_sec: 3,
    });

    const tl: Timeline = {
      ...createEmptyTimeline('tl-th'),
      duration_sec: 6,
      tracks: [makeTrack('video', 0, [thClip, stdClip])],
    };

    const sampleDraw = (t: number) => {
      harness.resetLogs();
      getPreviewLayerCache().clear();
      compositeTimelineClips(harness.mainCtx, tl, t, { fx: 0, fy: 0, fw: 960, fh: 540 }, 1, createFramePerf(0), false);
      const cmd = harness.commands.find((c) => c.op === 'drawImage' && c.layerCanvas);
      expect(cmd).toBeDefined();
      return cmd as DrawCommand;
    };

    const d0 = sampleDraw(0);
    const d1 = sampleDraw(1.0);
    const d2 = sampleDraw(2.0);
    const dStd = sampleDraw(4.0);

    // Compare equally scaled frames to isolate pan from scaling around the center.
    thClip.framing_keyframes = framingKfs.map((kf) => ({ ...kf, translate_x: 0, translate_y: 0 }));
    const centered1 = sampleDraw(1);
    const centered2 = sampleDraw(2);
    for (const axis of [0, 3] as const) {
      expect(d1.matrix[axis]).toBeCloseTo(d0.matrix[axis] * 0.8, 4);
      expect(d2.matrix[axis]).toBeCloseTo(d0.matrix[axis] * 0.6, 4);
    }
    const dx = d2.matrix[4] - centered2.matrix[4];
    const dy = d2.matrix[5] - centered2.matrix[5];
    expect(dx).toBeLessThan(0);
    expect(dy).toBeGreaterThan(0);
    expect(d1.matrix[4] - centered1.matrix[4]).toBeCloseTo(dx / 2, 2);
    expect(d1.matrix[5] - centered1.matrix[5]).toBeCloseTo(dy / 2, 2);
    // Standard subsequent clip resets cleanly back to identity scale/origin matching t=0
    expect(dStd.matrix[0]).toBeCloseTo(d0.matrix[0], 4);
    expect(dStd.matrix[4]).toBeCloseTo(d0.matrix[4], 2);
    expect(dStd.matrix[5]).toBeCloseTo(d0.matrix[5], 2);
  });
});

describe('Suite 6 (M0 Security Invariant #22): Zero mg_html execution & external image URL blocking', () => {
  it('never executes mg_html scripts/handlers in PreviewPanel, compositor, mgRenderer, or MotionSpecOverlay', async () => {
    const evilHtml =
      '<script>window.__MG_HTML_RAN__="script";</script><img src="x" onerror="window.__MG_HTML_RAN__=\'onerror\'" /><div onclick="window.__MG_HTML_RAN__=\'click\'">EVIL_HTML_DOM</div>';

    const animWithSpec = makeClip({
      id: 'sec-anim-with-spec',
      kind: 'animation',
      track_id: 'tr-0',
      start_sec: 0,
      duration_sec: 4,
      metadata: {
        mg_html: evilHtml,
        mg_def: {
          animation_id: 'safe-json',
          duration_sec: 4,
          width: 1920,
          height: 1080,
          elements: [
            {
              type: 'text',
              content: 'SAFE_JSON_TEXT',
              x: 'center',
              y: 'center',
              keyframes: [
                { time: 0, opacity: 1 },
                { time: 4, opacity: 1 },
              ],
            },
          ],
        },
      },
    });

    const animWithoutSpec = makeClip({
      id: 'sec-anim-no-spec',
      kind: 'animation',
      track_id: 'tr-1',
      start_sec: 0,
      duration_sec: 4,
      metadata: { mg_html: evilHtml },
    });

    const text3dWithHtml = makeClip({
      id: 'sec-text-3d',
      kind: 'text',
      track_id: 'tr-2',
      start_sec: 0,
      duration_sec: 4,
      metadata: {
        mg_html: evilHtml,
        mg_def: {
          animation_id: 'safe-3d',
          duration_sec: 4,
          width: 1920,
          height: 1080,
          elements: [
            {
              type: 'text',
              content: 'SAFE_3D_TEXT',
              x: 'center',
              y: 'center',
              keyframes: [
                { time: 0, opacity: 1, rotate_x: 10 },
                { time: 4, opacity: 1, rotate_x: 0 },
              ],
            },
          ],
        },
      },
    });

    const tl: Timeline = {
      ...createEmptyTimeline('tl-sec'),
      duration_sec: 4,
      tracks: [
        makeTrack('animation', 0, [animWithSpec]),
        makeTrack('animation', 1, [animWithoutSpec]),
        makeTrack('text', 2, [text3dWithHtml]),
      ],
    };

    useTimelineStore.getState().setTimeline(tl);
    usePreviewStore.setState({ isPlaying: false, currentTimeSec: 1.0, durationSec: 4 });

    const { container } = render(React.createElement(PreviewPanel));
    await waitFor(() => expect(screen.getByTestId('mg-overlay')).toBeTruthy());

    expect((window as unknown as { __MG_HTML_RAN__?: unknown }).__MG_HTML_RAN__).toBeUndefined();
    expect(container.querySelectorAll('iframe')).toHaveLength(0);
    expect(container.querySelectorAll('script')).toHaveLength(0);
    expect(container.innerHTML).not.toContain('EVIL_HTML_DOM');

    // Only structured JSON text & missing-spec placeholder are rendered
    expect(harness.commands.some((c) => c.op === 'fillText' && c.args[0] === 'SAFE_JSON_TEXT')).toBe(true);
    expect(harness.commands.some((c) => c.op === 'fillText' && c.args[0] === '未渲染预览')).toBe(true);
    expect(screen.getByText('SAFE_3D_TEXT')).toBeTruthy();
  });

  it('blocks external http:// and https:// image URLs and records them in fidelity.blockedResources', () => {
    const imgCtorSpy = vi.fn();
    class SpyImage {
      set src(v: string) {
        imgCtorSpy(v);
      }
    }
    vi.stubGlobal('Image', SpyImage);

    const extSpec: MgSpec = {
      animation_id: 'sec-ext-img',
      duration_sec: 2,
      width: 1920,
      height: 1080,
      elements: [
        {
          type: 'image',
          src: 'http://evil.example/leak.png',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          keyframes: [
            { time: 0, opacity: 1 },
            { time: 2, opacity: 1 },
          ],
        },
        {
          type: 'image',
          src: 'https://tracker.example/pixel.png',
          x: 120,
          y: 0,
          width: 100,
          height: 100,
          keyframes: [
            { time: 0, opacity: 1 },
            { time: 2, opacity: 1 },
          ],
        },
      ],
    };

    const drawFid = emptyFidelity();
    drawMgFrame(harness.mainCtx, extSpec, 1, { x: 0, y: 0, w: 1920, h: 1080 }, drawFid);
    expect(imgCtorSpy).not.toHaveBeenCalled();
    expect(harness.commands.some((c) => c.op === 'drawImage')).toBe(false);
    expect(drawFid.blockedResources).toEqual([
      'http://evil.example/leak.png',
      'https://tracker.example/pixel.png',
    ]);

    const analyzed = analyzeMgFidelity(extSpec, 1);
    expect(analyzed.blockedResources).toEqual([
      'http://evil.example/leak.png',
      'https://tracker.example/pixel.png',
    ]);
    expect(safeImageSrc('http://evil.example/leak.png')).toBeNull();
    expect(safeImageSrc('https://tracker.example/pixel.png')).toBeNull();

    // Composite through timeline to verify store receives blockedResources label
    const tl: Timeline = {
      ...createEmptyTimeline('tl-sec-img'),
      duration_sec: 2,
      tracks: [
        makeTrack('animation', 0, [
          makeClip({
            id: 'c-ext-img',
            kind: 'animation',
            track_id: 'tr-0',
            duration_sec: 2,
            metadata: { mg_def: extSpec },
          }),
        ]),
      ],
    };
    compositeTimelineClips(harness.mainCtx, tl, 1, { fx: 0, fy: 0, fw: 960, fh: 540 }, 1, createFramePerf(0), false);
    expect(useMgFidelityStore.getState().clipCount).toBe(1);
    expect(useMgFidelityStore.getState().labels.length).toBeGreaterThan(0);
  });
});
