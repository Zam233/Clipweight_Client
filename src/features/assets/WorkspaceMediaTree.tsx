/**
 * 工作区媒体库（WP-3.2 / D5 完整生产力化）。
 *
 * 1. 数据源：`GET /api/workspace/{project_id}/media-tree`（唯一真相），带请求代际锁防切项目串台；
 * 2. 类型筛选芯片（全部 / 视频 / 音频 / 图片 / 已上轴）+ 排序切换（名称 / 时间 / 大小）；
 * 3. 图片缩略图、音频行内试听、已上轴角标；
 * 4. 拖拽上轴 / 双击追加 / Shift+双击波纹插入 / 悬停「+」按钮（统一写入 local_path + 撤销点）；
 * 5. D5：原「旧素材库」收拢为顶部「旧库迁移（只读）」可展开区，展示只读清单与一键 SHA256 去重导入。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown, ChevronRight, Film, Image as ImageIcon, Music, RefreshCw,
  FolderOpen, Plus, Play, Square, ArrowUpDown, Archive,
} from 'lucide-react';

import { workspaceApi } from '@/services/api';
import { useProjectStore } from '@/stores/projectStore';
import { useAssetStore, type AssetFilterKind, type AssetSortBy } from '@/stores/assetStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useHistoryStore } from '@/stores/historyStore';
import { usePreviewStore } from '@/stores/previewStore';
import { mediaManager, withMediaToken } from '@/services/media/mediaManager';
import { normalizeClipKind } from '@/lib/utils';
import { asText } from '@/lib/render';
import { toast } from '@/stores/toastStore';
import type { ClipKind } from '@/types/timeline';

export interface WorkspaceMediaFile {
  path: string;
  rel: string;
  name: string;
  kind: string;
  size: number;
  mtime: number;
  duration_sec?: number;
}
interface MediaDir { dir: string; count: number; files: WorkspaceMediaFile[] }
interface MediaTree { root: string; count: number; kinds: Record<string, number>; dirs: MediaDir[] }
interface LegacyItem { id?: string; filename?: string; path?: string; in_workspace?: boolean; exists?: boolean }

const KIND_ICON: Record<string, typeof Film> = {
  video: Film,
  image: ImageIcon,
  audio: Music,
};
const KIND_CN: Record<string, string> = {
  get video() { return i18nT('admin_typeMaker.k_fa4e33b6'); },
  get image() { return i18nT('feat_assets.k_be8da62e'); },
  get audio() { return i18nT('export.k_461189f1'); },
};

function sizeText(bytes: number): string {
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function proxyMediaUrl(path: string): string {
  return withMediaToken(`/api/asset/by-path?path=${encodeURIComponent(path)}`);
}

/** 统一媒体入轴助手：自动匹配/建轨、注册媒体、支持追加或 Shift 波纹插入、推撤销点。 */
export function insertWorkspaceMediaToTimeline(
  file: WorkspaceMediaFile,
  opts?: { ripple?: boolean },
): void {
  const store = useTimelineStore.getState();
  const kind: ClipKind = normalizeClipKind(file.kind);
  let track = store.timeline.tracks.find((t) => t.kind === kind && !t.locked);
  if (!track) {
    const tid = store.addTrack(kind);
    track = useTimelineStore.getState().timeline.tracks.find((t) => t.id === tid);
  }
  if (!track || track.locked) return;

  const assetId = file.rel || file.path;
  if (kind === 'video' || kind === 'audio' || kind === 'image') {
    mediaManager.registerUrl(assetId, proxyMediaUrl(file.path), kind);
  }
  const realDur = mediaManager.getDuration(assetId);
  const duration = realDur > 0 ? realDur : (file.duration_sec && file.duration_sec > 0 ? file.duration_sec : 5);
  const clipData = {
    kind,
    asset_id: assetId,
    duration_sec: duration,
    metadata: { title: file.name, local_path: file.path },
  };

  useHistoryStore.getState().pushState(store.timeline, 'add-asset');
  if (opts?.ripple) {
    const atSec = usePreviewStore.getState().currentTimeSec;
    store.rippleInsert(track.id, clipData, atSec);
  } else {
    const lastEnd = track.clips.reduce((m, c) => Math.max(m, c.start_sec + c.duration_sec), 0);
    store.addClip(track.id, { ...clipData, start_sec: lastEnd });
  }
  toast(i18nT('feat_assets.addedToTimeline', { v0: file.name }), 'success');
}

export function WorkspaceMediaTree({ search = '' }: { search?: string }) {
  useTranslation();
  const projectId = useProjectStore((s) => s.projectId);
  const refreshCounter = useAssetStore((s) => s.refreshCounter);
  const filterKind = useAssetStore((s) => s.activeFilterKind ?? 'all');
  const setFilterKind = useAssetStore((s) => s.setFilterKind);
  const sortBy = useAssetStore((s) => s.sortBy ?? 'name');
  const setSortBy = useAssetStore((s) => s.setSortBy);
  const timeline = useTimelineStore((s) => s.timeline);

  const [tree, setTree] = useState<MediaTree | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [legacyList, setLegacyList] = useState<LegacyItem[]>([]);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [playingPath, setPlayingPath] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const reqGenRef = useRef(0);

  // 停掉卸载时仍在试听的音频
  useEffect(() => () => {
    audioRef.current?.pause();
    audioRef.current = null;
  }, []);

  const toggleAudition = (file: WorkspaceMediaFile) => {
    if (playingPath === file.path) {
      audioRef.current?.pause();
      setPlayingPath(null);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(proxyMediaUrl(file.path));
    audio.onended = () => setPlayingPath(null);
    audio.onerror = () => setPlayingPath(null);
    audioRef.current = audio;
    setPlayingPath(file.path);
    void audio.play().catch(() => setPlayingPath(null));
  };

  const usedPaths = useMemo(() => {
    const set = new Set<string>();
    for (const tr of timeline.tracks) {
      for (const c of tr.clips) {
        if (c.asset_id) set.add(c.asset_id);
        const lp = c.metadata?.local_path;
        if (typeof lp === 'string' && lp) set.add(lp);
      }
    }
    return set;
  }, [timeline]);

  const load = async () => {
    if (!projectId) { setTree(null); setLegacyList([]); return; }
    const gen = ++reqGenRef.current;
    setBusy(true);
    setError('');
    try {
      const data = await workspaceApi.mediaTree(projectId);
      if (gen !== reqGenRef.current) return;
      setTree(data as MediaTree);
      try {
        const legacy = await workspaceApi.legacyAssets(projectId);
        if (gen !== reqGenRef.current) return;
        const pending = ((legacy?.assets || []) as LegacyItem[]).filter((a) => !a.in_workspace && a.exists);
        setLegacyList(pending);
      } catch {
        if (gen === reqGenRef.current) setLegacyList([]);
      }
    } catch (e) {
      if (gen !== reqGenRef.current) return;
      setError(i18nT('feat_assets.k_74c2475d', { v0: asText((e as Error)?.message || e) }));
    } finally {
      if (gen === reqGenRef.current) setBusy(false);
    }
  };

  const importLegacy = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const plan = await workspaceApi.legacyImport(projectId, true);
      const willCopy = (plan.planned || []).filter((p) => p.status === 'planned' || p.status === 'copy').length;
      if (willCopy === 0) {
        setLegacyList([]);
        setBusy(false);
        return;
      }
      const ok = window.confirm(
        i18nT('feat_assets.k_088ddadd', { v0: willCopy })
        + i18nT('feat_assets.k_4eb4916d'),
      );
      if (!ok) { setBusy(false); return; }
      await workspaceApi.legacyImport(projectId, false);
      await load();
    } catch (e) {
      setError(i18nT('feat_assets.k_9c943954', { v0: asText((e as Error)?.message || e) }));
    } finally {
      setBusy(false);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [projectId, refreshCounter]);

  const kw = search.trim().toLowerCase();
  const dirs = useMemo(() => {
    const rows = tree?.dirs ?? [];
    const sortFiles = (files: WorkspaceMediaFile[]) => {
      const copy = [...files];
      if (sortBy === 'mtime') copy.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
      else if (sortBy === 'size') copy.sort((a, b) => (b.size || 0) - (a.size || 0));
      else copy.sort((a, b) => a.name.localeCompare(b.name));
      return copy;
    };
    return rows
      .map((d) => ({
        ...d,
        files: sortFiles(
          d.files.filter((f) => {
            if (kw && !f.name.toLowerCase().includes(kw)) return false;
            if (filterKind === 'used') return usedPaths.has(f.path) || usedPaths.has(f.rel);
            if (filterKind !== 'all') return f.kind === filterKind;
            return true;
          }),
        ),
      }))
      .filter((d) => d.files.length > 0);
  }, [tree, kw, filterKind, sortBy, usedPaths]);

  if (!projectId) {
    return <p className="p-3 text-caption text-on-surface-variant">{i18nT('feat_assets.k_7d4975cb')}</p>;
  }

  const cycleSort = () => {
    const order: AssetSortBy[] = ['name', 'mtime', 'size'];
    const next = order[(order.indexOf(sortBy) + 1) % order.length];
    setSortBy?.(next);
  };

  const filterChips: { id: AssetFilterKind; label: string }[] = [
    { id: 'all', label: i18nT('feat_assets.filterAll') },
    { id: 'video', label: KIND_CN.video },
    { id: 'audio', label: KIND_CN.audio },
    { id: 'image', label: KIND_CN.image },
    { id: 'used', label: i18nT('feat_assets.filterUsed') },
  ];

  return (
    <div className="space-y-2" data-testid="workspace-media-tree">
      {/* Header summary + refresh + sort */}
      <div className="flex items-center gap-1.5 text-caption text-on-surface-variant">
        <FolderOpen className="h-3 w-3 shrink-0" />
        <span className="truncate" title={tree?.root || ''}>
          {tree ? asText(tree.root) : i18nT('feat_assets.k_6c3d78a5')}
        </span>
        <span className="shrink-0 text-on-surface-variant/60">
          {tree ? i18nT('feat_assets.k_ae7ff3db', { v0: tree.count }) : ''}
        </span>
        <button
          type="button"
          onClick={cycleSort}
          className="ml-auto inline-flex items-center gap-0.5 shrink-0 rounded-cw-xs border border-outline-variant/40 px-1 py-0.5 text-[10px] hover:border-primary cursor-pointer"
          title={i18nT('feat_assets.sortToggle')}
          data-testid="workspace-media-sort"
        >
          <ArrowUpDown className="h-2.5 w-2.5" />
          {i18nT(`feat_assets.sort_${sortBy}`)}
        </button>
        <button
          type="button"
          onClick={() => void load()}
          className="shrink-0 rounded-cw-xs border border-outline-variant/40 p-0.5 hover:border-primary cursor-pointer"
          title={i18nT('feat_assets.k_1640d198')}
          data-testid="workspace-media-refresh"
        >
          <RefreshCw className={busy ? 'h-3 w-3 animate-spin' : 'h-3 w-3'} />
        </button>
      </div>

      {/* Filter chips */}
      <div className="flex flex-wrap items-center gap-1" data-testid="workspace-filter-chips">
        {filterChips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => setFilterKind?.(chip.id)}
            className={`px-1.5 py-0.5 rounded-cw-full text-[10px] border transition-colors cursor-pointer ${
              filterKind === chip.id
                ? 'border-primary/60 bg-primary/15 text-primary font-medium'
                : 'border-outline-variant/30 bg-surface-container text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {error && <p className="text-caption text-error">{error}</p>}

      {/* D5: 旧素材库（只读）可展开迁移区 */}
      {legacyList.length > 0 && (
        <div
          className="rounded-cw-xs border border-outline-variant/40 bg-surface-container/60 p-1.5 space-y-1"
          data-testid="legacy-assets-banner"
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLegacyOpen((v) => !v)}
              className="flex items-center gap-1 text-caption text-on-surface-variant hover:text-on-surface cursor-pointer"
            >
              {legacyOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              <Archive className="h-3 w-3 text-warning" />
              <span>
                {i18nT('feat_assets.k_2f4d6bf6')} {legacyList.length} {i18nT('feat_assets.k_7e6cb7e0')}
              </span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void importLegacy()}
              className="ml-auto shrink-0 rounded-cw-xs border border-primary/50 px-1.5 py-0.5 text-caption text-primary hover:bg-primary/10 disabled:opacity-50 cursor-pointer"
              data-testid="legacy-import-button"
            >
              {i18nT('feat_assets.k_9c69de86')}
            </button>
          </div>
          {legacyOpen && (
            <ul className="max-h-28 overflow-y-auto space-y-0.5 pl-4 text-[11px] text-on-surface-variant/80">
              {legacyList.slice(0, 30).map((item, idx) => (
                <li key={item.id ?? item.path ?? idx} className="truncate font-mono">
                  {asText(item.filename || item.path || item.id)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tree && tree.count === 0 && (
        <p className="text-caption text-on-surface-variant/70">
          {i18nT('feat_assets.k_faa9a679')}
        </p>
      )}

      {dirs.map((d) => {
        const key = d.dir || i18nT('feat_assets.k_2c607761');
        const isFolded = folded[key] === true;
        return (
          <section key={key} data-dir={d.dir}>
            <button
              type="button"
              onClick={() => setFolded((prev) => ({ ...prev, [key]: !isFolded }))}
              className="flex w-full items-center gap-1 rounded-cw-xs px-1 py-0.5 text-caption font-mono text-on-surface-variant hover:bg-surface-container cursor-pointer"
            >
              {isFolded ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              <span className="truncate">{asText(key)}</span>
              <span className="ml-auto shrink-0 text-on-surface-variant/50">{d.files.length}</span>
            </button>
            {!isFolded && (
              <ul className="mt-0.5 space-y-0.5 pl-2">
                {d.files.slice(0, 200).map((f) => {
                  const Icon = KIND_ICON[f.kind] || Film;
                  const isUsed = usedPaths.has(f.path) || usedPaths.has(f.rel);
                  const isPlaying = playingPath === f.path;
                  return (
                    <li
                      key={f.path}
                      data-media-path={f.path}
                      draggable
                      onDragStart={(e) => {
                        const kind = normalizeClipKind(f.kind);
                        const payload = JSON.stringify({
                          id: f.rel || f.path,
                          kind,
                          filename: f.name,
                          local_path: f.path,
                          duration: f.duration_sec && f.duration_sec > 0 ? f.duration_sec : 5,
                        });
                        e.dataTransfer.setData('application/x-clipwright-asset', payload);
                        e.dataTransfer.setData('text/plain', payload);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onDoubleClick={(e) => insertWorkspaceMediaToTimeline(f, { ripple: e.shiftKey })}
                      className="group flex items-center gap-1.5 rounded-cw-xs px-1.5 py-1 text-caption text-on-surface hover:bg-surface-container cursor-grab active:cursor-grabbing"
                      title={`${asText(f.path)}\n${KIND_CN[f.kind] || f.kind} · ${sizeText(f.size)}`}
                    >
                      {f.kind === 'image' ? (
                        <img
                          src={proxyMediaUrl(f.path)}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          className="h-6 w-8 rounded-cw-xs object-cover shrink-0 bg-surface-dim"
                        />
                      ) : (
                        <Icon className="h-3.5 w-3.5 shrink-0 text-on-surface-variant/70" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{asText(f.name)}</span>
                      {isUsed && (
                        <span className="shrink-0 rounded-cw-xs bg-primary/15 px-1 text-[9px] text-primary">
                          {i18nT('feat_assets.inTimelineBadge')}
                        </span>
                      )}
                      <span className="shrink-0 text-[10px] text-on-surface-variant/50">{sizeText(f.size)}</span>
                      {f.kind === 'audio' && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); toggleAudition(f); }}
                          title={isPlaying ? i18nT('admin_mgPreview.k_130448bc') : i18nT('feat_assets.auditionAudio')}
                          className="shrink-0 p-0.5 rounded-cw-xs text-on-surface-variant hover:text-primary cursor-pointer"
                        >
                          {isPlaying ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          insertWorkspaceMediaToTimeline(f, { ripple: e.shiftKey });
                        }}
                        title={i18nT('feat_assets.k_7f331422')}
                        className="shrink-0 p-0.5 rounded-cw-xs opacity-0 group-hover:opacity-100 text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-opacity cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </li>
                  );
                })}
                {d.files.length > 200 && (
                  <li className="pl-1 text-caption text-on-surface-variant/50">
                    {i18nT('feat_assets.k_1cb39e38')} {d.files.length - 200} {i18nT('feat_assets.k_b822ebef')}
                  </li>
                )}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
