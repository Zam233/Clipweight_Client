import { useState } from 'react';
import { useTranslation } from 'react-i18next';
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

/** 单素材识别回显卡片：状态 / probe / 视觉摘要 / 转写稿展开 / 静音与镜头切点 / 重试与移除。 */
export function RecognitionCard({ asset, onRemove, onRetry }: RecognitionCardProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const rec = asset.recognition ?? null;
  const probe = rec?.probe ?? null;
  const audio = rec?.audio ?? null;
  const vision = rec?.vision ?? null;
  const video = rec?.video ?? null;
  const status = asset.status || rec?.status || 'pending';
  const durationText = fmtDuration(probe?.duration_sec);
  const dim = probe && probe.width && probe.height ? `${probe.width}×${probe.height}` : '';
  const tags = textList(vision?.tags);
  const segments = Array.isArray(audio?.segments) ? audio.segments : [];
  const transcript = asText(audio?.transcript);
  const silences = Array.isArray(audio?.silences) ? audio.silences.length : 0;
  const cuts = Array.isArray(video?.scene_cuts_sec) ? video.scene_cuts_sec.length : 0;
  const sources = Object.entries(rec?.sources ?? {}).map(([k, v]) => `${asText(k)}=${asText(v)}`);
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

  return (
    <div
      data-testid={`harness-recognition-card-${asset.id}`}
      className="rounded-cw-md border border-outline-variant/30 bg-surface-container/60 p-3 space-y-2"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-body-sm font-semibold text-on-surface truncate">{asset.fileName}</span>
            <span className="text-caption px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant">
              {asText(asset.kind || rec?.media_kind || '')}
            </span>
            <span
              data-testid={`harness-recognition-status-${asset.id}`}
              className="text-caption px-1.5 py-0.5 rounded bg-primary/10 text-primary"
            >
              {statusLabel}
            </span>
          </div>
          <div className="text-caption text-on-surface-variant mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {durationText && (
              <span data-testid={`harness-duration-${asset.id}`}>
                {t('harnessEntry.durationValue', { v0: durationText })}
              </span>
            )}
            {dim && <span>{dim}</span>}
            {asset.error && <span className="text-error">{asText(asset.error)}</span>}
            {rec?.error && <span className="text-error">{asText(rec.error)}</span>}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {(status === 'failed' || status === 'partial') && onRetry && (
            <button
              type="button"
              className="text-caption text-primary cursor-pointer"
              onClick={() => onRetry(asset)}
            >
              {t('harnessEntry.retryRecognize')}
            </button>
          )}
          <button
            type="button"
            className="text-caption text-on-surface-variant cursor-pointer"
            onClick={() => onRemove(asset.id)}
            aria-label={t('harnessEntry.removeAsset', { v0: asset.fileName })}
          >
            {t('harnessEntry.remove')}
          </button>
        </div>
      </div>

      {vision && (
        <div className="text-caption text-on-surface-variant space-y-1">
          <p>{asText(vision.summary) || t('harnessEntry.visionNoSummary')}</p>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tags.map((tag, i) => (
                <span key={i} className="px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {(transcript || segments.length > 0) && (
        <div className="text-caption text-on-surface-variant space-y-1">
          <p data-testid={`harness-transcript-preview-${asset.id}`} className="line-clamp-2">
            {transcript.slice(0, 200)}
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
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
                className="text-primary cursor-pointer"
                data-testid={`harness-transcript-toggle-${asset.id}`}
                onClick={() => setExpanded((v) => !v)}
              >
                {expanded ? t('harnessEntry.collapseTranscript') : t('harnessEntry.expandTranscript')}
              </button>
            )}
          </div>
          {expanded && segments.length > 0 && (
            <ul className="mt-1 max-h-48 overflow-y-auto space-y-1 border-t border-outline-variant/20 pt-1">
              {segments.map((seg, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-on-surface-variant/70 shrink-0">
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
        <div className="text-[10px] text-on-surface-variant/70 flex flex-wrap gap-x-2">
          {sources.map((s, i) => (
            <span key={i} data-testid={`harness-source-${asset.id}`}>{s}</span>
          ))}
        </div>
      )}
    </div>
  );
}
