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
  Plus,
  Sparkles,
  Upload,
  UserRound,
} from 'lucide-react';
import { Slot } from '@/features/plugins/Slot';
import { asText } from '@/lib/render';

export interface MaterialSourceOption {
  id: string;
  name: string;
}

export interface PersonaChipOption {
  persona_id: string;
  persona_name: string;
  positioning?: string;
}

export interface HarnessComposerProps {
  intakeText: string;
  onIntakeTextChange: (value: string) => void;
  onFiles: (files: FileList | File[] | null) => void;
  onStart: () => void;
  starting: boolean;
  sendingLabel?: string;
  canStart: boolean;
  materialSources: MaterialSourceOption[];
  selectedMaterialIds: string[];
  onToggleMaterial: (sourceId: string) => void;
  dubOptionSources: Record<string, Array<{ value: string; label: string }>>;
  voicesCount: number;
  selectedVoiceLabel: string;
  stagedDubName: string;
  onDubValuesChange: (vals: Record<string, unknown>) => void;
  ttsMode: 'auto' | 'force_tts';
  onTtsModeChange: (mode: 'auto' | 'force_tts') => void;
  personas?: PersonaChipOption[];
  selectedPersonaId?: string;
  onSelectPersona?: (personaId: string) => void;
}

/**
 * 居中旗舰多模态创作框（2026-12-16 真 Harness 重构）：
 * - 全区拖放 + 剪贴板粘贴文件 + Ctrl/Cmd+Enter 启动
 * - 选文件 / 选配音文件均纯本地暂存（零提前建库/上传/识别）
 * - 配音弹层严守不变量 #25（<Slot name="create.dub" />），只采集用户配音偏好，
 *   点击「发送」后由主 Agent 自主识别口播原声并决定是否免配音。
 */
export function HarnessComposer({
  intakeText,
  onIntakeTextChange,
  onFiles,
  onStart,
  starting,
  sendingLabel,
  canStart,
  materialSources,
  selectedMaterialIds,
  onToggleMaterial,
  dubOptionSources,
  voicesCount,
  selectedVoiceLabel,
  stagedDubName,
  onDubValuesChange,
  ttsMode,
  onTtsModeChange,
  personas = [],
  selectedPersonaId = 'default',
  onSelectPersona,
}: HarnessComposerProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [openPanel, setOpenPanel] = useState<'none' | 'materials' | 'tts' | 'persona'>('none');

  const activePersona =
    selectedPersonaId && selectedPersonaId !== 'default'
      ? personas.find((p) => p.persona_id === selectedPersonaId)
      : null;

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

  const ttsPillText = stagedDubName
    ? stagedDubName
    : selectedVoiceLabel
      ? selectedVoiceLabel
      : ttsMode === 'force_tts'
        ? t('harnessEntry.ttsForceShort')
        : t('harnessEntry.ttsSmartButton');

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
        disabled={starting}
        onChange={(e) => onIntakeTextChange(e.target.value)}
        onPaste={(e) => {
          const files = e.clipboardData?.files;
          if (files && files.length > 0) {
            e.preventDefault();
            onFiles(files);
          }
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !starting) {
            e.preventDefault();
            onStart();
          }
        }}
        placeholder={t('harnessEntry.heroPlaceholder')}
        rows={4}
        className="w-full min-h-[112px] max-h-[260px] resize-y bg-transparent px-4 pt-4 pb-2 text-body text-on-surface placeholder:text-on-surface-variant/65 !outline-none focus:!outline-none focus-visible:!outline-none focus-visible:ring-0 disabled:opacity-60"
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

          {/* 1. [+] 添加本地素材（纯本地暂存） */}
          <button
            type="button"
            data-testid="harness-upload-btn"
            disabled={starting}
            title={t('harnessEntry.uploadTooltip')}
            aria-label={t('harnessEntry.addFiles')}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center w-9 h-9 rounded-cw-sm border border-outline-variant/40 bg-surface text-on-surface hover:border-primary/50 hover:bg-surface-container-high disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>

          {/* 2. 选择素材库 Popover 触发器 */}
          <div className="relative">
            <button
              type="button"
              data-testid="harness-materials-trigger"
              disabled={starting}
              aria-expanded={openPanel === 'materials'}
              title={t('harnessEntry.materialsTooltip')}
              onClick={() => setOpenPanel((p) => (p === 'materials' ? 'none' : 'materials'))}
              className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-cw-sm border text-caption font-medium transition-colors cursor-pointer disabled:opacity-50 ${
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

            <div
              data-testid="harness-materials-popover"
              hidden={openPanel !== 'materials'}
              className="absolute left-0 top-full mt-2 z-30 w-72 rounded-cw-md border border-outline-variant/45 bg-surface-container shadow-lg p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-on-surface">
                  {t('harnessEntry.materialsLabel')}
                </span>
                <Link to="/plugins" className="text-[11px] text-primary hover:underline">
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

          {/* 3. 选择 TTS 配音偏好 Popover 触发器（不变量 #25；发后由主 Agent 识别口播裁决） */}
          <div className="relative">
            <button
              type="button"
              data-testid="harness-tts-trigger"
              disabled={starting}
              aria-expanded={openPanel === 'tts'}
              title={t('harnessEntry.ttsTooltip')}
              onClick={() => setOpenPanel((p) => (p === 'tts' ? 'none' : 'tts'))}
              className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-cw-sm border text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                openPanel === 'tts' || selectedVoiceLabel || stagedDubName || ttsMode === 'force_tts'
                  ? 'border-primary/55 bg-primary/10 text-primary'
                  : 'border-outline-variant/40 bg-surface text-on-surface-variant hover:text-on-surface hover:border-outline'
              }`}
            >
              <Mic className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[160px]">{ttsPillText}</span>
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

              {/* 真 Harness 策略说明：点击发送后由主 Agent 识别口播自动裁决 */}
              <div
                data-testid="harness-tts-agent-policy-note"
                className="rounded-cw-sm border border-primary/25 bg-primary/6 px-2.5 py-2 space-y-2"
              >
                <div className="flex items-start gap-1.5 text-[11px] text-on-surface-variant">
                  <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-primary" />
                  <span>{t('harnessEntry.ttsAgentPolicyHint')}</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="harness-tts-mode-auto"
                    onClick={() => onTtsModeChange('auto')}
                    className={`px-2 py-1 rounded-cw-sm text-[11px] font-medium border transition-colors cursor-pointer ${
                      ttsMode === 'auto'
                        ? 'border-primary/60 bg-primary/15 text-primary'
                        : 'border-outline-variant/35 bg-surface text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {t('harnessEntry.ttsModeAuto')}
                  </button>
                  <button
                    type="button"
                    data-testid="harness-tts-mode-force"
                    onClick={() => onTtsModeChange('force_tts')}
                    className={`px-2 py-1 rounded-cw-sm text-[11px] font-medium border transition-colors cursor-pointer ${
                      ttsMode === 'force_tts'
                        ? 'border-primary/60 bg-primary/15 text-primary'
                        : 'border-outline-variant/35 bg-surface text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {t('harnessEntry.ttsModeForce')}
                  </button>
                </div>
              </div>

              {/* 严守不变量 #25：配音控件 100% 归属 create.dub 插件槽 */}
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

              {voicesCount === 0 && (
                <div className="flex items-center justify-between rounded-cw-sm bg-surface px-2.5 py-1.5 border border-outline-variant/25 text-[11px] text-on-surface-variant">
                  <span>{t('harnessEntry.ttsNoVoicesHint')}</span>
                  <Link to="/voice" className="text-primary font-medium hover:underline">
                    {t('harnessEntry.goVoiceLibrary')} →
                  </Link>
                </div>
              )}

              {stagedDubName && (
                <p
                  data-testid="harness-dub-receipt"
                  className="rounded-cw-sm px-2.5 py-1.5 text-[11px] border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                >
                  {t('harnessEntry.dubStaged', { v0: stagedDubName })}
                </p>
              )}
            </div>
          </div>

          {/* 4. 可选叠加创作人格（Persona）选择器（纯本地状态，发前零后端副作用） */}
          {onSelectPersona && (
            <div className="relative">
              <button
                type="button"
                disabled={starting}
                data-testid="harness-persona-trigger"
                aria-expanded={openPanel === 'persona'}
                title="叠加个人创作人格（可选；留空则纯用所选视频类型工艺）"
                onClick={() => setOpenPanel((p) => (p === 'persona' ? 'none' : 'persona'))}
                className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-cw-sm border text-caption font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                  activePersona || openPanel === 'persona'
                    ? 'border-primary/55 bg-primary/10 text-primary'
                    : 'border-outline-variant/40 bg-surface text-on-surface-variant hover:text-on-surface hover:border-outline'
                }`}
              >
                <UserRound className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[12px] max-w-[110px] truncate">
                  {activePersona ? asText(activePersona.persona_name) : '创作人格'}
                </span>
                <ChevronDown className="w-3 h-3 opacity-65 shrink-0" />
              </button>

              <div
                data-testid="harness-persona-popover"
                hidden={openPanel !== 'persona'}
                className="absolute left-0 top-full mt-2 z-30 w-72 rounded-cw-md border border-outline-variant/45 bg-surface-container shadow-lg p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-on-surface">
                    叠加创作人格（可选）
                  </span>
                  <Link to="/persona" className="text-[11px] text-primary hover:underline">
                    管理人格 →
                  </Link>
                </div>
                <div className="max-h-56 space-y-1 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPersona('default');
                      setOpenPanel('none');
                    }}
                    className={`flex w-full items-center justify-between rounded-cw-sm px-2.5 py-1.5 text-left text-[12px] transition ${
                      !activePersona
                        ? 'bg-primary/12 text-primary font-medium'
                        : 'text-on-surface-variant hover:bg-surface hover:text-on-surface'
                    }`}
                  >
                    <span>不叠加（纯用所选视频类型工艺）</span>
                    {!activePersona && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                  {personas.map((p) => {
                    const checked = selectedPersonaId === p.persona_id;
                    return (
                      <button
                        key={p.persona_id}
                        type="button"
                        data-testid={`harness-persona-opt-${p.persona_id}`}
                        onClick={() => {
                          onSelectPersona(p.persona_id);
                          setOpenPanel('none');
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-cw-sm px-2.5 py-1.5 text-left transition ${
                          checked
                            ? 'bg-primary/12 text-primary font-medium'
                            : 'text-on-surface hover:bg-surface'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[12px]">{asText(p.persona_name)}</div>
                          {p.positioning && (
                            <div className="truncate text-[10px] text-on-surface-variant">
                              {asText(p.positioning)}
                            </div>
                          )}
                        </div>
                        {checked && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                  {personas.length === 0 && (
                    <p className="px-2 py-2 text-[11px] text-on-surface-variant">
                      暂无已创建的创作人格，可前往人格库通过 AI 或手动创建。
                    </p>
                  )}
                </div>
              </div>
            </div>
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
            disabled={starting}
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
            <span>{starting ? (sendingLabel || t('harnessEntry.starting')) : t('harnessEntry.send')}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
