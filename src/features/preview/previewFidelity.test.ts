// @vitest-environment jsdom
/**
 * 预览保真度提示（O-特效预览还原度）。
 *
 * 目的是"别让用户以为预览什么样成片就什么样"：
 * LUT 调色导出有、预览没有；星形/心形蒙版预览有、导出没有。
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import {
  fidelityBadges, previewFidelity, previewOnlyFeatures, unpreviewableFeatures,
} from './previewFidelity';
import { reportMgFidelity, resetMgFidelity, useMgFidelityStore } from './mgFidelity';
import { emptyFidelity } from './mgRenderer';
import { compositeTimelineClips } from './engine/compositor';
import { PreviewPanel } from './PreviewPanel';
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { createDefaultClip } from '@/types/timeline';
import type { Clip, Timeline } from '@/types/timeline';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
}));

class MockRO {
  observe() {}
  disconnect() {}
  unobserve() {}
}

function createCompositorMockCtx() {
  const ctx: Record<string, unknown> = {
    fillStyle: '#000',
    strokeStyle: '#000',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'top',
    lineWidth: 1,
    lineJoin: 'miter',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    canvas: { width: 640, height: 360, clientWidth: 640, clientHeight: 360 },
    setTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    clearRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    arcTo: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

function clip(overrides: Partial<Clip> = {}): Clip {
  return createDefaultClip({ id: 'c1', kind: 'video', track_id: 't0', start_sec: 0, duration_sec: 5, ...overrides });
}

beforeEach(() => {
  resetMgFidelity();
});

afterEach(() => {
  cleanup();
  resetMgFidelity();
  vi.restoreAllMocks();
});

describe('unpreviewableFeatures', () => {
  it('LUT 调色 → 仅渲染后可见', () => {
    expect(unpreviewableFeatures(clip({ metadata: { lut_path: 'x.cube' } }))).toEqual(['LUT 调色']);
  });

  it('空白/非字符串 lut_path 不算', () => {
    expect(unpreviewableFeatures(clip({ metadata: { lut_path: '   ' } }))).toEqual([]);
    expect(unpreviewableFeatures(clip({ metadata: { lut_path: 5 } }))).toEqual([]);
  });

  it('软字幕轨与 alpha 混合', () => {
    expect(unpreviewableFeatures(clip({ metadata: { soft_subtitle: 'a.srt' } }))).toEqual(['软字幕轨']);
    expect(unpreviewableFeatures(clip({ metadata: { blend_alpha: true } }))).toEqual(['Alpha 混合']);
  });

  it('普通片段没有任何"不可预览"特性', () => {
    expect(unpreviewableFeatures(clip({ metadata: {} }))).toEqual([]);
    expect(unpreviewableFeatures(clip())).toEqual([]);
  });

  it('fx_* 数值特效不算（预览已用 CSS filter 近似）', () => {
    expect(unpreviewableFeatures(clip({ fx_brightness: 1.2, fx_blur: 3 }))).toEqual([]);
  });
});

describe('previewOnlyFeatures', () => {
  it('星形/心形蒙版导出未支持', () => {
    expect(previewOnlyFeatures(clip({ mask_type: 'star' }))).toEqual(['星形蒙版']);
    expect(previewOnlyFeatures(clip({ mask_type: 'heart' }))).toEqual(['心形蒙版']);
  });

  it('rect/ellipse/polygon 不提示（前后端都支持）', () => {
    for (const mask_type of ['rect', 'ellipse', 'polygon'] as const) {
      expect(previewOnlyFeatures(clip({ mask_type }))).toEqual([]);
    }
  });
});

describe('previewFidelity / fidelityBadges', () => {
  it('两侧差异分别汇总', () => {
    const report = previewFidelity(clip({ metadata: { lut_path: 'x.cube' }, mask_type: 'star' }));
    expect(report.noPreview).toEqual(['LUT 调色']);
    expect(report.noExport).toEqual(['星形蒙版']);
  });

  it('角标文案区分两个方向', () => {
    const badges = fidelityBadges(clip({ metadata: { lut_path: 'x.cube' }, mask_type: 'star' }));
    expect(badges).toHaveLength(2);
    expect(badges.some((b) => b.includes('仅渲染后可见'))).toBe(true);
    expect(badges.some((b) => b.includes('导出未支持'))).toBe(true);
  });

  it('无差异与空输入都返回空角标', () => {
    expect(fidelityBadges(clip())).toEqual([]);
    expect(fidelityBadges(null)).toEqual([]);
    expect(fidelityBadges(undefined)).toEqual([]);
    expect(previewFidelity(null)).toEqual({ noPreview: [], noExport: [] });
  });
});


describe('approx badge', () => {
  it('approx 只提示近似，不冒充仅渲染后可见', () => {
    expect(fidelityBadges(clip({ kind: 'text', metadata: { fidelity: 'approx' } })))
      .toEqual(['文字动效为近似预览']);
  });
});

describe('MG 3D/blur fidelity ledger, compositor CTM, and PreviewPanel badge', () => {
  it('maps unsupportedProps and approxProps into useMgFidelityStore labels', () => {
    const f3d = emptyFidelity();
    f3d.unsupportedProps.push('rotate_x', 'translate_z');
    reportMgFidelity('clip-3d', f3d);

    const fBlur = emptyFidelity();
    fBlur.approxProps.push('blur');
    reportMgFidelity('clip-blur', fBlur);

    const state = useMgFidelityStore.getState();
    expect(state.clipCount).toBe(2);
    expect(state.labels.some((l) => l.includes('rotate_x') && l.includes('translate_z'))).toBe(true);
    expect(state.labels.some((l) => l.includes('blur'))).toBe(true);
  });

  it('compositor reports MG fidelity by clip.id (even when asset_id is empty) and preserves outer CTM', () => {
    const ctx = createCompositorMockCtx();
    const timeline: Timeline = {
      id: 'tl-fid',
      fps: 30,
      width: 1920,
      height: 1080,
      duration_sec: 5,
      tracks: [
        {
          id: 'tr-text',
          kind: 'text',
          name: 'Text',
          index: 1,
          muted: false,
          hidden: false,
          locked: false,
          clips: [
            createDefaultClip({
              id: 'clip-3d',
              asset_id: '',
              kind: 'text',
              track_id: 'tr-text',
              start_sec: 0,
              duration_sec: 4,
              metadata: {
                mg_def: {
                  width: 1920,
                  height: 1080,
                  duration_sec: 4,
                  elements: [
                    {
                      type: 'text',
                      content: '3D',
                      x: 'center',
                      y: 'center',
                      keyframes: [
                        { time: 0, opacity: 1, rotate_x: 20 },
                        { time: 4, opacity: 1, rotate_x: 0 },
                      ],
                    },
                  ],
                },
              },
            }),
          ],
        },
        {
          id: 'tr-anim',
          kind: 'animation',
          name: 'Anim',
          index: 2,
          muted: false,
          hidden: false,
          locked: false,
          clips: [
            createDefaultClip({
              id: 'clip-blur',
              asset_id: '',
              kind: 'animation',
              track_id: 'tr-anim',
              start_sec: 0,
              duration_sec: 4,
              metadata: {
                mg_def: {
                  width: 1920,
                  height: 1080,
                  duration_sec: 4,
                  elements: [
                    {
                      type: 'shape',
                      x: 100,
                      y: 100,
                      width: 100,
                      height: 100,
                      color: '#4f8cff',
                      keyframes: [
                        { time: 0, opacity: 1, blur: 8 },
                        { time: 4, opacity: 1, blur: 0 },
                      ],
                    },
                  ],
                },
              },
            }),
          ],
        },
      ],
    };

    compositeTimelineClips(ctx, timeline, 1.0, { fx: 0, fy: 0, fw: 640, fh: 360 });

    const setTransformMock = ctx.setTransform as unknown as ReturnType<typeof vi.fn>;
    expect(setTransformMock).not.toHaveBeenCalled();

    const state = useMgFidelityStore.getState();
    expect(state.clipCount).toBe(2);
    expect(state.labelsByAsset['clip-3d']?.join('|')).toContain('rotate_x');
    expect(state.labelsByAsset['clip-blur']?.join('|')).toContain('blur');
  });

  it('renders PreviewPanel header fidelity badge count and title for 3D and blur differences', () => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = MockRO;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: () => createCompositorMockCtx(),
    });
    usePreviewStore.setState({ isPlaying: false, currentTimeSec: 0, durationSec: 5, fps: 30 });
    useTimelineStore.getState().setTimeline({
      id: 'tl-badge',
      fps: 30,
      width: 1920,
      height: 1080,
      duration_sec: 5,
      tracks: [],
    });

    render(createElement(PreviewPanel));
    act(() => {
      const f3d = emptyFidelity();
      f3d.unsupportedProps.push('rotate_x');
      reportMgFidelity('c-3d', f3d);
      const fBlur = emptyFidelity();
      fBlur.approxProps.push('blur');
      reportMgFidelity('c-blur', fBlur);
    });

    const countEl = screen.getByTestId('preview-fidelity-count');
    expect(countEl.textContent).toContain('2');
    const badgeEl = screen.getByTestId('preview-fidelity-badge');
    const title = badgeEl.getAttribute('title') ?? '';
    expect(title).toContain('rotate_x');
    expect(title).toContain('blur');
  });
});
