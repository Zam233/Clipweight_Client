// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useHistoryStore } from '@/stores/historyStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useClipboardStore } from '@/stores/clipboardStore';
import { usePreviewStore } from '@/stores/previewStore';
import { KeybindingEngine, normalizeKey } from './KeybindingEngine';
import { DEFAULT_KEYBINDINGS } from './defaultBindings';
import { normalizeCombo } from './keybindingStore';
import type { Timeline } from '@/types/timeline';

function makeTl(id: string, duration = 10): Timeline {
  return {
    id,
    fps: 30,
    width: 1920,
    height: 1080,
    duration_sec: duration,
    tracks: [
      {
        id: 't1',
        name: 'V1',
        kind: 'video',
        index: 0,
        muted: false,
        locked: false,
        clips: [
          {
            id: 'c1',
            track_id: 't1',
            asset_id: 'a1',
            kind: 'video',
            start_sec: 0,
            duration_sec: duration,
            source_offset_sec: 0,
            speed: 1,
            volume: 1,
            opacity: 1,
            group_id: 'grp_orig',
            keyframes: [{ time: 0, properties: { opacity: 1 } }],
            metadata: {},
          },
        ],
      },
    ],
  };
}

afterEach(() => {
  useHistoryStore.getState().clear();
  useClipboardStore.getState().clear();
  usePreviewStore.getState().resetPreview();
  vi.restoreAllMocks();
});

describe('WP-2.3: History accuracy, ClipboardStore, Keybindings & Multi-speed J/K/L', () => {
  it('historyStore jumpTo preserves exact labels and redoTo switches atomically in 1 setTimeline call', () => {
    const tl0 = makeTl('tl0', 5);
    const tl1 = makeTl('tl1', 6);
    const tl2 = makeTl('tl2', 7);
    const tl3 = makeTl('tl3', 8);

    useTimelineStore.getState().setTimeline(tl0);
    useHistoryStore.getState().pushState(tl0, 'move');
    useTimelineStore.getState().setTimeline(tl1);
    useHistoryStore.getState().pushState(tl1, 'trim');
    useTimelineStore.getState().setTimeline(tl2);
    useHistoryStore.getState().pushState(tl2, 'split');
    useTimelineStore.getState().setTimeline(tl3);

    // jumpTo(1) -> active becomes tl1; redoStack must be [('split', tl3), ('trim', tl2)]
    useHistoryStore.getState().jumpTo(1);
    expect(useTimelineStore.getState().timeline.id).toBe('tl1');
    const redoLabels = useHistoryStore.getState().redoStack.map((e) => e.label);
    expect(redoLabels).toEqual(['split', 'trim']);

    // redoTo(0) -> jumps 2 steps to tl3 with ONLY 1 setTimeline call!
    const setSpy = vi.spyOn(useTimelineStore.getState(), 'setTimeline');
    useHistoryStore.getState().redoTo(0);
    expect(useTimelineStore.getState().timeline.id).toBe('tl3');
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(useHistoryStore.getState().undoStack.map((e) => e.label)).toEqual(['move', 'trim', 'split']);
  });

  it('useClipboardStore deep copies clips and strips group_id on paste', () => {
    const tl = makeTl('tl-clip', 5);
    useTimelineStore.getState().setTimeline(tl);
    usePreviewStore.getState().setCurrentTime(10);

    expect(useClipboardStore.getState().copySelected(['c1'])).toBe(1);
    const created = useClipboardStore.getState().pasteAt(10);
    expect(created).toHaveLength(1);
    expect(created[0].id).not.toBe('c1');
    expect(created[0].group_id).toBeUndefined();
    expect(created[0].start_sec).toBe(10);
  });

  it('KeybindingEngine normalizes Shift+[ ({) and honors allowRepeat', () => {
    expect(normalizeKey({ key: '{', code: 'BracketLeft' } as KeyboardEvent)).toBe('[');
    expect(normalizeKey({ key: '}', code: 'BracketRight' } as KeyboardEvent)).toBe(']');
    expect(normalizeCombo('Mod+Shift+Z')).toBe('ctrl+shift+z');

    const engine = new KeybindingEngine();
    const repeatFn = vi.fn();
    const singleFn = vi.fn();
    engine.register({ id: 'rep', combo: 'shift+[', label: 'Nudge', category: 'Edit', allowRepeat: true, handler: repeatFn });
    engine.register({ id: 'one', combo: 'space', label: 'Play', category: 'Transport', handler: singleFn });
    engine.attach();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '{', code: 'BracketLeft', shiftKey: true, repeat: true, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', repeat: true, bubbles: true }));
    engine.detach();

    expect(repeatFn).toHaveBeenCalledTimes(1);
    expect(singleFn).toHaveBeenCalledTimes(0);
  });

  it('DEFAULT_KEYBINDINGS exposes >= 57 bindings including timeline shortcuts and Ctrl+Y', () => {
    expect(DEFAULT_KEYBINDINGS.length).toBeGreaterThanOrEqual(57);
    const ids = new Set(DEFAULT_KEYBINDINGS.map((b) => b.id));
    expect(ids.has('redo-y')).toBe(true);
    expect(ids.has('timeline-zoom-in')).toBe(true);
    expect(ids.has('timeline-ripple-delete')).toBe(true);
  });

  it('previewStore shuttleForward & shuttleReverse step through ±1x/±2x/±4x/±8x', () => {
    const ps = usePreviewStore.getState();
    ps.shuttleForward();
    expect(usePreviewStore.getState().shuttleSpeed).toBe(1);
    ps.shuttleForward();
    expect(usePreviewStore.getState().shuttleSpeed).toBe(2);
    ps.shuttleForward();
    expect(usePreviewStore.getState().shuttleSpeed).toBe(4);
    ps.shuttleForward();
    expect(usePreviewStore.getState().shuttleSpeed).toBe(8);
    ps.shuttleReverse();
    expect(usePreviewStore.getState().shuttleSpeed).toBe(-1);
    ps.shuttleReverse();
    expect(usePreviewStore.getState().shuttleSpeed).toBe(-2);
  });
});
