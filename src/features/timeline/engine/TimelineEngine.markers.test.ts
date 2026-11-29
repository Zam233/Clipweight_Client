// @vitest-environment jsdom
/**
 * WP-0.4 回归：TimelineEngine 渲染层级顺序。
 * drawMarkers 与 drawMotionSpecMarkers 必须在 drawRuler 之后调用，避免标尺遮挡 Marker。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyTimeline } from '@/types/timeline';
import { useTimelineStore } from '@/stores/timelineStore';

const callOrder: string[] = [];

vi.mock('./renderers', () => ({
  drawBackground: vi.fn(),
  drawTrackLanes: vi.fn(),
  drawTrackHeaders: vi.fn(),
  drawClip: vi.fn(),
  drawSnapGuide: vi.fn(),
  drawMarquee: vi.fn(),
  drawEmptyState: vi.fn(),
  drawHorizontalScrollbar: vi.fn(),
  drawVerticalScrollbar: vi.fn(),
  drawInteractionHud: vi.fn(),
  drawTimelineDiffOverlay: vi.fn(),
  drawRuler: vi.fn(() => { callOrder.push('drawRuler'); }),
  drawMarkers: vi.fn(() => { callOrder.push('drawMarkers'); }),
  drawMotionSpecMarkers: vi.fn(() => { callOrder.push('drawMotionSpecMarkers'); }),
  drawPlayhead: vi.fn(() => { callOrder.push('drawPlayhead'); }),
}));

import { TimelineEngine } from './TimelineEngine';

describe('TimelineEngine · WP-0.4 Marker 渲染层级', () => {
  afterEach(() => {
    callOrder.length = 0;
  });

  it('drawMarkers 与 drawMotionSpecMarkers 在 drawRuler 之后、drawPlayhead 之前绘制', () => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
    useTimelineStore.getState().setTimeline(createEmptyTimeline());
    const parent = document.createElement('div');
    Object.defineProperty(parent, 'getBoundingClientRect', {
      value: () => ({ width: 800, height: 300, left: 0, top: 0, right: 800, bottom: 300 }),
    });
    const canvas = document.createElement('canvas');
    const stubCtx = {
      setTransform: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      clearRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(canvas, 'getContext').mockReturnValue(stubCtx);
    parent.appendChild(canvas);

    const engine = new TimelineEngine(canvas);
    callOrder.length = 0;
    (engine as unknown as { render: () => void }).render();
    engine.dispose();

    const rulerIdx = callOrder.indexOf('drawRuler');
    const markerIdx = callOrder.indexOf('drawMarkers');
    const motionIdx = callOrder.indexOf('drawMotionSpecMarkers');
    const playheadIdx = callOrder.indexOf('drawPlayhead');
    expect(rulerIdx).toBeGreaterThanOrEqual(0);
    expect(markerIdx).toBeGreaterThan(rulerIdx);
    expect(motionIdx).toBeGreaterThan(rulerIdx);
    expect(playheadIdx).toBeGreaterThan(markerIdx);
    expect(playheadIdx).toBeGreaterThan(motionIdx);
  });
});
