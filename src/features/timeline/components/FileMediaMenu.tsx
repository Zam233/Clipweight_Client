/**
 * FileMediaMenu — 顶栏「文件与媒体」收纳菜单（WP-3.1）。
 *
 * 将原散落在 EditorToolbar 上的 9 个低频导入导出与代理按钮（SRT/EDL/JSON/音频转写/代理生成与切换）
 * 统一收纳进脱离 overflow 裁切的 AnchoredPortal 菜单中，让顶栏减负至 ≤12 个高频主控件。
 */
import { useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown, Download, FileJson, FileText, FileUp, Film, FolderOpen, Loader2, Mic, Puzzle, Upload,
} from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { AnchoredPortal } from '@/components/ui/AnchoredPortal';
import { Slot } from '@/features/plugins/Slot';
import { useSubtitleCapabilities } from '@/features/plugins/useSubtitleCapabilities';

export interface FileMediaMenuProps {
  disabled?: boolean;
  proxyMode: 'full' | 'proxy';
  proxyBusy: boolean;
  proxyNotice: string | null;
  onSrtImport: () => void;
  onSrtExport: () => void;
  onAudioTranscribe: () => void;
  onEdlImport: () => void;
  onEdlExport: () => void;
  onJsonImport: () => void;
  onJsonExport: () => void;
  onGenerateProxy: () => void;
  onToggleProxy: () => void;
}

export function FileMediaMenu({
  disabled = false,
  proxyMode,
  proxyBusy,
  proxyNotice,
  onSrtImport,
  onSrtExport,
  onAudioTranscribe,
  onEdlImport,
  onEdlExport,
  onJsonImport,
  onJsonExport,
  onGenerateProxy,
  onToggleProxy,
}: FileMediaMenuProps) {
  useTranslation();
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const subCaps = useSubtitleCapabilities();
  const canImportSub = subCaps.has('subtitle_import');
  const canExportSub = subCaps.has('subtitle_export');
  const canTranscribeSub = subCaps.has('subtitle_transcribe');
  const anySubMissing = subCaps.loaded && (!canImportSub || !canExportSub || !canTranscribeSub);

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div className="relative">
      <button
        ref={anchorRef}
        type="button"
        disabled={disabled}
        data-testid="file-media-menu-trigger"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-cw-xs text-caption transition-colors cursor-pointer disabled:opacity-40 ${
          open
            ? 'bg-primary/15 text-primary'
            : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
        }`}
      >
        <FolderOpen className="w-3.5 h-3.5" />
        <span className="hidden md:inline">{i18nT('feat_timeline.fileMediaMenu')}</span>
        {proxyMode === 'proxy' && (
          <span className="rounded-cw-xs bg-primary/20 px-1 text-[10px] font-mono text-primary">
            {i18nT('feat_timeline.k_9c66e33d')}
          </span>
        )}
        <ChevronDown className="w-3 h-3 opacity-70" />
      </button>

      <AnchoredPortal
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        align="left"
        width={248}
        estimatedHeight={380}
        testId="file-media-menu"
        ariaLabel={i18nT('feat_timeline.fileMediaMenu')}
      >
        <div className="p-1.5 space-y-1 text-label-sm">
          <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant/70">
            {i18nT('feat_timeline.menuGroupSubtitles')}
          </div>
          <MenuRow
            icon={<FileText className="w-3.5 h-3.5" />}
            label={i18nT('feat_timeline.k_374a575d')}
            disabled={!canImportSub}
            badge={!canImportSub ? i18nT('closeoutR3.pluginRequiredBadge') : undefined}
            onClick={() => run(onSrtImport)}
          />
          <MenuRow
            icon={<Download className="w-3.5 h-3.5" />}
            label={i18nT('feat_timeline.k_5e90e834')}
            disabled={!canExportSub}
            badge={!canExportSub ? i18nT('closeoutR3.pluginRequiredBadge') : undefined}
            onClick={() => run(onSrtExport)}
          />
          <MenuRow
            icon={<Mic className="w-3.5 h-3.5" />}
            label={i18nT('feat_timeline.k_ec279aa3')}
            disabled={!canTranscribeSub}
            badge={!canTranscribeSub ? i18nT('closeoutR3.pluginRequiredBadge') : undefined}
            onClick={() => run(onAudioTranscribe)}
          />
          <div className="px-1 pt-0.5">
            <Slot
              name="editor.toolbar"
              context={{ hasTimeline: true, clipKind: 'caption' }}
            />
          </div>
          {anySubMissing && (
            <Link
              to="/settings"
              onClick={() => setOpen(false)}
              data-testid="subtitle-plugin-guide-link"
              className="flex items-center gap-1.5 rounded-cw-xs bg-warning/10 px-2 py-1 text-[11px] text-warning hover:bg-warning/15"
            >
              <Puzzle className="w-3 h-3 shrink-0" />
              <span className="truncate">{i18nT('closeoutR3.enableSubtitlePlugin')}</span>
            </Link>
          )}

          <div className="my-1 border-t border-outline-variant/25" />
          <div className="px-2 pt-0.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant/70">
            {i18nT('feat_timeline.menuGroupExchange')}
          </div>
          <MenuRow icon={<FileUp className="w-3.5 h-3.5" />} label={i18nT('feat_timeline.k_04a67800')} onClick={() => run(onEdlImport)} />
          <MenuRow icon={<Download className="w-3.5 h-3.5" />} label={i18nT('feat_timeline.k_6efd3785')} onClick={() => run(onEdlExport)} />
          <MenuRow icon={<Upload className="w-3.5 h-3.5" />} label={i18nT('feat_timeline.k_2f6bc0c6')} onClick={() => run(onJsonImport)} />
          <MenuRow icon={<FileJson className="w-3.5 h-3.5" />} label={i18nT('feat_timeline.k_78aee1cd')} onClick={() => run(onJsonExport)} />

          <div className="my-1 border-t border-outline-variant/25" />
          <div className="px-2 pt-0.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-on-surface-variant/70">
            {i18nT('feat_timeline.menuGroupProxy')}
          </div>
          <MenuRow
            icon={proxyBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Film className="w-3.5 h-3.5" />}
            label={i18nT('admin_videoEditor.k_0189e4ae')}
            disabled={proxyBusy}
            onClick={() => run(onGenerateProxy)}
          />
          <MenuRow
            icon={proxyBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Film className="w-3.5 h-3.5 text-primary" />}
            label={proxyMode === 'full' ? i18nT('feat_timeline.k_736f65be') : i18nT('feat_timeline.k_faddd8a9')}
            ariaLabel={i18nT('feat_timeline.k_5e0f6f5d')}
            badge={proxyMode === 'full' ? i18nT('feat_timeline.k_51d53273') : i18nT('feat_timeline.k_9c66e33d')}
            disabled={proxyBusy}
            onClick={() => run(onToggleProxy)}
          />
          {proxyNotice && (
            <p className="px-2 py-1 text-caption text-on-surface-variant/80 leading-snug">
              {proxyNotice}
            </p>
          )}
        </div>
      </AnchoredPortal>
    </div>
  );
}

function MenuRow({
  icon,
  label,
  ariaLabel,
  badge,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  ariaLabel?: string;
  badge?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel ?? label}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-cw-xs px-2 py-1.5 text-left text-on-surface hover:bg-surface-container-high disabled:opacity-40 transition-colors cursor-pointer"
    >
      <span className="shrink-0 text-on-surface-variant">{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {badge && (
        <span className="rounded-cw-xs bg-surface-container px-1.5 py-0.5 font-mono text-[10px] text-primary">
          {badge}
        </span>
      )}
    </button>
  );
}
