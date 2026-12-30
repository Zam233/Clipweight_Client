import { useCallback, useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { FolderOpen, RefreshCw, Upload, Loader2, Film, Image as ImageIcon, Music, AlertTriangle } from 'lucide-react';
import { Button, Badge } from '@/components/ui';
import { asText, textList } from '@/lib/render';
import { connectSseStream, type SseStreamHandle } from '@/services/api/sseStream';
import {
  workspaceApi, type WorkspaceStatus, type WorkspaceMaterial, type WorkspaceEvent, type WorkspaceAnalysisItem,
} from '@/services/api';
import { useAssetStore } from '@/stores/assetStore';
import { useProjectStore } from '@/stores/projectStore';
import { mediaManager } from '@/services/media/mediaManager';

/**
 * 工作区素材面板（PRD docs/workspace-prd-2026-10-24.md；PRD B2 2026-10-29 增强）。
 *
 * 三件事：显示工作区状态、触发扫描（**带逐条进度**）、上传素材。
 *
 * B2 之前：扫描只有一个 loading 转圈 + 一句汇总，看不到进度；`workspaceApi.eventsUrl()`
 * 拼的是 JSON 端点且全仓 0 处调用（死方法）。现在：首屏用 `/events`（JSON 快照）回填，
 * 点扫描时订阅 `/events/stream`（SSE，按 seq 去重、从 last_seq 续传），失败项单独列出。
 */

const KIND_ICON: Record<string, typeof Film> = { video: Film, image: ImageIcon, audio: Music };
/** 进度列表最多留这么多条（长扫描上千条，全渲染会卡） */
const MAX_PROGRESS = 200;
const PROGRESS_SHOWN = 8;

/** 只认工作区事件形状（有 seq），其余丢弃——不猜。 */
export function toWorkspaceEvent(raw: unknown): WorkspaceEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const ev = raw as Partial<WorkspaceEvent>;
  if (typeof ev.seq !== 'number') return null;
  return {
    seq: ev.seq,
    ts: typeof ev.ts === 'number' ? ev.ts : 0,
    level: String(ev.level ?? 'info'),
    message: String(ev.message ?? ''),
    detail: (ev.detail as Record<string, unknown>) ?? {},
  };
}

/** 合并事件并按 seq 去重（重连会重发同样的帧）。 */
export function mergeEvents(prev: WorkspaceEvent[], incoming: WorkspaceEvent[]): WorkspaceEvent[] {
  const seen = new Set(prev.map((e) => e.seq));
  const merged = [...prev];
  for (const ev of incoming) {
    if (seen.has(ev.seq)) continue;
    seen.add(ev.seq);
    merged.push(ev);
  }
  merged.sort((a, b) => a.seq - b.seq);
  return merged.slice(-MAX_PROGRESS);
}

export interface ScanFailure { rel: string; reason: string; sha256?: string }

/**
 * 从扫描报告 + 事件 detail 里收集失败项。
 *
 * 后端**没有**单文件重试端点（只有整批 scan / upload），所以这里只做可见性：
 * 用户能看到"哪个文件（sha256 前 8 位）、为什么失败"，再决定是否整批重扫。
 */
export function collectFailures(
  report: { items?: Array<{ rel: string; status?: string; vision?: string; sha256?: string }> } | null,
  events: WorkspaceEvent[],
): ScanFailure[] {
  const out = new Map<string, ScanFailure>();
  for (const item of report?.items ?? []) {
    if (item.status === 'failed') {
      out.set(item.rel, { rel: item.rel, reason: item.vision || i18nT('feat_workspace.k_4da4ce72'), sha256: item.sha256 });
    }
  }
  for (const ev of events) {
    if (ev.level !== 'error' && ev.level !== 'warning') continue;
    const failed = (ev.detail || {}).failed;
    if (!Array.isArray(failed)) continue;
    for (const f of failed) {
      if (typeof f === 'string') {
        out.set(f, { rel: f, reason: ev.message });
        continue;
      }
      if (f && typeof f === 'object') {
        const rec = f as Record<string, unknown>;
        const rel = String(rec.rel ?? rec.path ?? '');
        if (rel) out.set(rel, { rel, reason: String(rec.reason ?? ev.message) });
      }
    }
  }
  return Array.from(out.values()).slice(0, 50);
}

const ANALYSIS_LABELS: Record<string, string> = {
  pending: '待分析',
  analyzing: '分析中',
  partial: '部分可用',
  ready: '可检索',
  failed: '分析失败',
  removed: '已移除',
};

export function WorkspaceMaterialsPanel({ projectId, compact = false }: {
  projectId: string;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<WorkspaceStatus | null>(null);
  const [items, setItems] = useState<WorkspaceMaterial[]>([]);
  const [analysisBySha, setAnalysisBySha] = useState<Record<string, WorkspaceAnalysisItem>>({});
  const scopeProjectOnly = useProjectStore((s) => s.scopeProjectOnly);
  const scopeLocalOnly = useProjectStore((s) => s.scopeLocalOnly);
  const setScopeProjectOnly = useProjectStore((s) => s.setScopeProjectOnly);
  const setScopeLocalOnly = useProjectStore((s) => s.setScopeLocalOnly);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // PRD B2：扫描/索引进度与失败项
  const [progress, setProgress] = useState<WorkspaceEvent[]>([]);
  const [failures, setFailures] = useState<ScanFailure[]>([]);
  const [showAll, setShowAll] = useState(false);
  const lastSeqRef = useRef(0);
  const streamRef = useRef<SseStreamHandle | null>(null);
  /** M-03：reload 代际号——切项目后丢弃旧响应，避免旧项目数据覆盖新项目。 */
  const reloadGenRef = useRef(0);
  /** S11：项目会话代际号——仅在 projectId 变更或卸载时递增，供 scan/upload/SSE 守卫。 */
  const projectGenRef = useRef(0);

  const appendEvents = useCallback((incoming: WorkspaceEvent[]) => {
    if (!incoming.length) return;
    setProgress((prev) => mergeEvents(prev, incoming));
    for (const ev of incoming) {
      if (ev.seq > lastSeqRef.current) lastSeqRef.current = ev.seq;
    }
    const found = collectFailures(null, incoming);
    if (found.length) {
      setFailures((prev) => {
        const map = new Map(prev.map((f) => [f.rel, f]));
        for (const f of found) map.set(f.rel, f);
        return Array.from(map.values()).slice(0, 50);
      });
    }
  }, []);

  const reload = useCallback(async () => {
    if (!projectId) return;
    // M-03（PRD §5B P2）：快速切项目时旧响应会覆盖新项目数据。用代际号丢弃过期响应。
    const gen = ++reloadGenRef.current;
    const forProject = projectId;
    setError(null);
    try {
      const st = await workspaceApi.get(forProject);
      if (gen !== reloadGenRef.current) return;
      setStatus(st);
      const list = await workspaceApi.materials(forProject);
      if (gen !== reloadGenRef.current) return;
      setItems(list.items ?? []);
      if (typeof workspaceApi.analysis === 'function') {
        try {
          const page = await workspaceApi.analysis(forProject, { offset: 0, limit: 200 });
          if (gen === reloadGenRef.current && Array.isArray(page?.items)) {
            const map: Record<string, WorkspaceAnalysisItem> = {};
            for (const row of page.items) {
              if (row && row.sha256) map[asText(row.sha256)] = row;
            }
            setAnalysisBySha(map);
          }
        } catch {
          /* 旧后端或测试桩未实现 /analysis 时静默降级 */
        }
      }
    } catch (e: unknown) {
      if (gen !== reloadGenRef.current) return;
      const err = e as { response?: { data?: { detail?: string } }; message?: string };
      setError(String(err?.response?.data?.detail ?? err?.message ?? e));
    }
  }, [projectId]);

  useEffect(() => { void reload(); }, [reload]);

  const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [retryingAssetId, setRetryingAssetId] = useState<string | null>(null);

  const scheduleReload = useCallback(() => {
    if (reloadTimerRef.current) return;
    reloadTimerRef.current = setTimeout(() => {
      reloadTimerRef.current = null;
      void reload();
    }, 350);
  }, [reload]);

  // 首屏回填 + 挂载期常驻工作区 SSE 订阅（2026-12-16 真 Harness 重构）：
  // 主 Agent 在编辑器内调用 asset_recognize 时实时推送 recognition_* 事件，素材列表自动刷新
  useEffect(() => {
    let alive = true;
    if (!projectId) return undefined;
    const gen = ++projectGenRef.current;
    lastSeqRef.current = 0;
    setProgress([]);
    let localStream: SseStreamHandle | null = null;
    workspaceApi.events(projectId, 0)
      .then((batch) => {
        if (!alive || gen !== projectGenRef.current) return;
        appendEvents(batch.events ?? []);
        if (batch.last_seq > lastSeqRef.current) lastSeqRef.current = batch.last_seq;
      })
      .catch(() => { /* 事件端点不可用不阻断素材列表 */ })
      .finally(() => {
        if (!alive || gen !== projectGenRef.current) return;
        if (typeof workspaceApi.eventsStreamUrl !== 'function') return;
        try {
          localStream = connectSseStream({
            url: () => workspaceApi.eventsStreamUrl(projectId, lastSeqRef.current),
            onMessage: (raw) => {
              if (!alive || gen !== projectGenRef.current) return;
              const ev = toWorkspaceEvent(raw);
              if (!ev) return;
              appendEvents([ev]);
              const evType = String((ev.detail as Record<string, unknown> | undefined)?.type || '');
              if (evType.startsWith('recognition_')) {
                scheduleReload();
              }
            },
          });
          streamRef.current = localStream;
        } catch {
          /* SSE 不可用时不影响静态列表 */
        }
      });
    return () => {
      alive = false;
      projectGenRef.current += 1;
      if (reloadTimerRef.current) {
        clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = null;
      }
      localStream?.close();
      streamRef.current?.close();
      streamRef.current = null;
    };
  }, [projectId, appendEvents, scheduleReload]);

  const recognizeAsset = useCallback(async (assetId: string) => {
    if (!projectId || !assetId || typeof workspaceApi.recognize !== 'function') return;
    setRetryingAssetId(assetId);
    try {
      await workspaceApi.recognize(projectId, assetId, { force: true });
      scheduleReload();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { detail?: string } }; message?: string };
      setError(String(err?.response?.data?.detail ?? err?.message ?? e));
    } finally {
      setRetryingAssetId((cur) => (cur === assetId ? null : cur));
    }
  }, [projectId, scheduleReload]);

  const scan = async () => {
    const forProject = projectId;
    const gen = projectGenRef.current;
    setBusy(true);
    setNote(null);
    setFailures([]);
    // S11：先订阅再触发扫描；动态 URL 确保断线重连携带最新 lastSeqRef，结束后在 finally 关闭 SSE
    streamRef.current?.close();
    streamRef.current = null;
    try {
      streamRef.current = connectSseStream({
        url: () => workspaceApi.eventsStreamUrl(forProject, lastSeqRef.current),
        onMessage: (raw) => {
          if (gen !== projectGenRef.current) return;
          const ev = toWorkspaceEvent(raw);
          if (ev) appendEvents([ev]);
        },
      });
    } catch {
      /* SSE 不可用时仍可扫描，只是没有逐条进度 */
    }
    try {
      const rep = await workspaceApi.scan(forProject);
      if (gen !== projectGenRef.current) return;
      setNote(i18nT('feat_workspace.k_3afa6761', { v0: rep.scanned, v1: rep.new, v2: rep.indexed, v3: rep.deduped, v4: rep.failed }));
      const found = collectFailures(rep, []);
      if (found.length) {
        setFailures((prev) => {
          const map = new Map(prev.map((f) => [f.rel, f]));
          for (const f of found) map.set(f.rel, f);
          return Array.from(map.values()).slice(0, 50);
        });
      }
      await reload();
    } catch (e: unknown) {
      if (gen !== projectGenRef.current) return;
      const err = e as { response?: { data?: { detail?: string } }; message?: string };
      setError(String(err?.response?.data?.detail ?? err?.message ?? e));
    } finally {
      streamRef.current?.close();
      streamRef.current = null;
      if (gen === projectGenRef.current) setBusy(false);
    }
  };

  const upload = async (file: File) => {
    const forProject = projectId;
    const gen = projectGenRef.current;
    setUploading(true);
    setNote(null);
    try {
      const res = await workspaceApi.upload(forProject, file);
      if (gen !== projectGenRef.current) return;
      const kindDir = res.kind || (file.type.startsWith('video') ? 'video' : file.type.startsWith('audio') ? 'audio' : 'image');
      mediaManager.registerFile(`materials/${kindDir}/${file.name}`, file);
      useAssetStore.setState((s) => ({ refreshCounter: (s.refreshCounter ?? 0) + 1 }));
      setNote(i18nT('feat_workspace.k_694adfc4', { v0: file.name, v1: res.kind, v2: res.scan.indexed }));
      setFailures(collectFailures(res.scan, []));
      await reload();
    } catch (e: unknown) {
      if (gen !== projectGenRef.current) return;
      const err = e as { response?: { data?: { detail?: string } }; message?: string };
      setError(String(err?.response?.data?.detail ?? err?.message ?? e));
    } finally {
      if (gen === projectGenRef.current) setUploading(false);
    }
  };

  if (!projectId) {
    return <p className="text-caption text-on-surface-variant/70">{i18nT('feat_workspace.k_8da803d2')}</p>;
  }

  const counts = status?.counts;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 text-caption text-on-surface-variant">
          <FolderOpen className="w-3.5 h-3.5" />
          <code className="font-mono text-caption break-all">{status?.root || i18nT('feat_workspace.k_86a909f5')}</code>
        </span>
        {status?.health === 'degraded' && <Badge variant="warning">{i18nT('feat_workspace.k_7e1364bc')}</Badge>}
        <span className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={scan} disabled={busy || !status?.exists}>
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {i18nT('feat_workspace.k_d1f23093')} </Button>
          <label className="inline-flex">
            <input
              type="file"
              className="hidden"
              accept=".mp4,.mov,.mkv,.webm,.jpg,.jpeg,.png,.webp,.mp3,.wav,.m4a,.flac"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }}
            />
            <Button size="sm" variant="outline" disabled={uploading || !status?.exists}
              onClick={(e) => (e.currentTarget.previousElementSibling as HTMLInputElement)?.click()}>
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {i18nT('feat_workspace.k_a977650d')} </Button>
          </label>
        </span>
      </div>

      {counts && (
        <p className="text-caption text-on-surface-variant">
          {i18nT('feat_workspace.k_75e00c77')} {counts.total}{i18nT('feat_workspace.k_86291d10')} {counts.video} {i18nT('feat_workspace.k_8b491f5f')} {counts.image} {i18nT('feat_workspace.k_070466cd')} {counts.audio}{i18nT('feat_workspace.k_6dcd7a37')} {counts.indexed} {i18nT('feat_workspace.k_0608c50c')} {counts.pending}
          {status?.scan?.last_scan_at ? i18nT('feat_workspace.k_032df1b4', { v0: status.scan.last_scan_at.replace('T', ' ').replace('Z', '') }) : ''}
          {status?.index?.vision ? i18nT('feat_workspace.k_648e8dcd', { v0: status.index.provider || 'clip' }) : i18nT('feat_workspace.k_e34ffcc9')}
        </p>
      )}

      {/* MAT-02：独立区分来源范围「只用本项目」与处理边界「仅本地处理」，后端取交集 */}
      <div
        data-testid="workspace-scope-policy"
        className="flex flex-wrap items-center gap-3 text-caption text-on-surface-variant"
      >
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            data-testid="scope-project-only"
            checked={scopeProjectOnly}
            onChange={(e) => setScopeProjectOnly(e.target.checked)}
          />
          <span>只用本项目</span>
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            data-testid="scope-local-only"
            checked={scopeLocalOnly}
            onChange={(e) => setScopeLocalOnly(e.target.checked)}
          />
          <span>仅本地处理（禁止外发帧/转写/查询）</span>
        </label>
        {scopeProjectOnly && scopeLocalOnly && (
          <span className="text-emerald-500 font-medium">策略交集生效：仅本项目 + 零外发</span>
        )}
      </div>

      {note && <p className="text-caption text-primary">{note}</p>}
      {error && <p className="text-caption text-error">{error}</p>}

      {/* PRD B2：逐条进度（来自 /events/stream，按 seq 去重，最多展示最近 8 条） */}
      {progress.length > 0 && (
        <div data-testid="workspace-progress" className="rounded-cw-sm bg-surface-container px-2.5 py-1.5">
          <p className="text-caption text-on-surface-variant/70">
            {i18nT('feat_workspace.k_44ed8b9f')} {Math.min(progress.length, PROGRESS_SHOWN)} {i18nT('feat_workspace.k_b8aba490')} {progress.length} {i18nT('feat_workspace.k_372545bb')} </p>
          <ul className="mt-1 space-y-0.5">
            {progress.slice(-PROGRESS_SHOWN).map((ev) => (
              <li
                key={ev.seq}
                data-event-seq={ev.seq}
                className={
                  ev.level === 'error'
                    ? 'font-mono text-caption text-error'
                    : ev.level === 'warning'
                      ? 'font-mono text-caption text-warning'
                      : 'font-mono text-caption text-on-surface-variant'
                }
              >
                #{ev.seq} {asText(ev.message)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* PRD B2：失败项明细（后端无单文件重试端点，这里只做可见性 + 整批重扫） */}
      {failures.length > 0 && (
        <div data-testid="workspace-failures" className="rounded-cw-sm bg-error/8 px-2.5 py-1.5">
          <p className="flex items-center gap-1.5 text-caption text-error">
            <AlertTriangle className="w-3.5 h-3.5" />
            {failures.length} {i18nT('feat_workspace.k_0b78e396')} </p>
          <ul className="mt-1 space-y-0.5">
            {failures.slice(0, 20).map((f) => (
              <li key={asText(f.rel) || asText(f.sha256)} className="font-mono text-caption text-on-surface-variant break-all">
                {asText(f.sha256) && <span className="mr-1 text-on-surface-variant/50">{asText(f.sha256).slice(0, 8)}</span>}
                {asText(f.rel)} — {asText(f.reason)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {items.length > 0 && (
        <div className={compact ? 'max-h-40 overflow-auto' : 'max-h-72 overflow-auto'}>
          <table className="w-full text-left text-caption">
            <thead className="sticky top-0 bg-surface-container-high">
              <tr className="text-on-surface-variant">
                <th className="px-2 py-1 font-mono">{i18nT('feat_workspace.k_75e00c77')}</th>
                <th className="px-2 py-1">{i18nT('admin_typeMaker.k_e4e46c72')}</th>
                <th className="px-2 py-1">{i18nT('feat_workspace.k_62e951a6')}</th>
                <th className="px-2 py-1">{i18nT('feat_workspace.k_ae0a7afe')}</th>
                <th className="px-2 py-1">{i18nT('feat_workspace.k_8e7f636e')}</th>
              </tr>
            </thead>
            <tbody>
              {(showAll ? items : items.slice(0, 50)).map((m) => {
                // M-02（PRD §5B P1）：后端字段运行时可能不是声明的类型——
                // 对象/数组直进 JSX 会抛 "Objects are not valid as a React child"，
                // 整块面板白屏。所有展示字段在这里统一过 asText / textList。
                const kind = asText(m.kind);
                const Icon = KIND_ICON[kind] ?? Film;
                const vision = m.vision;
                const rec = m.recognition_summary;
                const recStatus = asText(rec?.status);
                const recSummary = rec?.summary;
                const hasSpeech = recSummary?.has_speech === true;
                const degraded = vision?.status === 'degraded' || vision?.source === 'filename';
                const visionText = asText(recSummary?.vision_summary)
                  || asText(vision?.summary)
                  || textList(recSummary?.vision_tags).join('、')
                  || textList((vision as { tags?: unknown } | undefined)?.tags).join('、');
                const transcriptPreview = asText(recSummary?.transcript_preview);
                const rel = asText(m.rel) || asText(m.path);
                const assetId = asText(m.sha256) || asText(m.asset_id) || rel;
                const ana = analysisBySha[asText(m.sha256)];
                const anaStatus = asText(ana?.status || m.analysis_status);
                const anaLabel = anaStatus ? (ANALYSIS_LABELS[anaStatus] ?? anaStatus) : '';
                const missingDims = textList(ana?.missing_dimensions);
                const shotCount = Number(ana?.shot_count ?? m.shot_index?.shot_count ?? 0);
                return (
                  <tr key={assetId} className="border-t border-outline-variant/20">
                    <td className="px-2 py-1 max-w-[240px] truncate" title={asText(m.path)}>{rel}</td>
                    <td className="px-2 py-1"><Icon className="w-3 h-3 inline mr-1" />{kind}</td>
                    <td className="px-2 py-1">
                      <span className={asText(m.status) === 'indexed' ? 'text-primary' : 'text-on-surface-variant'}>
                        {asText(m.status)}
                      </span>
                      {anaLabel && (
                        <span
                          data-testid={`material-analysis-status-${assetId}`}
                          title={missingDims.length > 0 ? `缺失维度：${missingDims.join(', ')}` : ''}
                          className={`ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] ${
                            anaStatus === 'ready'
                              ? 'bg-emerald-500/12 text-emerald-500'
                              : anaStatus === 'partial'
                                ? 'bg-amber-500/12 text-amber-400'
                                : anaStatus === 'analyzing' || anaStatus === 'pending'
                                  ? 'bg-primary/12 text-primary'
                                  : 'bg-error/12 text-error'
                          }`}
                        >
                          {anaLabel}{shotCount > 0 ? ` · ${shotCount}镜` : ''}
                        </span>
                      )}
                      {recStatus && (
                        <span
                          data-testid={`material-rec-status-${assetId}`}
                          className={`ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] ${
                            recStatus === 'ready'
                              ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                              : recStatus === 'running' || recStatus === 'pending'
                                ? 'bg-primary/12 text-primary'
                                : recStatus === 'failed'
                                  ? 'bg-error/12 text-error'
                                  : 'bg-surface-container-high text-on-surface-variant'
                          }`}
                        >
                          {t(`harnessEntry.recStatus.${recStatus}`, { defaultValue: recStatus })}
                        </span>
                      )}
                      {hasSpeech && (
                        <span className="ml-1 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium">
                          {t('harnessEntry.speechBadge')}
                        </span>
                      )}
                      {typeof workspaceApi.recognize === 'function' && assetId && (
                        <button
                          type="button"
                          disabled={retryingAssetId === assetId}
                          onClick={() => void recognizeAsset(assetId)}
                          className="ml-1.5 text-[10px] text-primary hover:underline disabled:opacity-40 cursor-pointer"
                        >
                          {retryingAssetId === assetId ? '…' : t('harnessEntry.retryRecognize')}
                        </button>
                      )}
                    </td>
                    <td className="px-2 py-1 max-w-[220px] truncate text-on-surface-variant">
                      {textList(m.tags).slice(0, 4).join('、')
                        || textList(recSummary?.vision_tags).slice(0, 4).join('、')
                        || '—'}
                    </td>
                    <td
                      className="px-2 py-1 max-w-[260px] truncate"
                      title={transcriptPreview || visionText || ''}
                    >
                      {transcriptPreview ? (
                        <span className="text-on-surface" title={transcriptPreview}>
                          “{transcriptPreview}”
                        </span>
                      ) : visionText ? (
                        <span className={degraded ? 'text-amber-600' : 'text-on-surface'}>
                          {vision?.source && (
                            <span className="text-caption text-on-surface-variant/70 mr-1">
                              {vision.source === 'llm' ? i18nT('admin_subtitleTools.k_98fd0cbd') : vision.source === 'filename' ? i18nT('feat_workspace.k_1e2a0577') : asText(vision.source)}
                            </span>
                          )}
                          {visionText}
                        </span>
                      ) : (
                        <span className="text-on-surface-variant/60">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {items.length > 50 && (
            <div className="flex items-center justify-between px-2 py-1.5 border-t border-outline-variant/20 bg-surface-container/50 text-caption text-on-surface-variant">
              <span>
                {showAll
                  ? i18nT('feat_workspace.showingAll', { v0: items.length })
                  : i18nT('feat_workspace.truncatedHint', { v0: 50, v1: items.length })}
              </span>
              <button
                type="button"
                data-testid="workspace-materials-expand"
                onClick={() => setShowAll((v) => !v)}
                className="text-primary hover:underline cursor-pointer"
              >
                {showAll ? i18nT('feat_workspace.collapseAll') : i18nT('feat_workspace.expandAll')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
