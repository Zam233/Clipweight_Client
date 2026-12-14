/**
 * SubtitleChapterSettingsPanel — 规划书与编辑器共用的「字幕与章节设置」面板（S3-FE-2）。
 *
 * - mode="plan"：左右双栏（左 16:9 实时预览画布 + 右字幕与章节完整控件，对齐设计参考图三）；
 *   关闭项仅保存配置，不触发生产阶段 LLM 生成。
 * - mode="editor"：紧凑单栏（直接联动编辑器主监视器与 timelineStore），对可惰性生成项
 *   （字幕 / 双语 / 关键词高亮 / 逐字高亮 / 章节）显示「已就绪（秒切） / 未生成（开启实时生成） / 生成中」状态；
 *   开启未生成项时实时调用后端按需生成并永久留存；关闭再开 0 次二次生成。
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import {
  BookOpen,
  Captions,
  CheckCircle2,
  Loader2,
  Maximize2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import { evaluateWcagAA } from '@/lib/colorContrast';
import { fontApi } from '@/services/api/font';
import { drawChapterOverlays, drawProductionCaption } from '@/features/preview/engine/subtitleOverlayRenderer';
import type {
  BilingualLang,
  ChapterProductionConfig,
  Clip,
  SubtitleFeatureState,
  SubtitlePosition,
  SubtitleProductionConfig,
} from '@/types/timeline';
import { DEFAULT_CHAPTER_CONFIG, DEFAULT_SUBTITLE_CONFIG } from '@/types/timeline';

const FONT_OPTIONS = [
  'Noto Sans SC',
  'PingFang SC',
  'Microsoft YaHei',
  'Source Han Sans SC',
  'Inter',
  'JetBrains Mono',
  'Arial',
  'Impact',
];

const WEIGHT_OPTIONS = [400, 500, 600, 700, 800];

const SINGLE_WEIGHT_FONTS = new Set(['Impact', 'Arial']);

const TEXT_COLOR_SWATCHES = [
  '#FFFFFF',
  '#F8FAFC',
  '#FACC15',
  '#FDE047',
  '#4ADE80',
  '#38BDF8',
  '#F472B6',
  '#FB923C',
  '#111827',
];

const STROKE_COLOR_SWATCHES = [
  'rgba(14, 20, 16, 0.9)',
  '#000000',
  '#111827',
  '#1E293B',
  '#1E3A8A',
  '#7C2D12',
  '#FFFFFF',
  'rgba(0, 0, 0, 0)',
];

const BILINGUAL_OPTIONS: Array<{ value: BilingualLang; labelKey: string }> = [
  { value: 'off', labelKey: 'subtitleProd.biOff' },
  { value: 'en', labelKey: 'subtitleProd.biEn' },
  { value: 'ja', labelKey: 'subtitleProd.biJa' },
  { value: 'ko', labelKey: 'subtitleProd.biKo' },
  { value: 'es', labelKey: 'subtitleProd.biEs' },
];

const POSITION_OPTIONS: Array<{ value: SubtitlePosition; labelKey: string }> = [
  { value: 'bottom', labelKey: 'subtitleProd.posBottom' },
  { value: 'high', labelKey: 'subtitleProd.posHigh' },
  { value: 'top', labelKey: 'subtitleProd.posTop' },
];

const SAMPLE_BI_TEXT: Record<BilingualLang, string> = {
  off: '',
  en: 'Net profit surged 1091.5% year-on-year',
  ja: '純利益は前年比 1091.5% 急増しました',
  ko: '순이익이 전년 대비 1091.5% 급증했습니다',
  es: 'El beneficio neto aumentó un 1091.5% interanual',
};

export interface SubtitleChapterSettingsPanelProps {
  mode: 'plan' | 'editor';
  subtitleConfig?: Partial<SubtitleProductionConfig> | null;
  chapterConfig?: Partial<ChapterProductionConfig> | null;
  featureState?: SubtitleFeatureState | null;
  visualStyleBg?: string;
  busyFeature?: string | null;
  onChangeSubtitle: (patch: Partial<SubtitleProductionConfig>) => void;
  onChangeChapter: (patch: Partial<ChapterProductionConfig>) => void;
  onForceRegenerate?: (
    feature: 'subtitles' | 'bilingual' | 'keyword_highlight' | 'word_highlight' | 'chapters',
    lang?: string,
  ) => void;
  className?: string;
}

function FeatureStatusBadge({
  mode,
  status,
  busy,
  onRegenerate,
}: {
  mode: 'plan' | 'editor';
  status?: string;
  busy?: boolean;
  onRegenerate?: () => void;
}) {
  if (mode !== 'editor') return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      {busy ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
          <Loader2 className="w-3 h-3 animate-spin" />
          {i18nT('subtitleProd.statusGenerating')}
        </span>
      ) : status === 'ready' ? (
        <span
          className="inline-flex items-center gap-1 rounded-full bg-track-audio/15 px-2 py-0.5 text-[10px] font-medium text-track-audio"
          title={i18nT('subtitleProd.statusReadyHint')}
        >
          <CheckCircle2 className="w-3 h-3" />
          {i18nT('subtitleProd.statusReady')}
        </span>
      ) : (
        <span
          className="inline-flex items-center gap-1 rounded-full bg-surface-container-high px-2 py-0.5 text-[10px] text-on-surface-variant"
          title={i18nT('subtitleProd.statusLazyHint')}
        >
          <Sparkles className="w-2.5 h-2.5" />
          {i18nT('subtitleProd.statusNotGenerated')}
        </span>
      )}
      {status === 'ready' && !busy && onRegenerate && (
        <button
          type="button"
          onClick={onRegenerate}
          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-on-surface-variant hover:text-primary hover:bg-primary/10 cursor-pointer"
          title={i18nT('subtitleProd.forceRegenTitle')}
        >
          <RefreshCw className="w-2.5 h-2.5" />
          {i18nT('subtitleProd.forceRegen')}
        </button>
      )}
    </span>
  );
}

function LiveSubtitlePreviewCanvas({
  sub,
  chap,
  bgColor,
  large = false,
}: {
  sub: SubtitleProductionConfig;
  chap: ChapterProductionConfig;
  bgColor: string;
  large?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [simTime, setSimTime] = useState(2.2);

  // 开启逐字高亮时循环模拟播放头扫描进度（未开启时保持静态 2.2s，零多余重绘）
  useEffect(() => {
    if (!sub.enabled || !sub.word_highlight) {
      setSimTime(2.2);
      return;
    }
    const timer = window.setInterval(() => {
      setSimTime((prev) => {
        const next = prev + 0.18;
        return next > 4.0 ? 0.1 : Math.round(next * 100) / 100;
      });
    }, 180);
    return () => window.clearInterval(timer);
  }, [sub.enabled, sub.word_highlight]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = large ? 960 : 480;
    const H = large ? 540 : 270;
    canvas.width = W;
    canvas.height = H;

    // 渐变视觉底板
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, bgColor || '#0D1B14');
    grad.addColorStop(1, '#0A0D16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 装饰性主视觉样例（对齐参考图三样式）
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = `500 ${Math.round(H * 0.048)}px 'Noto Sans SC', sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(i18nT('subtitleProd.previewSampleKpiLabel'), W * 0.1, H * 0.34);
    ctx.fillStyle = '#4ADE80';
    ctx.font = `800 ${Math.round(H * 0.16)}px 'JetBrains Mono', sans-serif`;
    ctx.fillText('1091.5%', W * 0.1, H * 0.54);
    ctx.restore();

    const sampleClip: Clip = {
      id: 'preview_sample_cap',
      kind: 'caption',
      asset_id: 'sample',
      track_id: 'sample_track',
      start_sec: 0,
      duration_sec: 4,
      source_offset_sec: 0,
      speed: 1,
      volume: 1,
      opacity: 1,
      keyframes: [],
      text: '净利润同比暴增 1091.5%，打破行业纪录',
      metadata: {
        bilingual: SAMPLE_BI_TEXT,
        keywords: [{ text: '1091.5%', start: 8, end: 15 }],
        words: [
          { word: '净利润', start_sec: 0.0, end_sec: 0.7 },
          { word: '同比', start_sec: 0.7, end_sec: 1.3 },
          { word: '暴增 ', start_sec: 1.3, end_sec: 1.9 },
          { word: '1091.5%，', start_sec: 1.9, end_sec: 2.7 },
          { word: '打破行业纪录', start_sec: 2.7, end_sec: 4.0 },
        ],
      },
    };
    const sampleChapter: ChapterProductionConfig = {
      ...chap,
      chapters:
        chap.chapters && chap.chapters.length > 0
          ? chap.chapters
          : [{ id: 'ch_sample', index: 0, title: 'A01 · 核心数据拆解', start_sec: 0, end_sec: 10, card_duration_sec: 0 }],
    };

    drawProductionCaption(ctx, sampleClip, sub, 0, 0, W, H, simTime);
    drawChapterOverlays(ctx, { ...sampleChapter, chapter_card_enabled: false }, 0, 0, W, H, simTime);
  }, [sub, chap, bgColor, large, simTime]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full aspect-video rounded-cw-sm border border-outline-variant/30 bg-[#0A0D16] block"
    />
  );
}

export function SubtitleChapterSettingsPanel({
  mode,
  subtitleConfig,
  chapterConfig,
  featureState,
  visualStyleBg = '#0D1B14',
  busyFeature = null,
  onChangeSubtitle,
  onChangeChapter,
  onForceRegenerate,
  className,
}: SubtitleChapterSettingsPanelProps) {
  useTranslation();
  const sub: SubtitleProductionConfig = { ...DEFAULT_SUBTITLE_CONFIG, ...(subtitleConfig ?? {}) };
  const chap: ChapterProductionConfig = { ...DEFAULT_CHAPTER_CONFIG, ...(chapterConfig ?? {}) };
  const [fontFallback, setFontFallback] = useState<string>('');
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    const f = (sub.font_family || '').trim();
    if (!f) {
      setFontFallback('');
      return;
    }
    fontApi
      .checkBatch([f])
      .then((res) => {
        if (!alive) return;
        const item = (res?.results ?? []).find((r) => r.requested === f) ?? res?.results?.[0];
        if (item && item.fallback_used) {
          setFontFallback(
            i18nT('closeoutR2.fontFallbackHint', {
              v0: item.requested,
              v1: item.resolved_name,
            }),
          );
        } else {
          setFontFallback('');
        }
      })
      .catch(() => {
        if (alive) setFontFallback('');
      });
    return () => {
      alive = false;
    };
  }, [sub.font_family]);

  const confirmRegen = (
    feature: 'subtitles' | 'bilingual' | 'keyword_highlight' | 'word_highlight' | 'chapters',
    lang?: string,
  ) => {
    if (!onForceRegenerate) return;
    if (window.confirm(i18nT('subtitleProd.forceRegenConfirm'))) {
      onForceRegenerate(feature, lang);
    }
  };

  const biStatus = sub.bilingual_lang !== 'off' ? featureState?.bilingual?.[sub.bilingual_lang]?.status : undefined;

  const controlsContent = (
    <div className="space-y-3">
      {/* 字幕设置主卡片 */}
      <div
        data-testid="subtitle-settings-card"
        className="rounded-cw-md border border-outline-variant/30 bg-surface-container p-3.5 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Captions className="w-4 h-4 text-primary" />
            <span className="text-body-sm font-semibold text-on-surface">
              {i18nT('subtitleProd.subtitleSection')}
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer ml-1">
              <input
                type="checkbox"
                data-testid="sub-enabled-toggle"
                checked={sub.enabled}
                onChange={(e) => onChangeSubtitle({ enabled: e.target.checked })}
                className="accent-primary w-3.5 h-3.5 cursor-pointer"
              />
              <span className="text-label font-medium text-on-surface">
                {sub.enabled ? i18nT('subtitleProd.enabledOn') : i18nT('subtitleProd.enabledOff')}
              </span>
            </label>
          </div>
          <FeatureStatusBadge
            mode={mode}
            status={featureState?.subtitles?.status}
            busy={busyFeature === 'subtitles'}
            onRegenerate={() => confirmRegen('subtitles')}
          />
        </div>

        {!sub.enabled && (
          <p className="text-caption text-on-surface-variant bg-surface-container-low rounded-cw-xs px-2.5 py-1.5 border border-outline-variant/20">
            {i18nT('subtitleProd.disabledKeepHint')}
          </p>
        )}

        <div className={cn('space-y-3 transition-opacity', !sub.enabled && 'opacity-55')}>
          {/* 字体与字号 */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium text-on-surface-variant">{i18nT('subtitleProd.groupFont')}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-caption text-on-surface-variant">{i18nT('subtitleProd.fontFamily')}</span>
                <select
                  data-testid="sub-font-family"
                  value={FONT_OPTIONS.includes(sub.font_family) ? sub.font_family : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') onChangeSubtitle({ font_family: e.target.value });
                  }}
                  className="bg-surface rounded-cw-xs border border-outline-variant/40 px-2 py-1 text-caption text-on-surface"
                >
                  {FONT_OPTIONS.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                  {!FONT_OPTIONS.includes(sub.font_family) && (
                    <option value="__custom__">{sub.font_family}</option>
                  )}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-caption text-on-surface-variant">{i18nT('subtitleProd.fontWeight')}</span>
                  {SINGLE_WEIGHT_FONTS.has(sub.font_family) && (
                    <span className="text-[10px] text-on-surface-variant/80" data-testid="sub-single-weight-hint">
                      {i18nT('subtitleProd.singleWeightHint')}
                    </span>
                  )}
                </div>
                <select
                  data-testid="sub-font-weight"
                  disabled={SINGLE_WEIGHT_FONTS.has(sub.font_family)}
                  value={sub.font_weight}
                  onChange={(e) => onChangeSubtitle({ font_weight: Number(e.target.value) })}
                  className="bg-surface rounded-cw-xs border border-outline-variant/40 px-2 py-1 text-caption text-on-surface disabled:opacity-60"
                >
                  {WEIGHT_OPTIONS.map((w) => (
                    <option key={w} value={w}>{w}</option>
                  ))}
                </select>
              </label>
            </div>
            {fontFallback && (
              <p className="text-[11px] text-warning" data-testid="sub-font-fallback">
                {fontFallback}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-caption text-on-surface-variant">
                  <span>{i18nT('subtitleProd.fontSize')}</span>
                  <span className="font-mono text-on-surface">{sub.font_size}px</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={120}
                  step={2}
                  data-testid="sub-font-size"
                  value={sub.font_size}
                  onChange={(e) => onChangeSubtitle({ font_size: Number(e.target.value) })}
                  className="accent-primary cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-1">
                <div className="flex justify-between text-caption text-on-surface-variant">
                  <span>{i18nT('subtitleProd.maxChars')}</span>
                  <span className="font-mono text-on-surface">≤ {sub.max_chars_per_line}</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={36}
                  step={1}
                  data-testid="sub-max-chars"
                  value={sub.max_chars_per_line}
                  onChange={(e) => onChangeSubtitle({ max_chars_per_line: Number(e.target.value) })}
                  className="accent-primary cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* 颜色与描边 */}
          <div className="space-y-2 pt-2 border-t border-outline-variant/20">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-on-surface-variant">{i18nT('subtitleProd.groupColor')}</span>
              {(() => {
                const bgHex = visualStyleBg.startsWith('#') ? visualStyleBg.slice(0, 7) : '#0D1B14';
                const check = evaluateWcagAA(sub.font_color, bgHex);
                if (!check) return null;
                return (
                  <span
                    data-testid="sub-wcag-contrast"
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium',
                      check.pass
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                    )}
                  >
                    WCAG {check.ratio.toFixed(1)}:1 · {check.pass ? i18nT('subtitleProd.wcagPass') : i18nT('subtitleProd.wcagWarn')}
                  </span>
                );
              })()}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-caption text-on-surface-variant w-12 shrink-0">{i18nT('subtitleProd.textColor')}</span>
              {TEXT_COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChangeSubtitle({ font_color: hex })}
                  className={cn(
                    'w-4 h-4 rounded-sm border cursor-pointer',
                    sub.font_color.toLowerCase() === hex.toLowerCase()
                      ? 'border-primary ring-2 ring-primary/40'
                      : 'border-outline-variant/50',
                  )}
                  style={{ backgroundColor: hex }}
                  title={hex}
                />
              ))}
              <input
                type="color"
                value={sub.font_color.startsWith('#') ? sub.font_color.slice(0, 7) : '#FFFFFF'}
                onChange={(e) => onChangeSubtitle({ font_color: e.target.value })}
                className="h-5 w-6 rounded border border-outline-variant/40 bg-transparent cursor-pointer ml-1"
              />
              <span className="font-mono text-[10px] text-on-surface-variant">{sub.font_color}</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-caption text-on-surface-variant w-12 shrink-0">{i18nT('subtitleProd.strokeColor')}</span>
              {STROKE_COLOR_SWATCHES.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => onChangeSubtitle({ stroke_color: col })}
                  className={cn(
                    'w-4 h-4 rounded-sm border cursor-pointer',
                    sub.stroke_color.toLowerCase() === col.toLowerCase()
                      ? 'border-primary ring-2 ring-primary/40'
                      : 'border-outline-variant/50',
                  )}
                  style={{ backgroundColor: col }}
                  title={col}
                />
              ))}
              <input
                type="text"
                value={sub.stroke_color}
                onChange={(e) => onChangeSubtitle({ stroke_color: e.target.value })}
                className="w-32 bg-surface rounded-cw-xs border border-outline-variant/40 px-1.5 py-0.5 font-mono text-[10px] text-on-surface"
              />
              <label className="inline-flex items-center gap-1 text-[10px] text-on-surface-variant ml-auto">
                <span>{i18nT('subtitleProd.strokeWidth')}</span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.5}
                  value={sub.stroke_width}
                  onChange={(e) => onChangeSubtitle({ stroke_width: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })}
                  className="w-12 bg-surface rounded-cw-xs border border-outline-variant/40 px-1 py-0.5 font-mono text-[10px] text-on-surface"
                />
              </label>
            </div>
          </div>

          {/* 位置与偏移 + 双语 */}
          <div className="space-y-2 pt-2 border-t border-outline-variant/20">
            <div className="text-[11px] font-medium text-on-surface-variant">{i18nT('subtitleProd.groupLayout')}</div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption text-on-surface-variant w-12 shrink-0">{i18nT('subtitleProd.position')}</span>
              <div className="inline-flex rounded-cw-xs border border-outline-variant/40 overflow-hidden">
                {POSITION_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={`sub-pos-${opt.value}`}
                    onClick={() => onChangeSubtitle({ position: opt.value })}
                    className={cn(
                      'px-2 py-0.5 text-caption whitespace-nowrap cursor-pointer transition-colors',
                      sub.position === opt.value
                        ? 'bg-primary text-on-primary font-medium'
                        : 'bg-surface text-on-surface-variant hover:text-on-surface',
                    )}
                  >
                    {i18nT(opt.labelKey)}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 flex-1 min-w-[120px]">
                <input
                  type="range"
                  min={-300}
                  max={300}
                  step={4}
                  data-testid="sub-offset-y"
                  value={sub.offset_y_px}
                  onChange={(e) => onChangeSubtitle({ offset_y_px: Number(e.target.value) })}
                  className="flex-1 accent-primary cursor-pointer"
                />
                <span className="font-mono text-[10px] text-on-surface-variant w-12 text-right">
                  {sub.offset_y_px >= 0 ? `+${sub.offset_y_px}` : sub.offset_y_px}px
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-caption text-on-surface-variant w-12 shrink-0">{i18nT('subtitleProd.bilingual')}</span>
                <div className="inline-flex flex-wrap rounded-cw-xs border border-outline-variant/40 overflow-hidden">
                  {BILINGUAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      data-testid={`sub-bi-${opt.value}`}
                      disabled={busyFeature === 'bilingual'}
                      onClick={() => onChangeSubtitle({ bilingual_lang: opt.value })}
                      className={cn(
                        'px-2 py-0.5 text-caption whitespace-nowrap cursor-pointer transition-colors',
                        sub.bilingual_lang === opt.value
                          ? 'bg-primary text-on-primary font-medium'
                          : 'bg-surface text-on-surface-variant hover:text-on-surface',
                      )}
                    >
                      {i18nT(opt.labelKey)}
                    </button>
                  ))}
                </div>
              </div>
              {sub.bilingual_lang !== 'off' && (
                <FeatureStatusBadge
                  mode={mode}
                  status={biStatus}
                  busy={busyFeature === 'bilingual'}
                  onRegenerate={() => confirmRegen('bilingual', sub.bilingual_lang)}
                />
              )}
            </div>
          </div>

          {/* 关键词高亮 */}
          <div className="space-y-2 pt-2 border-t border-outline-variant/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="sub-kw-toggle"
                  disabled={busyFeature === 'keyword_highlight'}
                  checked={sub.keyword_highlight}
                  onChange={(e) => onChangeSubtitle({ keyword_highlight: e.target.checked })}
                  className="accent-primary w-3.5 h-3.5 cursor-pointer"
                />
                <span className="text-caption font-medium text-on-surface">{i18nT('subtitleProd.keywordHighlight')}</span>
                <span className="text-[10px] text-on-surface-variant">{i18nT('subtitleProd.keywordHint')}</span>
              </label>
              <FeatureStatusBadge
                mode={mode}
                status={featureState?.keyword_highlight?.status}
                busy={busyFeature === 'keyword_highlight'}
                onRegenerate={() => confirmRegen('keyword_highlight')}
              />
            </div>
            {sub.keyword_highlight && (
              <div className="flex flex-wrap items-center gap-3 pl-5">
                <label className="inline-flex items-center gap-1.5 text-caption text-on-surface-variant">
                  <span>{i18nT('subtitleProd.keywordColor')}</span>
                  <input
                    type="color"
                    value={sub.keyword_color}
                    onChange={(e) => onChangeSubtitle({ keyword_color: e.target.value })}
                    className="h-5 w-6 rounded border border-outline-variant/40 bg-transparent cursor-pointer"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-caption text-on-surface-variant">
                  <span>{i18nT('subtitleProd.keywordScale')}</span>
                  <input
                    type="range"
                    min={1}
                    max={1.5}
                    step={0.05}
                    value={sub.keyword_scale}
                    onChange={(e) => onChangeSubtitle({ keyword_scale: Number(e.target.value) })}
                    className="w-24 accent-primary cursor-pointer"
                  />
                  <span className="font-mono text-[10px] text-on-surface">{Math.round(sub.keyword_scale * 100)}%</span>
                </label>
              </div>
            )}
          </div>

          {/* 逐字高亮 */}
          <div className="space-y-2 pt-2 border-t border-outline-variant/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="sub-word-toggle"
                  disabled={busyFeature === 'word_highlight'}
                  checked={sub.word_highlight}
                  onChange={(e) => onChangeSubtitle({ word_highlight: e.target.checked })}
                  className="accent-primary w-3.5 h-3.5 cursor-pointer"
                />
                <span className="text-caption font-medium text-on-surface">{i18nT('subtitleProd.wordHighlight')}</span>
                <span className="text-[10px] text-on-surface-variant">{i18nT('subtitleProd.wordHint')}</span>
              </label>
              <FeatureStatusBadge
                mode={mode}
                status={featureState?.word_highlight?.status}
                busy={busyFeature === 'word_highlight'}
                onRegenerate={() => confirmRegen('word_highlight')}
              />
            </div>
            {sub.word_highlight && (
              <div className="flex flex-wrap items-center gap-3 pl-5">
                <label className="inline-flex items-center gap-1.5 text-caption text-on-surface-variant">
                  <span>{i18nT('subtitleProd.wordColor')}</span>
                  <input
                    type="color"
                    value={sub.word_highlight_color}
                    onChange={(e) => onChangeSubtitle({ word_highlight_color: e.target.value })}
                    className="h-5 w-6 rounded border border-outline-variant/40 bg-transparent cursor-pointer"
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 章节设置卡片 */}
      <div
        data-testid="chapter-settings-card"
        className="rounded-cw-md border border-outline-variant/30 bg-surface-container p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-primary" />
            <span className="text-body-sm font-semibold text-on-surface">
              {i18nT('subtitleProd.chapterSection')}
            </span>
          </div>
          <FeatureStatusBadge
            mode={mode}
            status={featureState?.chapters?.status}
            busy={busyFeature === 'chapters'}
            onRegenerate={() => confirmRegen('chapters')}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-caption text-on-surface">{i18nT('subtitleProd.chapterTag')}</span>
            <div className="inline-flex rounded-cw-xs border border-outline-variant/40 overflow-hidden">
              <button
                type="button"
                data-testid="chapter-tag-off"
                onClick={() => onChangeChapter({ chapter_tag_enabled: false })}
                className={cn(
                  'px-2 py-0.5 text-caption cursor-pointer',
                  !chap.chapter_tag_enabled ? 'bg-primary text-on-primary font-medium' : 'bg-surface text-on-surface-variant',
                )}
              >
                {i18nT('subtitleProd.off')}
              </button>
              <button
                type="button"
                data-testid="chapter-tag-on"
                onClick={() => onChangeChapter({ chapter_tag_enabled: true })}
                className={cn(
                  'px-2 py-0.5 text-caption cursor-pointer',
                  chap.chapter_tag_enabled ? 'bg-primary text-on-primary font-medium' : 'bg-surface text-on-surface-variant',
                )}
              >
                {i18nT('subtitleProd.on')}
              </button>
            </div>
            <span className="text-[10px] text-on-surface-variant">{i18nT('subtitleProd.chapterTagHint')}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-caption text-on-surface">{i18nT('subtitleProd.chapterCard')}</span>
            <div className="inline-flex rounded-cw-xs border border-outline-variant/40 overflow-hidden">
              <button
                type="button"
                data-testid="chapter-card-off"
                onClick={() => onChangeChapter({ chapter_card_enabled: false })}
                className={cn(
                  'px-2 py-0.5 text-caption cursor-pointer',
                  !chap.chapter_card_enabled ? 'bg-primary text-on-primary font-medium' : 'bg-surface text-on-surface-variant',
                )}
              >
                {i18nT('subtitleProd.off')}
              </button>
              <button
                type="button"
                data-testid="chapter-card-on"
                onClick={() => onChangeChapter({ chapter_card_enabled: true })}
                className={cn(
                  'px-2 py-0.5 text-caption cursor-pointer',
                  chap.chapter_card_enabled ? 'bg-primary text-on-primary font-medium' : 'bg-surface text-on-surface-variant',
                )}
              >
                {i18nT('subtitleProd.on')}
              </button>
            </div>
            <span className="text-[10px] text-on-surface-variant">{i18nT('subtitleProd.chapterCardHint')}</span>
          </div>
        </div>
      </div>
    </div>
  );

  if (mode === 'editor') {
    return <div className={cn('space-y-3', className)}>{controlsContent}</div>;
  }

  return (
    <div className={cn('grid grid-cols-1 lg:grid-cols-12 gap-4 items-start', className)}>
      {/* 规划书左栏：实时效果预览画布（对齐图三） */}
      <div className="lg:col-span-5 rounded-cw-md border border-outline-variant/30 bg-surface-container p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-caption font-semibold text-on-surface">{i18nT('subtitleProd.livePreviewTitle')}</span>
          <Button size="sm" variant="ghost" onClick={() => setZoomOpen(true)}>
            <Maximize2 className="w-3 h-3" />
            {i18nT('subtitleProd.zoomPreview')}
          </Button>
        </div>
        <div onClick={() => setZoomOpen(true)} className="cursor-zoom-in">
          <LiveSubtitlePreviewCanvas sub={sub} chap={chap} bgColor={visualStyleBg} />
        </div>
        <p className="text-[10px] text-on-surface-variant/80">{i18nT('subtitleProd.livePreviewDisclaimer')}</p>
      </div>

      {/* 规划书右栏：完整字幕与章节控件 */}
      <div className="lg:col-span-7">{controlsContent}</div>

      {zoomOpen && (
        <div
          className="fixed inset-0 z-50 bg-scrim flex items-center justify-center p-6"
          onClick={() => setZoomOpen(false)}
        >
          <div
            className="w-full max-w-4xl rounded-cw-md bg-surface-container border border-outline-variant/40 p-4 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-body-sm font-semibold text-on-surface">{i18nT('subtitleProd.livePreviewTitle')}</span>
              <Button size="icon-sm" variant="ghost" onClick={() => setZoomOpen(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <LiveSubtitlePreviewCanvas sub={sub} chap={chap} bgColor={visualStyleBg} large />
          </div>
        </div>
      )}
    </div>
  );
}
