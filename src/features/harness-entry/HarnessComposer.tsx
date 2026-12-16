import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  ArrowUp,
  Check,
  ChevronDown,
  FolderKanban,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Slot } from '@/features/plugins/Slot';
import { asText } from '@/lib/render';

export interface MaterialSourceOption {
  id: string;
  name: string;
}

export interface HarnessComposerProps {
  intakeText: string;
  onIntakeTextChange: (value: string) => void;
  onFiles: (files: FileList | File[] | null) => void;
  onStart: () => void;
  uploading: boolean;
  preparing: boolean;
  starting: boolean;
  canStart: boolean;
  materialSources: MaterialSourceOption[];
  selectedMaterialIds: string[];
  onToggleMaterial: (sourceId: string) => void;
  dubOptionSources: Record<string, Array<{ value: string; label: string }>>;
  voicesCount: number;
  selectedVoiceLabel: string;
  uploadedDubName: string;
  onDubValuesChange: (vals: Record<string, unknown>) => void;
  dubUploading: boolean;
  dubReceipt: string;
  dubError: string;
  detectedSpeechNames: string[];
  hasRecognizingAssets: boolean;
  ttsManualOverride: boolean;
  onToggleTtsOverride: () => void;
}

/**
 * 居中旗舰多模态创作框：
 * - 支持全区拖放 + 剪贴板粘贴文件 + Ctrl/Cmd+Enter 启动
 * - 底部内嵌 3 个紧凑工具入口（[+] 上传资源 / 素材库多选弹层 / TTS 配音插件弹层）+ [↑ 发送]
 * - 自动联动 Harness 口播识别结果：检测到口播原声时自动提示免配音，同时允许手动覆盖
 */
export function HarnessComposer({
  intakeText,
  onIntakeTextChange,
  onFiles,
  onStart,
  uploading,
  preparing,
  starting,
  canStart,
  materialSources,
  selectedMaterialIds,
  onToggleMaterial,
  dubOptionSources,
  voicesCount,
  selectedVoiceLabel,
  uploadedDubName,
  onDubValuesChange,
  dubUploading,
  dubReceipt,
  dubError,
  detectedSpeechNames,
  hasRecognizingAssets,
  ttsManualOverride,
  onToggleTtsOverride,
}: HarnessComposerProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [openPanel, setOpenPanel] = useState<'none' | 'materials' | 'tts'>('none');

  const hasDetectedSpeech = detectedSpeechNames.length > 0;
  const ttsAutoSuppressed = hasDetectedSpeech && !ttsManualOverride && !uploadedDubName;

  // 点击外部或按 Escape 关闭悬浮弹层
  useEffect(() => {
    if (openPanel === 'none') return;
    const handlePointerDown = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenPanel('none');
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPanel('none');
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openPanel]);

  const ttsPillText = ttsAutoSuppressed
    ? t('harnessEntry.ttsAutoSkipped')
    : uploadedDubName
      ? uploadedDubName
      : selectedVoiceLabel || t('harnessEntry.ttsButton');

  return (
    <section
      data-testid="harness-composer"
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepthRef.current += 1;
        if (e.dataTransfer?.types?.includes('Files')) setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDragging(false);
        if (e.dataTransfer?.files?.length) {
          onFiles(e.dataTransfer.files);
        }
      }}
      className={`relative w-full max-w-[780px] mx-auto rounded-cw-lg border transition-all duration-150 ${
        dragging
          ? 'border-primary bg-primary/8 ring-2 ring-primary/30'
          : 'border-outline-variant/45 bg-surface-container/85 shadow-sm focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15'
      }`}
    >
      {/* 全区拖拽高亮提示层 */}
      {dragging && (
        <div
          data-testid="harness-drop-overlay"
          className="pointer-events-none absolute inset-1.5 z-20 rounded-cw-md border-2 border-dashed border-primary bg-surface/85 backdrop-blur-[2px] flex flex-col items-center justify-center gap-1.5"
        >
          <Upload className="w-6 h-6 text-primary" />
          <span className="text-body-sm font-medium text-primary">{t('harnessEntry.dropHint')}</span>
        </div>
      )}

      <textarea
        data-testid="harness-intake-text"
        value={intakeText}
        onChange={(e) => onIntakeTextChange(e.target.value)}
        onPaste={(e) => {
          const files = e.clipboardData?.files;
          if (files && files.length > 0) {
            e.preventDefault();
            onFiles(files);
          }
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !starting && !uploading && !preparing) {
            e.preventDefault();
            onStart();
          }
        }}
        placeholder={t('harnessEntry.heroPlaceholder')}
        rows={4}
        className="w-full min-h-[112px] max-h-[260px] resize-y bg-transparent px-4 pt-4 pb-2 text-body text-on-surface placeholder:text-on-surface-variant/65 !outline-none focus:!outline-none focus-visible:!outline-none focus-visible:ring-0"
      />

      {/* 底部内嵌一体化工具栏 */}
      <div
        ref={toolbarRef}
        data-testid="harness-config-bar"
        className="relative flex items-center justify-between gap-2 px-3 pb-3 pt-1.5 border-t border-outline-variant/20 flex-wrap"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <input
            ref={fileInputRef}
            data-testid="harness-file-input"
            type="file"
            multiple
            accept="video/*,audio/*,image/*"
            className="hidden"
            onChange={(e) => {
              onFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {/* 1. [+] 上传资源 */}
          <button
            type="button"
            data-testid="harness-upload-btn"
            disabled={uploading || preparing}
            title={t('harnessEntry.uploadTooltip')}
            aria-label={t('harnessEntry.addFiles')}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center w-9 h-9 rounded-cw-sm border border-outline-variant/40 bg-surface text-on-surface hover:border-primary/50 hover:bg-surface-container-high disabled:opacity-50 transition-colors cursor-pointer"
          >
            {uploading || preparing ? (
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
          </button>

          {/* 2. 选择素材库 Popover 触发器 */}
          <div className="relative">
            <button
              type="button"
              data-testid="harness-materials-trigger"
              aria-expanded={openPanel === 'materials'}
              title={t('harnessEntry.materialsTooltip')}
              onClick={() => setOpenPanel((p) => (p === 'materials' ? 'none' : 'materials'))}
              className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-cw-sm border text-caption font-medium transition-colors cursor-pointer ${
                selectedMaterialIds.length > 0 || openPanel === 'materials'
                  ? 'border-primary/55 bg-primary/10 text-primary'
                  : 'border-outline-variant/40 bg-surface text-on-surface-variant hover:text-on-surface hover:border-outline'
              }`}
            >
              <FolderKanban className="w-3.5 h-3.5 shrink-0" />
              <span className="text-[12px]">
                {selectedMaterialIds.length > 0
                  ? t('harnessEntry.materialsSelected', { v0: selectedMaterialIds.length })
                  : t('harnessEntry.materialsButton')}
              </span>
            </button>

            {/* 素材库多选浮层（常驻 DOM + hidden 切换，保持状态与测试可访问性稳定） */}
            <div
              data-testid="harness-materials-popover"
              hidden={openPanel !== 'materials'}
              className="absolute left-0 top-full mt-2 z-30 w-72 rounded-cw-md border border-outline-variant/45 bg-surface-container shadow-lg p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-on-surface">
                  {t('harnessEntry.materialsLabel')}
                </span>
                <Link
                  to="/plugins"
                  className="text-[11px] text-primary hover:underline"
                >
                  {t('harnessEntry.goPlugins')}
                </Link>
              </div>
              {materialSources.length === 0 ? (
                <p className="text-[11px] text-on-surface-variant/80 py-1">
                  {t('harnessEntry.materialsEmptyHint')}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5" data-testid="harness-material-picker">
                  {materialSources.map((src) => {
                    const checked = selectedMaterialIds.includes(src.id);
                    return (
                      <label
                        key={src.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-cw-sm border text-[12px] transition-colors cursor-pointer select-none ${
                          checked
                            ? 'border-primary/60 bg-primary/12 text-primary font-medium'
                            : 'border-outline-variant/35 bg-surface text-on-surface-variant hover:border-primary/40 hover:text-on-surface'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleMaterial(src.id)}
                          className="sr-only"
                        />
                        {checked && <Check className="w-3 h-3 shrink-0" />}
                        <span className="truncate max-w-[180px]">{asText(src.name)}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 3. 选择 TTS 配音 Popover 触发器（不变量 #25 + Harness 口播自动感知） */}
          <div className="relative">
            <button
              type="button"
              data-testid="harness-tts-trigger"
              aria-expanded={openPanel === 'tts'}
              title={
                ttsAutoSuppressed
                  ? t('harnessEntry.ttsAutoSkippedTitle')
                  : t('harnessEntry.ttsTooltip')
              }
              onClick={() => setOpenPanel((p) => (p === 'tts' ? 'none' : 'tts'))}
              className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-cw-sm border text-[12px] font-medium transition-colors cursor-pointer ${
                ttsAutoSuppressed
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : openPanel === 'tts' || selectedVoiceLabel || uploadedDubName
                    ? 'border-primary/55 bg-primary/10 text-primary'
                    : 'border-outline-variant/40 bg-surface text-on-surface-variant hover:text-on-surface hover:border-outline'
              }`}
            >
              {ttsAutoSuppressed ? (
                <MicOff className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Mic className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate max-w-[160px]">{ttsPillText}</span>
              {hasRecognizingAssets && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse shrink-0"
                  aria-hidden="true"
                />
              )}
              <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
            </button>

            {/* TTS 配音插件浮层（常驻挂载保持 create.dub 控件状态不丢失） */}
            <div
              data-testid="harness-tts-popover"
              hidden={openPanel !== 'tts'}
              className="absolute left-0 top-full mt-2 z-30 w-80 max-w-[calc(100vw-32px)] rounded-cw-md border border-outline-variant/45 bg-surface-container shadow-lg p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-on-surface">
                  {t('harnessEntry.ttsLabel')}
                </span>
                <Link to="/voice" className="text-[11px] text-primary hover:underline">
                  {t('harnessEntry.goVoiceLibrary')} →
                </Link>
              </div>

              {/* Harness 自动口播感知提示条 */}
              {hasDetectedSpeech && (
                <div
                  data-testid="harness-tts-speech-banner"
                  className="rounded-cw-sm border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 space-y-1.5"
                >
                  <div className="flex items-start gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {detectedSpeechNames.length === 1
                        ? t('harnessEntry.ttsSpeechBanner', { v0: detectedSpeechNames[0] })
                        : t('harnessEntry.ttsSpeechBannerMulti', {
                            v0: detectedSpeechNames.length,
                          })}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="harness-tts-override-toggle"
                    onClick={onToggleTtsOverride}
                    className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                  >
                    {ttsManualOverride
                      ? t('harnessEntry.ttsOverrideRestore')
                      : t('harnessEntry.ttsOverrideEnable')}
                  </button>
                </div>
              )}

              {/* 严守不变量 #25：配音控件 100% 归属 create.dub 插件槽 */}
              <div className={ttsAutoSuppressed ? 'opacity-55 transition-opacity' : ''}>
                <Slot
                  name="create.dub"
                  context={{ backendOnline: true, hasTimeline: false }}
                  optionSources={dubOptionSources}
                  fallback={
                    <p className="text-[11px] text-on-surface-variant/75">
                      {t('harnessEntry.ttsFallback')}
                    </p>
                  }
                  onValuesChange={onDubValuesChange}
                />
              </div>

              {voicesCount === 0 && (
                <div className="flex items-center justify-between rounded-cw-sm bg-surface px-2.5 py-1.5 border border-outline-variant/25 text-[11px] text-on-surface-variant">
                  <span>{t('harnessEntry.ttsNoVoicesHint')}</span>
                  <Link to="/voice" className="text-primary font-medium hover:underline">
                    {t('harnessEntry.goVoiceLibrary')} →
                  </Link>
                </div>
              )}

              {(dubUploading || dubReceipt || dubError) && (
                <p
                  data-testid="harness-dub-receipt"
                  className={`rounded-cw-sm px-2.5 py-1.5 text-[11px] border ${
                    dubError
                      ? 'border-error/40 bg-error/10 text-error'
                      : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {dubUploading
                    ? t('harnessEntry.dubUploading')
                    : dubError
                      ? t('harnessEntry.dubUploadFailed', { v0: dubError })
                      : dubReceipt}
                </p>
              )}
            </div>
          </div>

          {preparing && (
            <span className="text-[11px] text-on-surface-variant ml-1">
              {t('harnessEntry.workspacePreparing')}
            </span>
          )}
        </div>

        {/* 右侧：快捷键提示 + [↑ 发送] 启动按钮 */}
        <div className="flex items-center gap-2.5">
          <span className="hidden sm:inline text-[11px] font-mono text-on-surface-variant/55 select-none">
            {t('harnessEntry.shortcutHint')}
          </span>
          <button
            type="button"
            data-testid="harness-start"
            disabled={starting || uploading || preparing}
            onClick={onStart}
            className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-cw-sm text-[13px] font-semibold transition-all cursor-pointer disabled:opacity-50 ${
              canStart
                ? 'bg-primary text-on-primary hover:brightness-110 shadow-sm'
                : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {starting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ArrowUp className="w-3.5 h-3.5 stroke-[2.5]" />
            )}
            <span>{starting ? t('harnessEntry.starting') : t('harnessEntry.send')}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
