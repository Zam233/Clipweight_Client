/**
 * 产物预览标签（用户 2026-10-31 定稿 + WP-1.4 升级）：
 * - 直接点击产物 → 在应用内新开标签打开；Ctrl/⌘ + 点击 → 交给系统默认程序（`/api/workspace/reveal`）；
 * - 产物为 `<盘符>:\...` 本地路径，`.md` 文件以 Markdown 渲染；
 * - 图片/视频/音频优先通过带鉴权头的 Blob URL 加载（规避媒体 Range 二次请求 401），卸载自动释放。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { Copy, ExternalLink, FileText, Loader2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import { workspaceApi } from '@/services/api/workspace';
import { getApiClient } from '@/services/api/client';
import { fetchSseToken } from '@/services/api/sse';
import { Markdown } from '@/components/shared/Markdown';

const TEXT_SUFFIXES = new Set([
  '.md', '.txt', '.json', '.jsonl', '.log', '.csv', '.yaml', '.yml',
  '.py', '.ts', '.tsx', '.js', '.html', '.css', '.srt', '.vtt', '.edl',
]);
const IMAGE_SUFFIXES = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const VIDEO_SUFFIXES = new Set(['.mp4', '.webm', '.mov']);
const AUDIO_SUFFIXES = new Set(['.mp3', '.wav', '.m4a']);

function suffixOf(path: string): string {
  const m = /\.[^./\\]+$/.exec(path);
  return m ? m[0].toLowerCase() : '';
}

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() || path;
}

export function CopilotArtifactTab({ path }: { path: string }) {
  useTranslation();
  const [text, setText] = React.useState('');
  const [meta, setMeta] = React.useState<{ size: number; truncated: boolean; chars: number } | null>(null);
  const [error, setError] = React.useState('');
  const [note, setNote] = React.useState('');
  const [rawUrl, setRawUrl] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const suffix = suffixOf(path);
  const isText = TEXT_SUFFIXES.has(suffix);
  const isMarkdown = suffix === '.md';
  const isImage = IMAGE_SUFFIXES.has(suffix);
  const isVideo = VIDEO_SUFFIXES.has(suffix);
  const isAudio = AUDIO_SUFFIXES.has(suffix);
  const lowerPath = path.toLowerCase();
  const stageBadge = lowerPath.endsWith('.plan.json')
    ? i18nT('artifactStage.stageAPlan')
    : lowerPath.endsWith('.prompt.md')
      ? i18nT('artifactStage.stageBPrompt')
      : '';
  const displayText = React.useMemo(() => {
    if (!text || suffix !== '.json') return text;
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  }, [text, suffix]);

  React.useEffect(() => {
    let alive = true;
    let blobUrl = '';
    setError('');
    setText('');
    setMeta(null);
    setRawUrl('');
    if (!path) return undefined;
    setLoading(true);
    void (async () => {
      try {
        if (isText) {
          const res = await workspaceApi.fileText(path);
          if (!alive) return;
          setText(res.text || '');
          setMeta({ size: res.size, truncated: res.truncated, chars: res.chars });
          return;
        }
        if (isImage || isVideo || isAudio) {
          const tok = await fetchSseToken().catch(() => '');
          const directUrl = workspaceApi.fileRawUrl(path, tok);
          try {
            const resp = await getApiClient().get(directUrl, { responseType: 'blob' });
            if (!alive) return;
            if (resp?.data instanceof Blob && typeof URL.createObjectURL === 'function') {
              blobUrl = URL.createObjectURL(resp.data);
              setRawUrl(blobUrl);
              return;
            }
          } catch {
            /* 无法用 Blob 时回退到带 token 的直链 */
          }
          if (alive) setRawUrl(directUrl);
        }
      } catch (e) {
        if (alive) setError((e as Error)?.message || i18nT('feat_copilot.k_d9f607a2'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [path, isText, isImage, isVideo, isAudio]);

  const openSystem = React.useCallback(async () => {
    try {
      await workspaceApi.reveal(path);
      setNote(i18nT('feat_copilot.k_5f2b0725'));
    } catch (e) {
      setNote(i18nT('residual.systemOpenFailed', { v0: (e as Error)?.message || i18nT('export.k_5f76edc5') }));
    }
  }, [path]);

  if (!path) {
    return <div className="p-3 text-caption text-on-surface-variant">{i18nT('feat_copilot.k_d0242549')}</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="artifact-viewer">
      <div className="shrink-0 border-b border-outline-variant/20 px-3 py-2">
        <div className="flex items-center gap-2 text-label-sm text-on-surface">
          <FileText className="h-3.5 w-3.5 text-primary" />
          <span className="truncate" data-testid="artifact-viewer-name">{basename(path)}</span>
          {stageBadge && (
            <span
              data-testid="artifact-stage-badge"
              className="shrink-0 rounded-cw-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary"
            >
              {stageBadge}
            </span>
          )}
          {meta && (
            <span className="shrink-0 text-caption text-on-surface-variant/60">
              {(meta.size / 1024).toFixed(1)} KB{meta.truncated ? i18nT('feat_copilot.k_f41bcecb', { v0: meta.chars }) : ''}
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="artifact-open-system"
            className="rounded-cw-xs border border-outline-variant/40 px-1.5 py-0.5 text-caption text-on-surface-variant hover:bg-surface-container cursor-pointer"
            onClick={() => void openSystem()}
          >
            <ExternalLink className="mr-0.5 inline h-3 w-3" />
            {i18nT('feat_copilot.k_f3ee4aa4')}
          </button>
          <button
            type="button"
            className="rounded-cw-xs border border-outline-variant/40 px-1.5 py-0.5 text-caption text-on-surface-variant hover:bg-surface-container cursor-pointer"
            onClick={() => { void navigator.clipboard?.writeText(path); setNote(i18nT('feat_copilot.k_8de2389a')); }}
          >
            <Copy className="mr-0.5 inline h-3 w-3" />
            {i18nT('feat_copilot.k_e0c29eae')}
          </button>
          <span className="truncate font-mono text-caption text-on-surface-variant/50" title={path}>
            {path}
          </span>
          {note && <span className="text-caption text-on-surface-variant/80">{note}</span>}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {loading && (
          <p className="flex items-center gap-1.5 text-caption text-on-surface-variant">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {i18nT('common.loading')}
          </p>
        )}
        {error && <p className="text-caption text-error">{error}</p>}

        {isText && !error && !loading && (
          isMarkdown ? (
            <div data-testid="artifact-viewer-text" className="text-body-sm">
              <Markdown text={text} />
            </div>
          ) : (
            <pre
              data-testid="artifact-viewer-text"
              className="whitespace-pre-wrap break-words font-mono text-caption text-on-surface-variant"
            >
              {displayText}
            </pre>
          )
        )}

        {isImage && rawUrl && (
          <img
            data-testid="artifact-viewer-image"
            src={rawUrl}
            alt={basename(path)}
            className="max-h-full max-w-full rounded-cw-sm object-contain"
          />
        )}

        {isVideo && rawUrl && (
          <video
            data-testid="artifact-viewer-video"
            src={rawUrl}
            controls
            className="max-h-full max-w-full rounded-cw-sm"
          />
        )}

        {isAudio && rawUrl && (
          <audio data-testid="artifact-viewer-audio" src={rawUrl} controls className="w-full" />
        )}

        {!isText && !isImage && !isVideo && !isAudio && !loading && (
          <p className={cn('text-caption text-on-surface-variant')}>
            {i18nT('feat_copilot.k_e655d0e5')}{suffix || i18nT('feat_copilot.k_a4e41956')}{i18nT('feat_copilot.k_718c5926')}
          </p>
        )}
      </div>
    </div>
  );
}
