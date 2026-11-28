import { memo, useState, useCallback, useEffect, useRef } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useSettingsStore } from '@/stores/settingsStore';
import { useAssetStore } from '@/stores/assetStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useProjectStore } from '@/stores/projectStore';
import { useHistoryStore } from '@/stores/historyStore';
import { usePreviewStore } from '@/stores/previewStore';
import { assetApi, visionApi, toolApi } from '@/services/api';
import { workspaceApi } from '@/services/api/workspace';
import { mediaManager } from '@/services/media/mediaManager';
import { toast } from '@/stores/toastStore';
import { Button } from '@/components/ui';
import { uid, normalizeClipKind } from '@/lib/utils';
import { asText, textList } from '@/lib/render';
import { DubView } from './DubView';
import { PluginPanel } from './PluginPanel';
import { WorkspaceMediaTree } from './WorkspaceMediaTree';
import type { Asset, MaterialSearchResult } from '@/types/api';
import type { MaterialAsset } from '@/services/api/asset';
import type { ClipKind } from '@/types/timeline';
import { Sparkles, FolderOpen, History, Upload, Search, Plus, Mic, Puzzle, X, Heart, Check, Info, Trash2, Wand2 } from 'lucide-react';

type Tab = 'ai' | 'library' | 'workspace' | 'history' | 'dub' | 'plugins';

/** 上传落到 materials/<kind>/（与后端 workspace.kind_of 同一套分类）。 */
function kindFolderOf(file: File): 'video' | 'image' | 'audio' {
  if (file.type.startsWith('video')) return 'video';
  if (file.type.startsWith('audio')) return 'audio';
  return 'image';
}

const TABS: { id: Tab; label: string; icon: typeof Sparkles }[] = [
  { id: 'ai', get label() { return i18nT('feat_assets.k_addc0273'); }, icon: Sparkles },
  { id: 'library', get label() { return i18nT('feat_assets.k_885200aa'); }, icon: FolderOpen },
  { id: 'workspace', get label() { return i18nT('feat_assets.k_a1ff8da4'); }, icon: FolderOpen },
  { id: 'history', get label() { return i18nT('feat_assets.k_be78b205'); }, icon: History },
  { id: 'dub', get label() { return i18nT('components.k_0f10bb37'); }, icon: Mic },
  { id: 'plugins', get label() { return i18nT('commonExtra.k_76fcd732'); }, icon: Puzzle },
];

/**
 * AssetPanel — three-tab asset browser (AI match / library / history).
 * Supports double-click or drag to add assets to the timeline.
 */
export function AssetPanel() {
  useTranslation();
  const activeTab = useAssetStore((s) => s.activeTab);
  const setActiveTab = useAssetStore((s) => s.setActiveTab);
  const assets = useAssetStore((s) => s.assets);
  const setAssets = useAssetStore((s) => s.setAssets);
  const history = useAssetStore((s) => s.history);
  const isLoading = useAssetStore((s) => s.isLoading);
  const setLoading = useAssetStore((s) => s.setLoading);
  const uploadProgress = useAssetStore((s) => s.uploadProgress);
  const setUploadProgress = useAssetStore((s) => s.setUploadProgress);
  const refreshCounter = useAssetStore((s) => s.refreshCounter);
  const [loadError, setLoadError] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  // PRD B10：上传结果提示（含"已存在，已复用"）——toast 会消失，这里留一行常驻
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const projectId = useProjectStore((s) => s.projectId);
  /** M-06：loadAssets 代际号——切项目后丢弃旧响应。 */
  const loadGenRef = useRef(0);
  const loadAssets = useCallback(async () => {
    // M-06（PRD §5B P2）：切项目后旧响应可能后到并覆盖新项目列表。
    const gen = ++loadGenRef.current;
    setLoading(true);
    setLoadError(false);
    setDemoMode(false);
    try {
      const list = await assetApi.list(projectId ?? undefined);
      if (gen !== loadGenRef.current) return;
      setAssets(Array.isArray(list) ? list : []);
    } catch {
      if (gen !== loadGenRef.current) return;
      // 轮 89：演示回退受设置开关控制（生产默认关——离线显示空列表而非假数据）
      if (useSettingsStore.getState().allowDemoFallback) {
        setAssets(demoAssets());
        setDemoMode(true);
      } else {
        setAssets([]);
        setLoadError(true);
      }
    } finally {
      if (gen === loadGenRef.current) setLoading(false);
    }
  }, [setAssets, setLoading, projectId]);

  // Load on mount + reload on project change (refreshCounter bump)
  useEffect(() => { loadAssets(); }, [loadAssets, refreshCounter]);

  // M9: 素材删除（移除素材库条目；离线时仅本地移除）
  const handleDeleteAsset = async (asset: Asset) => {
    if (!window.confirm(i18nT('feat_assets.k_4e05da80', { v0: asset.filename || asset.id }))) return;
    try {
      await assetApi.remove(asset.id, projectId ?? undefined);
    } catch {
      /* 离线/后端不可达：仅本地移除 */
    }
    setAssets(useAssetStore.getState().assets.filter((a) => a.id !== asset.id));
  };

  // P8: 特效工具（抠像/背景移除/稳定/水印）— 调用后端 tool 执行，产物重新注册到素材库
  const handleAssetEffect = async (asset: Asset, effect: string) => {
    const inputPath = asset.path || asset.id;
    if (!inputPath) { toast(i18nT('feat_assets.k_1d4d6fd5'), 'error'); return; }
    try {
      toast(i18nT('feat_assets.k_2fc286e2', { v0: asText(asset.filename) }), 'info');
      const res = await toolApi.execute(effect, { input_path: inputPath });
      if (res.status !== 'success') {
        toast(i18nT('residual.effectFailedDetail', { v0: res.error ?? i18nT('export.k_5f76edc5') }), 'error');
        return;
      }
      const outPath = (res.output as Record<string, unknown> | undefined)?.output_path
        ?? (res.output as Record<string, unknown> | undefined)?.processed_path
        ?? (res.output as Record<string, unknown> | undefined)?.watermarked_path;
      if (!outPath) { toast(i18nT('feat_assets.k_351ee2ba'), 'info'); return; }
      toast(i18nT('feat_assets.k_2da00eb6'), 'success');
      await loadAssets();
    } catch {
      toast(i18nT('feat_assets.k_650d8305'), 'error');
    }
  };

  /**
   * 上传（devplan T3.2）：**目标目录改为工作区** `materials/<kind>/`。
   *
   * 旧实现走 `assetApi.upload`（旧素材库 `assets/files` + `assets/index.json`），
   * 于是同一批文件在“素材库”和“工作区目录树”里是两套身份。现在统一到工作区：
   * 上传即写入 `<workspace>/materials/<kind>/`，目录树（唯一真相）立刻能看到。
   *
   * 三条前端侧的边界处理：
   * - 超过 2 GiB 直接拦（后端也会 413，但没必要先传 2 GiB 再报错）；
   * - 同名 409 时明确告诉用户“改名或覆盖”，不是静默失败；
   * - 上传成功后把文件注册给 mediaManager，预览/缩略图/波形立刻可用。
   */
  const UPLOAD_MAX_BYTES = 2 * 1024 ** 3;

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const pid = useProjectStore.getState().projectId;
    if (!pid) {
      toast(i18nT('feat_assets.k_d15c9f67'), 'error');
      return;
    }
    setLoading(true);
    setUploadNote(null);
    let ok = 0;
    const failures: string[] = [];
    const all = Array.from(files);
    // M-05（PRD §5B P2）：旧实现整段上传从不 setUploadProgress，只有结尾置 null，
    // 2 GiB 级文件时进度条永远不出现。这里按文件展示「正在上传 i/N：文件名」，
    // 逐文件完成/失败都更新（不谎称字节级百分比——workspaceApi.upload 没有该回调）。
    for (let i = 0; i < all.length; i += 1) {
      const file = all[i];
      if (file.size > UPLOAD_MAX_BYTES) {
        failures.push(i18nT('feat_assets.k_d8b72c4d', { v0: file.name }));
        setUploadProgress(i18nT('feat_assets.k_57a2bb64', { v0: i + 1, v1: all.length, v2: file.name }));
        continue;
      }
      try {
        setUploadProgress(i18nT('feat_assets.k_86b0b935', { v0: i + 1, v1: all.length, v2: file.name }));
        await workspaceApi.upload(pid, file);
        // 注册真实媒体：预览/缩略图/波形都靠它；asset_id 用文件名路径保证稳定
        const assetId = `materials/${kindFolderOf(file)}/${file.name}`;
        mediaManager.registerFile(assetId, file);
        ok += 1;
      } catch (e) {
        const status = (e as { response?: { status?: number } })?.response?.status;
        const detail = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
        const text = typeof detail === 'string' ? detail : '';
        if (status === 409) failures.push(i18nT('feat_assets.k_0a63a133', { v0: file.name }));
        else if (status === 413) failures.push(i18nT('feat_assets.k_d8b72c4d', { v0: file.name }));
        else failures.push(`${file.name}：${text || i18nT('create.uploadFailed')}`);
      }
    }
    if (ok > 0) {
      setUploadNote(i18nT('feat_assets.k_c502af08', { v0: ok }));
      toast(i18nT('feat_assets.k_572189ed', { v0: ok }), 'success');
      useAssetStore.setState((s) => ({ refreshCounter: s.refreshCounter + 1 }));
      // 目录树是磁盘真相：bump refreshCounter 让 WorkspaceMediaTree 重新拉一次
    }
    if (failures.length > 0) {
      toast(failures.slice(0, 3).join('；'), 'error');
    }
    try {
      await loadAssets();
    } catch { /* 列表刷新失败不影响已上传 */ }
    setLoading(false);
    setUploadProgress(null);
  };

  const addToTimeline = (asset: Asset, opts?: { ripple?: boolean }) => {
    const store = useTimelineStore.getState();
    const kind: ClipKind = normalizeClipKind(asset.kind);
    // Find or create a matching track
    let track = store.timeline.tracks.find((t) => t.kind === kind);
    if (!track) {
      const tid = store.addTrack(kind);
      track = useTimelineStore.getState().timeline.tracks.find((t) => t.id === tid);
    }
    if (!track) return;
    // Prefer real media duration, but guard against zero (0 is falsy for ??)
    const realDur = mediaManager.getDuration(asset.id);
    const duration = realDur > 0 ? realDur : (asset.duration_sec != null && asset.duration_sec > 0 ? asset.duration_sec : 5);
    // P1-08：写入 local_path——刷新后 resolveMediaUrl 靠它走 by-path 代理，否则片段全部「素材加载失败」
    const clipData = { kind, asset_id: asset.id, duration_sec: duration, metadata: { title: asset.filename, ...(asset.path ? { local_path: asset.path } : {}) } };

    useHistoryStore.getState().pushState(store.timeline, 'add-asset');
    if (opts?.ripple) {
      // Ripple insert at playhead: shift later clips right
      const atSec = usePreviewStore.getState().currentTimeSec;
      store.rippleInsert(track.id, clipData, atSec);
    } else {
      // Append after last clip on that track
      const lastEnd = track.clips.reduce((m, c) => Math.max(m, c.start_sec + c.duration_sec), 0);
      store.addClip(track.id, { ...clipData, start_sec: lastEnd });
    }
    useAssetStore.getState().addToHistory(asset);
  };

  const filtered = assets.filter((a) =>
    a.filename.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <div className="flex flex-col h-full bg-surface-container-low">
      {/* Tab bar */}
      <div className="flex border-b border-outline-variant/30 shrink-0">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActiveTab(id)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-label font-medium
              border-b-2 transition-colors duration-short3 cursor-pointer ${
                activeTab === id
                  ? 'border-primary text-primary bg-primary/5'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Search + upload —— devplan T3.2（用户裁定 4）：**只属于「工作区」Tab**。
          旧实现把这条渲染在 Tab 容器外层，于是 AI 匹配/配音/插件页顶部也挂着
          "搜索素材 + 上传"，层级是错的：那些 Tab 各有自己的搜索与操作。
          「素材库」Tab 保留只读搜索（它读旧的 assets 索引，待迁移完成后下线）。 */}
      {(activeTab === 'workspace' || activeTab === 'library') && (
        <div className="flex items-center gap-2 px-3 py-2 border-b border-outline-variant/20 shrink-0"
          data-testid="asset-search-bar">
          <div className="flex-1 flex items-center gap-2 bg-surface-container rounded-cw-sm px-2.5 py-1.5">
            <Search className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeTab === 'workspace' ? i18nT('feat_assets.k_2d491082') : i18nT('feat_assets.k_7d8acafd')}
              className="flex-1 bg-transparent outline-none text-body-sm text-on-surface placeholder:text-on-surface-variant/50"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="p-0.5 text-on-surface-variant/50 hover:text-on-surface cursor-pointer">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          {/* 上传只在工作区：上传目标就是 `<workspace>/materials/<kind>/` */}
          {activeTab === 'workspace' && (
            <label
              className="p-2 rounded-cw-sm bg-primary-container text-on-primary-container hover:opacity-90 transition-opacity cursor-pointer"
              title={i18nT('feat_assets.k_bdf34ba5')}
              data-testid="workspace-upload-button"
            >
              <Upload className="w-3.5 h-3.5" />
              <input id="asset-upload-input" type="file" multiple className="hidden"
                onChange={(e) => { handleUpload(e.target.files); e.target.value = ''; }} />
            </label>
          )}
        </div>
      )}

      {/* Upload progress —— M-05：文本态显示逐文件状态，数字态才是百分比条 */}
      {uploadProgress !== null && (
        <div className="px-3 py-1.5 shrink-0" data-testid="asset-upload-progress">
          {typeof uploadProgress === 'number' ? (
            <div className="h-1 bg-surface-container rounded-cw-full overflow-hidden">
              <div className="h-full bg-primary transition-all duration-medium2" style={{ width: `${uploadProgress}%` }} />
            </div>
          ) : (
            <p className="truncate text-caption text-on-surface-variant">{asText(uploadProgress)}</p>
          )}
        </div>
      )}

      {/* PRD B10：复用提示常驻一行（deduplicated=true 不是错误） */}
      {uploadNote && (
        <p
          className="px-3 py-1.5 text-caption text-primary shrink-0"
          data-testid="asset-upload-note"
          data-dedup="true"
        >
          {uploadNote}
        </p>
      )}

      {(demoMode || loadError) && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-warning/10 border-b border-outline-variant/20 shrink-0">
          <span className="text-caption text-warning flex items-center gap-1">
            <Sparkles className="w-3 h-3" />
            {demoMode ? i18nT('home.demoBadge') : i18nT('admin_providers.k_f6b7a41e')}
          </span>
          <button
            onClick={loadAssets}
            className="text-caption text-primary hover:text-primary/80 cursor-pointer"
          >
            {i18nT('common.retry')} </button>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-2 min-h-0">
        {activeTab === 'ai' && <AIMatchView />}

        {activeTab === 'dub' && <DubView />}

        {activeTab === 'workspace' && <div className="p-1"><WorkspaceMediaTree search={searchQuery} /></div>}

        {activeTab === 'plugins' && <PluginPanel />}

        {(activeTab === 'library' || activeTab === 'history') && (
          <>
            {isLoading ? (
              <LoadingGrid />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {(activeTab === 'library' ? filtered : history).map((asset) => (
                  <AssetCard key={asset.id} asset={asset}
                    onAdd={(opts) => addToTimeline(asset, opts)}
                    onDelete={handleDeleteAsset}
                    onEffect={handleAssetEffect} />
                ))}
              </div>
            )}
            {!isLoading && (activeTab === 'library' ? filtered : history).length === 0 && (
              <EmptyAssets onUpload={() => document.getElementById('asset-upload-input')?.click()} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

export const AssetCard = memo(function AssetCard({ asset, onAdd, onDelete, onEffect }: {
  asset: Asset;
  onAdd: (opts?: { ripple?: boolean }) => void;
  onDelete?: (asset: Asset) => void; // M9
  /** P8: 特效工具（抠像/背景移除/稳定/水印） */
  onEffect?: (asset: Asset, effect: string) => void;
}) {
  useTranslation();
  const kind = normalizeClipKind(asset.kind);
  const kindColor = kind === 'video' ? '#4F8CFF' : kind === 'audio' ? '#34D399' : kind === 'text' ? '#FBBF24' : '#A855F7';
  const [thumb, setThumb] = useState<string | null>(null);
  const [realDur, setRealDur] = useState(0);

  // Load real thumbnail + duration when media becomes available
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const t = await mediaManager.captureThumbnail(asset.id, 0.1);
      if (alive) setThumb(t);
    };
    if (mediaManager.hasRealMedia(asset.id)) {
      load();
      const un = mediaManager.onChange((id) => {
        if (id === asset.id) {
          if (alive) setRealDur(mediaManager.getDuration(asset.id));
          load();
        }
      });
      return () => { alive = false; un(); };
    }
    const un = mediaManager.onChange((id) => { if (id === asset.id) load(); });
    return () => { alive = false; un(); };
  }, [asset.id]);

  const dur = realDur || asset.duration_sec;

  return (
    <div
      onDoubleClick={(e) => onAdd({ ripple: e.shiftKey })}
      draggable
      onDragStart={(e) => {
        const payload = JSON.stringify({
          id: asset.id, kind, filename: asset.filename, duration: (dur ?? 0) > 0 ? dur : 5,
        });
        e.dataTransfer.setData('application/x-clipwright-asset', payload);
        e.dataTransfer.setData('text/plain', payload);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      className="group bg-surface-container rounded-cw-sm overflow-hidden border border-outline-variant/20
        hover:border-primary/50 hover:shadow-lg hover:shadow-primary/5 transition-all duration-short3 cursor-grab active:cursor-grabbing"
      title={i18nT('feat_assets.k_7f331422')}
    >
      {/* Thumbnail */}
      <div
        className="relative h-16 flex items-center justify-center overflow-hidden"
        style={{ background: `linear-gradient(135deg, ${kindColor}22, ${kindColor}0D)` }}
      >
        {thumb ? (
          <img src={thumb} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover" />
        ) : asset.thumbnail_url ? (
          <img src={asset.thumbnail_url} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover" />
        ) : (
          <span className="text-2xl" style={{ color: kindColor }}>
            {kind === 'video' ? '🎬' : kind === 'audio' ? '🎵' : kind === 'text' ? '📝' : '🖼'}
          </span>
        )}
        {dur != null && dur > 0 && (
          <span className="absolute bottom-1 right-1 text-caption font-mono bg-black/60 text-white px-1 rounded-cw-xs">
            {dur.toFixed(1)}s
          </span>
        )}
        {/* Hover overlay (visual only, no pointer events — preserves drag from thumbnail) */}
        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-short3 pointer-events-none" />
        {/* Add button — Shift+click = ripple insert at playhead. stopPropagation prevents dblclick on parent. */}
        <button
          onClick={(e) => { e.stopPropagation(); onAdd({ ripple: e.shiftKey }); }}
          className="absolute bottom-1 left-1 w-7 h-7 rounded-cw-full bg-primary text-on-primary flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-short3 pointer-events-auto cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
        {/* M9: 删除素材（保留原始文件，仅移除素材库条目与软链接） */}
        {onDelete && (
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(asset); }}
            className="absolute top-1 right-1 w-7 h-7 rounded-cw-full bg-black/60 text-white flex items-center justify-center
              opacity-0 group-hover:opacity-100 transition-opacity duration-short3 pointer-events-auto cursor-pointer hover:bg-error"
            title={i18nT('feat_assets.k_aaa39c9d')}
            aria-label={i18nT('feat_assets.k_aaa39c9d')}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
        {/* P8: 特效工具菜单（仅视频素材） */}
        {onEffect && (kind === 'video' || kind === 'image') && (
          <EffectMenu asset={asset} onEffect={onEffect} />
        )}
      </div>
      <div className="px-2 py-1.5">
        <p className="text-label-sm text-on-surface truncate">{asText(asset.filename)}</p>
        <p className="text-caption text-on-surface-variant capitalize">{asText(asset.kind)}</p>
      </div>
    </div>
  );
});

/** P8: 特效工具下拉（抠像/背景移除/稳定/水印） */
function EffectMenu({ asset, onEffect }: {
  asset: Asset;
  onEffect: (asset: Asset, effect: string) => void;
}) {
  useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler, true);
    return () => document.removeEventListener('mousedown', handler, true);
  }, [open]);

  const EFFECTS = [
    { id: 'background_remove', label: i18nT('feat_assets.k_b61cff87'), icon: '🎬' },
    { id: 'video_stabilize', label: i18nT('feat_assets.k_0148be4f'), icon: '📷' },
    { id: 'watermark', label: i18nT('export.k_e46824ff'), icon: '©' },
  ];

  return (
    <div ref={ref} className="absolute top-1 left-1 z-20">
      <button
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        className="w-7 h-7 rounded-cw-full bg-black/60 text-white flex items-center justify-center
          opacity-0 group-hover:opacity-100 transition-opacity duration-short3 pointer-events-auto cursor-pointer hover:bg-primary"
        title={i18nT('feat_assets.k_4f8d094e')}
        aria-label={i18nT('feat_assets.k_c21b5daa', { v0: asText(asset.filename) })}
      >
        <Wand2 className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-1 w-44 bg-surface-container-high border border-outline-variant/40
          rounded-cw-sm shadow-xl overflow-hidden text-caption text-on-surface"
          onClick={(e) => e.stopPropagation()}>
          {EFFECTS.map((ef) => (
            <button key={ef.id}
              onClick={() => { onEffect(asset, ef.id); setOpen(false); }}
              className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-primary/10 transition-colors cursor-pointer">
              <span>{ef.icon}</span>
              <span className="flex-1">{ef.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AIMatchView() {
  useTranslation();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MaterialSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  /** 本次结果是"演示回退"（后端不可达 + 用户开了 allowDemoFallback） */
  const [searchDemo, setSearchDemo] = useState(false);
  const [sources, setSources] = useState<{ id: string; name: string }[]>([]);
  const [selSources, setSelSources] = useState<string[]>([]);
  const [visionOpen, setVisionOpen] = useState(false);
  const [visionPath, setVisionPath] = useState('');
  const [visionLoading, setVisionLoading] = useState(false);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [faving, setFaving] = useState<Set<string>>(new Set());
  const projectId = useProjectStore((s) => s.projectId);
  // Material detail popup (GET /api/material/asset/{source}/{id})
  const [detail, setDetail] = useState<{ source: string; id: string; title: string } | null>(null);
  const [detailData, setDetailData] = useState<MaterialAsset | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadDetail = async (source: string, id: string, title: string) => {
    setDetail({ source, id, title });
    setDetailLoading(true);
    setDetailData(null);
    setDetailError(null);
    try {
      const d = await assetApi.getMaterialAsset(source, id);
      setDetailData(d);
    } catch (err: unknown) {
      setDetailError(err instanceof Error ? err.message : i18nT('feat_assets.k_bb978d6b'));
    } finally {
      setDetailLoading(false);
    }
  };

  const toggleFavorite = async (r: MaterialSearchResult, e: React.MouseEvent) => {
    e.stopPropagation();
    const id = r.id;
    if (faving.has(id)) return;
    if (favorites.has(id)) {
      setFavorites((prev) => { const n = new Set(prev); n.delete(id); return n; });
      return;
    }
    setFaving((prev) => new Set(prev).add(id));
    try {
      await assetApi.importUrl(r.url, r.title, projectId ?? undefined);
      setFavorites((prev) => new Set(prev).add(id));
    } catch {
      // silently fail, user can retry
    } finally {
      setFaving((prev) => { const n = new Set(prev); n.delete(id); return n; });
    }
  };
  const [visionResult, setVisionResult] = useState<string | null>(null);
  const searchSeqRef = useRef(0);

  useEffect(() => { assetApi.listSources().then(setSources).catch(() => {}); }, []);

  const doSearch = async (q: string) => {
    const queryText = q.trim() || i18nT('feat_assets.k_40baa7c5');
    const seq = ++searchSeqRef.current;
    setSearching(true);
    setSearched(true);
    setSearchDemo(false);
    try {
      const res = await assetApi.searchMaterials({ query: queryText, limit: 12, source: selSources.length > 0 ? selSources : undefined });
      if (seq !== searchSeqRef.current) return; // 忽略过期响应
      setResults(Array.isArray(res) ? res : []);
    } catch {
      if (seq !== searchSeqRef.current) return;
      if (useSettingsStore.getState().allowDemoFallback) {
        // 演示回退必须**自报家门**：这些是本地伪造的占位结果，来源写 `demo`，
        // 不许标成 pexels——后端已删掉假素材源，前端也不能再造一个；详情/收藏
        // 也不该拿这些假 id 去请求后端。
        setResults(demoMatches(queryText));
        setSearchDemo(true);
      }
    } finally {
      if (seq === searchSeqRef.current) setSearching(false);
    }
  };

  const doVisionImport = async () => {
    if (!visionPath.trim()) return;
    setVisionLoading(true);
    setVisionResult(null);
    try {
      const ad = await visionApi.analyze(visionPath.trim());
      const labels = ad.tags?.join(', ') || ad.description || JSON.stringify(ad).slice(0, 200);
      setVisionResult(i18nT('feat_assets.k_70aaf014', { v0: labels }));
      await visionApi.importImage(visionPath.trim());
      setVisionResult((prev) => i18nT('feat_assets.k_9934b0cd', { v0: prev }));
      assetApi.listSources().then(setSources).catch(() => {});
    } catch (e: unknown) {
      setVisionResult(i18nT('residual.genericFailedDetail', { v0: e instanceof Error ? e.message : i18nT('export.k_5f76edc5') }));
    } finally { setVisionLoading(false); }
  };

  const addResult = (r: MaterialSearchResult) => {
    const store = useTimelineStore.getState();
    // M-06（PRD §5B P2）：旧实现硬编码 'video'，图片/音频结果也进视频轨（渲染错轨）。
    // MaterialSearchResult 可能没有 kind，按扩展名/类型字段推断，取不到才默认 video。
    const rawKind = (r as { kind?: unknown }).kind
      ?? (r as { type?: unknown }).type
      ?? guessKindFromUrl((r as { url?: unknown }).url);
    const kind = normalizeClipKind(typeof rawKind === 'string' ? rawKind : 'video');
    // 先快照历史再建轨道，避免撤销后残留空轨道
    useHistoryStore.getState().pushState(store.timeline, 'ai-match');
    let track = store.timeline.tracks.find((t) => t.kind === kind);
    if (!track) {
      const tid = store.addTrack(kind);
      track = useTimelineStore.getState().timeline.tracks.find((t) => t.id === tid);
    }
    if (!track) return;
    const lastEnd = track.clips.reduce((m, c) => Math.max(m, c.start_sec + c.duration_sec), 0);
    const mediaUrl = r.url || '';
    const isHttp = /^https?:\/\//i.test(mediaUrl);
    // P2-16：外部素材源的 url 可能本身就是本地路径。HTTP 写 url（直接预览），
    // 本地路径写 local_path（by-path 代理），否则 resolveMediaUrl 会把素材源 id 当路径。
    store.addClip(track.id, {
      kind, asset_id: r.id, start_sec: lastEnd,
      duration_sec: r.duration_sec != null && r.duration_sec > 0 ? r.duration_sec : 5,
      metadata: {
        title: r.title,
        source: r.source,
        ...(isHttp ? { url: mediaUrl } : mediaUrl ? { local_path: mediaUrl } : {}),
      },
    });
    // 新加的 clip 不会经过 setTimeline，必须显式注册媒体，否则预览取不到元素显示占位块。
    // HTTP 走 registerUrl（需 kind 与轨道一致）；**本地路径**走 by-path 代理 URL，
    // 旧实现漏了这条 → local_path 结果入轨后预览出不来（M-06）。
    // registerUrl 只接受 audio/image/video；其它 ClipKind（如 animation）不注册。
    const urlKind = (kind === 'audio' || kind === 'image' || kind === 'video') ? kind : null;
    if (urlKind) {
      if (isHttp) {
        mediaManager.registerUrl(r.id, mediaUrl, urlKind);
      } else if (mediaUrl) {
        mediaManager.registerUrl(r.id, assetApi.byPathUrl(mediaUrl), urlKind);
      }
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex gap-1.5 px-1 pb-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && doSearch(query)}
          placeholder={i18nT('feat_assets.k_99ac4df1')}
          className="flex-1 bg-surface-container rounded-cw-sm px-2.5 py-1.5 text-body-sm text-on-surface
            outline-none border border-outline-variant/30 focus:border-primary placeholder:text-on-surface-variant/40" />
        <button onClick={() => doSearch(query)} disabled={searching}
          className="px-2.5 rounded-cw-sm bg-primary-container text-on-primary-container hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer">
          <Sparkles className="w-3.5 h-3.5" />
        </button>
      </div>

      {sources.length > 0 && (
        <div className="flex flex-wrap gap-1 pb-2 px-1">
          {sources.map((s) => {
            const sel = selSources.includes(s.id);
            return (
              <button key={s.id} onClick={() => setSelSources(sel ? selSources.filter((x) => x !== s.id) : [...selSources, s.id])}
                className={`px-1.5 py-0.5 rounded-cw-full text-caption border transition-colors cursor-pointer ${
                  sel ? 'bg-track-video/15 border-track-video/60 text-track-video' : 'bg-surface-container-high border-outline-variant/40 text-on-surface-variant/70 hover:text-on-surface'
                }`}>
                {s.name}
              </button>
            );
          })}
          <button onClick={() => setVisionOpen(!visionOpen)}
            className="px-1.5 py-0.5 rounded-cw-full text-caption border border-outline-variant/40 bg-surface-container-high
              text-on-surface-variant/70 hover:text-tertiary hover:border-tertiary/40 transition-colors cursor-pointer">
            {i18nT('feat_assets.k_01059c39')} </button>
        </div>
      )}

      {visionOpen && (
        <div className="px-1 pb-2 border border-outline-variant/20 rounded-cw-sm p-2 mb-2 bg-surface-container">
          <p className="text-caption text-on-surface-variant mb-1.5">{i18nT('feat_assets.k_a63422b0')}</p>
          <div className="flex gap-1.5 mb-1.5">
            <input value={visionPath} onChange={(e) => setVisionPath(e.target.value)}
              placeholder={i18nT('feat_assets.k_b5f83b44')} className="flex-1 bg-surface rounded-cw-xs px-2 py-1 text-label-sm text-on-surface outline-none border border-outline-variant/30 focus:border-primary" />
            <Button size="sm" onClick={doVisionImport} disabled={visionLoading || !visionPath.trim()}>
              {visionLoading ? i18nT('feat_assets.k_2766fe16') : i18nT('settingsPanels.k_60e2bcad')}
            </Button>
          </div>
          {visionResult && <p className="text-caption text-on-surface-variant leading-relaxed">{visionResult}</p>}
        </div>
      )}

      <div className="flex-1 overflow-y-auto space-y-1.5 min-h-0">
        {/* 演示回退：明确告诉用户这不是真实素材（来源标注为 demo，不可详情/收藏） */}
        {searchDemo && !searching && (
          <div className="rounded-cw-xs border border-track-text/30 bg-track-text/10 px-2.5 py-1.5 text-caption text-track-text"
            data-testid="ai-match-demo-notice">
            {i18nT('feat_assets.k_234a78a2')} </div>
        )}
        {searching && (
          <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-4 justify-center">
            <span className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            {i18nT('feat_assets.k_aff7b270')} </div>
        )}
        {!searching && results.map((r) => (
          <button key={r.id} onClick={() => addResult(r)}
            draggable
            onDragStart={(e) => {
              const payload = JSON.stringify({
                id: r.id, kind: 'video', filename: r.title, duration: r.duration_sec != null && r.duration_sec > 0 ? r.duration_sec : 5,
              });
              e.dataTransfer.setData('application/x-clipwright-asset', payload);
              e.dataTransfer.setData('text/plain', payload);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            className="w-full flex items-center gap-2.5 bg-surface-container border border-outline-variant/20 rounded-cw-sm px-2.5 py-2
              hover:border-primary/50 hover:bg-surface transition-all duration-short3 cursor-pointer group text-left">
            {r.thumbnail ? (
              <span className="w-10 h-10 rounded-cw-xs bg-surface overflow-hidden shrink-0">
                <img src={r.thumbnail} alt="" className="w-full h-full object-cover" />
              </span>
            ) : (
              <span className="w-9 h-9 rounded-cw-xs bg-track-video/15 text-track-video flex items-center justify-center shrink-0 text-body">🎬</span>
            )}
            <span className="flex-1 min-w-0">
              <span className="block text-label-sm text-on-surface truncate group-hover:text-primary transition-colors">{asText(r.title)}</span>
              <span className="flex items-center gap-1.5 text-caption text-on-surface-variant">
                <span className="font-mono text-track-audio">{Math.round(r.score * 100)}%</span>
                <span>· {asText(r.source)}</span>
                {r.duration_sec != null && <span>· {r.duration_sec.toFixed(1)}s</span>}
              </span>
              {r.reason && <span className="block text-caption text-on-surface-variant/70 truncate">{asText(r.reason)}</span>}
            </span>
            <Plus className="w-3.5 h-3.5 text-on-surface-variant group-hover:text-primary shrink-0" />
            {/* 演示回退结果没有真实素材 id，详情接口必 404 → 直接禁用 */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (r.source === 'demo') return;
                loadDetail(r.source, r.id, r.title);
              }}
              disabled={r.source === 'demo'}
              title={r.source === 'demo' ? i18nT('feat_assets.k_9282ece3') : i18nT('feat_assets.k_f696dbb7')}
              className="p-1 rounded-cw-full transition-colors cursor-pointer shrink-0 text-on-surface-variant/30 hover:text-primary disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={(e) => toggleFavorite(r, e)}
              disabled={r.source === 'demo'}
              title={r.source === 'demo' ? i18nT('feat_assets.k_816e5316') : favorites.has(r.id) ? i18nT('feat_assets.k_2d2cdabf') : i18nT('feat_assets.k_bc5de922')}
              className={`p-1 rounded-cw-full transition-colors cursor-pointer shrink-0 disabled:opacity-30 disabled:cursor-not-allowed ${
                favorites.has(r.id) ? 'text-error hover:text-error/80' : 'text-on-surface-variant/30 hover:text-error'
              }`}
            >
              {faving.has(r.id)
                ? <span className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin block" />
                : favorites.has(r.id) ? <Check className="w-3 h-3" /> : <Heart className="w-3 h-3" />}
            </button>
          </button>
        ))}
        {!searching && searched && results.length === 0 && (
          <p className="text-label-sm text-on-surface-variant text-center py-6">{i18nT('feat_assets.k_6a296671')}</p>
        )}
        {!searching && !searched && (
          <div className="flex flex-col items-center justify-center py-8 text-center px-2">
            <Sparkles className="w-6 h-6 text-primary/50 mb-2" />
            <p className="text-label-sm text-on-surface-variant leading-relaxed">
              {i18nT('feat_assets.k_907301d1')} </p>
          </div>
        )}
      </div>

      {/* Material detail popup */}
      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setDetail(null)}>
          <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto bg-surface-container border border-outline-variant/40 rounded-cw-lg p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-title-sm font-semibold text-on-surface truncate">{detailData?.title || detail.title}</h3>
              <button onClick={() => setDetail(null)} className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailLoading ? (
              <div className="flex items-center justify-center gap-2 text-label-sm text-on-surface-variant py-8">
                <span className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin" /> {i18nT('feat_assets.k_fbf0d140')} </div>
            ) : detailError ? (
              <div className="flex items-center justify-between bg-error/10 border border-error/30 rounded-cw-xs px-3 py-2.5">
                <span className="text-label-sm text-error">{detailError}</span>
                <button
                  onClick={() => detail && loadDetail(detail.source, detail.id, detail.title)}
                  className="text-label-sm text-error hover:text-error/80 cursor-pointer">
                  {i18nT('common.retry')} </button>
              </div>
            ) : detailData ? (
              <MaterialDetail data={detailData} />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * M-06：从 URL 扩展名推断素材类型（AI 匹配结果不一定带 kind 字段）。
 * 取不到就返回 'video'（与旧行为一致的保守默认），不凭空猜音频。
 */
function guessKindFromUrl(url: unknown): 'video' | 'audio' | 'image' {
  if (typeof url !== 'string') return 'video';
  const clean = url.split(/[?#]/)[0].toLowerCase();
  if (/\.(mp3|wav|m4a|aac|flac|ogg)$/.test(clean)) return 'audio';
  if (/\.(png|jpe?g|webp|gif|bmp|avif)$/.test(clean)) return 'image';
  return 'video';
}

/**
 * M-01：素材详情必须能承受脏数据——后端/模型产物里 tags 可能不是数组、
 * metadata 可能不是对象、detail 可能为 null。旧实现直接 `.length` / `Object.keys`
 * 会在点「详情」时整页白屏（`Objects are not valid as a React child` 或 TypeError）。
 * 这里在**渲染边界**做一次归一化：非数组 tags 视为空、非对象 metadata 视为空、
 * null detail 显示空串，其余标量字段一律 `asText`。
 */
export function MaterialDetail({ data }: { data: MaterialAsset }) {
  useTranslation();
  const tags = textList((data as { tags?: unknown }).tags);
  const metadata = (() => {
    const m = (data as { metadata?: unknown }).metadata;
    return m && typeof m === 'object' && !Array.isArray(m) ? (m as Record<string, unknown>) : {};
  })();
  const detailText = asText((data as { detail?: unknown }).detail);
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const fileSize = num(data.file_size_bytes);
  const duration = num(data.duration_sec);
  const thumb = asText(data.thumbnail_url) || asText(data.url);
  const size = fileSize != null
    ? fileSize >= 1024 * 1024
      ? `${(fileSize / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(fileSize / 1024))} KB`
    : null;
  const rows: { label: string; value: string }[] = [
    { label: i18nT('admin_typeMaker.k_e4e46c72'), value: asText(data.type) },
    { label: i18nT('feat_assets.k_c63f79e6'), value: asText(data.source) },
    ...(duration != null ? [{ label: i18nT('feat_assets.k_29d0552d'), value: `${duration.toFixed(1)}s` }] : []),
    ...(asText(data.resolution) ? [{ label: i18nT('feat_assets.k_cde9b52b'), value: asText(data.resolution) }] : []),
    ...(size ? [{ label: i18nT('feat_assets.k_2ad8b0b9'), value: size }] : []),
    ...(asText(data.local_path) ? [{ label: i18nT('feat_assets.k_ddbc01a3'), value: asText(data.local_path) }] : []),
    ...(asText(data.url) ? [{ label: 'URL', value: asText(data.url) }] : []),
    ...(asText(data.created_at) ? [{ label: i18nT('feat_assets.k_84e3802f'), value: asText(data.created_at) }] : []),
  ];
  return (
    <div className="space-y-4">
      {asText(data.title) && (
        <h4 className="text-title-sm font-semibold text-on-surface break-words">{asText(data.title)}</h4>
      )}
      {thumb && (
        <div className="rounded-cw-sm overflow-hidden bg-surface">
          <img src={thumb} alt={asText(data.title)} className="w-full max-h-56 object-contain" />
        </div>
      )}
      <div className="space-y-1.5">
        {rows.map((r) => (
          <div key={r.label} className="flex gap-3 text-label-sm">
            <span className="text-on-surface-variant w-20 shrink-0">{r.label}</span>
            <span className="text-on-surface font-mono break-all">{r.value}</span>
          </div>
        ))}
      </div>
      {detailText && (
        <p className="text-body-sm text-on-surface whitespace-pre-wrap">{detailText}</p>
      )}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <span key={t} className="px-2 py-0.5 rounded-cw-full text-caption bg-primary-container/60 text-on-primary-container">{t}</span>
          ))}
        </div>
      )}
      {Object.keys(metadata).length > 0 && (
        <div>
          <p className="text-label text-on-surface-variant mb-1.5">{i18nT('feat_assets.k_db9e3755')}</p>
          <pre className="bg-surface rounded-cw-sm border border-outline-variant/30 px-3 py-2 font-mono text-caption
            text-track-audio leading-relaxed max-h-40 overflow-auto whitespace-pre-wrap">
            {JSON.stringify(metadata, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

function demoMatches(query: string): MaterialSearchResult[] {
  const base = [
    { title: i18nT('feat_assets.k_6abb7fe9', { v0: query }), score: 0.94, reason: i18nT('feat_assets.k_90e142cb') },
    { title: i18nT('feat_assets.k_cb53fab9', { v0: query }), score: 0.88, reason: i18nT('feat_assets.k_c153956c') },
    { title: i18nT('feat_assets.k_4ee3da54'), score: 0.81, reason: i18nT('feat_assets.k_0428b150') },
    { title: i18nT('feat_assets.k_5a4ab2f7'), score: 0.74, reason: i18nT('feat_assets.k_ee95a701') },
    { title: i18nT('feat_assets.k_e4a1fc7e'), score: 0.68, reason: i18nT('feat_assets.k_6dc068c6') },
  ];
  return base.map((b, i) => ({
    id: `demo_${i}_${Date.now().toString(36)}`, title: b.title, url: '', score: b.score,
    // 来源写 `demo`：这是本地占位，不是任何真实素材源的结果
    source: 'demo', duration_sec: 4 + i * 2, reason: b.reason,
  }));
}

function LoadingGrid() {
  useTranslation();
  return (
    <div className="grid grid-cols-2 gap-2">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="bg-surface-container rounded-cw-sm overflow-hidden animate-pulse">
          <div className="h-16 bg-surface-container-high" />
          <div className="px-2 py-1.5 space-y-1">
            <div className="h-2 bg-surface-container-high rounded w-3/4" />
            <div className="h-2 bg-surface-container-high rounded w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyAssets({ onUpload }: { onUpload: () => void }) {
  useTranslation();
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <FolderOpen className="w-8 h-8 text-on-surface-variant/40 mb-2" />
      <p className="text-body-sm text-on-surface-variant mb-3">{i18nT('feat_assets.k_2bcbf1a5')}</p>
      <Button size="sm" onClick={onUpload}>
        <Upload className="w-3.5 h-3.5" />
        {i18nT('feat_assets.k_287d6fd3')} </Button>
    </div>
  );
}

/** Demo assets so the editor is usable without a backend. */
function demoAssets(): Asset[] {
  const mk = (name: string, kind: Asset['kind'], dur?: number): Asset => ({
    id: uid('asset'), filename: name, path: name, kind,
    duration_sec: dur, tags: [i18nT('feat_assets.k_30fd4ed5')], created_at: new Date().toISOString(),
  });
  return [
    mk(i18nT('feat_assets.k_73ef6655'), 'video', 6),
    mk(i18nT('feat_assets.k_398dddfb'), 'video', 4.5),
    mk(i18nT('feat_assets.k_7603163c'), 'video', 8),
    mk(i18nT('feat_assets.k_a9f493bc'), 'video', 12),
    mk(i18nT('feat_assets.k_7731d81b'), 'audio', 60),
    mk(i18nT('feat_assets.k_e0b7fb5b'), 'audio', 45),
    mk(i18nT('feat_assets.k_f9c1046e'), 'image'),
    mk('LOGO.png', 'image'),
  ];
}

