import { create } from 'zustand';
import type { Timeline } from '@/types/timeline';
import { useSelectionStore } from './selectionStore';
import { useTimelineStore } from './timelineStore';
import { useSettingsStore } from './settingsStore';

/** 选择快照（撤销/重做时一并恢复，O3） */
export interface SelectionSnapshot {
  clipIds: string[];
  trackId: string | null;
  rangeStart: number | null;
  rangeEnd: number | null;
}

export interface HistoryEntry {
  timestamp: number;
  label: string;
  timeline: Timeline;
  /** 该状态对应的选择（O3：撤销后选择跟着回到当时的样子） */
  selection: SelectionSnapshot;
}

interface HistoryState {
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  maxSize: number;

  pushState: (timeline: Timeline, label?: string, selection?: SelectionSnapshot) => void;
  undo: () => Timeline | null;
  redo: () => Timeline | null;
  canUndo: () => boolean;
  canRedo: () => boolean;
  /** 跳转到历史栈中指定索引的快照（0 = 最旧）。返回该时间线，其余状态按正确标签转入可重做栈。 */
  jumpTo: (index: number) => Timeline | null;
  /** 重做到可重做栈中指定索引（0 = 最远的未来状态），单次原子切换。 */
  redoTo: (index: number) => Timeline | null;
  clear: () => void;
}

export function captureSelection(): SelectionSnapshot {
  const s = useSelectionStore.getState();
  return {
    clipIds: [...s.selectedClipIds],
    trackId: s.selectedTrackId,
    rangeStart: s.rangeStart,
    rangeEnd: s.rangeEnd,
  };
}

export function pruneSelection(selection: SelectionSnapshot, timeline: Timeline | null): SelectionSnapshot {
  const clipIds = new Set<string>();
  const trackIds = new Set<string>();
  for (const track of timeline?.tracks ?? []) {
    trackIds.add(track.id);
    for (const clip of track.clips) clipIds.add(clip.id);
  }
  return {
    clipIds: (selection?.clipIds ?? []).filter((id) => clipIds.has(id)),
    trackId: selection?.trackId && trackIds.has(selection.trackId) ? selection.trackId : null,
    rangeStart: selection?.rangeStart ?? null,
    rangeEnd: selection?.rangeEnd ?? null,
  };
}

export function applySelection(selection: SelectionSnapshot, timeline: Timeline | null): void {
  const pruned = pruneSelection(selection, timeline);
  useSelectionStore.setState({
    selectedClipIds: pruned.clipIds,
    selectedTrackId: pruned.trackId,
    rangeStart: pruned.rangeStart,
    rangeEnd: pruned.rangeEnd,
  });
}

function swapTimeline(timeline: Timeline, selection: SelectionSnapshot): void {
  useTimelineStore.getState().setTimeline(timeline, { preserveSelection: true, source: 'history' });
  applySelection(selection, timeline);
}

function entry(
  label: string,
  timeline: Timeline,
  timestamp = Date.now(),
  selection?: SelectionSnapshot,
): HistoryEntry {
  return { timestamp, label, timeline, selection: selection ?? captureSelection() };
}

function resolveMaxSize(fallback: number): number {
  const configured = useSettingsStore.getState?.().maxUndoHistory;
  if (typeof configured === 'number' && Number.isFinite(configured) && configured >= 10) {
    return Math.min(1000, Math.round(configured));
  }
  return fallback;
}

export const useHistoryStore = create<HistoryState>((set, get) => ({
  undoStack: [],
  redoStack: [],
  maxSize: 200,

  pushState: (timeline, label = 'edit', selection) => {
    const prev = get().undoStack[get().undoStack.length - 1];
    if (prev && prev.timeline === timeline) return;
    const snapshot = selection ?? captureSelection();
    const limit = resolveMaxSize(get().maxSize);
    set((state) => ({
      undoStack: [
        ...state.undoStack.slice(-(limit - 1)),
        { timestamp: Date.now(), label, timeline, selection: snapshot },
      ],
      redoStack: [],
    }));
  },

  undo: () => {
    const { undoStack } = get();
    if (undoStack.length === 0) return null;
    const target = undoStack[undoStack.length - 1];
    const current = useTimelineStore.getState().timeline;

    set((state) => ({
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, entry(target.label, current)],
    }));
    swapTimeline(target.timeline, target.selection);
    return target.timeline;
  },

  redo: () => {
    const { redoStack } = get();
    if (redoStack.length === 0) return null;
    const target = redoStack[redoStack.length - 1];
    const current = useTimelineStore.getState().timeline;

    set((state) => ({
      redoStack: state.redoStack.slice(0, -1),
      undoStack: [...state.undoStack, entry(target.label, current)],
    }));
    swapTimeline(target.timeline, target.selection);
    return target.timeline;
  },

  canUndo: () => get().undoStack.length > 0,
  canRedo: () => get().redoStack.length > 0,

  // WP-2.3：修复 jumpTo 标签错位——每条转入 redoStack 的未来快照都绑定导致该状态的精确动作标签
  jumpTo: (index) => {
    const { undoStack } = get();
    if (index < 0 || index >= undoStack.length) return null;
    const target = undoStack[index];
    const current = useTimelineStore.getState().timeline;
    const curSel = captureSelection();

    // 等价于连续执行 (undoStack.length - index) 次 undo()，但只触发一次状态切换
    const future: HistoryEntry[] = [];
    // 最远的未来状态 = current，其动作标签是栈顶条目 undoStack[last].label
    future.push(entry(undoStack[undoStack.length - 1].label, current, Date.now(), curSel));
    for (let k = undoStack.length - 1; k > index; k -= 1) {
      future.push(entry(
        undoStack[k - 1].label,
        undoStack[k].timeline,
        undoStack[k].timestamp,
        undoStack[k].selection,
      ));
    }

    set({ undoStack: undoStack.slice(0, index), redoStack: future });
    swapTimeline(target.timeline, target.selection);
    return target.timeline;
  },

  // WP-2.3：redoTo 改为单次原子状态切换（不再循环调用 N 次 setTimeline）
  redoTo: (index) => {
    const { undoStack, redoStack } = get();
    if (index < 0 || index >= redoStack.length) return null;
    const target = redoStack[index];
    const current = useTimelineStore.getState().timeline;
    const curSel = captureSelection();

    const appended: HistoryEntry[] = [];
    appended.push(entry(redoStack[redoStack.length - 1].label, current, Date.now(), curSel));
    for (let k = redoStack.length - 1; k > index; k -= 1) {
      appended.push(entry(
        redoStack[k - 1].label,
        redoStack[k].timeline,
        redoStack[k].timestamp,
        redoStack[k].selection,
      ));
    }

    set({
      undoStack: [...undoStack, ...appended],
      redoStack: redoStack.slice(0, index),
    });
    swapTimeline(target.timeline, target.selection);
    return target.timeline;
  },

  clear: () => set({ undoStack: [], redoStack: [] }),
}));
