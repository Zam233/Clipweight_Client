import { useEffect } from 'react';
import { t as i18nT } from '@/i18n';
import { keybindingEngine } from './KeybindingEngine';
import { useTimelineStore } from '@/stores/timelineStore';
import { useHistoryStore } from '@/stores/historyStore';
import { motionSpecOf } from '@/features/textMotion/adapter';
import { removeKeyframe as removeSpecKeyframe } from '@/features/textMotion/draft';
import { usePreviewStore } from '@/stores/previewStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { uid } from '@/lib/utils';
import { frameDuration, frameStep } from '@/lib/mediaTime';
import { clipClipboard } from '@/features/timeline/components/EditorToolbar';
import {
  extractCopyableAttributes, filterFieldsForKind,
  useClipAttributeClipboard,
} from '@/features/properties/clipAttributeClipboard';
import { toast } from '@/stores/toastStore';
import type { Clip } from '@/types/timeline';

export function useGlobalKeybindings() {

  useEffect(() => {
    // O3：undo/redo 由 historyStore 自己切换时间线并恢复当时的选择
    const undo = () => {
      useHistoryStore.getState().undo();
    };
    const redo = () => {
      useHistoryStore.getState().redo();
    };

    const splitSelected = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      const store = useTimelineStore.getState();
      const t = usePreviewStore.getState().currentTimeSec;
      // 一次手势只推一个撤销点：先快照再批量切分
      let pushed = false;
      for (const cid of sel) {
        for (const tr of store.timeline.tracks) {
          const clip = tr.clips.find((c) => c.id === cid);
          if (clip && t > clip.start_sec && t < clip.start_sec + clip.duration_sec) {
            if (!pushed) {
              useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'split');
              pushed = true;
            }
            store.splitClip(clip.id, t);
            break;
          }
        }
      }
    };

    const toggleLoop = () => usePreviewStore.getState().toggleLoop();

    const deleteSelected = () => {
      // 先删除选中的 MotionSpec keyframe；只有没有 keyframe 选中时才删除片段。
      const kf = useSelectionStore.getState().selectedKeyframe;
      if (kf) {
        const tl = useTimelineStore.getState().timeline;
        const clip = tl.tracks.flatMap((t) => t.clips).find((c) => c.id === kf.clipId);
        const spec = motionSpecOf(clip?.metadata);
        if (spec) {
          const next = removeSpecKeyframe(spec, kf.layerId, kf.index);
          const layer = spec.layers.find((l) => l.id === kf.layerId);
          if ((next.layers.find((l) => l.id === kf.layerId)?.keyframes?.length ?? 0)
            < (layer?.keyframes?.length ?? 0)) {
            useHistoryStore.getState().pushState(tl, 'delete keyframe');
            useTimelineStore.getState().updateClip(kf.clipId, {
              metadata: { ...(clip?.metadata ?? {}), motion_spec: next, motion_spec_draft: true },
            });
            useSelectionStore.getState().selectKeyframe(null);
            return;
          }
        }
      }
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'delete');
      const store = useTimelineStore.getState();
      sel.forEach((id) => store.removeClip(id));
      useSelectionStore.getState().deselectAll();
    };

    const toggleMuteSelectedTrack = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      const cid = sel[0];
      for (const tr of store.timeline.tracks) {
        if (tr.clips.some((c) => c.id === cid)) {
          store.toggleTrackMute(tr.id);
          break;
        }
      }
    };

    const toggleLockSelectedTrack = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      const cid = sel[0];
      for (const tr of store.timeline.tracks) {
        if (tr.clips.some((c) => c.id === cid)) {
          store.toggleTrackLock(tr.id);
          break;
        }
      }
    };

    const saveProject = () => {
      useProjectStore.getState().requestSave();
    };

    const copyClips = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      const found: typeof clipClipboard.clips = [];
      for (const tr of store.timeline.tracks) {
        for (const c of tr.clips) {
          if (sel.includes(c.id)) found.push(c);
        }
      }
      if (found.length > 0) {
        // 按起始时间排序：粘贴偏移以最早的片段为锚点
        clipClipboard.clips = [...found].sort((a, b) => a.start_sec - b.start_sec);
      }
    };

    // 批C(P1)：粘贴深拷贝——剥离 group_id（避免加入原分组）、
    // nested_timeline/keyframes 深拷贝（旧实现共享引用，改一个巢改俩）
    const deepCopyClip = (src: typeof clipClipboard.clips[number]) => ({
      ...structuredClone(src),
      id: uid('clip'),
      group_id: undefined as unknown as typeof src.group_id,
      nested_timeline: src.nested_timeline
        ? (structuredClone(src.nested_timeline) as typeof src.nested_timeline)
        : undefined,
    });

    const pasteClips = () => {
      if (clipClipboard.clips.length === 0) return;
      const store = useTimelineStore.getState();
      const t = usePreviewStore.getState().currentTimeSec;
      useHistoryStore.getState().pushState(store.timeline, 'paste');
      for (const src of clipClipboard.clips) {
        const copy = deepCopyClip(src);
        const track = store.timeline.tracks.find((tr) => tr.id === src.track_id || tr.kind === src.kind);
        if (!track || track.locked) continue;
        store.addClip(track.id, {
          ...copy,
          id: uid('clip'),
          start_sec: t + (copy.start_sec - clipClipboard.clips[0].start_sec),
          asset_id: copy.asset_id,
          kind: copy.kind,
          keyframes: copy.keyframes?.map((kf) => ({ ...kf })),
        });
      }
    };

    // M3: 复制/粘贴属性（跨项目）
    const copyAttributes = () => {
      const store = useTimelineStore.getState();
      const firstId = useSelectionStore.getState().selectedClipIds[0];
      if (!firstId) return;
      for (const tr of store.timeline.tracks) {
        const c = tr.clips.find((cc) => cc.id === firstId);
        if (c) {
          useClipAttributeClipboard.getState().set(extractCopyableAttributes(c), c.kind as Clip['kind']);
          toast(i18nT('feat_keyboard.k_b978c924'), 'success');
          return;
        }
      }
    };

    const pasteAttributes = () => {
      const fields = useClipAttributeClipboard.getState().fields;
      if (!fields) return;
      const store = useTimelineStore.getState();
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      useHistoryStore.getState().pushState(store.timeline, 'paste-attrs');
      for (const tr of store.timeline.tracks) {
        for (const c of tr.clips) {
          if (sel.includes(c.id)) {
            const filtered = filterFieldsForKind(fields, c.kind as Clip['kind']);
            const entries = Object.entries(filtered);
            if (entries.length > 0) {
              store.updateClip(c.id, Object.fromEntries(entries) as Partial<Clip>);
            }
          }
        }
      }
      toast(i18nT('feat_keyboard.k_605310f6'), 'success');
    };

    const cutClips = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;      const store = useTimelineStore.getState();
      const found: typeof clipClipboard.clips = [];
      for (const tr of store.timeline.tracks) {
        for (const c of tr.clips) {
          if (sel.includes(c.id)) found.push(c);
        }
      }
      if (found.length > 0) {
        clipClipboard.clips = [...found].sort((a, b) => a.start_sec - b.start_sec);
        useHistoryStore.getState().pushState(store.timeline, 'cut');
        sel.forEach((id) => store.removeClip(id));
        useSelectionStore.getState().deselectAll();
      }
    };

    const duplicateClips = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      const found: typeof clipClipboard.clips = [];
      for (const tr of store.timeline.tracks) {
        for (const c of tr.clips) {
          if (sel.includes(c.id)) found.push(c);
        }
      }
      if (found.length === 0) return;
      // Sort by start time to preserve relative positions
      found.sort((a, b) => a.start_sec - b.start_sec);
      const offset = 1; // 1 second offset for pasted duplicates
      useHistoryStore.getState().pushState(store.timeline, 'duplicate');
      for (const src of found) {
        const copy = deepCopyClip(src);
        const track = store.timeline.tracks.find((tr) => tr.id === src.track_id || tr.kind === src.kind);
        if (!track || track.locked) continue;
        store.addClip(track.id, {
          ...copy,
          id: uid('clip'),
          start_sec: src.start_sec + offset,
          asset_id: copy.asset_id,
          kind: copy.kind,
          keyframes: copy.keyframes?.map((kf) => ({ ...kf })),
        });
      }
    };

    const selectAll = () => {
      const store = useTimelineStore.getState();
      const sel = useSelectionStore.getState();
      sel.deselectAll();
      for (const tr of store.timeline.tracks) {
        if (tr.locked) continue;
        for (const c of tr.clips) {
          sel.selectClip(c.id, true);
        }
      }
    };

    const deselectAll = () => {
      useSelectionStore.getState().deselectAll();
    };

    const toolSelect = () => useSelectionStore.getState().setToolMode('select');
    const toolRazor = () => useSelectionStore.getState().setToolMode('razor');
    const toolRange = () => useSelectionStore.getState().setToolMode('range');

    const nudgeLeft = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      const fps = store.timeline.fps || 30;
      useHistoryStore.getState().pushState(store.timeline, 'nudge');
      for (const cid of sel) {
        const clip = store.getClip(cid);
        if (!clip) continue;
        // O1：按帧步进走整数 tick（`1/fps` 在 29.97 下会偏离帧网格）
        store.moveClip(cid, clip.track_id, Math.max(0, frameStep(clip.start_sec, fps, -1)));
      }
    };

    const nudgeRight = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      const fps = store.timeline.fps || 30;
      useHistoryStore.getState().pushState(store.timeline, 'nudge');
      for (const cid of sel) {
        const clip = store.getClip(cid);
        if (!clip) continue;
        store.moveClip(cid, clip.track_id, frameStep(clip.start_sec, fps, 1));
      }
    };

    const trimStartIn = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      const fps = store.timeline.fps || 30;
      useHistoryStore.getState().pushState(store.timeline, 'trim');
      for (const cid of sel) {
        const clip = store.getClip(cid);
        if (!clip) continue;
        store.trimClipStart(cid, Math.max(0, frameStep(clip.start_sec, fps, 1)));
      }
    };

    const trimEndOut = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      const fps = store.timeline.fps || 30;
      useHistoryStore.getState().pushState(store.timeline, 'trim');
      for (const cid of sel) {
        const clip = store.getClip(cid);
        if (!clip) continue;
        const newEnd = frameStep(clip.start_sec + clip.duration_sec, fps, -1);
        if (newEnd > clip.start_sec + 0.1) {
          store.trimClipEnd(cid, newEnd);
        }
      }
    };

    // M1: slip（Alt+←/→ 平移素材窗口）/ slide（Shift+Alt+←/→ 移动片段并补位）
    const slipBy = (dir: 1 | -1) => {
      const sel = useSelectionStore.getState().selectedClipIds;
      const first = sel[0];
      if (!first) return;
      const store = useTimelineStore.getState();
      const offset = dir * frameDuration(store.timeline.fps || 30);
      useHistoryStore.getState().pushState(store.timeline, 'slip');
      sel.forEach((cid) => store.slipClip(cid, offset));
    };
    const slideBy = (dir: 1 | -1) => {
      const sel = useSelectionStore.getState().selectedClipIds;
      const first = sel[0];
      if (!first) return;
      const store = useTimelineStore.getState();
      const offset = dir * frameDuration(store.timeline.fps || 30);
      useHistoryStore.getState().pushState(store.timeline, 'slide');
      sel.forEach((cid) => store.slideClip(cid, offset));
    };

    // M2: 编组 / 解组
    const groupSelected = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length < 2) return;
      const store = useTimelineStore.getState();
      useHistoryStore.getState().pushState(store.timeline, 'group');
      store.groupClips(sel);
      toast(i18nT('feat_keyboard.k_aaafa124'), 'success');
    };
    const ungroupSelected = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      useHistoryStore.getState().pushState(store.timeline, 'ungroup');
      store.ungroupClips(sel);
      toast(i18nT('feat_keyboard.k_9405ce4a'), 'success');
    };

    const moveClipUp = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      useHistoryStore.getState().pushState(store.timeline, 'move-track');
      for (const cid of sel) {
        const clip = store.getClip(cid);
        if (!clip) continue;
        const tracks = store.timeline.tracks;
        const idx = tracks.findIndex((t) => t.id === clip.track_id);
        if (idx <= 0) continue;
        const targetTrack = tracks[idx - 1];
        if (targetTrack.locked) continue;
        if (targetTrack.kind !== clip.kind) continue;
        store.moveClip(cid, targetTrack.id, clip.start_sec);
      }
    };

    const moveClipDown = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      useHistoryStore.getState().pushState(store.timeline, 'move-track');
      for (const cid of sel) {
        const clip = store.getClip(cid);
        if (!clip) continue;
        const tracks = store.timeline.tracks;
        const idx = tracks.findIndex((t) => t.id === clip.track_id);
        if (idx < 0 || idx >= tracks.length - 1) continue;
        const targetTrack = tracks[idx + 1];
        if (targetTrack.locked) continue;
        if (targetTrack.kind !== clip.kind) continue;
        store.moveClip(cid, targetTrack.id, clip.start_sec);
      }
    };

    const addKeyframeAtPlayhead = () => {
      const sel = useSelectionStore.getState().selectedClipIds;
      if (sel.length === 0) return;
      const store = useTimelineStore.getState();
      const t = usePreviewStore.getState().currentTimeSec;
      // 一次手势只推一个撤销点
      useHistoryStore.getState().pushState(store.timeline, 'add-keyframe');
      for (const cid of sel) {
        const clip = store.getClip(cid);
        if (!clip) continue;
        const relT = clip.duration_sec > 0 ? (t - clip.start_sec) / clip.duration_sec : 0;
        if (relT < 0 || relT > 1) continue;
        const existing = clip.keyframes?.find((k) => Math.abs(k.time - relT) < 0.005);
        if (existing) {
          store.updateClip(cid, {
            keyframes: clip.keyframes?.map((k) =>
              Math.abs(k.time - relT) < 0.005
                ? { ...k, properties: { ...k.properties, opacity: clip.opacity, scale: 1 } }
                : k,
            ),
          });
        } else {
          store.addKeyframe(cid, relT, { opacity: clip.opacity, scale: 1 });
        }
      }
    };

    const unsub = keybindingEngine.registerMany([
      { id: 'undo', combo: 'ctrl+z', label: i18nT('shortcuts.undo'), category: i18nT('shortcuts.catGeneral'),
        when: () => useHistoryStore.getState().undoStack.length > 0, handler: undo },
      { id: 'redo', combo: 'ctrl+shift+z', label: i18nT('shortcuts.redo'), category: i18nT('shortcuts.catGeneral'),
        when: () => useHistoryStore.getState().redoStack.length > 0, handler: redo },
      { id: 'play', combo: 'space', label: i18nT('shortcuts.playPause'), category: i18nT('shortcuts.catTransport'),
        handler: () => usePreviewStore.getState().togglePlay() },
      { id: 'step-back', combo: 'arrowleft', label: i18nT('shortcuts.stepBack'), category: i18nT('shortcuts.catTransport'),
        handler: () => { usePreviewStore.getState().setPlaying(false); usePreviewStore.getState().stepBackward(); } },
      { id: 'step-fwd', combo: 'arrowright', label: i18nT('shortcuts.stepForward'), category: i18nT('shortcuts.catTransport'),
        handler: () => { usePreviewStore.getState().setPlaying(false); usePreviewStore.getState().stepForward(); } },
      { id: 'seek-start', combo: 'home', label: i18nT('shortcuts.seekStart'), category: i18nT('shortcuts.catTransport'),
        handler: () => usePreviewStore.getState().seekToStart() },
      { id: 'seek-end', combo: 'end', label: i18nT('shortcuts.seekEnd'), category: i18nT('shortcuts.catTransport'),
        handler: () => usePreviewStore.getState().seekToEnd() },
      { id: 'shuttle-rev', combo: 'j', label: i18nT('feat_keyboard.k_e96c334e'), category: i18nT('shortcuts.catTransport'),
        when: () => !usePreviewStore.getState().isPlaying || usePreviewStore.getState().shuttleSpeed !== -1,
        handler: () => usePreviewStore.getState().shuttleReverse() },
      { id: 'shuttle-stop', combo: 'k', label: i18nT('feat_keyboard.k_97886c22'), category: i18nT('shortcuts.catTransport'),
        handler: () => usePreviewStore.getState().shuttleStop() },
      { id: 'shuttle-fwd', combo: 'l', label: i18nT('feat_keyboard.k_95a27c5f'), category: i18nT('shortcuts.catTransport'),
        when: () => !usePreviewStore.getState().isPlaying || usePreviewStore.getState().shuttleSpeed !== 1,
        handler: () => usePreviewStore.getState().shuttleForward() },
      { id: 'loop', combo: '/', label: i18nT('feat_keyboard.k_43b9b2b8'), category: i18nT('shortcuts.catTransport'),
        handler: toggleLoop },
      { id: 'marker-in', combo: 'i', label: i18nT('feat_keyboard.k_a9807d6d'), category: i18nT('feat_keyboard.k_c5152461'),
        handler: () => usePreviewStore.getState().setMarkerIn() },
      { id: 'marker-out', combo: 'o', label: i18nT('feat_keyboard.k_2b4f4dd7'), category: i18nT('feat_keyboard.k_c5152461'),
        handler: () => usePreviewStore.getState().setMarkerOut() },
      { id: 'split', combo: 's', label: i18nT('feat_keyboard.k_bea12a3a'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: splitSelected },
      { id: 'delete', combo: 'delete', label: i18nT('admin_videoEditor.k_f19e1fca'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: deleteSelected },
      { id: 'delete-bs', combo: 'backspace', label: i18nT('feat_keyboard.k_019322c0'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: deleteSelected },
      { id: 'mute-track', combo: 'ctrl+m', label: i18nT('feat_keyboard.k_609c4c31'), category: i18nT('feat_keyboard.k_2663e4c3'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: toggleMuteSelectedTrack },
      { id: 'lock-track', combo: 'shift+l', label: i18nT('feat_keyboard.k_ad3cd12c'), category: i18nT('feat_keyboard.k_2663e4c3'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: toggleLockSelectedTrack },
      { id: 'cheatsheet', combo: 'ctrl+/', label: i18nT('shortcuts.cheatSheet'), category: i18nT('shortcuts.catGeneral'),
        handler: () => {
          const s = useSettingsStore.getState();
          s.setCheatSheetOpen(!s.cheatSheetOpen);
        } },
      { id: 'save', combo: 'ctrl+s', label: i18nT('shortcuts.save'), category: i18nT('shortcuts.catGeneral'),
        handler: saveProject },
      { id: 'copy', combo: 'ctrl+c', label: i18nT('feat_history.k_3ddc9c48'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: copyClips },
      { id: 'paste', combo: 'ctrl+v', label: i18nT('shortcuts.paste'), category: i18nT('persona.k_a7f814c0'),
        when: () => clipClipboard.clips.length > 0,
        handler: pasteClips },
      { id: 'cut', combo: 'ctrl+x', label: i18nT('feat_keyboard.k_bd3f2eec'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: cutClips },
      // M3: 复制/粘贴属性（跨项目，localStorage 持久化）
      { id: 'copy-attrs', combo: 'ctrl+shift+c', label: i18nT('feat_keyboard.k_8b0534ea'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: copyAttributes },
      { id: 'paste-attrs', combo: 'ctrl+shift+v', label: i18nT('feat_history.k_8f96bfaf'), category: i18nT('persona.k_a7f814c0'),
        when: () => useClipAttributeClipboard.getState().fields !== null,
        handler: pasteAttributes },
      { id: 'duplicate', combo: 'ctrl+d', label: i18nT('feat_keyboard.k_02d866fb'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: duplicateClips },
      { id: 'select-all', combo: 'ctrl+a', label: i18nT('shortcuts.selectAll'), category: i18nT('persona.k_a7f814c0'),
        handler: selectAll },
      // P2-18: Escape 加守卫——弹层打开时不抢占（让弹层自己处理关闭），
      // 仅在有选中内容时吞掉事件（旧实现无 when，全局吞 Escape）
      { id: 'deselect', combo: 'escape', label: i18nT('shortcuts.deselect'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: deselectAll },
      { id: 'tool-select', combo: 'v', label: i18nT('feat_keyboard.k_b665122f'), category: i18nT('feat_keyboard.k_a72ef18d'),
        handler: toolSelect },
      { id: 'tool-razor', combo: 'c', label: i18nT('feat_keyboard.k_54cabd3a'), category: i18nT('feat_keyboard.k_a72ef18d'),
        handler: toolRazor },
      { id: 'tool-range', combo: 'r', label: i18nT('feat_keyboard.k_5de31442'), category: i18nT('feat_keyboard.k_a72ef18d'),
        handler: toolRange },
      // M10: 吸附切换快捷键（Alt+S，与 Ctrl+S 保存不冲突）
      { id: 'toggle-snap', combo: 'alt+s', label: i18nT('feat_keyboard.k_0657a0bc'), category: i18nT('admin_subtitleTools.k_b8c6cc90'),
        handler: () => {
          const s = useSettingsStore.getState();
          s.setSnapEnabled(!s.snapEnabled);
        },
      },
      { id: 'zoom-fit', combo: 'f', label: i18nT('feat_keyboard.k_f422fea2'), category: i18nT('admin_subtitleTools.k_b8c6cc90'),
        handler: () => {
          const sel = useSelectionStore.getState().selectedClipIds;
          if (sel.length > 0) {
            const store = useTimelineStore.getState();
            for (const tr of store.timeline.tracks) {
              for (const c of tr.clips) {
                if (sel.includes(c.id)) {
                  usePreviewStore.getState().setCurrentTime(c.start_sec);
                  return;
                }
              }
            }
          }
        },
      },
      { id: 'nudge-left', combo: 'shift+[', label: i18nT('feat_keyboard.k_4dc161f9'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: nudgeLeft },
      { id: 'nudge-right', combo: 'shift+]', label: i18nT('feat_keyboard.k_c3f9edda'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: nudgeRight },
      { id: 'trim-start', combo: '[', label: i18nT('feat_keyboard.k_aea91d4e'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: trimStartIn },
      { id: 'trim-end', combo: ']', label: i18nT('feat_keyboard.k_4be931fa'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: trimEndOut },
      // M1: slip / slide（避免与默认浏览器 Alt+←→ 前进后退冲突，用 Shift 组合区分）
      { id: 'slip-left', combo: 'shift+alt+arrowleft', label: i18nT('feat_keyboard.k_8e7a9971'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: () => slipBy(-1) },
      { id: 'slip-right', combo: 'shift+alt+arrowright', label: i18nT('feat_keyboard.k_d061173c'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: () => slipBy(1) },
      { id: 'slide-left', combo: 'ctrl+alt+arrowleft', label: i18nT('feat_keyboard.k_15dfbde6'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: () => slideBy(-1) },
      { id: 'slide-right', combo: 'ctrl+alt+arrowright', label: i18nT('feat_keyboard.k_231efa35'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: () => slideBy(1) },
      // M2: 编组 / 解组
      { id: 'group-clips', combo: 'ctrl+g', label: i18nT('feat_keyboard.k_19495d72'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length >= 2,
        handler: groupSelected },
      { id: 'ungroup-clips', combo: 'ctrl+shift+g', label: i18nT('feat_keyboard.k_065d8d84'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: ungroupSelected },
      { id: 'move-clip-up', combo: 'ctrl+arrowup', label: i18nT('feat_keyboard.k_540316f2'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: moveClipUp },
      { id: 'move-clip-down', combo: 'ctrl+arrowdown', label: i18nT('feat_keyboard.k_a085ad69'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: moveClipDown },
      { id: 'add-keyframe', combo: 'ctrl+shift+k', label: i18nT('feat_keyboard.k_c83d468d'), category: i18nT('persona.k_a7f814c0'),
        when: () => useSelectionStore.getState().selectedClipIds.length > 0,
        handler: addKeyframeAtPlayhead },
      { id: 'export-page', combo: 'ctrl+e', label: i18nT('feat_keyboard.k_4fb7309c'), category: i18nT('shortcuts.catGeneral'),
        handler: () => {
          const pid = useProjectStore.getState().projectId;
          if (!pid) return;
          import('@/router').then((m) => m.router.navigate({ to: '/export/$projectId', params: { projectId: pid } }));
        } },
    ]);

    keybindingEngine.attach();
    return () => { unsub(); keybindingEngine.detach(); };
  }, []);

  const cheatSheetOpen = useSettingsStore((s) => s.cheatSheetOpen);

  return { cheatSheetOpen, setCheatSheetOpen: (v: boolean) => useSettingsStore.getState().setCheatSheetOpen(v) };
}
