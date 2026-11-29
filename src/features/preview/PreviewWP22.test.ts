// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  compositeTimelineClips,
  integrateSpeed,
  transitionGeometry,
} from './engine/compositor';
import { computeAudioFadeGain } from './engine/audioEngine';
import { waveformPeakWindow } from '@/features/timeline/engine/renderers';
import { getPreviewLayerCache } from './layerCache';
import { createFramePerf } from './perf';
import { mediaManager } from '@/services/media/mediaManager';
import type { Clip, Timeline } from '@/types/timeline';

afterEach(() => {
  vi.restoreAllMocks();
  mediaManager.clear();
  getPreviewLayerCache().clear();
});

function makeClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: 'c1',
    track_id: 't1',
    asset_id: 'a1',
    kind: 'video',
    start_sec: 0,
    duration_sec: 4,
    source_offset_sec: 0,
    speed: 1,
    volume: 1,
    opacity: 1,
    keyframes: [],
    metadata: {},
    ...overrides,
  };
}

describe('WP-2.2: Preview visual fidelity & audio engine', () => {
  it('waveformPeakWindow accurately slices trimmed audio [offset, offset + dur*speed] / assetDur', () => {
    const win = waveformPeakWindow(120, 2, 4, 1.5, 10);
    expect(win.startFrac).toBeCloseTo(0.2, 5);
    expect(win.endFrac).toBeCloseTo(0.8, 5);
  });

  it('integrateSpeed is strictly monotonic even when speed ramps down from 2x to 0.5x', () => {
    const kfs = [
      { time: 0, properties: { speed: 2 } },
      { time: 1, properties: { speed: 0.5 } },
    ];
    let prev = -1;
    for (let i = 0; i <= 20; i += 1) {
      const localT = i / 20;
      const srcT = integrateSpeed(kfs, localT, 4, 1);
      expect(srcT).toBeGreaterThanOrEqual(prev);
      prev = srcT;
    }
    // Exact integral of linear ramp from 2 to 0.5 over 4s = avg(1.25) * 4 = 5.0s
    expect(integrateSpeed(kfs, 1, 4, 1)).toBeCloseTo(5.0, 2);
  });

  it('transitionGeometry composes simultaneous transition_in and transition_out without clobbering', () => {
    // Clip duration 1s, transition_duration_sec 0.8s -> both windows overlap at localT = 0.5
    const clip = makeClip({
      duration_sec: 1,
      transition_duration_sec: 0.8,
      transition_in: 'wipe',
      transition_out: 'wipe',
    });
    const geoStart = transitionGeometry(clip, 0.2, 100, 100);
    expect(geoStart.clipW).toBeCloseTo(25, 1);

    const clipSlide = makeClip({
      duration_sec: 1,
      transition_duration_sec: 0.8,
      transition_in: 'slide',
      transition_out: 'slide',
    });
    // At localT = 0.2 (inside in-window, outside out-window): dx > 0 (not overwritten to 0!)
    const geoSlideIn = transitionGeometry(clipSlide, 0.1, 100, 100);
    expect(geoSlideIn.dx).toBeGreaterThan(0);
  });

  it('Ken Burns zoom on image clip does not bust the preview layer cache across frames', () => {
    // Register a synthetic loaded image in mediaManager
    mediaManager.registerUrl('img-kb', 'http://localhost/img.png', 'image');
    const entry = mediaManager.get('img-kb')!;
    Object.defineProperty(entry.img!, 'complete', { value: true });
    Object.defineProperty(entry.img!, 'naturalWidth', { value: 640 });
    Object.defineProperty(entry.img!, 'naturalHeight', { value: 360 });

    const tl: Timeline = {
      id: 'tl-kb',
      fps: 30,
      width: 640,
      height: 360,
      duration_sec: 4,
      tracks: [
        {
          id: 't1',
          name: 'V1',
          kind: 'image',
          index: 0,
          muted: false,
          locked: false,
          clips: [makeClip({ id: 'c-img', kind: 'image', asset_id: 'img-kb', duration_sec: 4 })],
        },
      ],
    };

    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
    } as unknown as CanvasRenderingContext2D;

    // Stub OffscreenCanvas / canvas creation for layer cache
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 640,
          height: 360,
          getContext: () => fakeCtx,
        } as unknown as HTMLCanvasElement;
      }
      return document.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElement;
    });

    const perf = createFramePerf(0);
    const geom = { fx: 0, fy: 0, fw: 640, fh: 360 };
    compositeTimelineClips(fakeCtx, tl, 0.5, geom, 1, perf, false);
    compositeTimelineClips(fakeCtx, tl, 1.5, geom, 1, perf, false);
    compositeTimelineClips(fakeCtx, tl, 2.5, geom, 1, perf, false);

    // First frame misses, subsequent 2 frames with different Ken Burns zoom HIT cache!
    expect(perf.cacheMisses).toBe(1);
    expect(perf.cacheHits).toBe(2);
  });

  it('computeAudioFadeGain produces accurate linear fade-in and fade-out ramps', () => {
    expect(computeAudioFadeGain(0, 10, 2, 2)).toBeCloseTo(0, 5);
    expect(computeAudioFadeGain(1, 10, 2, 2)).toBeCloseTo(0.5, 5);
    expect(computeAudioFadeGain(5, 10, 2, 2)).toBeCloseTo(1, 5);
    expect(computeAudioFadeGain(9, 10, 2, 2)).toBeCloseTo(0.5, 5);
    expect(computeAudioFadeGain(10, 10, 2, 2)).toBeCloseTo(0, 5);
  });

  it('mediaManager serializes concurrent captureThumbnail calls per asset without overlapping seeks', async () => {
    mediaManager.registerUrl('vid-q', 'http://localhost/v.mp4', 'video');
    const entry = mediaManager.get('vid-q')!;
    entry.durationSec = 20;

    const order: string[] = [];
    let currentTarget = 0;
    const listeners = new Map<string, Array<() => void>>();

    const fakeThumbVideo = {
      src: '',
      preload: 'auto',
      muted: true,
      playsInline: true,
      readyState: 2,
      videoWidth: 320,
      videoHeight: 180,
      pause: vi.fn(),
      load: vi.fn(),
      removeAttribute: vi.fn(),
      addEventListener: (ev: string, fn: () => void) => {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        const list = listeners.get(ev) ?? [];
        listeners.set(ev, list.filter((f) => f !== fn));
      },
      get currentTime() { return currentTarget; },
      set currentTime(v: number) {
        currentTarget = v;
        order.push(`seek:${v}`);
        queueMicrotask(() => {
          order.push(`seeked:${v}`);
          const list = [...(listeners.get('seeked') ?? [])];
          listeners.set('seeked', []);
          list.forEach((f) => f());
        });
      },
    };

    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'video') return fakeThumbVideo as unknown as HTMLVideoElement;
      if (tag === 'canvas') {
        return {
          width: 160,
          height: 90,
          getContext: () => ({ drawImage: vi.fn() }),
          toDataURL: () => `data:image/jpeg;base64,${currentTarget}`,
        } as unknown as HTMLCanvasElement;
      }
      return origCreate(tag);
    });

    const [t1, t2] = await Promise.all([
      mediaManager.captureThumbnail('vid-q', 2, 160),
      mediaManager.captureThumbnail('vid-q', 6, 160),
    ]);

    expect(t1).toBe('data:image/jpeg;base64,2');
    expect(t2).toBe('data:image/jpeg;base64,6');
    // Strictly serialized: first seeked completes BEFORE second seek starts
    expect(order).toEqual(['seek:2', 'seeked:2', 'seek:6', 'seeked:6']);
  });
});
