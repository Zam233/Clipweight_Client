import { create } from 'zustand';
import { frameStep } from '@/lib/mediaTime';

interface PreviewState {
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  fps: number;
  volume: number;
  isMuted: boolean;
  isFullscreen: boolean;
  zoomLevel: number;
  showSafeArea: boolean;
  loopRegion: { start: number; end: number } | null;
  isLooping: boolean;
  shuttleSpeed: number;
  playbackSpeed: number;

  // Actions
  setPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setCurrentTime: (timeSec: number) => void;
  setDuration: (durationSec: number) => void;
  setFps: (fps: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setFullscreen: (fullscreen: boolean) => void;
  setZoomLevel: (zoom: number) => void;
  toggleSafeArea: () => void;
  setLoopRegion: (region: { start: number; end: number } | null) => void;
  toggleLoop: () => void;
  stepForward: () => void;
  stepBackward: () => void;
  seekToStart: () => void;
  seekToEnd: () => void;
  shuttleReverse: () => void;
  shuttleForward: () => void;
  shuttleStop: () => void;
  setMarkerIn: () => void;
  setMarkerOut: () => void;
  setPlaybackSpeed: (speed: number) => void;
  resetPreview: () => void;
}

export const usePreviewStore = create<PreviewState>((set, get) => ({
  isPlaying: false,
  currentTimeSec: 0,
  durationSec: 0,
  fps: 30,
  volume: 1,
  isMuted: false,
  isFullscreen: false,
  zoomLevel: 1,
  showSafeArea: false,
  loopRegion: null,
  isLooping: false,
  shuttleSpeed: 0,
  playbackSpeed: 1,

  setPlaying: (playing) => set({ isPlaying: playing }),
  togglePlay: () =>
    set((state) => {
      // Restart from beginning if playhead is at/past the end; clear stale shuttle state
      const atEnd = state.durationSec > 0 && state.currentTimeSec >= state.durationSec - 1e-3;
      return {
        isPlaying: !state.isPlaying,
        shuttleSpeed: 0,
        currentTimeSec: !state.isPlaying && atEnd ? 0 : state.currentTimeSec,
      };
    }),
  setCurrentTime: (timeSec) =>
    set((state) => ({
      // duration 尚未同步时不做上限钳位，避免 playhead 卡在 0
      currentTimeSec:
        state.durationSec > 0
          ? Math.max(0, Math.min(timeSec, state.durationSec))
          : Math.max(0, timeSec),
    })),
  setDuration: (durationSec) =>
    set((state) => ({
      durationSec,
      // Keep playhead within the new (possibly shrunk) duration
      currentTimeSec: Math.min(state.currentTimeSec, Math.max(0, durationSec)),
    })),
  setFps: (fps) => set({ fps }),
  setVolume: (volume) => set({ volume }),
  toggleMute: () => set((state) => ({ isMuted: !state.isMuted })),
  setFullscreen: (fullscreen) => set({ isFullscreen: fullscreen }),
  setZoomLevel: (zoom) => set({ zoomLevel: zoom }),
  toggleSafeArea: () => set((state) => ({ showSafeArea: !state.showSafeArea })),
  setLoopRegion: (region) => set({ loopRegion: region }),

  stepForward: () =>
    set((state) => {
      if (state.fps <= 0) return {};
      // O1：按帧步进走整数 tick（frameStep）——`+1/fps` 在 29.97 下会把播放头
      // 逐步挪离帧网格，多次步进后帧号与真实帧不一致
      const time = frameStep(state.currentTimeSec, state.fps, 1);
      return {
        currentTimeSec: Math.min(state.durationSec, Math.max(0, time)),
      };
    }),

  stepBackward: () =>
    set((state) => {
      if (state.fps <= 0) return {};
      const time = frameStep(state.currentTimeSec, state.fps, -1);
      return { currentTimeSec: Math.max(0, time) };
    }),

  seekToStart: () => set({ currentTimeSec: 0 }),
  seekToEnd: () =>
    set((state) => ({
      // One frame before the end so the last frame stays visible
      currentTimeSec: state.fps > 0
        ? Math.max(0, frameStep(state.durationSec, state.fps, -1))
        : state.durationSec,
    })),
  toggleLoop: () => set((state) => ({ isLooping: !state.isLooping })),
  shuttleReverse: () =>
    set((state) => {
      // WP-2.3：多档 J/K/L 倒放变速（-1× → -2× → -4× → -8×）
      const next = state.isPlaying && state.shuttleSpeed < 0
        ? Math.max(-8, state.shuttleSpeed * 2)
        : -1;
      return { isPlaying: true, shuttleSpeed: next };
    }),
  shuttleForward: () =>
    set((state) => {
      // WP-2.3：多档 J/K/L 快进变速（+1× → +2× → +4× → +8×）
      const next = state.isPlaying && state.shuttleSpeed > 0
        ? Math.min(8, state.shuttleSpeed * 2)
        : 1;
      return { isPlaying: true, shuttleSpeed: next };
    }),
  shuttleStop: () => set({ isPlaying: false, shuttleSpeed: 0 }),
  setMarkerIn: () => {
    const { currentTimeSec, loopRegion, durationSec } = get();
    const end = loopRegion?.end ?? durationSec;
    // Ensure start < end to avoid an inverted (jamming) region; clamp to >= 0
    set({ loopRegion: { start: Math.min(Math.max(currentTimeSec, 0), Math.max(end - 0.01, 0)), end } });
  },
  setMarkerOut: () => {
    const { currentTimeSec, loopRegion, durationSec } = get();
    const start = loopRegion?.start ?? 0;
    set({ loopRegion: { start, end: Math.min(Math.max(currentTimeSec, start + 0.01), Math.max(durationSec, start + 0.01)) } });
  },
  setPlaybackSpeed: (speed) => set({ playbackSpeed: Math.max(0.25, Math.min(4, speed)) }),
  resetPreview: () =>
    set({
      isPlaying: false, currentTimeSec: 0, durationSec: 0, fps: 30,
      volume: 1, isMuted: false, isFullscreen: false, zoomLevel: 1,
      showSafeArea: false, loopRegion: null, isLooping: false,
      shuttleSpeed: 0, playbackSpeed: 1,
    }),
}));
