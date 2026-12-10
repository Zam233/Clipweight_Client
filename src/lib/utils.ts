import { clsx, type ClassValue } from 'clsx';
import { t as i18nT } from '@/i18n';
import { extendTailwindMerge } from 'tailwind-merge';
import { formatTimecodeFromSeconds } from '@/lib/mediaTime';
import type { ClipKind } from '@/types/timeline';

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: [
            'display',
            'headline',
            'title',
            'title-sm',
            'body',
            'body-sm',
            'label',
            'label-sm',
            'caption',
            'mono',
          ],
        },
      ],
      rounded: [{ rounded: ['cw-xs', 'cw-sm', 'cw-md', 'cw-lg', 'cw-full'] }],
    },
  },
});

/** Merge Tailwind classes with clsx */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Normalize a raw kind string to a valid ClipKind, with case-insensitive matching */
export function normalizeClipKind(raw: string | undefined | null): ClipKind {
  if (raw == null) return 'image';
  const k = raw.toLowerCase().trim();
  if (k === 'video' || k.startsWith('video')) return 'video';
  if (k === 'audio' || k === 'music' || k.startsWith('audio')) return 'audio';
  if (k === 'text' || k === 'caption') return 'text';
  if (k === 'image' || k === 'photo' || k.startsWith('image')) return 'image';
  if (k === 'waveform') return 'waveform';
  if (k === 'animation') return 'animation';
  if (k === 'shape') return 'shape';
  console.warn(`[normalizeClipKind] Unknown kind "${raw}", falling back to "image"`);
  return 'image';
}

/** Generate a short unique ID */
export function uid(prefix = ''): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  return prefix ? `${prefix}_${time}${rand}` : `${time}${rand}`;
}

/**
 * Format seconds to timecode HH:MM:SS:FF.
 *
 * O1：换算走 `lib/mediaTime` 的整数 tick（不再 `seconds * fps` 直乘），
 * NTSC 系帧率（29.97/23.976/59.94）自动使用 drop-frame 时间码（`HH:MM:SS;FF`）。
 */
export function formatTimecode(seconds: number, fps = 30): string {
  if (!isFinite(seconds) || seconds < 0 || fps <= 0 || !isFinite(fps)) return '00:00:00:00';
  return formatTimecodeFromSeconds(seconds, fps);
}

/** Format seconds to short display (e.g., "1:23.4") */
export function formatTimeShort(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0s';
  // 先四舍五入到 0.1s 再拆分，避免 59.96 → "60.0s"
  const rounded = Math.round(seconds * 10) / 10;
  const mm = Math.floor(rounded / 60);
  const ss = (rounded % 60).toFixed(1);
  return mm > 0 ? `${mm}:${ss.padStart(4, '0')}` : `${ss}s`;
}

/** Clamp a number between min and max */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Linear interpolation */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Debounce a function */
export function debounce<T extends (...args: unknown[]) => void>(
  fn: T,
  ms: number,
): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout>;
  return (...args: Parameters<T>) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/** Format duration in seconds to MM:SS */
export function fmtDur(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Relative time display in Chinese */
export function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return i18nT('feat_history.k_9e636642');
  if (min < 60) return i18nT('feat_history.k_7de43be8', { v0: min });
  const hr = Math.floor(min / 60);
  if (hr < 24) return i18nT('feat_history.k_8ae6f191', { v0: hr });
  const day = Math.floor(hr / 24);
  if (day < 7) return i18nT('feat_history.k_7eb3aff4', { v0: day });
  return new Date(iso).toLocaleDateString('zh-CN');
}

/** Throttle a function */
export function throttle<T extends (...args: unknown[]) => void>(
  fn: T,
  ms: number,
): (...args: Parameters<T>) => void {
  let last = 0;
  return (...args: Parameters<T>) => {
    const now = Date.now();
    if (now - last >= ms) {
      last = now;
      fn(...args);
    }
  };
}
