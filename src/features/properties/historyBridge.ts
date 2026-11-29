/**
 * historyBridge — 属性检查器共享的历史合并与数值辅助函数（WP-3.3 拆出）。
 */
import { useTimelineStore } from '@/stores/timelineStore';
import { useHistoryStore } from '@/stores/historyStore';
import {
  beginCoalesceWindow, endCoalesceWindow, isCoalesceWindowOpen, shouldPush,
} from './historyCoalesce';
import type { Clip } from '@/types/timeline';

const draggingClipIds = new Set<string>();
let pointerIsDown = false;

type PointerGuard = { down: () => void; up: () => void };
const POINTER_GUARD_KEY = '__clipwrightPointerGuard';
if (typeof window !== 'undefined') {
  const g = globalThis as unknown as Record<string, PointerGuard | undefined>;
  const prev = g[POINTER_GUARD_KEY];
  if (prev) {
    window.removeEventListener('pointerdown', prev.down, true);
    window.removeEventListener('pointerup', prev.up, true);
    window.removeEventListener('pointercancel', prev.up, true);
    window.removeEventListener('blur', prev.up);
  }
  const onDown = () => { pointerIsDown = true; };
  const onUp = () => {
    pointerIsDown = false;
    for (const id of draggingClipIds) endCoalesceWindow(id);
    draggingClipIds.clear();
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
  window.addEventListener('blur', onUp);
  g[POINTER_GUARD_KEY] = { down: onDown, up: onUp };
}

export function pushHistoryCoalesced(clipId: string, label: string): void {
  if (!clipId) return;
  if (pointerIsDown && !isCoalesceWindowOpen(clipId)) {
    beginCoalesceWindow(clipId);
    draggingClipIds.add(clipId);
  }
  if (!shouldPush(clipId)) return;
  useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, label);
}

/** TL-11：防御旧项目/脏数据 `clip.keyframes` 非数组。 */
export function safeKeyframes(clip: { keyframes?: unknown }): NonNullable<Clip['keyframes']> {
  const kfs = (clip as { keyframes?: NonNullable<Clip['keyframes']> }).keyframes;
  return Array.isArray(kfs) ? kfs : [];
}

/** 轮75：多选整体平移的有效位移（按最小起点钳制，保持相对间距）。 */
export function effectiveShift(deltaSec: number, startSecs: number[]): number {
  if (!deltaSec || startSecs.length === 0) return 0;
  const minStart = Math.min(...startSecs);
  return Math.max(deltaSec, -minStart);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function clampNum(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(Math.max(v, lo), hi);
}

export function fadeMaxSec(durationSec: number): number {
  return Math.max(0.1, Math.round(durationSec * 100) / 100);
}

export const KEYFRAME_PROP_RANGES: Record<string, [number, number]> = {
  opacity: [0, 1],
  speed: [0.25, 4],
  volume: [0, 2],
  scale: [0.01, 10],
  rotation: [-3600, 3600],
  position_x: [-10000, 10000],
  position_y: [-10000, 10000],
  fx_brightness: [-10, 10],
  fx_contrast: [0, 10],
};

export function shortPropLabel(prop: string): string {
  const map: Record<string, string> = {
    opacity: 'op', speed: 'sp', scale: 'sc', rotation: 'rot',
    position_x: 'x', position_y: 'y', fx_brightness: 'br', fx_contrast: 'ct',
  };
  return map[prop] ?? prop.replace('position_', '').slice(0, 4);
}
