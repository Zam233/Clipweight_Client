/**
 * batchOps — 字幕批量编辑纯函数引擎（S4-FE-1）。
 *
 * 所有操作均为无副作用纯函数，200+ 条字幕下耗时 < 10ms，
 * 配合 timelineStore.batchUpdateClips / replaceCaptionClips 实现单步 Ctrl+Z 撤销。
 */
import type { Clip } from '@/types/timeline';

export interface FindReplaceOptions {
  find: string;
  replace: string;
  regex?: boolean;
  caseSensitive?: boolean;
  includeBilingual?: boolean;
  scopeIds?: string[];
}

export interface FindReplaceHit {
  clipId: string;
  field: 'text' | `bilingual:${string}`;
  before: string;
  after: string;
  count: number;
}

export interface FindReplaceResult {
  matches: FindReplaceHit[];
  updatesById: Record<string, Partial<Clip>>;
  hitCount: number;
  error?: string;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findReplaceCaptions(clips: Clip[], opts: FindReplaceOptions): FindReplaceResult {
  const needle = String(opts.find ?? '');
  if (!needle) return { matches: [], updatesById: {}, hitCount: 0 };

  let pattern: RegExp;
  try {
    const flags = opts.caseSensitive ? 'g' : 'gi';
    pattern = new RegExp(opts.regex ? needle : escapeRegExp(needle), flags);
  } catch (err) {
    return {
      matches: [],
      updatesById: {},
      hitCount: 0,
      error: err instanceof Error ? err.message : 'Invalid regular expression',
    };
  }

  const scope = opts.scopeIds && opts.scopeIds.length > 0 ? new Set(opts.scopeIds) : null;
  const matches: FindReplaceHit[] = [];
  const updatesById: Record<string, Partial<Clip>> = {};
  let hitCount = 0;

  for (const clip of clips) {
    if (scope && !scope.has(clip.id)) continue;
    const orig = String(clip.text ?? '');
    let textCount = 0;
    const nextText = orig.replace(pattern, (...args) => {
      textCount += 1;
      return opts.regex
        ? orig.slice(args[args.length - 2] as number, (args[args.length - 2] as number) + String(args[0]).length).replace(pattern, opts.replace)
        : opts.replace;
    });
    if (textCount > 0) {
      hitCount += textCount;
      matches.push({ clipId: clip.id, field: 'text', before: orig, after: nextText, count: textCount });
      updatesById[clip.id] = { ...(updatesById[clip.id] ?? {}), text: nextText };
    }

    if (opts.includeBilingual && clip.metadata && typeof clip.metadata.bilingual === 'object' && clip.metadata.bilingual) {
      const biMap = { ...(clip.metadata.bilingual as Record<string, string>) };
      let biChanged = false;
      for (const [lang, rawVal] of Object.entries(biMap)) {
        const bOrig = String(rawVal ?? '');
        let bCount = 0;
        const bNext = bOrig.replace(pattern, () => {
          bCount += 1;
          return opts.replace;
        });
        if (bCount > 0) {
          hitCount += bCount;
          biMap[lang] = bNext;
          biChanged = true;
          matches.push({
            clipId: clip.id,
            field: `bilingual:${lang}`,
            before: bOrig,
            after: bNext,
            count: bCount,
          });
        }
      }
      if (biChanged) {
        updatesById[clip.id] = {
          ...(updatesById[clip.id] ?? {}),
          metadata: { ...(clip.metadata ?? {}), bilingual: biMap },
        };
      }
    }
  }

  return { matches, updatesById, hitCount };
}

export type MixedOr<T> = T | 'MIXED' | null;

export interface MixedCaptionStyle {
  font: MixedOr<string>;
  font_weight: MixedOr<string>;
  font_size: MixedOr<number>;
  font_color: MixedOr<string>;
  stroke_color: MixedOr<string>;
  stroke_width: MixedOr<number>;
  text_align: MixedOr<string>;
  shadow_blur: MixedOr<number>;
  shadow_color: MixedOr<string>;
}

function resolveCommon<T>(values: Array<T | null | undefined>): MixedOr<T> {
  if (values.length === 0) return null;
  const first = values[0] ?? null;
  for (let i = 1; i < values.length; i += 1) {
    const cur = values[i] ?? null;
    if (cur !== first) return 'MIXED';
  }
  return first;
}

export function computeMixedCaptionStyle(clips: Clip[]): MixedCaptionStyle {
  return {
    font: resolveCommon(clips.map((c) => c.font)),
    font_weight: resolveCommon(clips.map((c) => c.font_weight)),
    font_size: resolveCommon(clips.map((c) => c.font_size)),
    font_color: resolveCommon(clips.map((c) => c.font_color)),
    stroke_color: resolveCommon(clips.map((c) => c.stroke_color)),
    stroke_width: resolveCommon(clips.map((c) => c.stroke_width)),
    text_align: resolveCommon(clips.map((c) => c.text_align)),
    shadow_blur: resolveCommon(clips.map((c) => c.shadow_blur)),
    shadow_color: resolveCommon(clips.map((c) => c.shadow_color)),
  };
}

export function mergeAdjacentCaptions(clips: Clip[], selectedIds: string[]): Clip[] {
  if (selectedIds.length < 2) return clips;
  const idSet = new Set(selectedIds);
  const picked = clips.filter((c) => idSet.has(c.id)).sort((a, b) => a.start_sec - b.start_sec);
  if (picked.length < 2) return clips;

  const first = picked[0];
  const lastEnd = Math.max(...picked.map((c) => c.start_sec + c.duration_sec));
  const mergedText = picked.map((c) => String(c.text ?? '').trim()).filter(Boolean).join('');
  const drop = new Set(picked.slice(1).map((c) => c.id));

  return clips
    .filter((c) => !drop.has(c.id))
    .map((c) =>
      c.id === first.id
        ? {
            ...c,
            text: mergedText,
            duration_sec: Math.max(0.2, Math.round((lastEnd - first.start_sec) * 1000) / 1000),
          }
        : c,
    );
}

export function shiftCaptionsTime(
  clips: Clip[],
  scopeIds: string[] | null,
  deltaMs: number,
): Record<string, Partial<Clip>> {
  if (!deltaMs) return {};
  const deltaSec = deltaMs / 1000;
  const set = scopeIds && scopeIds.length > 0 ? new Set(scopeIds) : null;
  const out: Record<string, Partial<Clip>> = {};
  for (const c of clips) {
    if (set && !set.has(c.id)) continue;
    out[c.id] = {
      start_sec: Math.max(0, Math.round((c.start_sec + deltaSec) * 1000) / 1000),
    };
  }
  return out;
}
