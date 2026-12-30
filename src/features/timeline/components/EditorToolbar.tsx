import { useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { useProjectStore } from '@/stores/projectStore';
import { usePreviewStore } from '@/stores/previewStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { useHistoryStore } from '@/stores/historyStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useClipboardStore } from '@/stores/clipboardStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { toast } from '@/stores/toastStore';
import { Button, Tooltip } from '@/components/ui';
import { uid } from '@/lib/utils';
import { FileMediaMenu } from './FileMediaMenu';
import { AnchoredPortal } from '@/components/ui/AnchoredPortal';
import { useEditorAiBadge } from '@/pages/editor/useEditorAiRuntime';
import type { WorkspacePreset } from '@/stores/workspaceStore';
import { usePluginSlots } from '@/features/plugins/usePluginSlots';
import { PluginMount } from '@/features/plugins/PluginMount';
import { usableContributions } from '@/features/plugins/slots';
import { executePluginAction } from '@/features/plugins/executePluginAction';
import { HistoryPanel } from '@/features/history/HistoryPanel';
import {
  alignCuesToFrames, parseSubtitles, summarizeParse,
  type SubtitleCue, type SubtitleWarning,
} from '@/features/subtitles/parse';
import { getApiClient } from '@/services/api';
import type { Clip } from '@/types/timeline';
import type { ClipKind } from '@/types/timeline';
import { createEmptyTimeline } from '@/types/timeline';
import {
  Undo2, Redo2, Save, PanelLeft, PanelRight, Bot, Film,
  ArrowLeft, Check, Keyboard,
  History as HistoryIcon, Search, Settings, LayoutGrid, RotateCcw,
} from 'lucide-react';
import { openCommandPalette } from '@/layouts/AppSidebar';

/**
 * EditorToolbar — top transport + panel toggles + project actions.
 */

/** In-memory clip clipboard (shared with keyboard shortcuts). */
/** WP-2.3: 兼容代理，底层已收敛为响应式 useClipboardStore。 */
export const clipClipboard: { clips: Clip[] } = {
  get clips() {
    return useClipboardStore.getState().clips;
  },
  set clips(v: Clip[]) {
    useClipboardStore.getState().setClips(v);
  },
};

/** 导入类操作错误归类：400 → 格式错误，422 → 数据校验失败，其他 → 后端不可达。 */
export function extractImportError(err: unknown, actionLabel: string): string {
  const status = (err as { response?: { status?: number } } | null)?.response?.status;
  if (status === 400) return i18nT('feat_timeline.k_d6ba64b3', { v0: actionLabel });
  if (status === 422) return i18nT('feat_timeline.k_052821b6', { v0: actionLabel });
  return i18nT('feat_timeline.k_4abb9979', { v0: actionLabel });
}

/** D-3d：插件贡献的工具栏按钮（payload {icon,label,action}；受控代理调用，无任意 JS）。 */
function PluginToolbarButtons() {
  useTranslation();
  const items = usePluginSlots('editor.toolbar');
  // C4：与其他入口同一可见性集合——无 action 或 visibleWhen=false 的贡献不渲染。
  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds ?? []);
  const isPlaying = usePreviewStore((s) => s.isPlaying);
  const tlTracks = useTimelineStore((s) => s.timeline.tracks);
  const firstClip = selectedClipIds[0]
    ? tlTracks.flatMap((tr) => tr.clips).find((c) => c.id === selectedClipIds[0])
    : undefined;
  const ctx = {
    hasTimeline: tlTracks.length > 0,
    hasSelection: selectedClipIds.length > 0,
    clipKind: firstClip?.kind,
    playing: isPlaying,
  };
  const usable = usableContributions(items, ctx, (c) => {
    const action = (c.payload as { action?: { endpoint?: string } } | undefined)?.action;
    return Boolean(action?.endpoint);
  });
  if (usable.length === 0) return null;
  return (
    <>
      {usable.map((c) => {
        const action = (c.payload as { action?: { endpoint?: string; method?: string; body?: Record<string, unknown> } } | undefined)?.action;
        if (!action?.endpoint) return null;
        return (
          <Button
            key={c.id}
            size="sm"
            variant="outline"
            title={c.title}
            onClick={() => {
              // C4：统一走 executePluginAction（owner 用 c.owner，缺 owner 直接拒绝）。
              void executePluginAction(c.owner ?? '', action, {
                contributionId: c.id, label: c.title,
              }).then((result) => {
                if (!result.ok && result.reason !== 'cancelled') {
                  toast(i18nT('feat_timeline.k_933e08e5', { v0: c.title, v1: result.message ?? '' }), 'error');
                }
              });
            }}
          >
            {c.title}
          </Button>
        );
      })}
    </>
  );
}

export function EditorToolbar({ readOnly = false }: { readOnly?: boolean } = {}) {
  useTranslation();
  const navigate = useNavigate();
  const projectName = useProjectStore((s) => s.projectName);
  const isSaving = useProjectStore((s) => s.isSaving);
  const setProjectName = useProjectStore((s) => s.setProjectName);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const fps = usePreviewStore((s) => s.fps);
  const aiBadge = useEditorAiBadge();
  const activePreset = useWorkspaceStore((s) => s.activePreset ?? 'dual');
  const applyPreset = useWorkspaceStore((s) => s.applyPreset);
  const resetLayout = useWorkspaceStore((s) => s.resetLayout);
  const [presetOpen, setPresetOpen] = useState(false);
  const presetBtnRef = useRef<HTMLButtonElement>(null);

  const panels = useWorkspaceStore((s) => s.panels);
  const togglePanel = useWorkspaceStore((s) => s.togglePanel);
  const rightActiveTab = useWorkspaceStore((s) => s.rightActiveTab ?? 'agent');
  const setRightActiveTab = useWorkspaceStore((s) => s.setRightActiveTab);
  const openRightTab = useWorkspaceStore((s) => s.openRightTab);
  // 响应式策略：<1024 折叠抽屉；>=1024 全桌面端统一右侧单栏双 Tab（属性 / AI 副驾驶）
  const mobilePanel = useWorkspaceStore((s) => s.mobilePanel);
  const setMobilePanel = useWorkspaceStore((s) => s.setMobilePanel);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const panelActive = (p: 'assets' | 'properties' | 'agent' | 'timeline') => {
    if (!isDesktop && p !== 'timeline') return mobilePanel === p;
    if (isDesktop && (p === 'properties' || p === 'agent')) {
      const rightOpen = panels.properties || panels.agent;
      const effectiveTab = panels.properties && panels.agent
        ? rightActiveTab
        : panels.properties ? 'properties' : 'agent';
      return rightOpen && effectiveTab === p;
    }
    return panels[p];
  };
  const handlePanelToggle = (p: 'assets' | 'properties' | 'agent' | 'timeline') => {
    if (p === 'timeline') {
      togglePanel('timeline');
      return;
    }
    if (!isDesktop) {
      setMobilePanel(mobilePanel === p ? null : p);
      return;
    }
    if (p === 'properties' || p === 'agent') {
      const rightOpen = panels.properties || panels.agent;
      const effectiveTab = panels.properties && panels.agent
        ? rightActiveTab
        : panels.properties ? 'properties' : 'agent';
      if (rightOpen && effectiveTab === p) {
        if (panels.properties) togglePanel('properties');
        if (panels.agent) togglePanel('agent');
      } else if (openRightTab) {
        openRightTab(p);
      } else {
        setRightActiveTab?.(p);
        if (!panels[p]) togglePanel(p);
      }
      return;
    }
    togglePanel(p);
  };

  const undo = useHistoryStore((s) => s.undo);
  const redo = useHistoryStore((s) => s.redo);
  const canUndo = useHistoryStore((s) => s.undoStack.length > 0);
  const canRedo = useHistoryStore((s) => s.redoStack.length > 0);

  // O3：undo/redo/跳转由 historyStore 自己切换时间线并恢复当时的选择，
  // 调用方不要再 setTimeline（那会用默认参数把刚恢复的选择清掉）
  const handleUndo = () => { undo(); };
  const handleRedo = () => { redo(); };

  // W7/O3: 撤销历史面板（跳转到任意历史快照 + 中文动作名 + 选中片段数 + 可重做段）
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyBtnRef = useRef<HTMLDivElement>(null);
  // 字幕导入预览（解析后先看清单与告警，再确认插入）
  const [srtPreview, setSrtPreview] = useState<{
    filename: string;
    cues: SubtitleCue[];
    warnings: SubtitleWarning[];
    summary: string;
  } | null>(null);

  const handleCopy = () => {
    const sel = useSelectionStore.getState().selectedClipIds;
    const store = useTimelineStore.getState();
    const hasClips = store.timeline.tracks.some((t) => t.clips.length > 0);
    if (!hasClips) {
      toast(i18nT('feat_timeline.k_7f6f54c7'), 'info');
      return;
    }
    // §7.3：空选中不再静默 return，明确提示（旧实现点了没反应）
    if (sel.length === 0) {
      toast(i18nT('feat_timeline.k_1c19eee8'), 'info');
      return;
    }
    const found: Clip[] = [];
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

  // C7: 代理工作流（生成代理 / 切换代理·原片）
  const [proxyBusy, setProxyBusy] = useState(false);
  // P2-42: 代理态持久化——旧实现每次挂载重置为 full（刷新后与实际素材不符）
  const [proxyMode, setProxyMode] = useState<'full' | 'proxy'>(() => {
    try {
      const v = localStorage.getItem('clipwright_proxy_mode');
      return v === 'proxy' ? 'proxy' : 'full';
    } catch {
      return 'full';
    }
  });
  const [proxyNotice, setProxyNotice] = useState<string | null>(null);

  const handleGenerateProxy = async () => {
    // V6: 覆盖全部视频/图片素材（原实现只取第一个 clip → 其余素材无代理 404）
    const store = useTimelineStore.getState();
    const inputPaths = new Set<string>();
    for (const tr of store.timeline.tracks) {
      for (const c of tr.clips) {
        if (c.asset_id && (c.kind === 'video' || c.kind === 'image')) inputPaths.add(c.asset_id);
      }
    }
    if (inputPaths.size === 0) { setProxyNotice(i18nT('feat_timeline.k_d1bfd031')); return; }
    setProxyBusy(true);
    setProxyNotice(null);
    try {
      const { proxyApi } = await import('@/services/api');
      const results = await Promise.allSettled([...inputPaths].map((p) => proxyApi.generate(p)));
      const ok = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.length - ok;
      setProxyNotice(failed > 0 ? i18nT('feat_timeline.k_fa9ceaf7', { v0: ok, v1: failed }) : i18nT('feat_timeline.k_fc6d1840', { v0: ok }));
    } catch {
      setProxyNotice(i18nT('feat_timeline.k_a5c7058d'));
    } finally {
      setProxyBusy(false);
    }
  };

  const handleToggleProxy = async () => {
    const store = useTimelineStore.getState();
    const tl = store.timeline;
    setProxyBusy(true);
    setProxyNotice(null);
    try {
      const { proxyApi } = await import('@/services/api');
      const next = proxyMode === 'full' ? 'proxy' : 'full';
      const result = next === 'proxy'
        ? await proxyApi.switchToProxy(tl as unknown as Record<string, unknown>)
        : await proxyApi.switchToFull(tl as unknown as Record<string, unknown>);
      const nextTl = result as unknown as ReturnType<typeof createEmptyTimeline>;
      // P2-42：按后端返回的**实际变更**判定，而不是假设成功。后端只返回改写后的
      // 时间线（没有变更计数），旧实现无论有没有代理都提示成功并持久化假状态。
      const before = new Map<string, string>();
      for (const tr of tl.tracks) for (const c of tr.clips) before.set(c.id, c.asset_id);
      const changed = nextTl.tracks.reduce(
        (n, tr) => n + tr.clips.reduce(
          (m, c) => m + (before.get(c.id) !== c.asset_id ? 1 : 0), 0), 0);
      if (changed === 0) {
        setProxyNotice(next === 'proxy'
          ? i18nT('feat_timeline.k_ee6c5d6e')
          : i18nT('feat_timeline.k_8bc1cea1'));
        return;
      }
      useHistoryStore.getState().pushState(tl, 'proxy-switch');
      // W07/TL-03：代理切换是前端本地替换时间线，显式标 local → isDirty=true（未落盘）
      useTimelineStore.getState().setTimeline(nextTl, { source: 'local' });
      setProxyMode(next);
      try { localStorage.setItem('clipwright_proxy_mode', next); } catch { /* ignore */ }
      // V6: setTimeline 内部已按 URL 变化全量重注册媒体（timelineStore 旋点），
      // 切换改写的素材路径由此获得新 URL，预览不再指向旧地址
      setProxyNotice(next === 'proxy'
        ? i18nT('feat_timeline.k_a0a9062d', { v0: changed })
        : i18nT('feat_timeline.k_2503940c', { v0: changed }));
    } catch {
      setProxyNotice(i18nT('feat_timeline.k_e5ca9f21'));
    } finally {
      setProxyBusy(false);
    }
  };

  const handlePaste = () => {
    if (clipClipboard.clips.length === 0) return;
    const store = useTimelineStore.getState();
    const t = usePreviewStore.getState().currentTimeSec;
    useHistoryStore.getState().pushState(store.timeline, 'paste');
    for (const src of clipClipboard.clips) {
      const newId = uid('clip');
      const track = store.timeline.tracks.find((tr) => tr.id === src.track_id || tr.kind === src.kind);
      if (!track || track.locked) continue;
      store.addClip(track.id, {
        ...src,
        id: newId,
        start_sec: t + (src.start_sec - clipClipboard.clips[0].start_sec),
        asset_id: src.asset_id,
        kind: src.kind,
        keyframes: src.keyframes?.map((kf) => ({ ...kf })),
      });
    }
  };

  /**
   * 字幕导入（SRT / VTT / ASS / SSA）。
   *
   * 解析结果**先预览再插入**：畸形 cue（时间倒挂/空文本/无时间戳）逐条列出，
   * 用户能看到"哪一句会被丢掉"而不是导入后才发现少了几句；
   * cue 起止按时间线帧率对齐（O1 的 tick 换算），与播放头步进/后端 ASS 输出对得齐。
   */
  const handleSrtImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.srt,.vtt,.ass,.ssa';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const text = await file.text();
      const parsed = parseSubtitles(text, file.name);
      if (parsed.cues.length === 0) {
        const first = parsed.warnings[0]?.detail ?? i18nT('feat_timeline.k_e0030156');
        toast(i18nT('feat_timeline.k_c859289b', { v0: first }), 'error');
        return;
      }
      setSrtPreview({
        filename: file.name,
        cues: alignCuesToFrames(parsed.cues, usePreviewStore.getState().fps || 30),
        warnings: parsed.warnings,
        summary: summarizeParse(parsed),
      });
    };
    input.click();
  };

  /** 确认导入预览里的字幕（批量插入 caption 轨） */
  const commitSrtImport = () => {
    if (!srtPreview) return;
    const store = useTimelineStore.getState();
    useHistoryStore.getState().pushState(store.timeline, 'import srt');
    // 轮74：SRT 只落 caption 轨——旧实现复用已存在的 text 轨，字幕样式级联
    // （PropertiesPanel 按 trackKind === 'caption' 判断）整层失效
    let subTrack = store.timeline.tracks.find((t) => t.kind === 'caption');
    if (!subTrack) {
      const tid = store.addTrack('caption', i18nT('admin_typeMaker.k_aaa5f2e9'));
      subTrack = useTimelineStore.getState().timeline.tracks.find((t) => t.id === tid);
      if (!subTrack) return;
    }
    for (const e of srtPreview.cues) {
      store.addClip(subTrack.id, {
        kind: 'caption' as const,
        asset_id: '',
        start_sec: e.start,
        duration_sec: e.end - e.start,
        source_offset_sec: 0,
        speed: 1,
        volume: 1,
        opacity: 1,
        text: e.text,
        font_size: 28,
        font_color: '#FFFFFF',
        keyframes: [],
        metadata: { title: i18nT('feat_timeline.k_a6b7e120', { v0: e.index }) },
      });
    }
    toast(i18nT('residual.importedSubtitlesCount', { v0: srtPreview.cues.length, v1: srtPreview.warnings.length > 0 ? i18nT('feat_timeline.k_9c8020d7', { v0: srtPreview.warnings.length }) : '' }),
          srtPreview.warnings.length > 0 ? 'info' : 'success');
    setSrtPreview(null);
  };

  const handleAudioTranscribe = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.mp3,.wav,.m4a,.mp4';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const { getApiClient } = await import('@/services/api');
        const form = new FormData();
        form.append('file', file);
        const uploadRes = await getApiClient().post('/api/asset/upload', form, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        const assetPath: string = uploadRes.data?.file_path || uploadRes.data?.local_path;
        if (!assetPath) return;

        const { data } = await getApiClient().post('/api/subtitle/transcribe', {
          audio_path: assetPath,
          language: '',
          model_size: 'base',
        });
        const clips: Record<string, unknown>[] = data?.clips ?? [];
        if (clips.length === 0) return;

        const store = useTimelineStore.getState();
        useHistoryStore.getState().pushState(store.timeline, 'transcribe');
        let subTrack = store.timeline.tracks.find((t) => t.kind === 'caption' || t.kind === 'text');
        if (!subTrack) {
          const tid = store.addTrack('caption', i18nT('admin_typeMaker.k_aaa5f2e9'));
          subTrack = useTimelineStore.getState().timeline.tracks.find((t) => t.id === tid);
          if (!subTrack) return;
        }
        for (const c of clips) {
          store.addClip(subTrack!.id, {
            kind: 'caption' as const,
            asset_id: '',
            start_sec: Number(c.start_sec) || 0,
            duration_sec: Math.max(0.5, Number(c.duration_sec) || 1),
            source_offset_sec: 0,
            speed: 1,
            volume: 1,
            opacity: 1,
            text: (c.text as string) ?? '',
            font_size: 28,
            font_color: '#FFFFFF',
            keyframes: [],
            metadata: { title: i18nT('admin_typeMaker.k_aaa5f2e9') },
          });
        }
      } catch (err) {
        toast(extractImportError(err, i18nT('feat_timeline.k_2a2cca6d')), 'error');
      }
    };
    input.click();
  };

  const handleEdlImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.edl,.fcpxml,.xml';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const isFcp = file.name.endsWith('.fcpxml') || text.trim().startsWith('<?xml');
        const { edlApi } = await import('@/services/api/edl');
        const result = isFcp ? await edlApi.importFCPXML(text) : await edlApi.importEDL(text);
        const clips = result.clips ?? [];
        // P1-28: 0 片段明确提示（旧实现静默 return——FCP X 的 <asset-clip>
        // 语法后端暂不解析，用户完全无感知）
        if (clips.length === 0) {
          toast(
            isFcp
              ? i18nT('feat_timeline.k_9aea7937')
              : i18nT('feat_timeline.k_e4d2d053'),
            'error',
          );
          return;
        }

        const store = useTimelineStore.getState();
        useHistoryStore.getState().pushState(store.timeline, `import ${isFcp ? 'fcpxml' : 'edl'}`);
        for (const c of clips) {
          const kind = (c.kind as ClipKind) || 'video';
          const liveStore = useTimelineStore.getState();
          let track = liveStore.timeline.tracks.find((t) => t.kind === kind);
          if (!track) {
            const tid = liveStore.addTrack(kind);
            track = useTimelineStore.getState().timeline.tracks.find((t) => t.id === tid);
          }
          if (!track) continue;
          const start = (c.start_sec as number) ?? (c.start as number) ?? 0;
          const dur = (c.duration_sec as number) ?? (c.duration as number) ?? 5;
          store.addClip(track.id, {
            kind,
            asset_id: (c.asset_id as string) ?? '',
            start_sec: start,
            duration_sec: Math.max(0.1, dur),
            source_offset_sec: 0,
            speed: 1,
            volume: 1,
            opacity: 1,
            metadata: { title: (c.title as string) ?? (c.name as string) ?? `${kind} clip` },
          });
        }
      } catch (err) {
        toast(extractImportError(err, i18nT('feat_timeline.k_372e24e1')), 'error');
      }
    };
    input.click();
  };

  const handleEdlExport = async () => {
    const store = useTimelineStore.getState();
    const clips = store.timeline.tracks.flatMap((t) =>
      t.clips.map((c) => ({
        id: c.id,
        start_sec: c.start_sec,
        duration_sec: c.duration_sec,
        kind: c.kind,
        // P1-29: 携带源入点与素材 id——缺失让导出的 EDL 全部 00:00:00:00，
        // 无法在 NLE 里与原始素材重新链接
        source_offset_sec: c.source_offset_sec,
        asset_id: c.asset_id,
        title: c.metadata?.title as string ?? c.asset_id,
      })),
    );
    if (clips.length === 0) {
      toast(i18nT('feat_timeline.k_0dd2f3ae'), 'info'); // 待验证项修复：静默→提示
      return;
    }
    try {
      const { edlApi } = await import('@/services/api/edl');
      const result = await edlApi.exportEDL(clips, store.timeline.fps);
      const blob = new Blob([result.edl], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${projectName || 'timeline'}.edl`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast(i18nT('feat_timeline.k_c0246b7f'), 'error');
    }
  };

  const handleJsonExport = () => {
    const store = useTimelineStore.getState();
    const json = JSON.stringify(store.timeline, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName || 'timeline'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleJsonImport = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        // P2-43: 校验必需字段并确认后替换——旧实现静默整体替换（坏文件
        // 也能覆盖当前时间线，且无任何提示）
        if (!data || typeof data !== 'object' || !Array.isArray(data.tracks)) {
          toast(i18nT('feat_timeline.k_c97cbd7b'), 'error');
          return;
        }
        // P2-43: 逐级校验必需的轨道/片段字段——旧实现只判断 tracks 是数组，
        // `tracks: ["x"]` 这类坏文件也能整体替换当前时间线
        const badTrack = data.tracks.find(
          (t: { id?: unknown; clips?: unknown }) => !t || typeof t !== 'object'
            || typeof t.id !== 'string' || !Array.isArray(t.clips));
        if (badTrack !== undefined) {
          toast(i18nT('feat_timeline.k_4e306f2c'), 'error');
          return;
        }
        const badClip = data.tracks
          .flatMap((t: { clips: unknown[] }) => t.clips)
          .find((c: { id?: unknown; kind?: unknown; start_sec?: unknown; duration_sec?: unknown }) =>
            !c || typeof c !== 'object' || typeof c.id !== 'string' || typeof c.kind !== 'string'
            || !Number.isFinite(c.start_sec) || !Number.isFinite(c.duration_sec));
        if (badClip !== undefined) {
          toast(i18nT('feat_timeline.k_5d128a32'), 'error');
          return;
        }
        const clipCount = data.tracks.reduce(
          (n: number, t: { clips?: unknown[] }) => n + (Array.isArray(t?.clips) ? t.clips.length : 0), 0);
        if (!window.confirm(i18nT('feat_timeline.k_90601bce', { v0: data.tracks.length, v1: clipCount }))) return;
        const store = useTimelineStore.getState();
        useHistoryStore.getState().pushState(store.timeline, 'import-json');
        // W07/TL-03：JSON 导入是前端本地替换时间线，显式标 local → isDirty=true（未落盘）
        store.setTimeline(data, { source: 'local' });
      } catch {
        toast(i18nT('feat_timeline.k_c34505c1'), 'error');
      }
    };
    input.click();
  };

  const handleSrtExport = () => {
    const store = useTimelineStore.getState();
    const captions = store.timeline.tracks
      .flatMap((t) => t.clips)
      // P2-44: 仅导出 caption 轨（text 轨是标题/花字，混入字幕文件语义错误）
      .filter((c) => c.kind === 'caption' && c.text?.trim())
      .sort((a, b) => a.start_sec - b.start_sec);

    // 待验证项证实并修复：空字幕导出静默无反应——给出明确提示
    if (captions.length === 0) {
      toast(i18nT('feat_timeline.k_e8728a2d'), 'info');
      return;
    }

    let srt = '';
    captions.forEach((c, i) => {
      const idx = i + 1;
      const start = formatSrtTime(c.start_sec);
      const end = formatSrtTime(c.start_sec + c.duration_sec);
      srt += `${idx}\n${start} --> ${end}\n${c.text}\n\n`;
    });

    // P2-44: 加 UTF-8 BOM——Windows 端播放器/NLE 依赖 BOM 识别编码
    const blob = new Blob(['﻿', srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName || 'captions'}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex items-center gap-2 px-3 py-2 bg-surface-dim border-b border-outline-variant/30 shrink-0 overflow-x-auto">
      {srtPreview && (
        <SrtImportPreview
          data={srtPreview}
          onConfirm={commitSrtImport}
          onCancel={() => setSrtPreview(null)}
        />
      )}
      {/* Back + Logo + project name */}
      <div className="flex items-center gap-2 mr-2">
        <Tooltip side="bottom" content={i18nT('common.backHome')}>
          <button onClick={() => navigate({ to: '/' })}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
            <ArrowLeft className="w-4 h-4" />
          </button>
        </Tooltip>
        <Tooltip side="bottom" content={i18nT('feat_timeline.k_561054ed')}>
          <button
            type="button"
            onClick={openCommandPalette}
            aria-label={i18nT('feat_timeline.k_8eb0b64b')}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip side="bottom" content={i18nT('nav.settingsTitle')}>
          <button
            type="button"
            onClick={() => navigate({ to: '/settings' })}
            aria-label={i18nT('nav.settingsTitle')}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <div className="w-7 h-7 rounded-cw-sm bg-primary-container flex items-center justify-center">
          <Film className="w-4 h-4 text-on-primary-container" />
        </div>
        {editingName ? (
          <div className="flex items-center gap-1">
            <input
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setProjectName(draftName.trim() || projectName);
                  setEditingName(false);
                  useProjectStore.getState().requestSave();
                } else if (e.key === 'Escape') {
                  setEditingName(false);
                }
              }}
              autoFocus
              className="bg-surface border border-primary rounded-cw-xs px-2 py-0.5 text-title-sm font-medium text-on-surface outline-none"
            />
            <button onClick={() => { setProjectName(draftName.trim() || projectName); setEditingName(false); useProjectStore.getState().requestSave(); }}
              className="p-0.5 rounded-cw-xs text-primary hover:bg-primary/10 cursor-pointer">
              <Check className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex flex-col cursor-pointer" onClick={() => { setDraftName(projectName); setEditingName(true); }}>
            <span className="text-title-sm font-medium text-on-surface leading-tight hover:text-primary transition-colors">{projectName}</span>
            <span className="text-caption text-on-surface-variant leading-tight">{i18nT('feat_timeline.k_bf71ddbe')}</span>
          </div>
        )}
      </div>

      <div className="w-px h-6 bg-outline-variant/40" />

      {/* Undo / Redo */}
      <Tooltip side="bottom" content={i18nT('feat_timeline.k_a9ad21c6')}>
        <button onClick={handleUndo} disabled={readOnly || !canUndo}
          className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer">
          <Undo2 className="w-4 h-4" />
        </button>
      </Tooltip>
      <Tooltip side="bottom" content={i18nT('feat_timeline.k_61123d46')}>
        <button onClick={handleRedo} disabled={readOnly || !canRedo}
          className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer">
          <Redo2 className="w-4 h-4" />
        </button>
      </Tooltip>
      {/* W7/O3: 历史面板 */}
      <div className="relative" ref={historyBtnRef}>
        <Tooltip side="bottom" content={i18nT('feat_history.k_19e0e3f3')}>
          <button onClick={() => setHistoryOpen(!historyOpen)} disabled={readOnly || (!canUndo && !canRedo)}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer">
            <HistoryIcon className="w-4 h-4" />
          </button>
        </Tooltip>
        {historyOpen && <HistoryPanel open anchorRef={historyBtnRef} onClose={() => setHistoryOpen(false)} />}
      </div>
      {/* File & Media unified dropdown (WP-3.1) */}
      <FileMediaMenu
        disabled={readOnly}
        proxyMode={proxyMode}
        proxyBusy={proxyBusy}
        proxyNotice={proxyNotice}
        onSrtImport={handleSrtImport}
        onSrtExport={handleSrtExport}
        onAudioTranscribe={handleAudioTranscribe}
        onEdlImport={handleEdlImport}
        onEdlExport={handleEdlExport}
        onJsonImport={handleJsonImport}
        onJsonExport={handleJsonExport}
        onGenerateProxy={handleGenerateProxy}
        onToggleProxy={handleToggleProxy}
      />

      {/* Center spacer + Workspace Presets (D1: Transport moved to PreviewControls) */}
      <div className="flex-1 flex items-center justify-center">
        <div className="relative">
          <button
            ref={presetBtnRef}
            type="button"
            data-testid="workspace-preset-trigger"
            onClick={() => setPresetOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-cw-xs border border-outline-variant/30 bg-surface-container px-2.5 py-1 text-caption text-on-surface-variant hover:text-on-surface hover:border-primary/40 transition-colors cursor-pointer"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-primary" />
            <span>{i18nT(`feat_timeline.preset_${activePreset}`)}</span>
          </button>
          <AnchoredPortal
            open={presetOpen}
            onClose={() => setPresetOpen(false)}
            anchorRef={presetBtnRef}
            align="left"
            width={200}
            estimatedHeight={220}
            testId="workspace-preset-menu"
            ariaLabel={i18nT('feat_timeline.workspacePresets')}
          >
            <div className="p-1.5 space-y-0.5 text-label-sm">
              {(['edit', 'dual', 'ai', 'focus'] as WorkspacePreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  data-preset={p}
                  onClick={() => {
                    applyPreset?.(p);
                    setPresetOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-cw-xs px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                    activePreset === p ? 'bg-primary/15 text-primary font-medium' : 'text-on-surface hover:bg-surface-container-high'
                  }`}
                >
                  <span>{i18nT(`feat_timeline.preset_${p}`)}</span>
                  {activePreset === p && <Check className="w-3.5 h-3.5" />}
                </button>
              ))}
              <div className="my-1 border-t border-outline-variant/25" />
              <button
                type="button"
                onClick={() => {
                  resetLayout?.();
                  setPresetOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-cw-xs px-2.5 py-1.5 text-left text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{i18nT('feat_timeline.resetLayout')}</span>
              </button>
            </div>
          </AnchoredPortal>
        </div>
      </div>

      {/* Right: Panel toggles + AI Badge + Plugins + Actions */}
      <div className="flex items-center gap-1">
        <Tooltip side="bottom" content={i18nT('feat_timeline.k_ddfcd3fb')}>
          <button onClick={() => handlePanelToggle('assets')}
            className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${panelActive('assets') ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface'}`}>
            <PanelLeft className="w-4 h-4" />
          </button>
        </Tooltip>
        <Tooltip side="bottom" content={i18nT('feat_timeline.k_c24b6d76')}>
          <button onClick={() => handlePanelToggle('timeline')}
            className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${panelActive('timeline') ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface'}`}>
            <Film className="w-4 h-4" />
          </button>
        </Tooltip>
        <Tooltip side="bottom" content={i18nT('feat_timeline.k_82eb9700')}>
          <button onClick={() => handlePanelToggle('properties')}
            className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${panelActive('properties') ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface'}`}>
            <PanelRight className="w-4 h-4" />
          </button>
        </Tooltip>
        <Tooltip side="bottom" content={i18nT('feat_timeline.k_c7babf6b')}>
          <button
            onClick={() => handlePanelToggle('agent')}
            data-testid="header-ai-toggle"
            className={`relative p-1.5 rounded-cw-xs transition-colors cursor-pointer ${panelActive('agent') ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            <Bot className="w-4 h-4" />
            {aiBadge.pendingApprovals + aiBadge.pendingQuestions > 0 ? (
              <span data-testid="header-ai-attention" className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-error" />
            ) : aiBadge.streamLink === 'down' ? (
              <span data-testid="header-ai-stream-down" className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-error" />
            ) : aiBadge.streamLink === 'retry' || aiBadge.streamLink === 'stalled' ? (
              <span data-testid="header-ai-stream-warn" className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-warning animate-pulse" />
            ) : aiBadge.diffReady ? (
              <span data-testid="header-ai-diff" className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-track-audio" />
            ) : aiBadge.running ? (
              <span data-testid="header-ai-running" className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-primary animate-pulse" />
            ) : null}
          </button>
        </Tooltip>

        <div className="w-px h-5 bg-outline-variant/40 mx-0.5" />

        <Tooltip side="bottom" content={i18nT('feat_timeline.k_c65a0e5e')}>
          <button onClick={() => useSettingsStore.getState().setCheatSheetOpen(true)}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
            <Keyboard className="w-4 h-4" />
          </button>
        </Tooltip>

        {/* D-3d：插件工具栏按钮（带真实 SlotVisibilityContext） */}
        <PluginToolbarButtons />
        <PluginMount id="editor.header-actions" />
        <PluginMount id="shell.topbar-actions" />

        <Button size="sm" variant="outline" onClick={() => useProjectStore.getState().requestSave()}
          disabled={readOnly || isSaving}>
          <Save className="w-3.5 h-3.5" />
          {i18nT('common.save')} </Button>
        <Button size="sm" variant="default" disabled={readOnly} onClick={() => {
          const pid = useProjectStore.getState().projectId;
          // §7.3：空时间线仍可点「导出」——先拦下并说明，避免到导出页才发现没有内容
          const hasClips = useTimelineStore.getState().timeline.tracks.some((t) => t.clips.length > 0);
          if (!hasClips) {
            toast(i18nT('feat_timeline.k_bb7a1a3b'), 'info');
            return;
          }
          if (pid) navigate({ to: '/export/$projectId', params: { projectId: pid } });
        }}>
          {i18nT('admin_videoEditor.k_18889679')} </Button>
      </div>
    </div>
  );
}

interface SrtEntry { index: number; start: number; end: number; text: string; }

/**
 * 字幕导入预览弹窗（O-字幕导入）：解析后先给清单——总条数/总时长、前若干条的时间与文本、
 * 以及逐条告警（时间倒挂/空文本/无时间戳/被剥离的标签）。
 * 用户确认后才写入时间线，避免"导进去才发现少了几句"。
 */
function SrtImportPreview({
  data, onConfirm, onCancel,
}: {
  data: { filename: string; cues: SubtitleCue[]; warnings: SubtitleWarning[]; summary: string };
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useTranslation();
  const preview = data.cues.slice(0, 12);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" data-testid="srt-preview">
      <div className="w-[520px] max-h-[70vh] flex flex-col rounded-cw-md border border-outline-variant/50 bg-surface-container-high shadow-2xl">
        <div className="px-4 py-3 border-b border-outline-variant/30">
          <p className="text-body-sm font-medium text-on-surface">{i18nT('feat_timeline.k_bf317a04')}</p>
          <p className="text-caption text-on-surface-variant">{data.filename} · {data.summary}</p>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-1">
          {preview.map((cue) => (
            <div key={`${cue.index}-${cue.start}`} className="flex gap-2 text-caption">
              <span className="font-mono text-on-surface-variant/70 w-8 shrink-0 text-right">{cue.index}</span>
              <span className="font-mono text-primary shrink-0">
                {formatSrtTime(cue.start)} → {formatSrtTime(cue.end)}
              </span>
              <span className="text-on-surface truncate">{cue.text.replace(/\n/g, ' / ')}</span>
            </div>
          ))}
          {data.cues.length > preview.length && (
            <p className="text-caption text-on-surface-variant/60">{i18nT('feat_timeline.k_e48d3a1a')} {data.cues.length - preview.length} {i18nT('admin_typeForge.k_bce2ef61')}</p>
          )}
          {data.warnings.length > 0 && (
            <div className="mt-2 pt-2 border-t border-outline-variant/30 space-y-0.5" data-testid="srt-warnings">
              {data.warnings.slice(0, 8).map((w, i) => (
                <p key={`${w.kind}-${i}`} className="text-caption text-warn">
                  ⚠ {w.detail}
                </p>
              ))}
              {data.warnings.length > 8 && (
                <p className="text-caption text-on-surface-variant/60">{i18nT('feat_timeline.k_fba86562')} {data.warnings.length - 8} {i18nT('feat_timeline.k_06154fcc')}</p>
              )}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 px-4 py-3 border-t border-outline-variant/30">
          <Button size="sm" variant="outline" onClick={onCancel}>{i18nT('common.cancel')}</Button>
          <Button size="sm" onClick={onConfirm}>{i18nT('settingsPanels.k_60e2bcad')} {data.cues.length} {i18nT('admin_typeForge.k_bce2ef61')}</Button>
        </div>
      </div>
    </div>
  );
}

/* SaveStatusIndicator removed from Header in WP-3.1 — StatusBar is single source of truth. */

function formatSrtTime(sec: number): string {
  // P2-44: 先整体取整毫秒再拆分——旧实现分秒各自舍入，.9999 会产出 ",1000"
  let totalMs = Math.round(sec * 1000);
  const h = Math.floor(totalMs / 3600000);
  totalMs -= h * 3600000;
  const m = Math.floor(totalMs / 60000);
  totalMs -= m * 60000;
  const s = Math.floor(totalMs / 1000);
  const ms = totalMs - s * 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}
