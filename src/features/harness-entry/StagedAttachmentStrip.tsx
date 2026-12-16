import { useTranslation } from 'react-i18next';
import { FileAudio, FileImage, FileVideo, Film, Sparkles, X } from 'lucide-react';
import { asText } from '@/lib/render';
import type { StagedHarnessFile } from '@/types/harnessEntry';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export interface StagedAttachmentStripProps {
  files: StagedHarnessFile[];
  disabled?: boolean;
  onRemove: (id: string) => void;
}

/**
 * `/create` 纯本地暂存附件条（2026-12-16 真 Harness 重构）：
 * 选文件/拖放/粘贴仅在本地展示缩略图与元信息，不发网络请求；
 * 点击「发送」后由主 Agent Harness 统一接管多模态识别与口播判断。
 */
export function StagedAttachmentStrip({
  files,
  disabled = false,
  onRemove,
}: StagedAttachmentStripProps) {
  const { t } = useTranslation();

  if (files.length === 0) return null;

  return (
    <section
      data-testid="harness-staged-list"
      className="w-full max-w-[780px] mx-auto space-y-2"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap px-0.5 text-[11px] text-on-surface-variant">
        <span className="font-semibold text-on-surface">
          {t('harnessEntry.stagedSummary', { v0: files.length })}
        </span>
        <span
          data-testid="harness-agent-deferred-hint"
          className="inline-flex items-center gap-1 text-primary/90"
        >
          <Sparkles className="w-3 h-3 shrink-0" />
          <span>{t('harnessEntry.stagedDeferredHint')}</span>
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {files.map((item) => {
          const Icon =
            item.kind === 'video'
              ? FileVideo
              : item.kind === 'audio'
                ? FileAudio
                : item.kind === 'image'
                  ? FileImage
                  : Film;
          return (
            <div
              key={item.id}
              data-testid={`staged-file-${item.id}`}
              className="group flex items-center gap-2.5 p-2 rounded-cw-md border border-outline-variant/40 bg-surface-container/75 hover:border-outline-variant/75 transition-colors"
            >
              {/* 本地缩略图 / 图标 */}
              <div className="relative w-14 h-10 rounded-cw-sm overflow-hidden shrink-0 bg-surface-container-high border border-outline-variant/25 flex items-center justify-center">
                {item.previewUrl && item.kind === 'image' ? (
                  <img
                    src={item.previewUrl}
                    alt={asText(item.fileName)}
                    className="w-full h-full object-cover"
                  />
                ) : item.previewUrl && item.kind === 'video' ? (
                  <video
                    src={item.previewUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Icon className="w-4 h-4 text-on-surface-variant" />
                )}
              </div>

              {/* 文件名 + 体积 + 类型 */}
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-[12px] font-medium text-on-surface truncate">
                  {asText(item.fileName)}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-on-surface-variant">
                  <span className="uppercase px-1 py-0.2 rounded bg-surface border border-outline-variant/30">
                    {t(`harnessEntry.mediaKind.${item.kind}`, { defaultValue: item.kind })}
                  </span>
                  <span>{formatBytes(item.size)}</span>
                  <span className="opacity-65">· {t('harnessEntry.stagedPendingAgent')}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={disabled}
                aria-label={t('harnessEntry.remove')}
                onClick={() => onRemove(item.id)}
                className="p-1 rounded-cw-sm text-on-surface-variant hover:text-error hover:bg-error/10 disabled:opacity-40 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
