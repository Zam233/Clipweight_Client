import { create } from 'zustand';
import { t as i18nT } from '@/i18n';
import type {
  ChapterProductionConfig,
  Clip,
  ClipKind,
  SubtitleFeatureState,
  SubtitleProductionConfig,
  Timeline,
  TimelineMarker,
  Track,
} from '@/types/timeline';
import {
  createDefaultClip,
  createEmptyTimeline,
  computeTotalDuration,
  DEFAULT_CHAPTER_CONFIG,
  DEFAULT_SUBTITLE_CONFIG,
} from '@/types/timeline';
import { uid } from '@/lib/utils';
import { useSelectionStore } from './selectionStore';
import { usePreviewStore } from './previewStore';

interface TimelineState {
  timeline: Timeline;
  isDirty: boolean;

  // Timeline-level actions
  setTimeline: (
    timeline: Timeline,
    options?: {
      preserveSelection?: boolean;
      /** W07 (TL-01/TL-03)：写入来源，决定 isDirty 是否随替换被误清。缺省=server/旧行为。 */
      source?: 'server' | 'local' | 'history';
    },
  ) => void;
  resetTimeline: () => void;
  /** 轮75：保存成功后清除未保存标记（状态栏「未保存」指示用） */
  markSaved: () => void;
  updateTimelineMeta: (meta: Partial<Pick<Timeline, 'width' | 'height' | 'fps' | 'duration_sec'>>) => void;
  /** M8: 批量设置时间轴标记（引擎变更回调写回 store，随项目保存持久化） */
  setTimelineMarkers: (markers: TimelineMarker[]) => void;
  /** 全局字幕配置增量更新 */
  setSubtitleConfig: (patch: Partial<SubtitleProductionConfig>) => void;
  /** 全局章节配置增量更新 */
  setChapterConfig: (patch: Partial<ChapterProductionConfig>) => void;
  /** 更新字幕/章节惰性生成状态账本 */
  setSubtitleFeatureState: (featureState: SubtitleFeatureState) => void;
  /** 整轨替换字幕片段（用于导入/重切/重新对齐/惰性生成回写） */
  replaceCaptionClips: (clips: Clip[]) => void;
  /** 原子批量更新多条片段（单次写入供单步 Ctrl+Z 撤销） */
  batchUpdateClips: (updatesById: Record<string, Partial<Clip>>) => void;

  // Track actions
  addTrack: (kind: ClipKind, name?: string, index?: number) => string;
  removeTrack: (trackId: string) => void;
  reorderTrack: (trackId: string, newIndex: number) => void;
  toggleTrackLock: (trackId: string) => void;
  toggleTrackMute: (trackId: string) => void;
  toggleTrackHidden: (trackId: string) => void; // M7
  renameTrack: (trackId: string, name: string) => void;

  // Clip actions
  addClip: (trackId: string, clip: Partial<Clip> & { kind: ClipKind }) => string;
  removeClip: (clipId: string) => void;
  updateClip: (clipId: string, updates: Partial<Clip>) => void;
  /** MotionSpec 原子 metadata bundle；hash 不匹配时不写。返回是否写入。 */
  commitMotionSpecBundle: (
    clipId: string,
    expectedHash: string,
    bundle: Record<string, unknown>,
  ) => boolean;
  /** Apply updates to every clip on a track (caption style cascade). */
  updateTrackClips: (trackId: string, updates: Partial<Clip>) => void;
  moveClip: (clipId: string, targetTrackId: string, newStartSec: number) => void;
  splitClip: (clipId: string, splitTimeSec: number) => void;
  trimClipStart: (clipId: string, newStartSec: number) => void;
  trimClipEnd: (clipId: string, newEndSec: number) => void;
  /** M1: rolling 编辑 — 拖动相邻两片段共享边界，此消彼长，总时长不变 */
  rollingTrim: (clipId: string, deltaSec: number, edge: 'start' | 'end') => void;
  /** M1: slip 编辑 — 保持片段在时间轴位置不变，仅平移素材内容窗口 */
  slipClip: (clipId: string, deltaSec: number) => void;
  /** M1: slide 编辑 — 移动片段，同时让相邻片段伸缩补位，总时长不变 */
  slideClip: (clipId: string, deltaSec: number) => void;
  /** Ripple delete: remove clip and close the gap by shifting later clips left. */
  rippleDelete: (clipId: string) => void;
  /** Ripple insert: add a clip at a time, shifting later clips right to make room. */
  rippleInsert: (trackId: string, clip: Partial<Clip> & { kind: ClipKind }, atSec: number) => string;

  // Keyframe actions
  addKeyframe: (clipId: string, time: number, properties: Record<string, number>) => void;
  removeKeyframe: (clipId: string, time: number) => void;
  updateKeyframe: (clipId: string, time: number, properties: Record<string, number>) => void;

  // M2: 编组
  groupClips: (clipIds: string[]) => string | null;
  ungroupClips: (clipIds: string[]) => void;
  getGroupClipIds: (clipId: string) => string[];

  // C3: 嵌套序列
  createNestedSequence: (clipIds: string[]) => string | null;
  /** 展开嵌套序列：把内嵌子时间线的片段平铺回原轨道（按时间窗口重定位） */
  expandNestedSequence: (clipId: string) => void;

  // Query helpers
  getTrack: (trackId: string) => Track | undefined;
  getClip: (clipId: string) => Clip | undefined;
  findClipAtTime: (trackId: string, timeSec: number) => Clip | undefined;
  /** TL-05：片段是否在锁定轨上（写入守卫与 UI 禁用共用） */
  isClipOnLockedTrack: (clipId: string) => boolean;
  exportTimeline: () => Timeline;
}

/**
 * W07 (TL-01/TL-03)：最后一次「已落盘」的时间线引用（落盘基线）。
 *
 * 内部基线，不进 store 状态：history 来源（undo/redo/jumpTo）用它判断
 * 恢复出来的快照是否就是已保存的那一版，避免无条件把 isDirty 清成 false。
 * 记录时机：server 水合 / 缺省（兼容未显式传来源的旧调用点）、markSaved；
 * 清除时机：resetTimeline。local 来源不更新基线（改动尚未落盘）。
 */
let savedTimeline: Timeline | null = null;

/**
 * P1-04：关键帧时间基归一化——把 Agent 产出的绝对秒关键帧转换为编辑器约定的
 * clip_local 归一化基。判定保守：全部 time > 1 且 min(time) >= start_sec 时才转换
 * （归一化基本来就全 ≤1，重复调用幂等）；无法确定时不动，交给导出端不标记、
 * 由后端启发式判断。
 */
function normalizeKeyframeTimeBase(timeline: Timeline): Timeline {
  let changed = false;
  const tracks = (timeline.tracks ?? []).map((track) => ({
    ...track,
    clips: (track.clips ?? []).map((clip) => {
      const kfs = clip.keyframes;
      if (!Array.isArray(kfs) || kfs.length === 0) return clip;
      const dur = clip.duration_sec;
      if (!dur || dur <= 0) return clip;
      const times = kfs.map((k) => Number(k.time));
      if (times.some((t) => !Number.isFinite(t))) return clip;
      if (times.every((t) => t >= 0 && t <= 1)) return clip; // 已是归一化基
      if (!times.every((t) => t > 1)) return clip; // 混合基，保守不动
      const start = clip.start_sec ?? 0;
      // 容差与后端 `keyframes_expr._EPS`(0.05) 对齐：绝对秒在 JSON 里常被四舍五入到
      // 2 位，比 start_sec 差几毫秒就会被旧判据（0.001）判成「不在窗口内」而跳过归一化，
      // 预览于是把绝对秒当 [0,1] 用，整段停在首帧（实测 tc_531b39bc 差 -0.0042s）。
      if (Math.min(...times) < start - 0.05) return clip; // 时间确实不在片段窗口内，保守不动
      changed = true;
      return {
        ...clip,
        keyframes: kfs.map((kf) => ({
          ...kf,
          time: +Math.min(1, Math.max(0, (Number(kf.time) - start) / dur)).toFixed(6),
        })),
        metadata: { ...(clip.metadata ?? {}), kf_time_base: 'clip_local' },
      };
    }),
  }));
  return changed ? { ...timeline, tracks } : timeline;
}

export const useTimelineStore = create<TimelineState>((set, get) => ({
  timeline: createEmptyTimeline(),
  isDirty: false,

  setTimeline: (timeline, options) => {
    // P1-04：Agent 产出的关键帧用绝对秒（如 time=240），而编辑器插值约定
    // clip_local 归一化 [0,1]——不归一化会让动画恒停在首帧。全部 time > 1
    // 且带有效时长/起点时判定为绝对秒，转换为 (t-start)/duration。
    // 归一化后所有 time ≤ 1，重复调用幂等。
    const normalized = normalizeKeyframeTimeBase(timeline);
    // W07 (TL-01/TL-03)：按来源决定 isDirty，不能再「一替换就清脏」。
    // - local（JSON 导入 / 代理切换 / Agent 产物替换）：前端本地整体替换，尚未落盘 → 脏。
    // - history（undo/redo/jumpTo）：恢复的快照与落盘基线不同才算未保存；回到落盘快照 → 清脏。
    // - server / 缺省（兼容既有调用点）：来自服务端的水合，视为已落盘 → 清脏并记录基线。
    const source = options?.source;
    let isDirty: boolean;
    if (source === 'local') {
      isDirty = true;
    } else if (source === 'history') {
      isDirty = timeline !== savedTimeline;
    } else {
      isDirty = false;
      savedTimeline = normalized;
    }
    set({ timeline: normalized, isDirty });
    // 同步预览/选择状态，避免 playhead 钳位失效与悬空选择
    usePreviewStore.getState().setDuration(timeline.duration_sec);
    usePreviewStore.getState().setFps(timeline.fps);
    // O3：撤销/重做/历史跳转要恢复「当时的选择」，由 historyStore 在切换后写回，
    // 因此这些调用方传 preserveSelection=true 跳过这里的清空
    if (!options?.preserveSelection) {
      useSelectionStore.getState().deselectAll();
    }
    // V10: Undo/重做/导入/代理切换后重注册媒体——历史快照可能指向不同素材 URL
    // （动态 import 避免 store↔service 初始化耦合）
    void import('@/services/media/mediaManager').then(({ mediaManager }) =>
      mediaManager.registerTimeline(timeline),
    );
  },

  resetTimeline: () => {
    savedTimeline = null; // W07：清落盘基线
    set({ timeline: createEmptyTimeline(), isDirty: false });
    usePreviewStore.getState().setDuration(0);
    useSelectionStore.getState().deselectAll();
  },

  /** W07：保存成功后清脏，并把落盘基线更新为当前时间线（供 history 来源比较）。 */
  markSaved: () => {
    savedTimeline = get().timeline;
    set({ isDirty: false });
  },

  setTimelineMarkers: (markers) =>
    set((state) => ({
      timeline: { ...state.timeline, markers },
      isDirty: true,
    })),

  setSubtitleConfig: (patch) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        subtitle_config: {
          ...DEFAULT_SUBTITLE_CONFIG,
          ...(state.timeline.subtitle_config ?? {}),
          ...patch,
        },
      },
      isDirty: true,
    })),

  setChapterConfig: (patch) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        chapter_config: {
          ...DEFAULT_CHAPTER_CONFIG,
          ...(state.timeline.chapter_config ?? {}),
          ...patch,
        },
      },
      isDirty: true,
    })),

  setSubtitleFeatureState: (featureState) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        subtitle_feature_state: featureState,
      },
    })),

  replaceCaptionClips: (clips) =>
    set((state) => {
      const hasCaptionTrack = state.timeline.tracks.some((t) => t.kind === 'caption');
      const tracks = hasCaptionTrack
        ? state.timeline.tracks.map((t) =>
            t.kind === 'caption' && !t.locked
              ? { ...t, clips: clips.map((c) => ({ ...c, track_id: t.id })) }
              : t,
          )
        : [
            ...state.timeline.tracks,
            {
              id: uid('track'),
              name: i18nT('timeline.captionTrack', { defaultValue: '字幕轨' }),
              kind: 'caption' as const,
              index: state.timeline.tracks.length,
              clips: clips.map((c) => ({ ...c })),
              locked: false,
              muted: false,
            },
          ];
      return {
        timeline: {
          ...state.timeline,
          tracks,
          duration_sec: computeTotalDuration(tracks),
        },
        isDirty: true,
      };
    }),

  batchUpdateClips: (updatesById) =>
    set((state) => {
      const ids = Object.keys(updatesById);
      if (ids.length === 0) return state;
      const tracks = state.timeline.tracks.map((t) => {
        if (t.locked) return t;
        let touched = false;
        const nextClips = t.clips.map((c) => {
          const patch = updatesById[c.id];
          if (!patch) return c;
          touched = true;
          return { ...c, ...patch };
        });
        return touched ? { ...t, clips: nextClips } : t;
      });
      return {
        timeline: {
          ...state.timeline,
          tracks,
          duration_sec: computeTotalDuration(tracks),
        },
        isDirty: true,
      };
    }),

  updateTimelineMeta: (meta) =>
    set((state) => {
      const timeline = { ...state.timeline, ...meta };
      if (meta.duration_sec !== undefined) {
        usePreviewStore.getState().setDuration(meta.duration_sec);
      }
      if (meta.fps !== undefined) {
        usePreviewStore.getState().setFps(meta.fps);
      }
      return { timeline, isDirty: true };
    }),

  addTrack: (kind, name, index) => {
    const id = uid('track');
    set((state) => {
      const insertAt = index === undefined
        ? state.timeline.tracks.length
        : Math.max(0, Math.min(index, state.timeline.tracks.length));
      const track: Track = {
        id,
        name: name || `${kind.toUpperCase()} ${insertAt + 1}`,
        kind,
        index: insertAt,
        clips: [],
        locked: false,
        muted: false,
      };
      const tracks = [...state.timeline.tracks];
      tracks.splice(insertAt, 0, track);
      return {
        timeline: {
          ...state.timeline,
          tracks: tracks.map((t, i) => (t.index === i ? t : { ...t, index: i })),
        },
        isDirty: true,
      };
    });
    return id;
  },

  removeTrack: (trackId) => {
    const track = get().timeline.tracks.find((t) => t.id === trackId);
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks
          .filter((t) => t.id !== trackId)
          .map((t, i) => ({ ...t, index: i })),
      },
      isDirty: true,
    }));
    // 清理该轨道及其 clip 的选择，避免悬空引用
    if (track) {
      const removedIds = new Set(track.clips.map((c) => c.id));
      useSelectionStore.setState((s) => ({
        selectedClipIds: s.selectedClipIds.filter((id) => !removedIds.has(id)),
        selectedTrackId: s.selectedTrackId === trackId ? null : s.selectedTrackId,
      }));
    }
  },

  reorderTrack: (trackId, newIndex) =>
    set((state) => {
      const tracks = [...state.timeline.tracks];
      const oldIndex = tracks.findIndex((t) => t.id === trackId);
      if (oldIndex === -1 || oldIndex === newIndex) return state;
      const [moved] = tracks.splice(oldIndex, 1);
      tracks.splice(newIndex, 0, moved);
      return {
        timeline: {
          ...state.timeline,
          tracks: tracks.map((t, i) => ({ ...t, index: i })),
        },
        isDirty: true,
      };
    }),

  toggleTrackLock: (trackId) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, locked: !t.locked } : t,
        ),
      },
      isDirty: true,
    })),

  toggleTrackMute: (trackId) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, muted: !t.muted } : t,
        ),
      },
      isDirty: true,
    })),

  toggleTrackHidden: (trackId) => // M7: 轨道隐藏/独显
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, hidden: !t.hidden } : t,
        ),
      },
      isDirty: true,
    })),

  renameTrack: (trackId, name) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) =>
          t.id === trackId ? { ...t, name } : t,
        ),
      },
      isDirty: true,
    })),

  addClip: (trackId, clipData) => {
    const id = uid('clip');
    // TL-04 (W08)：store 最终写入层拒绝 locked/hidden 轨——引擎侧已提前反馈，
    // 这里是不变量收口的第二道闸（防止其它调用点绕过 UI 校验直接写入）。
    const targetTrack = get().timeline.tracks.find((t) => t.id === trackId);
    if (!targetTrack || targetTrack.locked || targetTrack.hidden) return '';
    set((state) => {
      const clip = createDefaultClip({ ...clipData, id, track_id: trackId });
      const tracks = state.timeline.tracks.map((t) =>
        t.id === trackId
          ? { ...t, clips: [...t.clips, clip].sort((a, b) => a.start_sec - b.start_sec) }
          : t,
      );
      return {
        timeline: {
          ...state.timeline,
          tracks,
          duration_sec: computeTotalDuration(tracks),
        },
        isDirty: true,
      };
    });
    return id;
  },

  removeClip: (clipId) => {
    // TL-05：锁定轨守卫下沉到 store —— UI（属性面板/时间线菜单/批量操作）
    // 绕不绕都改不动锁定轨上的片段，而不是只靠各调用点自觉。
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => {
      const tracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.filter((c) => c.id !== clipId),
      }));
      return {
        timeline: {
          ...state.timeline,
          tracks,
          duration_sec: computeTotalDuration(tracks),
        },
        isDirty: true,
      };
    });
    useSelectionStore.setState((s) => ({
      selectedClipIds: s.selectedClipIds.filter((id) => id !== clipId),
    }));
  },

  updateClip: (clipId, updates) => {
    // TL-05：锁定轨上的片段不可被属性面板/批量更新改写。
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => {
      const tracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) =>
          c.id === clipId ? { ...c, ...updates } : c,
        ),
      }));
      return {
        timeline: {
          ...state.timeline,
          tracks,
          duration_sec: computeTotalDuration(tracks),
        },
        isDirty: true,
      };
    });
  },

  commitMotionSpecBundle: (clipId, expectedHash, bundle) => {
    if (get().isClipOnLockedTrack(clipId)) return false;
    let found = false;
    let currentHash = '';
    for (const t of get().timeline.tracks) {
      for (const c of t.clips) {
        if (c.id === clipId) {
          found = true;
          currentHash = String((c.metadata as Record<string, unknown> | undefined)?.motion_spec_hash ?? '');
        }
      }
    }
    if (!found) return false;
    if (expectedHash && currentHash && currentHash !== expectedHash) return false;
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) => (
            c.id === clipId
              ? { ...c, metadata: { ...(c.metadata ?? {}), ...bundle } }
              : c
          )),
        })),
      },
      isDirty: true,
    }));
    return true;
  },

  updateTrackClips: (trackId, updates) =>
    set((state) => {
      const target = state.timeline.tracks.find((t) => t.id === trackId);
      if (!target || target.locked) return state;
      const tracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.id === trackId
          ? t.clips.map((c) => ({ ...c, ...updates }))
          : t.clips,
      }));
      return {
        timeline: {
          ...state.timeline,
          tracks,
          duration_sec: computeTotalDuration(tracks),
        },
        isDirty: true,
      };
    }),

  moveClip: (clipId, targetTrackId, newStartSec) =>
    set((state) => {
      let movedClip: Clip | undefined;
      // P1-30: 目标轨/源轨锁定 → 拒绝移动（业务不变量收口到 store 单点，
      // UI 层的校验只是提前反馈）
      const srcTrack = state.timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));
      const dstTrack = state.timeline.tracks.find((t) => t.id === targetTrackId);
      if (srcTrack?.locked || dstTrack?.locked) return state;
      // Remove from source
      const tracksWithout = state.timeline.tracks.map((t) => {
        const clip = t.clips.find((c) => c.id === clipId);
        if (clip) movedClip = clip;
        return { ...t, clips: t.clips.filter((c) => c.id !== clipId) };
      });
      if (!movedClip) return state;
      // Add to target
      const updatedClip = { ...movedClip, track_id: targetTrackId, start_sec: newStartSec };
      const tracks = tracksWithout.map((t) =>
        t.id === targetTrackId
          ? { ...t, clips: [...t.clips, updatedClip].sort((a, b) => a.start_sec - b.start_sec) }
          : t,
      );
      return {
        timeline: {
          ...state.timeline,
          tracks,
          duration_sec: computeTotalDuration(tracks),
        },
        isDirty: true,
      };
    }),

  splitClip: (clipId, splitTimeSec) => {
    // TL-05：锁定轨上的片段不可切分。
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => {
      const tracks = state.timeline.tracks.map((t) => {
        const clipIndex = t.clips.findIndex((c) => c.id === clipId);
        if (clipIndex === -1) return t;
        const clip = t.clips[clipIndex];
        const relSplit = splitTimeSec - clip.start_sec;
        if (relSplit <= 0 || relSplit >= clip.duration_sec) return t;

        // Remap keyframes: keyframes use normalized time [0,1]
        const kfs = clip.keyframes ?? [];
        const leftKfs = kfs
          .filter((k) => k.time * clip.duration_sec <= relSplit)
          .map((k) => ({ ...k, time: (k.time * clip.duration_sec) / relSplit }));
        const rightKfs = kfs
          .filter((k) => k.time * clip.duration_sec > relSplit)
          .map((k) => ({
            ...k,
            time: (k.time * clip.duration_sec - relSplit) / (clip.duration_sec - relSplit),
          }));

        const left: Clip = {
          ...clip,
          duration_sec: relSplit,
          keyframes: leftKfs,
        };
        const right: Clip = {
          ...clip,
          id: uid('clip'),
          start_sec: splitTimeSec,
          duration_sec: clip.duration_sec - relSplit,
          source_offset_sec: clip.source_offset_sec + relSplit * clip.speed,
          keyframes: rightKfs,
        };
        const clips = [...t.clips];
        clips.splice(clipIndex, 1, left, right);
        return { ...t, clips };
      });
      return {
        timeline: { ...state.timeline, tracks, duration_sec: computeTotalDuration(tracks) },
        isDirty: true,
      };
    });
  },

  trimClipStart: (clipId, newStartSec) => {
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => {
      const tracks = state.timeline.tracks.map((t) => {
        if (t.locked) return t;
        const target = t.clips.find((c) => c.id === clipId);
        if (!target) return t;
        // 轮73：左边界不越过同轨上一片段的结尾（与 trimClipEnd 对称，旧实现可拖出单轨重叠）
        const prevEnd = t.clips
          .filter((o) => o.id !== clipId && o.start_sec + o.duration_sec <= target.start_sec + 0.001)
          .reduce((m, o) => Math.max(m, o.start_sec + o.duration_sec), 0);
        return {
          ...t,
          clips: t.clips.map((c) => {
            if (c.id !== clipId) return c;
            // WP-0.4：真实音视频片段不可拉出 source_offset_sec < 0（避免冻结第 0 帧）
            const isBoundMedia = (c.kind === 'video' || c.kind === 'audio') && Boolean(c.asset_id);
            const minBySource = isBoundMedia && c.speed > 0
              ? c.start_sec - c.source_offset_sec / c.speed
              : 0;
            const minStart = Math.max(prevEnd, minBySource);
            const newStart = Math.max(minStart, Math.min(newStartSec, c.start_sec + c.duration_sec - 0.1));
            const delta = newStart - c.start_sec;
            return {
              ...c,
              start_sec: newStart,
              duration_sec: Math.max(0.1, c.duration_sec - delta),
              source_offset_sec: Math.max(0, c.source_offset_sec + delta * c.speed),
            };
          }),
        };
      });
      return {
        timeline: { ...state.timeline, tracks, duration_sec: computeTotalDuration(tracks) },
        isDirty: true,
      };
    });
  },

  trimClipEnd: (clipId, newEndSec) => {
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => {
      const tracks = state.timeline.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          if (c.id !== clipId) return c;
          // 批C(P1)：右边界不越过同轨下一片段起点（旧实现可拉出单轨重叠）
          const next = t.clips
            .filter((o) => o.id !== clipId && o.start_sec >= c.start_sec + 0.1)
            .sort((a, b) => a.start_sec - b.start_sec)[0];
          const maxEnd = next ? next.start_sec : Infinity;
          const newDuration = Math.max(0.1, Math.min(newEndSec, maxEnd) - c.start_sec);
          return { ...c, duration_sec: newDuration };
        }),
      }));
      return {
        timeline: { ...state.timeline, tracks, duration_sec: computeTotalDuration(tracks) },
        isDirty: true,
      };
    });
  },

  // M1: rolling 编辑 — 共享边界此消彼长，总时长不变。
  // edge='start'：调整 clipId 的起点，同时把同轨道紧邻的前一片段终点对向移动；
  // edge='end'：调整 clipId 的终点，同时把紧邻的后一片段起点对向移动。
  rollingTrim: (clipId, deltaSec, edge) => {
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => {
      const tracks = state.timeline.tracks.map((t) => {
        const sorted = [...t.clips].sort((a, b) => a.start_sec - b.start_sec);
        const idx = sorted.findIndex((c) => c.id === clipId);
        if (idx === -1) return t;
        const clip = sorted[idx];
        const updated = new Map<string, { start_sec: number; duration_sec: number; source_offset_sec?: number }>();
        // 批C(P1)：rolling 同时 remap source_offset_sec——视频/音频剪辑的
        // 内容窗口随边界移动（旧实现只改 start/duration → 素材内容跳变）
        const remapOffset = (c: { source_offset_sec?: number; speed?: number }, d: number) =>
          Math.max(0, (c.source_offset_sec ?? 0) + d * (c.speed ?? 1));
        if (edge === 'start') {
          const prev = sorted[idx - 1];
          if (!prev) return t; // 没有前一片段 → rolling 无从谈起
          const maxShrink = clip.duration_sec - 0.1;
          const maxGrow = prev.duration_sec - 0.1;
          const d = Math.max(-maxShrink, Math.min(maxGrow, deltaSec));
          updated.set(clip.id, {
            start_sec: clip.start_sec + d,
            duration_sec: clip.duration_sec - d,
            source_offset_sec: remapOffset(clip, d),
          });
          updated.set(prev.id, { start_sec: prev.start_sec, duration_sec: prev.duration_sec + d });
        } else {
          const next = sorted[idx + 1];
          if (!next) return t;
          const maxGrow = clip.duration_sec - 0.1;
          const maxShrink = next.duration_sec - 0.1;
          const d = Math.max(-maxGrow, Math.min(maxShrink, deltaSec));
          updated.set(clip.id, {
            start_sec: clip.start_sec,
            duration_sec: clip.duration_sec + d,
            // P2-08：尾边界延长只动出点，入点不变——旧实现在这里 remapOffset(clip,-d)
            // 会把 clip 自己的素材窗口整体前移（内容跳变）
            source_offset_sec: clip.source_offset_sec,
          });
          updated.set(next.id, {
            start_sec: next.start_sec + d,
            duration_sec: next.duration_sec - d,
            // 邻居头部被吃掉/让出 d 秒 → 其素材入点必须同步平移 d*speed，
            // 否则 rolling 后邻居从原素材位置继续播（画面跳变）
            source_offset_sec: remapOffset(next, d),
          });
        }
        return {
          ...t,
          clips: t.clips.map((c) => {
            const u = updated.get(c.id);
            return u ? { ...c, ...u } : c;
          }),
        };
      });
      return {
        timeline: { ...state.timeline, tracks, duration_sec: computeTotalDuration(tracks) },
        isDirty: true,
      };
    });
  },

  // M1: slip 编辑 — 素材窗口平移，时间轴位置与时长不变。
  slipClip: (clipId, deltaSec) => {
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) => {
            if (c.id !== clipId) return c;
            return { ...c, source_offset_sec: Math.max(0, c.source_offset_sec + deltaSec * c.speed) };
          }),
        })),
      },
      isDirty: true,
    }));
  },

  // M1: slide 编辑 — 移动片段，相邻片段伸缩补位，总时长不变。
  // 前移：前一片段终点前移、后一片段起点前移（若存在）；后移同理反向。
  slideClip: (clipId, deltaSec) => {
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => {
      const tracks = state.timeline.tracks.map((t) => {
        const sorted = [...t.clips].sort((a, b) => a.start_sec - b.start_sec);
        const idx = sorted.findIndex((c) => c.id === clipId);
        if (idx === -1) return t;
        const clip = sorted[idx];
        const prev = sorted[idx - 1];
        const next = sorted[idx + 1];
        // TL-02 (W08)：右移(delta>0) 压缩 next、左移(delta<0) 压缩 prev。
        // 旧实现把两项对调（右移被 prev 的可压缩量放行），A(10s)/B(1s)/C(1s)
        // 大幅右移会让 C 变成负时长。两个方向的邻居时长都必须恒 >=0.1s。
        // - 右移上限 = next 可压缩量；左移下限 = prev 可压缩量（本次修正的核心）。
        // - 无 prev 时再按 clip.start_sec 钳住右移（否则首片段右移会在 0 处留空洞，
        //   保持既有行为）；无 next 时再按自身时长兜底左移（否则总时长被缩短）。
        const maxFwd = next ? next.duration_sec - 0.1 : clip.duration_sec - 0.1;
        const maxBack = prev ? prev.duration_sec - 0.1 : clip.start_sec;
        const fwdCap = prev ? maxFwd : Math.min(maxFwd, clip.start_sec);
        const backCap = next ? maxBack : Math.min(maxBack, clip.duration_sec - 0.1);
        const d = Math.max(-backCap, Math.min(fwdCap, deltaSec));
        const updated = new Map<string, { start_sec: number; duration_sec: number }>();
        updated.set(clip.id, { start_sec: clip.start_sec + d, duration_sec: clip.duration_sec });
        if (prev) {
          updated.set(prev.id, { start_sec: prev.start_sec, duration_sec: prev.duration_sec + d });
        }
        if (next) {
          updated.set(next.id, { start_sec: next.start_sec + d, duration_sec: next.duration_sec - d });
        }
        return {
          ...t,
          clips: t.clips.map((c) => {
            const u = updated.get(c.id);
            return u ? { ...c, ...u } : c;
          }),
        };
      });
      return {
        timeline: { ...state.timeline, tracks, duration_sec: computeTotalDuration(tracks) },
        isDirty: true,
      };
    });
  },

  rippleDelete: (clipId) => {
    if (get().isClipOnLockedTrack(clipId)) return;
    const removedIds = new Set<string>();
    set((state) => {
      // 定位被删片段
      let target: Clip | undefined;
      for (const t of state.timeline.tracks) {
        const c = t.clips.find((cc) => cc.id === clipId);
        if (c) { target = c; break; }
      }
      if (!target) return state;

      // P1-31: 编组扩散——同组片段一并删除，波纹窗口取组的整体跨度
      const groupIds = new Set(state.getGroupClipIds(clipId));
      if (groupIds.size === 0) groupIds.add(clipId); // 无组 → 仅删除自身
      let winStart = target.start_sec;
      let winEnd = target.start_sec + target.duration_sec;
      if (groupIds.size > 1) {
        for (const t of state.timeline.tracks) {
          for (const c of t.clips) {
            if (!groupIds.has(c.id)) continue;
            winStart = Math.min(winStart, c.start_sec);
            winEnd = Math.max(winEnd, c.start_sec + c.duration_sec);
          }
        }
      }
      const window = winEnd - winStart;

      const tracks = state.timeline.tracks.map((t) => {
        if (t.locked) return t; // 锁定轨不动
        const kept: Clip[] = [];
        let touched = false;
        for (const c of t.clips) {
          if (groupIds.has(c.id)) { removedIds.add(c.id); touched = true; continue; }
          // 窗口之后的片段整体左移——音频/字幕与画面同步前移，不再失同步
          // （旧实现只左移被删片段所在轨，其余轨道保持原位）
          if (c.start_sec >= winEnd - 0.0001) {
            kept.push({ ...c, start_sec: Math.max(0, c.start_sec - window) });
            touched = true;
          } else {
            kept.push(c);
          }
        }
        return touched ? { ...t, clips: kept } : t;
      });
      return {
        timeline: { ...state.timeline, tracks, duration_sec: computeTotalDuration(tracks) },
        isDirty: true,
      };
    });
    useSelectionStore.setState((s) => ({
      selectedClipIds: s.selectedClipIds.filter((id) => id !== clipId && !removedIds.has(id)),
    }));
  },

  rippleInsert: (trackId, clipData, atSec) => {
    const targetTrack = get().timeline.tracks.find((t) => t.id === trackId);
    if (!targetTrack || targetTrack.locked || targetTrack.hidden) return '';
    const id = uid('clip');
    set((state) => {
      const newClip = createDefaultClip({ ...clipData, id, track_id: trackId, start_sec: atSec });
      const insertedDur = newClip.duration_sec;
      const tracks = state.timeline.tracks.map((t) => {
        if (t.id !== trackId) return t;
        const clips = t.clips
          .map((c) =>
            c.start_sec >= atSec - 0.0001
              ? { ...c, start_sec: c.start_sec + insertedDur }
              : c,
          );
        return { ...t, clips: [...clips, newClip].sort((a, b) => a.start_sec - b.start_sec) };
      });
      return {
        timeline: { ...state.timeline, tracks, duration_sec: computeTotalDuration(tracks) },
        isDirty: true,
      };
    });
    return id;
  },

  addKeyframe: (clipId, time, properties) => {
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) => {
            if (c.id !== clipId) return c;
            const existing = c.keyframes.findIndex((k) => Math.abs(k.time - time) < 0.001);
            const keyframes = [...c.keyframes];
            if (existing >= 0) {
              keyframes[existing] = { ...keyframes[existing], properties: { ...keyframes[existing].properties, ...properties } };
            } else {
              keyframes.push({ time, properties });
              keyframes.sort((a, b) => a.time - b.time);
            }
            return { ...c, keyframes };
          }),
        })),
      },
      isDirty: true,
    }));
  },

  removeKeyframe: (clipId, time) => {
    if (get().isClipOnLockedTrack(clipId)) return;
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) =>
            c.id === clipId
              ? { ...c, keyframes: c.keyframes.filter((k) => Math.abs(k.time - time) >= 0.001) }
              : c,
          ),
        })),
      },
      isDirty: true,
    }));
  },

  updateKeyframe: (clipId, time, properties) =>
    get().addKeyframe(clipId, time, properties),

  // M2: 编组 — 为指定片段分配同一 group_id（≥2 个才成组）
  groupClips: (clipIds) => {
    const ids = [...new Set(clipIds)].filter((id) => get().getClip(id) && !get().isClipOnLockedTrack(id));
    if (ids.length < 2) return null;
    // 合并已有组：若任一片段已属于某组，沿用该组 id（其余组归并进来）
    let groupId: string | null = null;
    for (const id of ids) {
      const c = get().getClip(id);
      if (c?.group_id) { groupId = c.group_id; break; }
    }
    if (!groupId) groupId = uid('grp');
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) => (ids.includes(c.id) ? { ...c, group_id: groupId } : c)),
        })),
      },
      isDirty: true,
    }));
    return groupId;
  },

  ungroupClips: (clipIds) => {
    set((state) => ({
      timeline: {
        ...state.timeline,
        tracks: state.timeline.tracks.map((t) => (t.locked ? t : {
          ...t,
          clips: t.clips.map((c) => (clipIds.includes(c.id) ? { ...c, group_id: null } : c)),
        })),
      },
      isDirty: true,
    }));
  },

  getGroupClipIds: (clipId) => {
    const clip = get().getClip(clipId);
    if (!clip?.group_id) return [];
    const gid = clip.group_id;
    const out: string[] = [];
    for (const t of get().timeline.tracks) {
      for (const c of t.clips) {
        if (c.group_id === gid) out.push(c.id);
      }
    }
    return out;
  },

  // C3: 把选中片段折叠为一个嵌套序列片段（保留相对时间布局，替换为一个引用子时间线的 clip）
  createNestedSequence: (clipIds) => {
    const ids = [...new Set(clipIds)];
    if (ids.length < 2) return null;
    // 收集片段及其所在轨道
    const state = get().timeline;
    const selected: { clip: Clip; track: Track }[] = [];
    for (const t of state.tracks) {
      for (const c of t.clips) {
        if (ids.includes(c.id)) selected.push({ clip: c, track: t });
      }
    }
    if (selected.length < 2) return null;
    const minStart = Math.min(...selected.map((s) => s.clip.start_sec));
    const maxEnd = Math.max(...selected.map((s) => s.clip.start_sec + s.clip.duration_sec));
    const duration = Math.max(0.1, maxEnd - minStart);
    // 构建子时间线：每个来源轨道映射为一条子轨道，片段时间相对 minStart
    const nestedTracks: Track[] = selected.map((s, i) => ({
      id: uid('track'),
      name: s.track.name,
      kind: s.track.kind,
      index: i,
      locked: false,
      muted: false,
      clips: [{
        ...s.clip,
        id: uid('clip'),
        track_id: '',
        start_sec: s.clip.start_sec - minStart,
      }],
    }));
    const nested: Timeline = {
      id: uid('nest'),
      width: state.width,
      height: state.height,
      fps: state.fps,
      duration_sec: duration,
      tracks: nestedTracks,
      markers: [],
    };
    // 新建一个 video 轨道放置嵌套片段，移除原片段
    const nestClipId = uid('clip');
    const nestTrackId = uid('track');
    const tracks = state.tracks.map((t) => ({
      ...t,
      clips: t.clips.filter((c) => !ids.includes(c.id)),
    }));
    tracks.push({
      id: nestTrackId,
      name: i18nT('runtime.k_b88ae2c8', { v0: ids.length }),
      kind: 'video',
      index: tracks.length,
      locked: false,
      muted: false,
      clips: [{
        ...createDefaultClip({
          id: nestClipId,
          kind: 'video',
          track_id: nestTrackId,
          start_sec: minStart,
          duration_sec: duration,
          nested_timeline: nested,
        }),
        id: nestClipId,
        track_id: nestTrackId,
        start_sec: minStart,
        duration_sec: duration,
        nested_timeline: nested,
      }],
    });
    set({
      timeline: { ...state, tracks, duration_sec: computeTotalDuration(tracks) },
      isDirty: true,
    });
    return nestClipId;
  },

  // C3: 展开嵌套序列 — 子时间线片段平铺回（相对窗口 + 父片段起点），删除嵌套片段
  expandNestedSequence: (clipId) => {
    const state = get().timeline;
    let parent: Clip | null = null;
    let parentTrack: Track | null = null;
    for (const t of state.tracks) {
      for (const c of t.clips) {
        if (c.id === clipId) { parent = c; parentTrack = t; }
      }
    }
    if (!parent || !parent.nested_timeline) return;
    const nt = parent.nested_timeline;
    const flat: { clip: Clip; track: Track }[] = [];
    for (const t of nt.tracks) {
      for (const c of t.clips) {
        flat.push({ clip: c, track: t });
      }
    }
    if (flat.length === 0) return;
    // TL-07（PRD §5C P2）：按**子轨**逐条展开回主时间线——旧实现把所有片段
    // 平铺到父轨单轨，跨类型混轨（视频/音频同轨）与同轨重叠。创建时每条来源轨
    // 映射为一条子轨（同名同 kind），展开时按 (name, kind) 找回或重建对应轨道，
    // 往返后 clip 回到各自来源轨道且不重叠。
    let tracks = state.tracks.map((t) => ({
      ...t,
      clips: t.clips.filter((c) => c.id !== clipId),
    }));
    const findOrCreateTrack = (sub: Track): Track => {
      const existing = tracks.find(
        (t) => t.kind === sub.kind && t.name === sub.name && !t.locked);
      if (existing) return existing;
      const created: Track = {
        id: uid('track'),
        name: sub.name,
        kind: sub.kind,
        index: tracks.length,
        locked: false,
        muted: false,
        clips: [],
      };
      tracks = [...tracks, created];
      return created;
    };
    for (const { clip, track } of flat) {
      const target = findOrCreateTrack(track);
      target.clips.push({
        ...clip,
        id: uid('clip'),
        track_id: target.id,
        start_sec: parent!.start_sec + clip.start_sec,
      });
      target.clips.sort((a, b) => a.start_sec - b.start_sec);
    }
    set({
      timeline: { ...state, tracks, duration_sec: computeTotalDuration(tracks) },
      isDirty: true,
    });
  },

  getTrack: (trackId) =>
    get().timeline.tracks.find((t) => t.id === trackId),

  getClip: (clipId) => {
    for (const track of get().timeline.tracks) {
      const clip = track.clips.find((c) => c.id === clipId);
      if (clip) return clip;
    }
    return undefined;
  },

  findClipAtTime: (trackId, timeSec) => {
    const track = get().timeline.tracks.find((t) => t.id === trackId);
    // TL-09：隐藏/锁定轨不参与命中查询（与引擎 hitTestClip 同口径）
    if (!track || track.hidden || track.locked) return undefined;
    return track.clips.find(
      (c) => timeSec >= c.start_sec && timeSec < c.start_sec + c.duration_sec,
    );
  },

  /**
   * TL-05（PRD §5C P2）：该片段是否位于锁定轨。
   *
   * 守卫下沉到 store 的理由：属性面板（updateClip/batchUpdate）、时间线菜单
   * （removeClip/rippleDelete/splitClip）与键盘命令各自会调 store，只在 UI 上
   * 加 disabled 很容易漏掉一条路径。store 层统一拒绝，UI 只是可读性优化。
   */
  isClipOnLockedTrack: (clipId) =>
    get().timeline.tracks.some(
      (t) => t.locked && t.clips.some((c) => c.id === clipId),
    ),

  exportTimeline: () => {
    const { timeline } = get();
    const cloned = structuredClone(timeline);
    // V3: 关键帧契约对齐——前端属性名/归一化时间 → 后端属性名/绝对秒
    const propMap: Record<string, string> = {
      position_x: 'translate_x',
      position_y: 'translate_y',
      scale: 'scale_x',
      rotation: 'rotate',
    };
    for (const track of cloned.tracks ?? []) {
      for (const clip of track.clips ?? []) {
        const kfs = clip.keyframes;
        if (!Array.isArray(kfs) || kfs.length === 0) continue;
        const dur = clip.duration_sec || 1;
        // P1-04：仅在关键帧确实处于归一化时间基（全 ≤1）时才标记 clip_local 并转秒；
        // 绝对秒关键帧保持原样——盲目标记曾让后端 shift=0 + duration 钳制把动画压成常量
        if (!kfs.every((kf) => typeof kf.time === 'number' && kf.time >= 0 && kf.time <= 1)) continue;
        // V3: 标记关键帧时间基——后端 normalize_keyframe_times 据此做确定性
        // 归一化（translate 单位 likewise：clip_local = 画幅比例）
        const meta = { ...(clip.metadata ?? {}), kf_time_base: 'clip_local' };
        clip.metadata = meta;
        for (const kf of kfs) {
          // 归一化时间 → 绝对秒
          if (kf.time <= 1) kf.time = +(kf.time * dur).toFixed(3);
          // 属性名映射
          const p = kf.properties as Record<string, unknown> | undefined;
          if (!p) continue;
          for (const [fe, be] of Object.entries(propMap)) {
            if (fe in p) { p[be] = p[fe]; delete p[fe]; }
          }
        }
      }
    }
    return cloned;
  },
}));
