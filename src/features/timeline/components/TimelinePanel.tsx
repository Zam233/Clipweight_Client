import { useCallback, useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { motionSpecOf } from '@/features/textMotion/adapter';
import { motionSpecMarkers } from '@/features/textMotion/markers';
import { updateKeyframeTime } from '@/features/textMotion/draft';
import { TimelineEngine } from '../engine/TimelineEngine';
import { useTimelineStore } from '@/stores/timelineStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { usePreviewStore } from '@/stores/previewStore';
import { useHistoryStore } from '@/stores/historyStore';
import { useClipboardStore } from '@/stores/clipboardStore';
import { extractCopyableAttributes, filterFieldsForKind, useClipAttributeClipboard } from '@/features/properties/clipAttributeClipboard';
import { keybindingEngine } from '@/features/keyboard/KeybindingEngine';
import { Tooltip } from '@/components/ui';
import { AnchoredPortal } from '@/components/ui/AnchoredPortal';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';
import { TimelineContextMenu } from './TimelineContextMenu';
import type { TimelineContextMenuItem } from './TimelineContextMenu';
import { cn } from '@/lib/utils';
import { TimecodeDisplay } from '@/features/preview/components/TimecodeDisplay';
import { asText } from '@/lib/render';
import type { ClipKind } from '@/types/timeline';
import { TRACK_COLORS } from '@/types/timeline';
import { HEADER_W } from '../engine/types';
import {
  Magnet, Plus, ZoomIn, ZoomOut, Maximize2, Trash2, Scissors, ChevronsLeft,
  Layers, Lock, LockOpen, Volume2, VolumeX, ArrowUp, ArrowDown, X, Flag, FlagOff,
  Grid3x3, Eye, EyeOff, Settings, History as HistoryIcon, RotateCcw, Zap } from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';
import { useProjectStore } from '@/stores/projectStore';
import { versionApi } from '@/services/api/project';
import type { TimelineVersionEntry } from '@/services/api/project';
import { mediaManager } from '@/services/media/mediaManager';
import { toast } from '@/stores/toastStore';
import { usePluginSlots } from '@/features/plugins/usePluginSlots';
import { usableContributions, type SlotContribution, type SlotVisibilityContext } from '@/features/plugins/slots';
import { SlotIcon } from '@/features/plugins/SlotIcon';
import { executePluginAction } from '@/features/plugins/executePluginAction';

/**
 * TimelinePanel — hosts the Canvas timeline engine plus transport/track controls.
 */
/** D-3/C4：插件槽位动作执行器（统一受限代理 + owner 归属 + 失败 toast）。 */
function runSlotAction(
  owner: string,
  contributionId: string,
  label: string,
  action: { endpoint: string; method?: string; body?: Record<string, unknown> },
) {
  void executePluginAction(owner, action, { contributionId, label }).then((result) => {
    if (!result.ok && result.reason !== 'cancelled') {
      toast(i18nT('feat_timeline.k_933e08e5', { v0: label, v1: result.message ?? '' }), 'error');
    }
  });
}

export function TimelinePanel() {
  useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<TimelineEngine | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [dropActive, setDropActive] = useState(false);
  // 轮 89（批次 10）：右键菜单位置（null = 关闭）
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

  const addTrack = useTimelineStore((s) => s.addTrack);
  const removeClip = useTimelineStore((s) => s.removeClip);
  const rippleDelete = useTimelineStore((s) => s.rippleDelete);
  const splitClip = useTimelineStore((s) => s.splitClip);
  const timeline = useTimelineStore((s) => s.timeline);
  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds);
  const toolMode = useSelectionStore((s) => s.toolMode);
  const setToolMode = useSelectionStore((s) => s.setToolMode);
  const snapEnabled = useSettingsStore((s) => s.snapEnabled);
  const setSnapEnabled = useSettingsStore((s) => s.setSnapEnabled);
  const snapToGrid = useSettingsStore((s) => s.snapToGrid);
  const setSnapToGrid = useSettingsStore((s) => s.setSnapToGrid);
  const snapGridSec = useSettingsStore((s) => s.snapGridSec);
  const fps = usePreviewStore((s) => s.fps);
  const isPlaying = usePreviewStore((s) => s.isPlaying);
  const setMarkerIn = usePreviewStore((s) => s.setMarkerIn);
  const setMarkerOut = usePreviewStore((s) => s.setMarkerOut);
  const setLoopRegion = usePreviewStore((s) => s.setLoopRegion);
  const [trackMgrOpen, setTrackMgrOpen] = useState(false);
  const trackMgrRef = useRef<HTMLDivElement>(null);
  const canvasSettingsRef = useRef<HTMLDivElement>(null);
  const versionHistoryRef = useRef<HTMLDivElement>(null);
  // M8: 重命名标记弹层（{ time, name }）
  const [renamingMarker, setRenamingMarker] = useState<{ time: number; name: string } | null>(null);
  // WP-2.3: 轨道头双击重命名弹层
  const [renamingTrack, setRenamingTrack] = useState<{ id: string; name: string } | null>(null);
  const clipboardCount = useClipboardStore((s) => s.clips.length);
  const attrClipboard = useClipAttributeClipboard((s) => s.fields);
  // C5: 画布设置弹层（分辨率/帧率）
  const [canvasSettingsOpen, setCanvasSettingsOpen] = useState(false);
  const updateTimelineMeta = useTimelineStore((s) => s.updateTimelineMeta);
  // G1: 版本历史弹层
  const [historyOpen, setHistoryOpen] = useState(false);
  const projectId = useProjectStore((s) => s.projectId);
  const [versions, setVersions] = useState<TimelineVersionEntry[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const refreshVersions = useCallback(async () => {
    if (!projectId) return;
    setHistoryBusy(true);
    setHistoryError(null);
    try {
      setVersions(await versionApi.list(projectId));
    } catch {
      setHistoryError(i18nT('feat_timeline.k_1b820ecc'));
    } finally {
      setHistoryBusy(false);
    }
  }, [projectId]);

  const handleSnapshot = useCallback(async () => {
    if (!projectId) return;
    setHistoryBusy(true);
    setHistoryError(null);
    try {
      await versionApi.snapshot(projectId, i18nT('feat_timeline.k_2e6f4fe1', { v0: new Date().toLocaleTimeString() }));
      await refreshVersions();
    } catch {
      setHistoryError(i18nT('feat_timeline.k_7b9ba982'));
    } finally {
      setHistoryBusy(false);
    }
  }, [projectId, refreshVersions]);

  const handleRestore = useCallback(async (position: number) => {
    if (!projectId) return;
    setHistoryBusy(true);
    setHistoryError(null);
    try {
      const res = await versionApi.restore(projectId, position);
      // P2-46: 恢复前推送当前时间线快照——Ctrl+Z 可撤销恢复操作
      useHistoryStore.getState().pushState(
        useTimelineStore.getState().timeline, 'restore version');
      useTimelineStore.getState().setTimeline(res.timeline);
      mediaManager.registerTimeline(res.timeline);
      await refreshVersions();
    } catch {
      setHistoryError(i18nT('feat_timeline.k_55394033'));
    } finally {
      setHistoryBusy(false);
    }
  }, [projectId, refreshVersions]);

  const handleClearVersions = useCallback(async () => {
    if (!projectId) return;
    setHistoryBusy(true);
    setHistoryError(null);
    try {
      await versionApi.clear(projectId);
      setVersions([]);
    } catch {
      setHistoryError(i18nT('feat_timeline.k_f8fc1b0d'));
    } finally {
      setHistoryBusy(false);
    }
  }, [projectId]);

  // Instantiate engine
  useEffect(() => {
    if (!canvasRef.current) return;
    const engine = new TimelineEngine(canvasRef.current);
    engineRef.current = engine;

    // M8 + WP-2.3: 引擎标记变更补齐撤销点再写回 store
    engine.onMarkersChange = (m) => {
      useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'markers');
      useTimelineStore.getState().setTimelineMarkers(m);
    };
    engine.onTrackRename = (id, name) => setRenamingTrack({ id, name });
    // M8: 双击已有标记 → 打开命名输入框
    engine.onMotionSpecMarkerClick = (marker) => {
      useSelectionStore.getState().selectClip(marker.clipId);
      const c = useTimelineStore.getState().timeline.tracks
        .flatMap((t) => t.clips).find((x) => x.id === marker.clipId);
      const spec = motionSpecOf(c?.metadata);
      const layer = spec?.layers.find((l) => l.id === marker.layerId);
      const index = layer?.keyframes?.findIndex((k) => Math.abs(k.time - marker.time) < 0.001) ?? -1;
      useSelectionStore.getState().selectKeyframe(index >= 0
        ? { clipId: marker.clipId, layerId: marker.layerId, index } : null);
      usePreviewStore.getState().setCurrentTime(marker.time);
    };
    engine.onMotionSpecMarkerDrag = (marker, time) => {
      const tl = useTimelineStore.getState().timeline;
      const clip = tl.tracks.flatMap((t) => t.clips).find((c) => c.id === marker.clipId);
      const spec = motionSpecOf(clip?.metadata);
      const layer = spec?.layers.find((l) => l.id === marker.layerId);
      if (!clip || !spec || !layer) return;
      const idx = (layer.keyframes ?? []).findIndex((k) => Math.abs(k.time - marker.time) < 0.001);
      if (idx < 0) return;
      useHistoryStore.getState().pushState(tl, 'motion keyframe');
      const next = updateKeyframeTime(spec, layer.id, idx, Math.min(time, spec.duration_sec));
      useTimelineStore.getState().updateClip(marker.clipId, {
        metadata: { ...(clip.metadata ?? {}), motion_spec: next, motion_spec_draft: true },
      });
    };
    engine.onMarkerRename = (time) => {
      const existing = useTimelineStore.getState().timeline.markers?.find((x) => Math.abs(x.time - time) < 0.01);
      setRenamingMarker({ time, name: existing?.name ?? '' });
    };
    // 初始同步 store 标记 → 引擎
    engine.setMarkers(useTimelineStore.getState().timeline.markers ?? []);

    // M14: 范围工具两击设置 In/Out 区间
    engine.onRangePoint = (t) => {
      const sel = useSelectionStore.getState();
      if (sel.rangeStart == null) {
        sel.setRange(Math.max(0, t), null);
        sel.setRangeSelecting(true);
      } else {
        const a = sel.rangeStart;
        const b = Math.max(0, t);
        sel.setRange(Math.min(a, b), Math.max(a, b));
        sel.setRangeSelecting(false);
        sel.setToolMode('select');
        usePreviewStore.getState().setLoopRegion({ start: Math.min(a, b), end: Math.max(a, b) });
      }
    };

    // WP-2.3: 移除重复的 ResizeObserver（TimelineEngine 内部已持有单一 ResizeObserver）
    const onZoomFit = () => {
      const dur = useTimelineStore.getState().timeline.duration_sec;
      engine.zoomToFit(dur > 0 ? dur : 10);
    };
    window.addEventListener('clipwright:zoom-fit', onZoomFit);
    return () => {
      window.removeEventListener('clipwright:zoom-fit', onZoomFit);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // M8: store 标记（项目加载/撤销/Agent 快照）→ 引擎同步（引擎自己写回的不触发循环）
  useEffect(() => {
    engineRef.current?.setMarkers(timeline.markers ?? []);
  }, [timeline.markers]);

  // MotionSpec keyframes：只读标记，不写入 timeline.markers。
  useEffect(() => {
    const markers = timeline.tracks
      .filter((t) => t.kind === 'text')
      .flatMap((t) => t.clips.flatMap((c) => (
        motionSpecMarkers(c.id, motionSpecOf(c.metadata))
      )));
    engineRef.current?.setMotionSpecMarkers(markers);
  }, [timeline]);

  const handleRenameCommit = (name: string) => {
    if (renamingMarker && engineRef.current) {
      engineRef.current.renameMarker(renamingMarker.time, name.trim());
    }
    setRenamingMarker(null);
  };

  // Register timeline-scoped shortcuts with the global KeybindingEngine
  // (avoids dual-fire conflicts with the centralized engine)
  useEffect(() => {
    const unsub = keybindingEngine.registerMany([
      {
        id: 'timeline-zoom-in', combo: '=', label: i18nT('shortcuts.zoomIn'), category: i18nT('admin_subtitleTools.k_b8c6cc90'), allowRepeat: true,
        handler: () => engineRef.current?.zoomIn(),
      },
      {
        id: 'timeline-zoom-out', combo: '-', label: i18nT('shortcuts.zoomOut'), category: i18nT('admin_subtitleTools.k_b8c6cc90'), allowRepeat: true,
        handler: () => engineRef.current?.zoomOut(),
      },
      {
        id: 'timeline-add-marker', combo: 'm', label: i18nT('feat_timeline.k_1932ce71'), category: i18nT('admin_subtitleTools.k_b8c6cc90'),
        handler: () => engineRef.current?.addMarkerAtPlayhead(),
      },
      {
        id: 'timeline-next-marker', combo: 'shift+m', label: i18nT('feat_timeline.k_0d75aef2'), category: i18nT('admin_subtitleTools.k_b8c6cc90'),
        handler: () => engineRef.current?.jumpToNextMarker(),
      },
      {
        id: 'timeline-prev-marker', combo: 'ctrl+shift+m', label: i18nT('feat_timeline.k_dc47236d'), category: i18nT('admin_subtitleTools.k_b8c6cc90'),
        handler: () => engineRef.current?.jumpToPrevMarker(),
      },
      {
        id: 'timeline-clear-markers', combo: 'ctrl+shift+delete', label: i18nT('feat_timeline.k_665fcbd9'), category: i18nT('admin_subtitleTools.k_b8c6cc90'),
        handler: () => engineRef.current?.clearMarkers(),
      },
      {
        id: 'timeline-next-edit', combo: 'arrowdown', label: i18nT('feat_timeline.k_c10dd1c7'), category: i18nT('admin_subtitleTools.k_b8c6cc90'),
        handler: () => engineRef.current?.jumpToNextEdit(),
      },
      {
        id: 'timeline-prev-edit', combo: 'arrowup', label: i18nT('feat_timeline.k_7865447a'), category: i18nT('admin_subtitleTools.k_b8c6cc90'),
        handler: () => engineRef.current?.jumpToPrevEdit(),
      },
      {
        id: 'timeline-zoom-fit-sel', combo: 'shift+f', label: i18nT('feat_timeline.k_c4625dc7'), category: i18nT('admin_subtitleTools.k_b8c6cc90'),
        handler: () => {
          const sel = useSelectionStore.getState().selectedClipIds;
          if (sel.length === 0) return;
          const tl = useTimelineStore.getState().timeline;
          let minT = Infinity, maxT = -Infinity;
          for (const tr of tl.tracks) {
            for (const c of tr.clips) {
              if (sel.includes(c.id)) {
                minT = Math.min(minT, c.start_sec);
                maxT = Math.max(maxT, c.start_sec + c.duration_sec);
              }
            }
          }
          if (minT < Infinity) {
            const dur = Math.max(0.5, maxT - minT);
            engineRef.current?.zoomPreset(dur * 1.3);
          }
        },
      },
      {
        id: 'timeline-ripple-delete', combo: 'shift+delete', label: i18nT('feat_history.k_78f0222b'), category: i18nT('persona.k_a7f814c0'),
        handler: () => {
          const ids = useSelectionStore.getState().selectedClipIds;
          if (ids.length === 0) return;
          useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'ripple-delete');
          ids.forEach((id) => rippleDelete(id));
          useSelectionStore.getState().deselectAll();
        },
      },
    ]);
    return unsub;
  }, [removeClip, rippleDelete, splitClip]);

  const handleAddTrack = (kind: ClipKind) => {
    // 批C(P1)：加轨可撤销（旧实现绕过撤销栈，Ctrl+Z 无效）
    useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'add-track');
    addTrack(kind);
  };

  const handleSplitAtPlayhead = () => {
    const t = usePreviewStore.getState().currentTimeSec;
    const tl = useTimelineStore.getState().timeline;
    const targetIds = selectedClipIds.filter((id) =>
      tl.tracks.some((tr) => !tr.locked && tr.clips.some((c) => c.id === id && t > c.start_sec && t < c.start_sec + c.duration_sec)),
    );
    if (targetIds.length === 0) {
      toast(i18nT('feat_timeline.k_52f53af8'), 'info');
      return;
    }
    useHistoryStore.getState().pushState(tl, 'split');
    targetIds.forEach((id) => splitClip(id, t));
  };

  const handleDelete = () => {
    const tl = useTimelineStore.getState().timeline;
    const targetIds = selectedClipIds.filter((id) => tl.tracks.some((tr) => !tr.locked && tr.clips.some((c) => c.id === id)));
    if (targetIds.length === 0) return;
    useHistoryStore.getState().pushState(tl, 'delete');
    targetIds.forEach((id) => removeClip(id));
    useSelectionStore.getState().deselectAll();
  };

  const handleRippleDelete = () => {
    const tl = useTimelineStore.getState().timeline;
    const targetIds = selectedClipIds.filter((id) => tl.tracks.some((tr) => !tr.locked && tr.clips.some((c) => c.id === id)));
    if (targetIds.length === 0) return;
    useHistoryStore.getState().pushState(tl, 'ripple-delete');
    targetIds.forEach((id) => rippleDelete(id));
    useSelectionStore.getState().deselectAll();
  };

  // 轮 89（批次 10）：右键菜单项（复用工具栏既有动作）
  // D-3e/f：插件时间轴工具与右键菜单项（受控 API 调用）
  // C4：与其他入口同一可见性集合——无 action 或 visibleWhen=false 的贡献不出现。
  const rawTools = usePluginSlots('timeline.tool');
  const rawMenuItems = usePluginSlots('timeline.context-menu');
  const hasAction = (c: SlotContribution) =>
    Boolean((c.payload as { action?: { endpoint?: string } } | undefined)?.action?.endpoint);
  // P11：传入真实 SlotVisibilityContext，使依赖 hasSelection / clipKind / playing / hasTimeline 的插件工具正常生效
  const firstSelectedClip = selectedClipIds[0]
    ? timeline.tracks.flatMap((tr) => tr.clips).find((c) => c.id === selectedClipIds[0])
    : undefined;
  const firstSelectedTrack = firstSelectedClip
    ? timeline.tracks.find((tr) => tr.clips.some((c) => c.id === firstSelectedClip.id))
    : undefined;
  const timelineSlotContext: SlotVisibilityContext = {
    hasTimeline: timeline.tracks.length > 0,
    hasSelection: selectedClipIds.length > 0,
    clipKind: firstSelectedClip?.kind,
    trackKind: firstSelectedTrack?.kind,
    playing: isPlaying,
  };
  const pluginTools = usableContributions(rawTools, timelineSlotContext, hasAction);
  const pluginMenuItems = usableContributions(rawMenuItems, timelineSlotContext, hasAction);

  const buildContextMenuItems = (): TimelineContextMenuItem[] => [
    ...pluginMenuItems.map((c) => {
      const action = (c.payload as { action?: { endpoint?: string; method?: string; body?: Record<string, unknown> } } | undefined)?.action;
      const shortcut = (c.payload as { shortcut?: string } | undefined)?.shortcut;
      const title = asText(c.title);
      return {
        label: title,
        shortcut,
        danger: Boolean((c.payload as { danger?: boolean } | undefined)?.danger),
        disabled: !action?.endpoint,
        onSelect: () => {
          if (action?.endpoint) {
            runSlotAction(c.owner ?? '', c.id, title, { ...action, endpoint: action.endpoint });
          }
        },
      } as TimelineContextMenuItem;
    }),
    {
      label: i18nT('feat_timeline.k_42bb3c02'),
      shortcut: 'S',
      disabled: selectedClipIds.length === 0,
      onSelect: handleSplitAtPlayhead,
    },
    {
      label: i18nT('feat_keyboard.k_bd3f2eec'),
      shortcut: 'Ctrl+X',
      disabled: selectedClipIds.length === 0,
      onSelect: () => { useClipboardStore.getState().cutSelected(); },
    },
    {
      label: i18nT('feat_history.k_3ddc9c48'),
      shortcut: 'Ctrl+C',
      disabled: selectedClipIds.length === 0,
      onSelect: () => { useClipboardStore.getState().copySelected(); },
    },
    {
      label: i18nT('shortcuts.paste'),
      shortcut: 'Ctrl+V',
      disabled: clipboardCount === 0,
      onSelect: () => { useClipboardStore.getState().pasteAt(); },
    },
    {
      label: i18nT('feat_keyboard.k_02d866fb'),
      shortcut: 'Ctrl+D',
      disabled: selectedClipIds.length === 0,
      onSelect: () => { useClipboardStore.getState().duplicateSelected(); },
    },
    {
      label: i18nT('feat_keyboard.k_8b0534ea'),
      shortcut: 'Ctrl+Shift+C',
      disabled: selectedClipIds.length === 0,
      onSelect: () => {
        const first = useTimelineStore.getState().getClip(selectedClipIds[0]);
        if (!first) return;
        useClipAttributeClipboard.getState().set(extractCopyableAttributes(first), first.kind);
        toast(i18nT('feat_keyboard.k_b978c924'), 'success');
      },
    },
    {
      label: i18nT('feat_history.k_8f96bfaf'),
      shortcut: 'Ctrl+Shift+V',
      disabled: selectedClipIds.length === 0 || !attrClipboard,
      onSelect: () => {
        if (!attrClipboard) return;
        const store = useTimelineStore.getState();
        useHistoryStore.getState().pushState(store.timeline, 'paste-attrs');
        selectedClipIds.forEach((id) => {
          const c = store.getClip(id);
          if (!c) return;
          const filtered = filterFieldsForKind(attrClipboard, c.kind);
          if (Object.keys(filtered).length > 0) store.updateClip(id, filtered);
        });
      },
    },
    {
      label: i18nT('feat_keyboard.k_19495d72'),
      shortcut: 'Ctrl+G',
      disabled: selectedClipIds.length < 2,
      onSelect: () => {
        useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'group');
        useTimelineStore.getState().groupClips(selectedClipIds);
      },
    },
    {
      label: i18nT('feat_keyboard.k_065d8d84'),
      shortcut: 'Ctrl+Shift+G',
      disabled: selectedClipIds.length === 0,
      onSelect: () => {
        useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'ungroup');
        useTimelineStore.getState().ungroupClips(selectedClipIds);
      },
    },
    {
      label: i18nT('feat_timeline.toggleClipEnabled'),
      disabled: selectedClipIds.length === 0,
      onSelect: () => {
        const store = useTimelineStore.getState();
        useHistoryStore.getState().pushState(store.timeline, 'toggle-enabled');
        selectedClipIds.forEach((id) => {
          const c = store.getClip(id);
          if (c) store.updateClip(id, { enabled: c.enabled === false });
        });
      },
    },
    {
      label: i18nT('feat_keyboard.k_c83d468d'),
      shortcut: 'Ctrl+Shift+K',
      disabled: selectedClipIds.length === 0,
      onSelect: () => {
        const store = useTimelineStore.getState();
        const t = usePreviewStore.getState().currentTimeSec;
        const c = store.getClip(selectedClipIds[0]);
        if (!c || c.duration_sec <= 0 || t < c.start_sec || t > c.start_sec + c.duration_sec) return;
        useHistoryStore.getState().pushState(store.timeline, 'add-keyframe');
        const localT = Math.round(((t - c.start_sec) / c.duration_sec) * 1000) / 1000;
        store.addKeyframe(c.id, localT, { opacity: c.opacity });
      },
    },
    {
      label: i18nT('feat_timeline.k_42b7a0e0'),
      shortcut: 'Del',
      danger: true,
      disabled: selectedClipIds.length === 0,
      onSelect: handleDelete,
    },
    {
      label: i18nT('feat_timeline.k_935d0156'),
      shortcut: 'Shift+Del',
      danger: true,
      disabled: selectedClipIds.length === 0,
      onSelect: handleRippleDelete,
    },
    {
      label: i18nT('shortcuts.deselect'),
      shortcut: 'Esc',
      disabled: selectedClipIds.length === 0,
      onSelect: () => useSelectionStore.getState().deselectAll(),
    },
  ];

  return (
    <div className="flex flex-col h-full bg-surface-container-low">
      {/* Timeline toolbar */}
      <div className="flex items-center gap-0.5 px-2 py-1.5 border-b border-outline-variant/30 shrink-0 overflow-x-auto">
        <span className="text-label font-medium text-on-surface-variant mr-1.5 uppercase tracking-wide whitespace-nowrap shrink-0">
          {i18nT('admin_subtitleTools.k_b8c6cc90')}</span>

        {/* Tool switcher */}
        <div className="flex items-center bg-surface-container rounded-cw-sm p-0.5 mr-1 shrink-0">
          <Tooltip content={i18nT('feat_keyboard.k_b665122f')}>
            <button
              onClick={() => setToolMode('select')}
              className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${
                toolMode === 'select' ? 'bg-primary-container text-on-primary-container' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M4 2l12 16-4.5-1.5L9 22l-2.5-1 2.5-5.5L4 14V2z"/></svg>
            </button>
          </Tooltip>
          <Tooltip content={i18nT('feat_keyboard.k_54cabd3a')}>
            <button
              onClick={() => setToolMode('razor')}
              className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${
                toolMode === 'razor' ? 'bg-primary-container text-on-primary-container' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          {/* D-3e：插件时间轴工具（受控 API 调用，无任意 JS，支持白名单全部图标） */}
          {pluginTools.map((c) => {
            const action = (c.payload as { action?: { endpoint?: string; method?: string; body?: Record<string, unknown> } } | undefined)?.action;
            if (!action?.endpoint) return null;
            const title = asText(c.title);
            return (
              <Tooltip key={`${c.owner ?? ''}:${c.id}`} content={title}>
                <button
                  onClick={() => runSlotAction(c.owner ?? '', c.id, title, { ...action, endpoint: action.endpoint! })}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
                >
                  <SlotIcon name={c.icon} fallback={Zap} className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            );
          })}
          <Tooltip content={i18nT('feat_keyboard.k_5de31442')}>
            <button
              onClick={() => setToolMode('range')}
              className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${
                toolMode === 'range' ? 'bg-primary-container text-on-primary-container' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 2"/></svg>
            </button>
          </Tooltip>
        </div>

        {/* Snap toggle */}
        <Tooltip content={snapEnabled ? i18nT('feat_timeline.k_19b3cd6f') : i18nT('feat_timeline.k_7decb57b')}>
          <button
            onClick={() => setSnapEnabled(!snapEnabled)}
            className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${
              snapEnabled ? 'text-snap-guide bg-snap-guide/10' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        {/* Grid snap toggle */}
        <Tooltip content={snapToGrid ? i18nT('feat_timeline.k_34fae1cd', { v0: snapGridSec }) : i18nT('feat_timeline.k_3d032649')}>
          <button
            onClick={() => setSnapToGrid(!snapToGrid)}
            className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${
              snapToGrid ? 'text-snap-guide bg-snap-guide/10' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Grid3x3 className="w-3.5 h-3.5" />
          </button>
        </Tooltip>

        {/* Split / Delete */}
        <Tooltip content={i18nT('feat_timeline.k_6d4b975c')}>
          <button onClick={handleSplitAtPlayhead} disabled={selectedClipIds.length === 0}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer">
            <Scissors className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_588ccb5f')}>
          <button onClick={handleDelete} disabled={selectedClipIds.length === 0}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-error disabled:opacity-30 transition-colors cursor-pointer">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_79981587')}>
          <button onClick={handleRippleDelete} disabled={selectedClipIds.length === 0}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-tertiary disabled:opacity-30 transition-colors cursor-pointer">
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
        </Tooltip>

        {/* Track manager */}
        <div className="relative" ref={trackMgrRef}>
          <Tooltip content={i18nT('feat_timeline.k_12cfdc91')}>
            <button onClick={() => setTrackMgrOpen(!trackMgrOpen)}
              className={cn('p-1.5 rounded-cw-xs transition-colors cursor-pointer',
                trackMgrOpen ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface')}>
              <Layers className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          {trackMgrOpen && (
            <TrackManagerDropdown anchorRef={trackMgrRef} onClose={() => setTrackMgrOpen(false)} />
          )}
        </div>

        {/* Marker controls */}
        <Tooltip content={i18nT('feat_timeline.k_1932ce71')}>
          <button onClick={() => engineRef.current?.addMarkerAtPlayhead()}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-marker transition-colors cursor-pointer">
            <Flag className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_1e595c6b')}>
          <button onClick={() => engineRef.current?.removeMarkerNearest()}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-marker transition-colors cursor-pointer">
            <FlagOff className="w-3.5 h-3.5" />
          </button>
        </Tooltip>

        {/* M12: In/Out 区间播放按钮 */}
        <Tooltip content={i18nT('feat_keyboard.k_a9807d6d')}>
          <button onClick={() => setMarkerIn()}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
            aria-label={i18nT('feat_timeline.k_a1b8e064')}>
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-cw-xs border border-outline-variant/50 font-mono text-[10px] font-bold">I</span>
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_keyboard.k_2b4f4dd7')}>
          <button onClick={() => setMarkerOut()}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
            aria-label={i18nT('feat_timeline.k_33909059')}>
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-cw-xs border border-outline-variant/50 font-mono text-[10px] font-bold">O</span>
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_9cd96407')}>
          <button onClick={() => setLoopRegion(null)}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-error transition-colors cursor-pointer"
            aria-label={i18nT('feat_timeline.k_9cd96407')}>
            <X className="w-3.5 h-3.5" />
          </button>
        </Tooltip>

        <div className="flex-1" />

        {/* C5: 画布设置（分辨率/帧率） */}
        <div className="relative" ref={canvasSettingsRef}>
          <Tooltip content={i18nT('feat_timeline.k_eba6b842')}>
            <button onClick={() => setCanvasSettingsOpen(!canvasSettingsOpen)}
              className={cn('p-1.5 rounded-cw-xs transition-colors cursor-pointer',
                canvasSettingsOpen ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface')}>
              <Settings className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          {canvasSettingsOpen && (
            <CanvasSettingsPopover
              anchorRef={canvasSettingsRef}
              width={timeline.width}
              height={timeline.height}
              fps={timeline.fps}
              onChange={(meta) => {
                useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'canvas-meta');
                updateTimelineMeta(meta);
              }}
              onClose={() => setCanvasSettingsOpen(false)}
            />
          )}
        </div>

        {/* G1: 版本历史 */}
        <div className="relative" ref={versionHistoryRef}>
          <Tooltip content={i18nT('feat_timeline.k_8770418b')}>
            <button onClick={() => {
              setHistoryOpen(!historyOpen);
              if (!historyOpen) refreshVersions();
            }}
              className={cn('p-1.5 rounded-cw-xs transition-colors cursor-pointer',
                historyOpen ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface')}>
              <HistoryIcon className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          {historyOpen && (
            <VersionHistoryPopover
              anchorRef={versionHistoryRef}
              versions={versions}
              busy={historyBusy}
              error={historyError}
              onSnapshot={handleSnapshot}
              onRestore={handleRestore}
              onClear={handleClearVersions}
              onClose={() => setHistoryOpen(false)}
            />
          )}
        </div>

        {/* Timecode readout (WP-2.1 独立叶子隔离 60Hz 更新) */}
        <TimecodeDisplay
          fps={fps}
          className="font-mono text-caption text-primary bg-surface-container px-1.5 py-0.5 rounded-cw-xs mr-1 shrink-0 tabular-nums"
        />

        {/* Zoom controls */}
        <Tooltip content={i18nT('feat_timeline.k_3a7c76b3')}>
          <button onClick={() => engineRef.current?.zoomOut()}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_52f9bf64')}>
          <button onClick={() => engineRef.current?.zoomIn()}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_db774688')}>
          <button onClick={() => engineRef.current?.zoomPreset(5)}
            className="px-1 py-0.5 rounded-cw-xs text-caption text-on-surface-variant hover:text-primary transition-colors cursor-pointer font-mono">
            5s
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_f32fe6ab')}>
          <button onClick={() => engineRef.current?.zoomPreset(10)}
            className="px-1 py-0.5 rounded-cw-xs text-caption text-on-surface-variant hover:text-primary transition-colors cursor-pointer font-mono">
            10s
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_1815309b')}>
          <button onClick={() => engineRef.current?.zoomPreset(30)}
            className="px-1 py-0.5 rounded-cw-xs text-caption text-on-surface-variant hover:text-primary transition-colors cursor-pointer font-mono">
            30s
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_54c8b3e7')}>
          <button onClick={() => engineRef.current?.zoomToFit(timeline.duration_sec)}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
      </div>

      {/* Canvas viewport */}
      <div
        ref={containerRef}
        className="flex-1 relative overflow-hidden min-h-0"
        onContextMenu={(e) => {
          // 轮 89（批次 10）：右键命中片段 → 选中并弹出自定义菜单
          e.preventDefault();
          const rect = containerRef.current?.getBoundingClientRect();
          if (!rect || !engineRef.current) return;
          const hit = engineRef.current.hitTestClip(e.clientX - rect.left, e.clientY - rect.top);
          if (hit) useSelectionStore.getState().selectClip(hit.clip.id);
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        onDragOver={(e) => {
          const types = e.dataTransfer.types;
          // P2-21: 接受操作系统文件拖入（旧实现只认内部拖拽）
          if (
            types.includes('Files') ||
            types.includes('application/x-clipwright-asset') ||
            types.includes('text/plain')
          ) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setDropActive(true);
          }
        }}
        onDragLeave={() => setDropActive(false)}
        onDrop={(e) => {
          setDropActive(false);
          // WP-3.2: OS 文件拖入 → 统一 workspaceApi.upload 写入 materials/<kind>/ → 按序不重叠入轨 → 刷新工作区树
          const files = Array.from(e.dataTransfer.files ?? []);
          if (files.length > 0) {
            e.preventDefault();
            const dropClientX = e.clientX;
            const dropClientY = e.clientY;
            void (async () => {
              const pid = useProjectStore.getState().projectId;
              if (!pid) {
                toast(i18nT('feat_assets.k_d15c9f67'), 'error');
                return;
              }
              const { workspaceApi } = await import('@/services/api/workspace');
              const { useAssetStore } = await import('@/stores/assetStore');
              let uploaded = 0;
              let offsetSec = 0;
              const MAX_BYTES = 2 * 1024 ** 3;
              for (let i = 0; i < files.length; i += 1) {
                const file = files[i];
                if (file.size > MAX_BYTES) {
                  toast(i18nT('feat_assets.k_d8b72c4d', { v0: file.name }), 'error');
                  continue;
                }
                try {
                  toast(i18nT('feat_assets.k_86b0b935', { v0: i + 1, v1: files.length, v2: file.name }), 'info');
                  const res = await workspaceApi.upload(pid, file);
                  const kind: ClipKind = file.type.startsWith('video')
                    ? 'video'
                    : file.type.startsWith('audio')
                      ? 'audio'
                      : 'image';
                  const kindDir = res.kind || kind;
                  const assetId = `materials/${kindDir}/${file.name}`;
                  mediaManager.registerFile(assetId, file);
                  const probed = mediaManager.getDuration(assetId);
                  const dur = probed > 0 ? probed : 5;
                  const rect = containerRef.current?.getBoundingClientRect();
                  if (rect && engineRef.current) {
                    engineRef.current.dropAssetAt(dropClientX - rect.left, dropClientY - rect.top, {
                      id: assetId,
                      kind,
                      filename: file.name,
                      duration: dur,
                      local_path: res.saved || assetId,
                      startOffsetSec: offsetSec,
                    });
                  }
                  offsetSec += dur;
                  uploaded += 1;
                } catch (err) {
                  const status = (err as { response?: { status?: number } })?.response?.status;
                  if (status === 409) toast(i18nT('feat_assets.k_0a63a133', { v0: file.name }), 'error');
                  else toast(i18nT('feat_timeline.k_9b766c64', { v0: file.name }), 'error');
                }
              }
              if (uploaded > 0) {
                useAssetStore.setState((s) => ({ refreshCounter: (s.refreshCounter ?? 0) + 1 }));
                toast(i18nT('feat_assets.k_572189ed', { v0: uploaded }), 'success');
              }
            })();
            return;
          }
          const raw = e.dataTransfer.getData('application/x-clipwright-asset') || e.dataTransfer.getData('text/plain');
          if (!raw || !engineRef.current || !containerRef.current) return;
          e.preventDefault();
          try {
            const asset = JSON.parse(raw);
            const rect = containerRef.current.getBoundingClientRect();
            engineRef.current.dropAssetAt(e.clientX - rect.left, e.clientY - rect.top, asset);
          } catch (err) {
            console.warn('[TimelinePanel] drop parse failed:', err, raw);
          }
        }}
      >
        {/* Drop highlight overlay */}
        {dropActive && (
          <div className="absolute inset-0 z-10 pointer-events-none border-2 border-dashed border-primary/60 bg-primary/5 rounded-cw-sm" />
        )}
        {/* 轮 89（批次 10）：时间线右键菜单 */}
        {ctxMenu && (
          <TimelineContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            onClose={() => setCtxMenu(null)}
            items={buildContextMenuItems()}
          />
        )}
        {/* WP-2.3: 轨道名双击内联重命名 */}
        {renamingTrack && (
          <div className="absolute left-2 top-8 z-30 flex items-center gap-1 rounded-cw-sm border border-primary/50 bg-surface-container-high p-1.5 shadow-lg">
            <input
              autoFocus
              defaultValue={renamingTrack.name}
              aria-label={i18nT('feat_timeline.renameTrack')}
              className="w-32 rounded-cw-xs border border-outline-variant/40 bg-surface px-1.5 py-0.5 text-caption text-on-surface outline-none focus:border-primary"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const val = (e.currentTarget.value || '').trim();
                  if (val && val !== renamingTrack.name) {
                    useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'track-state');
                    useTimelineStore.getState().renameTrack(renamingTrack.id, val);
                  }
                  setRenamingTrack(null);
                } else if (e.key === 'Escape') {
                  setRenamingTrack(null);
                }
              }}
              onBlur={(e) => {
                const val = (e.currentTarget.value || '').trim();
                if (val && val !== renamingTrack.name) {
                  useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'track-state');
                  useTimelineStore.getState().renameTrack(renamingTrack.id, val);
                }
                setRenamingTrack(null);
              }}
            />
          </div>
        )}
        {/* M8: 标记重命名输入框（定位在标尺对应 x） */}
        {renamingMarker && (
          <MarkerRenameInput
            time={renamingMarker.time}
            initialName={renamingMarker.name}
            engine={engineRef.current}
            onCommit={handleRenameCommit}
            onCancel={() => setRenamingMarker(null)}
          />
        )}
        <canvas
          ref={canvasRef}
          // P2-24: 时间线画布此前无键盘可达性/语义——补 tabIndex/role/aria
          tabIndex={0}
          role="application"
          aria-label={i18nT('feat_timeline.k_347ef648')}
          className="absolute inset-0 block outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          style={{ pointerEvents: 'auto' }}
        />
      </div>

      {/* Add track bar */}
      <div className="flex items-center gap-1 px-2 py-1.5 border-t border-outline-variant/30 shrink-0">
        <span className="text-label-sm text-on-surface-variant mr-1">{i18nT('feat_timeline.k_d489328f')}</span>
        {(['video', 'audio', 'text', 'image', 'caption', 'animation', 'shape', 'waveform'] as ClipKind[]).map((kind) => (
          <button
            key={kind}
            onClick={() => handleAddTrack(kind)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-cw-full text-label-sm
              bg-surface-container text-on-surface-variant hover:bg-primary-container hover:text-on-primary-container
              transition-colors duration-short3 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            {kindLabel(kind)}
          </button>
        ))}
        <div className="flex-1" />
        <span className="text-caption text-on-surface-variant/60 font-mono">
          {timeline.tracks.length} {i18nT('export.k_4e83cae9')} {timeline.duration_sec.toFixed(1)}s · {timeline.fps}fps
        </span>
      </div>
    </div>
  );
}

/**
 * TrackManagerDropdown — per-track controls: lock, mute, reorder, delete.
 */
function TrackManagerDropdown({ anchorRef, onClose }: { anchorRef?: React.RefObject<HTMLElement | null>; onClose: () => void }) {
  useTranslation();
  const tracks = useTimelineStore((s) => s.timeline.tracks);
  const toggleTrackLock = useTimelineStore((s) => s.toggleTrackLock);
  const toggleTrackMute = useTimelineStore((s) => s.toggleTrackMute);
  const toggleTrackHidden = useTimelineStore((s) => s.toggleTrackHidden); // M7
  const reorderTrack = useTimelineStore((s) => s.reorderTrack);
  const removeTrack = useTimelineStore((s) => s.removeTrack);

  const handleRemove = (trackId: string) => {
    useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'remove-track');
    removeTrack(trackId);
  };

  return (
    <AnchoredPortal open onClose={onClose} anchorRef={anchorRef} align="left" width={260} estimatedHeight={320} ariaLabel={i18nT('feat_timeline.k_12cfdc91')}>
        <div className="flex items-center justify-between px-3 py-2 border-b border-outline-variant/30">
          <span className="text-label font-medium text-on-surface-variant uppercase tracking-wide">{i18nT('feat_timeline.k_bd546538')}{tracks.length})</span>
          <button onClick={onClose} className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="max-h-[280px] overflow-y-auto p-1.5 space-y-1">
          {tracks.length === 0 && (
            <p className="text-label-sm text-on-surface-variant text-center py-4">{i18nT('feat_timeline.k_e02e2688')}</p>
          )}
          {tracks.map((track, i) => {
            const color = TRACK_COLORS[track.kind] ?? '#4F8CFF';
            return (
              <div key={track.id}
                className="flex items-center gap-2 px-2 py-1.5 rounded-cw-sm bg-surface-container hover:bg-surface
                  border border-outline-variant/20 transition-colors duration-short3 group">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />
                <span className="text-label-sm text-on-surface truncate flex-1">{asText(track.name)}</span>

                <button onClick={() => toggleTrackLock(track.id)} title={track.locked ? i18nT('feat_timeline.k_eb7cf7b7') : i18nT('feat_timeline.k_0b707d6d')}
                  className={cn('p-1 rounded-cw-xs transition-colors cursor-pointer',
                    track.locked ? 'text-track-text' : 'text-on-surface-variant/50 hover:text-on-surface')}>
                  {track.locked ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
                </button>
                <button onClick={() => toggleTrackMute(track.id)} title={track.muted ? i18nT('feat_preview.k_59bc75ca') : i18nT('feat_preview.k_afdbd1dd')}
                  className={cn('p-1 rounded-cw-xs transition-colors cursor-pointer',
                    track.muted ? 'text-error' : 'text-on-surface-variant/50 hover:text-on-surface')}>
                  {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                </button>
                {/* M7: 隐藏/独显 */}
                <button onClick={() => toggleTrackHidden(track.id)} title={track.hidden ? i18nT('feat_timeline.k_82392736') : i18nT('feat_timeline.k_87a89e2e')}
                  className={cn('p-1 rounded-cw-xs transition-colors cursor-pointer',
                    track.hidden ? 'text-primary' : 'text-on-surface-variant/50 hover:text-on-surface')}>
                  {track.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>
                <button onClick={() => reorderTrack(track.id, i - 1)} disabled={i === 0} title={i18nT('feat_timeline.k_8a0c8397')}
                  className="p-1 rounded-cw-xs text-on-surface-variant/50 hover:text-on-surface disabled:opacity-20 transition-colors cursor-pointer">
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button onClick={() => reorderTrack(track.id, i + 1)} disabled={i === tracks.length - 1} title={i18nT('feat_timeline.k_05c46fa3')}
                  className="p-1 rounded-cw-xs text-on-surface-variant/50 hover:text-on-surface disabled:opacity-20 transition-colors cursor-pointer">
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button onClick={() => handleRemove(track.id)} title={i18nT('feat_history.k_e32aa16c')}
                  className="p-1 rounded-cw-xs text-on-surface-variant/50 hover:text-error opacity-0 group-hover:opacity-100 transition-all cursor-pointer">
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
    </AnchoredPortal>
  );
}

function kindLabel(kind: ClipKind): string {
  const map: Record<ClipKind, string> = {
    video: i18nT('admin_typeMaker.k_fa4e33b6'), audio: i18nT('export.k_461189f1'), text: i18nT('export.k_f4d3dab8'), image: i18nT('feat_assets.k_be8da62e'),
    caption: i18nT('admin_typeMaker.k_aaa5f2e9'), shape: i18nT('feat_properties.k_2899ac97'), waveform: i18nT('feat_properties.k_2e7645b2'), animation: i18nT('export.k_135f634f'),
  };
  return map[kind];
}

/**
 * C5: 画布设置弹层 — 修改时间线分辨率与帧率（updateTimelineMeta）。
 * 提交即生效（history 在编辑器中由 autosave 承担），输入做边界钳制。
 */
function CanvasSettingsPopover({
  anchorRef, width, height, fps, onChange, onClose,
}: {
  anchorRef?: React.RefObject<HTMLElement | null>;
  width: number;
  height: number;
  fps: number;
  onChange: (meta: { width: number; height: number; fps: number }) => void;
  onClose: () => void;
}) {
  useTranslation();
  const [w, setW] = useState(String(width));
  const [h, setH] = useState(String(height));
  const [f, setF] = useState(String(fps));
  const [aspectLock, setAspectLock] = useState(true);

  const clampInt = (v: string, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };

  const apply = () => {
    const cw = clampInt(w, 16, 7680, width);
    const ch = clampInt(h, 16, 4320, height);
    const cf = clampInt(f, 1, 120, fps);
    if (cw !== width || ch !== height || cf !== fps) onChange({ width: cw, height: ch, fps: cf });
    onClose();
  };

  const aspect = width > 0 && height > 0 ? width / height : 16 / 9;

  const onW = (v: string) => {
    setW(v);
    if (aspectLock) {
      const n = clampInt(v, 16, 7680, width);
      setH(String(Math.round(n / aspect)));
    }
  };

  const onH = (v: string) => {
    setH(v);
    if (aspectLock) {
      const n = clampInt(v, 16, 4320, height);
      setW(String(Math.round(n * aspect)));
    }
  };

  return (
    <AnchoredPortal open onClose={onClose} anchorRef={anchorRef} align="right" width={240} estimatedHeight={240} ariaLabel={i18nT('feat_timeline.k_eba6b842')}>
        <div className="flex items-center justify-between px-3 py-2 border-b border-outline-variant/30">
          <span className="text-label font-medium text-on-surface-variant uppercase tracking-wide">{i18nT('feat_timeline.k_eba6b842')}</span>
          <button onClick={onClose} className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="p-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <label className="text-label-sm text-on-surface-variant w-14 shrink-0">{i18nT('export.k_86ec1ca7')}</label>
            <input value={w} onChange={(e) => onW(e.target.value)} inputMode="numeric"
              className="flex-1 bg-surface rounded-cw-xs px-2 py-1 text-label-sm font-mono text-on-surface outline-none border border-outline-variant/30 focus:border-primary" />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-label-sm text-on-surface-variant w-14 shrink-0">{i18nT('export.k_eea51aa4')}</label>
            <input value={h} onChange={(e) => onH(e.target.value)} inputMode="numeric"
              className="flex-1 bg-surface rounded-cw-xs px-2 py-1 text-label-sm font-mono text-on-surface outline-none border border-outline-variant/30 focus:border-primary" />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-label-sm text-on-surface-variant w-14 shrink-0">{i18nT('export.k_7757a0dc')}</label>
            <input value={f} onChange={(e) => setF(e.target.value)} inputMode="numeric"
              className="flex-1 bg-surface rounded-cw-xs px-2 py-1 text-label-sm font-mono text-on-surface outline-none border border-outline-variant/30 focus:border-primary" />
          </div>
          <label className="flex items-center gap-2 text-label-sm text-on-surface-variant cursor-pointer select-none">
            <input type="checkbox" checked={aspectLock} onChange={(e) => setAspectLock(e.target.checked)}
              className="accent-primary" />
            {i18nT('feat_timeline.k_7f91754a')} </label>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose}
              className="px-3 py-1 rounded-cw-xs text-label-sm text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
              {i18nT('common.cancel')} </button>
            <button onClick={apply}
              className="px-3 py-1 rounded-cw-xs text-label-sm bg-primary text-on-primary hover:bg-primary/90 transition-colors cursor-pointer">
              {i18nT('feat_properties.k_4562024d')} </button>
          </div>
        </div>
    </AnchoredPortal>
  );
}

/**
 * G1: 版本历史弹层 — 列出项目快照，支持 保存快照 / 恢复 / 清空。
 */
function VersionHistoryPopover({
  anchorRef, versions, busy, error, onSnapshot, onRestore, onClear, onClose,
}: {
  anchorRef?: React.RefObject<HTMLElement | null>;
  versions: TimelineVersionEntry[];
  busy: boolean;
  error: string | null;
  onSnapshot: () => void;
  onRestore: (position: number) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  useTranslation();
  return (
    <AnchoredPortal open onClose={onClose} anchorRef={anchorRef} align="right" width={300} estimatedHeight={340} ariaLabel={i18nT('feat_timeline.k_8770418b')}>
        <div className="flex items-center justify-between px-3 py-2 border-b border-outline-variant/30">
          <span className="text-label font-medium text-on-surface-variant uppercase tracking-wide">{i18nT('feat_timeline.k_8770418b')}</span>
          <div className="flex items-center gap-1">
            <button onClick={onSnapshot} disabled={busy}
              className="px-2 py-0.5 rounded-cw-xs text-label-sm bg-primary text-on-primary hover:bg-primary/90 disabled:opacity-40 transition-colors cursor-pointer">
              {i18nT('feat_timeline.k_75bf7faf')} </button>
            <button onClick={onClose} className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <div className="max-h-[280px] overflow-y-auto p-1.5 space-y-1">
          {error && <p className="text-label-sm text-error px-2 py-1">{error}</p>}
          {!error && versions.length === 0 && (
            <p className="text-label-sm text-on-surface-variant text-center py-4">
              {busy ? i18nT('common.loading') : i18nT('feat_timeline.k_3dbc2b58')}
            </p>
          )}
          {versions.map((v) => (
            <div key={v.version_id}
              className={cn('flex items-center gap-2 px-2 py-1.5 rounded-cw-sm border transition-colors',
                v.is_current ? 'border-primary/50 bg-primary/5' : 'border-outline-variant/20 bg-surface-container hover:bg-surface')}>
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: v.is_current ? '#4F8CFF' : '#34D399' }} />
              <div className="flex-1 min-w-0">
                <p className="text-label-sm text-on-surface truncate">{v.label || i18nT('feat_timeline.k_36e384c2', { v0: v.position + 1 })}</p>
                <p className="text-caption text-on-surface-variant/70 font-mono">
                  {v.is_current ? i18nT('persona.k_25e74dce') : new Date(v.time).toLocaleString()}
                </p>
              </div>
              {!v.is_current && (
                <button onClick={() => onRestore(v.position)} disabled={busy}
                  className="p-1 rounded-cw-xs text-on-surface-variant hover:text-primary disabled:opacity-40 transition-colors cursor-pointer"
                  title={i18nT('feat_timeline.k_da516977')}>
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
        {versions.length > 0 && (
          <div className="px-3 py-1.5 border-t border-outline-variant/30 flex justify-end">
            <button onClick={onClear} disabled={busy}
              className="px-2 py-0.5 rounded-cw-xs text-label-sm text-error hover:bg-error/10 disabled:opacity-40 transition-colors cursor-pointer">
              {i18nT('feat_timeline.k_e54590db')} </button>
          </div>
        )}
    </AnchoredPortal>
  );
}

/**
 * M8: 标记重命名输入框 — 渲染在画布标尺上方，跟随标记 x 位置。
 * 提交（Enter/失焦）→ 引擎 renameMarker；Esc → 取消。
 */
function MarkerRenameInput({
  time, initialName, engine, onCommit, onCancel,
}: {
  time: number;
  initialName: string;
  engine: TimelineEngine | null;
  onCommit: (name: string) => void;
  onCancel: () => void;
}) {
  useTranslation();
  const [value, setValue] = useState(initialName);
  const inputRef = useRef<HTMLInputElement>(null);
  useModalKeybindingGuard(true);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const rawX = engine
    ? Math.max(0, HEADER_W + time * engine.zoom - engine.scrollX)
    : 8;
  const maxW = typeof window !== "undefined" ? window.innerWidth - 180 : 600;
  const x = Math.min(rawX, Math.max(8, maxW));

  return (
    <div
      className="absolute z-20"
      style={{ left: x, top: 2 }}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        ref={inputRef}
        value={value}
        placeholder={i18nT('feat_timeline.k_d410ed18')}
        maxLength={64}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onCommit(value);
          if (e.key === 'Escape') onCancel();
        }}
        onBlur={() => onCommit(value)}
        className="w-40 px-1.5 py-0.5 text-label-sm rounded-cw-xs
          bg-surface-container-high border border-primary/60 text-on-surface
          outline-none shadow-lg shadow-black/40"
        aria-label={i18nT('feat_timeline.k_d410ed18')}
      />
    </div>
  );
}
