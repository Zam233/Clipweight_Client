// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';

let previewBodyRenders = 0;
let toolbarBodyRenders = 0;

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock('./PreviewPerfOverlay', () => ({
  PreviewPerfOverlay: () => {
    previewBodyRenders += 1;
    return null;
  },
}));

vi.mock('@/hooks/useMediaQuery', () => ({
  useMediaQuery: () => {
    toolbarBodyRenders += 1;
    return true;
  },
}));

import { PreviewPanel } from './PreviewPanel';
import { EditorToolbar } from '@/features/timeline/components/EditorToolbar';

class MockRO {
  observe() {}
  disconnect() {}
  unobserve() {}
}

beforeEach(() => {
  previewBodyRenders = 0;
  toolbarBodyRenders = 0;
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = MockRO;
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({
      setTransform: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      setLineDash: vi.fn(),
      fillText: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      measureText: () => ({ width: 20 }),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      canvas: { width: 640, height: 360, clientWidth: 640, clientHeight: 360 },
    }),
  });
  usePreviewStore.setState({
    isPlaying: false,
    currentTimeSec: 0,
    durationSec: 10,
    fps: 30,
  });
  useTimelineStore.getState().setTimeline({
    id: 'tl-perf',
    fps: 30,
    width: 1920,
    height: 1080,
    duration_sec: 10,
    tracks: [],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('WP-2.1: Zero 60Hz React redraws & zero idle rAF', () => {
  it('60 separate frame ticks of setCurrentTime trigger 0 re-renders on PreviewPanel and EditorToolbar while TimecodeDisplay updates', () => {
    render(
      <>
        <PreviewPanel />
        <EditorToolbar />
      </>,
    );

    const previewBase = previewBodyRenders;
    const toolbarBase = toolbarBodyRenders;

    for (let i = 1; i <= 60; i += 1) {
      act(() => {
        usePreviewStore.getState().setCurrentTime(i / 30);
      });
    }

    expect(previewBodyRenders - previewBase).toBe(0);
    expect(toolbarBodyRenders - toolbarBase).toBe(0);
    // Verify the leaf TimecodeDisplay actually updated to 2.00s (00:00:02:00)
    expect(screen.getAllByText('00:00:02:00').length).toBeGreaterThanOrEqual(1);
  });

  it('idle/paused PreviewPanel schedules 0 requestAnimationFrame callbacks and 0 AudioLevelMeter intervals', () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    const intervalSpy = vi.spyOn(window, 'setInterval');

    render(<PreviewPanel />);

    expect(rafSpy).toHaveBeenCalledTimes(0);
    expect(intervalSpy).toHaveBeenCalledTimes(0);
  });
});
