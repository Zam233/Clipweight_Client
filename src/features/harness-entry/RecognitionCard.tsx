import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Music,
  Play,
  RotateCw,
  X,
} from 'lucide-react';
import { asText, textList } from '@/lib/render';
import type { HarnessAsset } from '@/types/harnessEntry';

interface RecognitionCardProps {
  asset: HarnessAsset;
  onRemove: (id: string) => void;
  onRetry?: (asset: HarnessAsset) => void;
}

function fmtDuration(sec?: number): string {
  const s = typeof sec === 'number' && Number.isFinite(sec) ? sec : 0;
  if (s <= 0) return '';
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

function fmtSize(bytes?: number): string {
  const n = typeof bytes === 'number' && Number.isFinite(bytes) ? bytes : 0;
  if (n <= 0) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** 单素材多模态识别回显卡片：缩略图预览 / 语义状态色 / 口播感知徽标 / 视觉摘要 / 时间码转写抽屉。 */
export function RecognitionCard({ asset, onRemove, onRetry }: RecognitionCardProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const rec = asset.recognition ?? null;
  const probe = rec?.probe ?? null;
  const audio = rec?.audio ?? null;
  const vision = rec?.vision ?? null;
  const video = rec?.video ?? null;
  const status = asset.status || rec?.status || 'pending';
  const kind = asText(asset.kind || rec?.media_kind || '');
  const durationText = fmtDuration(probe?.duration_sec);
  const dim = probe && probe.width && probe.height ? `${probe.width}×${probe.height}` : '';
  const sizeText = fmtSize(asset.size);
  const tags = textList(vision?.tags);
  const segments = Array.isArray(audio?.segments) ? audio.segments : [];
  const transcript = asText(audio?.transcript);
  const silences = Array.isArray(audio?.silences) ? audio.silences.length : 0;
  const cuts = Array.isArray(video?.scene_cuts_sec) ? video.scene_cuts_sec.length : 0;
  const hasSpeech = audio?.has_speech === true;
  const sources = Object.entries(rec?.sources ?? {}).map(([k, v]) => `${asText(k)}=${asText(v)}`);

  const isWorking = status === 'uploading' || status === 'pending' || status === 'running';
  const statusLabel =
    status === 'ready'
      ? t('harnessEntry.statusReady')
      : status === 'partial'
        ? t('harnessEntry.statusPartial')
        : status === 'failed'
          ? t('harnessEntry.statusFailed')
          : status === 'uploading'
            ? t('harnessEntry.statusUploading')
            : t('harnessEntry.statusPending');

  const statusTone =
    status === 'ready'
      ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
      : status === 'partial'
        ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25'
        : status === 'failed'
          ? 'bg-error/12 text-error border-error/30'
          : 'bg-primary/10 text-primary border-primary/25';

  return (
    <div
      data-testid={`harness-recognition-card-${asset.id}`}
      className="rounded-cw-md border border-outline-variant/35 bg-surface-container/75 p-3 space-y-2 transition-colors hover:border-outline-variant/60"
    >
      <div className="flex items-start gap-3">
        {/* 左侧 3:2 本地缩略图 / 媒体图标底板 */}
        <div className="relative w-[78px] h-[52px] shrink-0 rounded-cw-sm overflow-hidden border border-outline-variant/25 bg-surface-container-high flex items-center justify-center">
          {asset.previewUrl && kind === 'image' ? (
            <img
              src={asset.previewUrl}
              alt={asset.fileName}
              className="w-full h-full object-cover"
            />
          ) : asset.previewUrl && kind === 'video' ? (
            <>
              <video
                src={asset.previewUrl}
                muted
                playsInline
                preload="metadata"
                className="w-full h-full object-cover"
              />
              <span className="absolute bottom-1 right-1 w-4 h-4 rounded-full bg-surface/80 text-on-surface flex items-center justify-center">
                <Play className="w-2.5 h-2.5 fill-current" />
              </span>
            </>
          ) : kind === 'audio' ? (
            <div className="w-full h-full flex items-center justify-center bg-track-audio/15 text-track-audio">
              <Music className="w-5 h-5" />
            </div>
          ) : kind === 'image' ? (
            <div className="w-full h-full flex items-center justify-center bg-track-image/15 text-track-image">
              <ImageIcon className="w-5 h-5" />
            </div>
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-track-video/15 text-track-video">
              <Film className="w-5 h-5" />
            </div>
          )}
        </div>

        {/* 主体信息 */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[13px] font-semibold text-on-surface truncate max-w-[260px]">
              {asset.fileName}
            </span>
            {kind && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant border border-outline-variant/20">
                {kind}
              </span>
            )}
            <span
              data-testid={`harness-recognition-status-${asset.id}`}
              className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border ${statusTone}`}
            >
              {isWorking ? (
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
              ) : status === 'ready' ? (
                <CheckCircle2 className="w-2.5 h-2.5" />
              ) : status === 'failed' ? (
                <AlertCircle className="w-2.5 h-2.5" />
              ) : null}
              <span>{statusLabel}</span>
            </span>
            {hasSpeech && (
              <span
                data-testid={`harness-speech-badge-${asset.id}`}
                className="inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25"
              >
                <Mic className="w-2.5 h-2.5" />
                <span>{t('harnessEntry.speechDetectedBadge')}</span>
              </span>
            )}
          </div>

          <div className="text-[11px] text-on-surface-variant mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
            {durationText && (
              <span data-testid={`harness-duration-${asset.id}`}>
                {t('harnessEntry.durationValue', { v0: durationText })}
              </span>
            )}
            {dim && <span className="font-mono">{dim}</span>}
            {sizeText && <span className="font-mono opacity-80">{sizeText}</span>}
            {asset.error && <span className="text-error">{asText(asset.error)}</span>}
            {rec?.error && <span className="text-error">{asText(rec.error)}</span>}
          </div>

          {isWorking && (
            <div className="mt-1.5 h-1 w-full rounded-full bg-surface-container-high overflow-hidden">
              <div className="h-full w-2/3 rounded-full bg-primary/70 animate-pulse" />
            </div>
          )}
        </div>

        {/* 右侧操作 */}
        <div className="flex items-center gap-1.5 shrink-0">
          {(status === 'failed' || status === 'partial') && onRetry && (
            <button
              type="button"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-cw-xs text-[11px] font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer"
              onClick={() => onRetry(asset)}
            >
              <RotateCw className="w-3 h-3" />
              <span>{t('harnessEntry.retryRecognize')}</span>
            </button>
          )}
          <button
            type="button"
            className="p-1 rounded-cw-xs text-on-surface-variant hover:text-error hover:bg-error/10 transition-colors cursor-pointer"
            onClick={() => onRemove(asset.id)}
            aria-label={t('harnessEntry.removeAsset', { v0: asset.fileName })}
            title={t('harnessEntry.remove')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {vision && (
        <div className="rounded-cw-sm bg-surface/65 border border-outline-variant/20 px-2.5 py-2 text-[11px] text-on-surface-variant space-y-1.5">
          <p className="leading-relaxed">{asText(vision.summary) || t('harnessEntry.visionNoSummary')}</p>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tags.map((tag, i) => (
                <span
                  key={i}
                  className="px-1.5 py-0.5 rounded bg-surface-container-high text-[10px] text-on-surface-variant"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {(transcript || segments.length > 0) && (
        <div className="text-[11px] text-on-surface-variant space-y-1.5">
          <p
            data-testid={`harness-transcript-preview-${asset.id}`}
            className="line-clamp-2 text-on-surface/85"
          >
            {transcript.slice(0, 200)}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {silences > 0 && (
              <span data-testid={`harness-silences-${asset.id}`}>
                {t('harnessEntry.silenceCount', { v0: silences })}
              </span>
            )}
            {cuts > 0 && (
              <span data-testid={`harness-scene-cuts-${asset.id}`}>
                {t('harnessEntry.sceneCutCount', { v0: cuts })}
              </span>
            )}
            {segments.length > 0 && (
              <span>{t('harnessEntry.segmentCount', { v0: segments.length })}</span>
            )}
            {segments.length > 0 && (
              <button
                type="button"
                className="text-primary font-medium hover:underline cursor-pointer"
                data-testid={`harness-transcript-toggle-${asset.id}`}
                onClick={() => setExpanded((v) => !v)}
              >
                {expanded ? t('harnessEntry.collapseTranscript') : t('harnessEntry.expandTranscript')}
              </button>
            )}
          </div>
          {expanded && segments.length > 0 && (
            <ul className="mt-1 max-h-44 overflow-y-auto space-y-1 rounded-cw-sm bg-surface/75 border border-outline-variant/25 p-2">
              {segments.map((seg, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-[10px] text-on-surface-variant/75 shrink-0 pt-0.5">
                    {fmtDuration(seg.start_sec)}–{fmtDuration(seg.end_sec)}
                  </span>
                  <span className="text-on-surface">{asText(seg.text)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {sources.length > 0 && (
        <div className="text-[10px] font-mono text-on-surface-variant/55 flex flex-wrap gap-x-2">
          {sources.map((s, i) => (
            <span key={i} data-testid={`harness-source-${asset.id}`}>
              {s}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
