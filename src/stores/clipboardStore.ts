/**
 * clipboardStore — 响应式时间线片段剪贴板 Store（WP-2.3）。
 *
 * 取代原非响应式全局变量 `clipClipboard`，所有复制/粘贴/剪切/复刻均统一走 `deepCopyClip`
 * 并剥离 `group_id`（避免粘贴出的片段意外加入原编组），支持工具栏/右键菜单响应式禁用状态。
 */
import { create } from 'zustand';
import type { Clip } from '@/types/timeline';
import { uid } from '@/lib/utils';
import { useTimelineStore } from './timelineStore';
import { useSelectionStore } from './selectionStore';
import { useHistoryStore } from './historyStore';
import { usePreviewStore } from './previewStore';

/** 深拷贝片段：生成新 id、剥离 group_id、深拷贝 nested_timeline 与 keyframes。 */
export function deepCopyClip(src: Clip): Clip {
  const cloned = structuredClone(src);
  return {
    ...cloned,
    id: uid('clip'),
    group_id: undefined,
    keyframes: Array.isArray(cloned.keyframes) ? cloned.keyframes.map((kf) => ({ ...kf, properties: { ...kf.properties } })) : [],
    nested_timeline: cloned.nested_timeline ? structuredClone(cloned.nested_timeline) : undefined,
  };
}

interface ClipboardState {
  clips: Clip[];
  setClips: (clips: Clip[]) => void;
  copySelected: (explicitIds?: string[]) => number;
  cutSelected: (explicitIds?: string[]) => number;
  pasteAt: (atTimeSec?: number) => Clip[];
  duplicateSelected: (explicitIds?: string[], offsetSec?: number) => Clip[];
  clear: () => void;
}

export const useClipboardStore = create<ClipboardState>((set, get) => ({
  clips: [],

  setClips: (clips) => set({ clips: [...clips].sort((a, b) => a.start_sec - b.start_sec) }),

  copySelected: (explicitIds) => {
    const sel = explicitIds ?? useSelectionStore.getState().selectedClipIds;
    if (sel.length === 0) return 0;
    const tl = useTimelineStore.getState().timeline;
    const found: Clip[] = [];
    for (const tr of tl.tracks) {
      for (const c of tr.clips) {
        if (sel.includes(c.id)) found.push(structuredClone(c));
      }
    }
    if (found.length === 0) return 0;
    found.sort((a, b) => a.start_sec - b.start_sec);
    set({ clips: found });
    return found.length;
  },

  cutSelected: (explicitIds) => {
    const sel = explicitIds ?? useSelectionStore.getState().selectedClipIds;
    if (sel.length === 0) return 0;
    const store = useTimelineStore.getState();
    const found: Clip[] = [];
    const unlockedIds: string[] = [];
    for (const tr of store.timeline.tracks) {
      for (const c of tr.clips) {
        if (sel.includes(c.id)) {
          found.push(structuredClone(c));
          if (!tr.locked) unlockedIds.push(c.id);
        }
      }
    }
    if (found.length === 0) return 0;
    found.sort((a, b) => a.start_sec - b.start_sec);
    set({ clips: found });
    if (unlockedIds.length > 0) {
      useHistoryStore.getState().pushState(store.timeline, 'cut');
      unlockedIds.forEach((id) => store.removeClip(id));
      useSelectionStore.getState().deselectAll();
    }
    return unlockedIds.length;
  },

  pasteAt: (atTimeSec) => {
    const { clips } = get();
    if (clips.length === 0) return [];
    const store = useTimelineStore.getState();
    const t = atTimeSec ?? usePreviewStore.getState().currentTimeSec;
    const anchor = clips[0].start_sec;
    const targets: Array<{ trackId: string; copy: Clip }> = [];
    for (const src of clips) {
      const track = store.timeline.tracks.find((tr) => tr.id === src.track_id && !tr.locked)
        ?? store.timeline.tracks.find((tr) => tr.kind === src.kind && !tr.locked);
      if (!track) continue;
      const copy = deepCopyClip(src);
      copy.track_id = track.id;
      copy.start_sec = Math.max(0, t + (src.start_sec - anchor));
      targets.push({ trackId: track.id, copy });
    }
    if (targets.length === 0) return [];
    useHistoryStore.getState().pushState(store.timeline, 'paste');
    const created: Clip[] = [];
    for (const { trackId, copy } of targets) {
      store.addClip(trackId, copy);
      created.push(copy);
    }
    return created;
  },

  duplicateSelected: (explicitIds, offsetSec = 1) => {
    const sel = explicitIds ?? useSelectionStore.getState().selectedClipIds;
    if (sel.length === 0) return [];
    const store = useTimelineStore.getState();
    const targets: Array<{ trackId: string; copy: Clip }> = [];
    for (const tr of store.timeline.tracks) {
      if (tr.locked) continue;
      for (const c of tr.clips) {
        if (!sel.includes(c.id)) continue;
        const copy = deepCopyClip(c);
        copy.track_id = tr.id;
        copy.start_sec = c.start_sec + offsetSec;
        targets.push({ trackId: tr.id, copy });
      }
    }
    if (targets.length === 0) return [];
    useHistoryStore.getState().pushState(store.timeline, 'duplicate');
    const created: Clip[] = [];
    for (const { trackId, copy } of targets) {
      store.addClip(trackId, copy);
      created.push(copy);
    }
    return created;
  },

  clear: () => set({ clips: [] }),
}));
