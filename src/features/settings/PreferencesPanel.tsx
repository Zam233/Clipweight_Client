import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, ArrowUpRight, ChevronDown, Eye, EyeOff, FolderOpen, Gauge,
  Keyboard, Palette, RefreshCw, RotateCcw, Ruler, Search, Server, Shield, X,
} from 'lucide-react';
import { useSettingsStore, type ThemePreference } from '@/stores/settingsStore';
import { useHealthStore, type ConnectionDiagResult } from '@/stores/healthStore';
import { buildHealthComponents } from '@/pages/useBackendHealth';
import { assetApi, resetApiClient } from '@/services/api';
import { getApiClient } from '@/services/api/client';
import { AVAILABLE_LOCALES } from '@/i18n';
import { Button, Badge, Slider } from '@/components/ui';
import { asText } from '@/lib/render';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toastStore';
import { keybindingEngine } from '@/features/keyboard/KeybindingEngine';
import { useKeybindingStore } from '@/features/keyboard/keybindingStore';
import {
  findKeybindingConflicts,
  type KeybindingMeta,
} from '@/features/keyboard/defaultBindings';
import type { PrefSectionId } from './SettingsSearchIndex';

export interface PreferencesPanelProps {
  connection?: boolean;
  usage?: boolean;
  appearance?: boolean;
  timeline?: boolean;
  autosave?: boolean;
  demoMode?: boolean;
  materialSources?: boolean;
  keybindings?: boolean;
  /** 从搜索或侧栏定位进入时的高亮字段键 */
  highlightKey?: string | null;
  /** 从侧栏点击锚点时自动平滑滚动到该分区 */
  focusSection?: PrefSectionId | null;
}

const FPS_PRESETS = [24, 25, 30, 60] as const;
const AUTOSAVE_INTERVALS = [15, 30, 60, 120] as const;

/**
 * PreferencesPanel — 本地偏好设置统一面板（M3 全面升级版）。
 *
 * - 连接与鉴权：补齐内存态 `CLIPWRIGHT_API_TOKEN` 输入框 + 四态组件级诊断；
 * - 外观与语言：主题三态（跟随系统/暗/亮）+ 动态加载语言 JSON；
 * - 编辑器与时间轴：常用默认值 + 折叠进阶项（网格吸附/帧标记/连续播放/性能面板/演示回退）+ 一键重置；
 * - 快捷键：冷启动可见完整默认表 + 搜索 + 分类筛选 + 录制冲突检测；
 * - 用量与素材源：刷新 + 快捷跳转管线监控与后端配置。
 */
export function PreferencesPanel({
  connection = true,
  usage = true,
  appearance = true,
  timeline = true,
  autosave = true,
  demoMode = true,
  materialSources = true,
  keybindings = true,
  highlightKey = null,
  focusSection = null,
}: PreferencesPanelProps = {}) {
  const { t, i18n } = useTranslation();
  const s = useSettingsStore();

  // ── 连接与四态诊断 ──
  const diagnoseConnection = useHealthStore((st) => st.diagnoseConnection);
  const [diag, setDiag] = useState<ConnectionDiagResult | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [showToken, setShowToken] = useState(false);

  // ── 高级编辑器选项折叠态 ──
  const [advancedOpen, setAdvancedOpen] = useState(
    highlightKey === 'previewContinuousPlayback'
    || highlightKey === 'showPerfPanel'
    || highlightKey === 'allowDemoFallback',
  );

  // ── 用量与素材源 ──
  const [matSources, setMatSources] = useState<{ id: string; name: string }[]>([]);
  const [matLoading, setMatLoading] = useState(false);
  const [usageData, setUsageData] = useState<{
    pipelines: number;
    renders: number;
    llm_tokens_month: number;
    llm_tokens_total: number;
  } | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);

  const loadUsage = async () => {
    setUsageLoading(true);
    try {
      const { data } = await getApiClient().get('/api/stats/usage');
      setUsageData(data);
    } catch {
      setUsageData(null);
    } finally {
      setUsageLoading(false);
    }
  };

  useEffect(() => {
    if (usage) void loadUsage();
  }, [usage]);

  const loadMatSources = async () => {
    setMatLoading(true);
    try {
      setMatSources(await assetApi.listSources());
    } catch {
      /* offline */
    } finally {
      setMatLoading(false);
    }
  };

  useEffect(() => {
    if (materialSources) void loadMatSources();
  }, [materialSources]);

  // 滚动定位分区与自动展开命中高级项
  useEffect(() => {
    if (
      highlightKey === 'previewContinuousPlayback'
      || highlightKey === 'showPerfPanel'
      || highlightKey === 'allowDemoFallback'
    ) {
      setAdvancedOpen(true);
    }
    const targetId = highlightKey ? `pref-field-${highlightKey}` : focusSection ? `pref-section-${focusSection}` : null;
    if (!targetId || typeof document === 'undefined') return;
    const el = document.getElementById(targetId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [focusSection, highlightKey]);

  const handleTestConnection = async () => {
    resetApiClient();
    setTestingConn(true);
    try {
      const res = await diagnoseConnection();
      setDiag(res);
    } finally {
      setTestingConn(false);
    }
  };

  const handleLanguageChange = async (code: 'zh' | 'en') => {
    const ok = await s.setLanguage(code);
    if (!ok) {
      toast(t('settings.languageLoadError', { lang: code }), 'error');
    }
  };

  const handleResetPrefs = () => {
    if (window.confirm(t('settings.resetPrefsConfirm'))) {
      s.resetEditorPrefs();
      toast(t('settings.resetPrefsDone'), 'success');
    }
  };

  // ── 快捷键自定义 + 搜索/分类 + 冲突检测 ──
  const kb = useKeybindingStore();
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [kbQuery, setKbQuery] = useState('');
  const [kbCategory, setKbCategory] = useState<string>('ALL');
  const [pendingConflict, setPendingConflict] = useState<{
    targetId: string;
    combo: string;
    conflicts: KeybindingMeta[];
  } | null>(null);

  const allBindings = useMemo(() => keybindingEngine.listAllWithDefaults(), [i18n.language]);
  useEffect(() => {
    setKbCategory('ALL');
  }, [i18n.language]);
  const kbCategories = useMemo(
    () => Array.from(new Set(allBindings.map((b) => b.category))),
    [allBindings],
  );
  const filteredBindings = useMemo(() => {
    return allBindings.filter((b) => {
      if (kbCategory !== 'ALL' && b.category !== kbCategory) return false;
      if (!kbQuery.trim()) return true;
      const q = kbQuery.trim().toLowerCase();
      const eff = keybindingEngine.effectiveCombo(b);
      return (
        b.label.toLowerCase().includes(q)
        || b.category.toLowerCase().includes(q)
        || eff.toLowerCase().includes(q)
        || comboKeyLabel(eff).toLowerCase().includes(q)
      );
    });
  }, [allBindings, kbCategory, kbQuery, kb.overrides]);

  const captureOnceRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    captureOnceRef.current = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      document.removeEventListener('keydown', captureOnceRef.current, true);
      const id = recordingId;
      setRecordingId(null);
      if (!id) return;
      if (e.key === 'Escape') return;
      if (e.key === 'Backspace' || e.key === 'Delete') {
        setPendingConflict(null);
        kb.resetCombo(id);
        return;
      }
      const mods: string[] = [];
      if (e.ctrlKey || e.metaKey) mods.push('ctrl');
      if (e.shiftKey) mods.push('shift');
      if (e.altKey) mods.push('alt');
      const key = normalizeCaptureKey(e.key);
      if (!key) return;
      const combo = [...mods, key].join('+');
      const conflicts = findKeybindingConflicts(id, combo, allBindings, (item) =>
        keybindingEngine.effectiveCombo(item),
      );
      if (conflicts.length > 0) {
        setPendingConflict({ targetId: id, combo, conflicts });
      } else {
        setPendingConflict(null);
        kb.setCombo(id, combo);
      }
    };
  }, [recordingId, kb, allBindings]);

  const startRecord = (id: string) => {
    setPendingConflict(null);
    setRecordingId(id);
    setTimeout(() => document.addEventListener('keydown', captureOnceRef.current, true), 0);
  };

  useEffect(() => () => {
    document.removeEventListener('keydown', captureOnceRef.current, true);
  }, []);

  const effectiveApiHost = (() => {
    try {
      const raw = s.apiBaseUrl.trim();
      return raw ? new URL(raw, window.location.origin).origin : window.location.origin;
    } catch {
      return s.apiBaseUrl || t('common.unknown');
    }
  })();

  const diagComponents = useMemo(
    () => buildHealthComponents(diag?.detail ?? null),
    [diag?.detail],
  );

  const hl = (key: string) => (highlightKey === key ? 'cw-setting-highlight rounded-cw-sm p-1 -m-1' : '');

  return (
    <div className="space-y-6">
      {/* ── 1. 后端连接与鉴权 ── */}
      {connection && (
        <div id="pref-section-connection">
          <Card icon={<Server className="w-4 h-4" />} title={t('settings.connectionTitle')}>
            <div id="pref-field-apiBaseUrl" className={hl('apiBaseUrl')}>
              <Field label={t('settings.apiUrlLabel')}>
                <div className="flex items-center gap-2">
                  <input
                    data-testid="settings-api-url"
                    value={s.apiBaseUrl}
                    placeholder={t('settings.apiUrlPlaceholder')}
                    onChange={(e) => s.setApiBaseUrl(e.target.value)}
                    onBlur={resetApiClient}
                    className="flex-1 bg-surface rounded-cw-sm px-3 py-2 text-body-sm font-mono text-on-surface
                      outline-none border border-outline-variant/35 focus:border-primary"
                  />
                  {s.apiBaseUrl && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => { s.setApiBaseUrl(''); resetApiClient(); }}
                    >
                      {t('settings.apiUrlDefault')}
                    </Button>
                  )}
                </div>
                <p className="text-caption text-on-surface-variant/75 mt-1 font-mono">
                  {t('settings.apiUrlEffective', { host: effectiveApiHost })}
                </p>
              </Field>
            </div>

            {/* 本地 API 令牌（P0 补齐：仅内存存储，绝不写 localStorage） */}
            <div id="pref-field-authToken" className={hl('authToken')}>
              <Field label={t('settings.apiTokenLabel')}>
                <div className="flex items-center gap-2">
                  <div className="flex-1 flex items-center bg-surface rounded-cw-sm border border-outline-variant/35 focus-within:border-primary px-3">
                    <Shield className="w-3.5 h-3.5 text-on-surface-variant/60 shrink-0 mr-2" />
                    <input
                      data-testid="settings-api-token"
                      type={showToken ? 'text' : 'password'}
                      autoComplete="off"
                      value={s.authToken ?? ''}
                      placeholder={t('settings.apiTokenPlaceholder')}
                      onChange={(e) => s.setAuthToken(e.target.value.trim() || null)}
                      className="flex-1 bg-transparent py-2 text-body-sm font-mono text-on-surface outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowToken((v) => !v)}
                      aria-label={showToken ? t('settings.hideToken') : t('settings.showToken')}
                      className="p-1 text-on-surface-variant/70 hover:text-on-surface cursor-pointer"
                    >
                      {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  {s.authToken && (
                    <Button size="sm" variant="ghost" onClick={() => s.setAuthToken(null)}>
                      {t('common.clear')}
                    </Button>
                  )}
                </div>
                <p className="text-caption text-on-surface-variant/75 mt-1 leading-relaxed">
                  {t('settings.apiTokenHint')}
                </p>
              </Field>
            </div>

            {/* 四态连通性与组件诊断 */}
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="settings-test-connection"
                  onClick={() => void handleTestConnection()}
                  disabled={testingConn}
                >
                  <RefreshCw className={cn('w-3.5 h-3.5', testingConn && 'animate-spin')} />
                  {testingConn ? t('settings.testingConnection') : t('settings.testConnection')}
                </Button>

                {diag?.state === 'ok' && (
                  <Badge variant="success" data-testid="diag-badge-ok">
                    {t('settings.diagOk', { ms: diag.latencyMs ?? 1 })}
                  </Badge>
                )}
                {diag?.state === 'auth_fail' && (
                  <Badge variant="error" data-testid="diag-badge-auth-fail">
                    {t('settings.diagAuthFail')}
                  </Badge>
                )}
                {diag?.state === 'contract_mismatch' && (
                  <Badge variant="warning" data-testid="diag-badge-mismatch">
                    {t('settings.diagContractMismatch')}
                  </Badge>
                )}
                {diag?.state === 'offline' && (
                  <Badge variant="error" data-testid="diag-badge-offline">
                    {t('settings.diagOffline')}
                  </Badge>
                )}
              </div>

              {diagComponents.length > 0 && (
                <div className="flex flex-wrap gap-1.5" data-testid="settings-diag-components">
                  {diagComponents.map((item) => (
                    <span
                      key={item.key}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-cw-full px-2 py-0.5 text-caption border',
                        item.tone === 'ok'
                          ? 'text-track-audio border-track-audio/30 bg-track-audio/10'
                          : item.tone === 'warn'
                            ? 'text-track-text border-track-text/30 bg-track-text/10'
                            : item.tone === 'error'
                              ? 'text-error border-error/30 bg-error/10'
                              : 'text-on-surface-variant border-outline-variant/30 bg-surface',
                      )}
                    >
                      <i className="w-1.5 h-1.5 rounded-full bg-current" />
                      {item.label}
                      <span className="opacity-75">{item.valueLabel}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* ── 2. 外观与语言 ── */}
      {appearance && (
        <div id="pref-section-appearance">
          <Card icon={<Palette className="w-4 h-4" />} title={t('settings.appearanceTitle')}>
            <div id="pref-field-theme" className={hl('theme')}>
              <Field label={t('settings.themeLabel')}>
                <div className="inline-flex bg-surface rounded-cw-sm border border-outline-variant/35 p-0.5">
                  {([
                    { id: 'system', label: t('settings.themeSystem') },
                    { id: 'dark', label: t('settings.themeDark') },
                    { id: 'light', label: t('settings.themeLight') },
                  ] as { id: ThemePreference; label: string }[]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => s.setTheme(opt.id)}
                      className={cn(
                        'px-3.5 py-1.5 rounded-cw-xs text-label-sm transition-colors cursor-pointer',
                        s.theme === opt.id
                          ? 'bg-primary-container text-on-primary-container font-medium'
                          : 'text-on-surface-variant hover:text-on-surface',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </Field>
            </div>

            <div id="pref-field-language" className={hl('language')}>
              <Field label={t('settings.languageLabel')}>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex bg-surface rounded-cw-sm border border-outline-variant/35 p-0.5">
                    {AVAILABLE_LOCALES.map((loc) => (
                      <button
                        key={loc.code}
                        type="button"
                        data-testid={`lang-btn-${loc.code}`}
                        disabled={s.languageLoading}
                        onClick={() => void handleLanguageChange(loc.code)}
                        className={cn(
                          'px-4 py-1.5 rounded-cw-xs text-label-sm transition-colors cursor-pointer disabled:opacity-60',
                          s.language === loc.code
                            ? 'bg-primary-container text-on-primary-container font-medium'
                            : 'text-on-surface-variant hover:text-on-surface',
                        )}
                      >
                        {loc.nativeLabel}
                      </button>
                    ))}
                  </div>
                  {s.languageLoading && (
                    <span className="text-caption text-primary">{t('settings.languageLoading')}</span>
                  )}
                </div>
                <p className="text-caption text-on-surface-variant/75 mt-1">{t('settings.languageHint')}</p>
              </Field>
            </div>
          </Card>
        </div>
      )}

      {/* ── 3. 编辑器、时间轴与预览偏好 ── */}
      {(timeline || autosave || demoMode) && (
        <div id="pref-section-editor">
          <Card icon={<Ruler className="w-4 h-4" />} title={t('settings.editorTitle')}>
            {timeline && (
              <>
                <div id="pref-field-defaultFps" className={cn('space-y-2', hl('defaultFps'))}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-label font-medium text-on-surface-variant">{t('settings.defaultFps')}</span>
                    <div className="flex items-center gap-1">
                      {FPS_PRESETS.map((fps) => (
                        <button
                          key={fps}
                          type="button"
                          onClick={() => s.setDefaultFps(fps)}
                          className={cn(
                            'px-2 py-0.5 rounded-cw-xs font-mono text-caption border cursor-pointer transition-colors',
                            s.defaultFps === fps
                              ? 'border-primary bg-primary/12 text-primary font-medium'
                              : 'border-outline-variant/35 text-on-surface-variant hover:text-on-surface',
                          )}
                        >
                          {fps}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Slider label="" min={24} max={60} step={1} value={s.defaultFps} onChange={s.setDefaultFps} />
                </div>

                <div id="pref-field-defaultResolution" className={hl('defaultResolution')}>
                  <Field label={t('settings.defaultResolution')}>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { w: 1920, h: 1080, label: t('settings.res1080p') },
                        { w: 3840, h: 2160, label: t('settings.res4k') },
                        { w: 1080, h: 1920, label: t('settings.resVertical') },
                        { w: 1080, h: 1080, label: t('settings.resSquare') },
                      ].map((r) => (
                        <button
                          key={r.label}
                          type="button"
                          onClick={() => s.setDefaultResolution({ width: r.w, height: r.h })}
                          className={cn(
                            'px-3 py-1.5 rounded-cw-sm text-label-sm border transition-colors cursor-pointer',
                            s.defaultResolution.width === r.w && s.defaultResolution.height === r.h
                              ? 'border-primary bg-primary/10 text-primary font-medium'
                              : 'border-outline-variant/35 text-on-surface-variant hover:text-on-surface',
                          )}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </Field>
                </div>

                <div id="pref-field-snapEnabled" className={cn('space-y-3', hl('snapEnabled'))}>
                  <ToggleRow
                    label={t('settings.snapEnabled')}
                    hint={t('settings.snapEnabledHint')}
                    checked={s.snapEnabled}
                    onChange={s.setSnapEnabled}
                  />
                  {s.snapEnabled && (
                    <Slider
                      label={t('settings.snapThreshold')}
                      min={2}
                      max={20}
                      step={1}
                      value={s.snapThresholdPx}
                      onChange={s.setSnapThreshold}
                    />
                  )}
                </div>
              </>
            )}

            {autosave && (
              <div id="pref-field-autoSave" className={cn('space-y-3 pt-2 border-t border-outline-variant/15', hl('autoSave'))}>
                <ToggleRow
                  label={t('settings.autoSave')}
                  hint={t('settings.autoSaveHint')}
                  checked={s.autoSave}
                  onChange={s.setAutoSave}
                />
                {s.autoSave && (
                  <Field label={t('settings.autoSaveInterval')}>
                    <div className="flex flex-wrap gap-1.5">
                      {AUTOSAVE_INTERVALS.map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => s.setAutoSaveIntervalSec(sec)}
                          className={cn(
                            'px-3 py-1 rounded-cw-xs font-mono text-caption border transition-colors cursor-pointer',
                            s.autoSaveIntervalSec === sec
                              ? 'border-primary bg-primary/12 text-primary font-medium'
                              : 'border-outline-variant/35 text-on-surface-variant hover:text-on-surface',
                          )}
                        >
                          {t('settings.secondsUnit', { sec })}
                        </button>
                      ))}
                    </div>
                  </Field>
                )}
              </div>
            )}

            {/* 进阶与实验性选项（默认折叠） */}
            <div className="pt-2 border-t border-outline-variant/15">
              <button
                type="button"
                data-testid="settings-advanced-toggle"
                onClick={() => setAdvancedOpen((v) => !v)}
                className="w-full flex items-center justify-between py-1.5 text-label font-medium text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <span>{t('settings.advancedEditorTitle')}</span>
                <ChevronDown className={cn('w-4 h-4 transition-transform', advancedOpen && 'rotate-180')} />
              </button>

              {advancedOpen && (
                <div className="pt-3 space-y-4">
                  {timeline && (
                    <>
                      <ToggleRow
                        label={t('settings.snapToGrid')}
                        hint={t('settings.snapToGridHint')}
                        checked={s.snapToGrid}
                        onChange={s.setSnapToGrid}
                      />
                      {s.snapToGrid && (
                        <Slider
                          label={t('settings.snapGridSec')}
                          min={0.1}
                          max={5}
                          step={0.1}
                          value={s.snapGridSec}
                          onChange={s.setSnapGridSec}
                        />
                      )}
                      <ToggleRow
                        label={t('settings.showFramesInRuler')}
                        hint={t('settings.showFramesInRulerHint')}
                        checked={s.showFramesInRuler}
                        onChange={s.setShowFramesInRuler}
                      />
                    </>
                  )}
                  <div id="pref-field-previewContinuousPlayback" className={hl('previewContinuousPlayback')}>
                    <ToggleRow
                      label={t('settings.continuousPlayback')}
                      hint={t('settings.continuousPlaybackHint')}
                      checked={s.previewContinuousPlayback}
                      onChange={s.setPreviewContinuousPlayback}
                    />
                  </div>
                  <div id="pref-field-showPerfPanel" className={hl('showPerfPanel')}>
                    <ToggleRow
                      label={t('settings.showPerfPanel')}
                      hint={t('settings.showPerfPanelHint')}
                      checked={s.showPerfPanel}
                      onChange={s.setShowPerfPanel}
                    />
                  </div>
                  {demoMode && (
                    <div id="pref-field-allowDemoFallback" className={hl('allowDemoFallback')}>
                      <ToggleRow
                        label={t('settings.allowDemoFallback')}
                        hint={t('settings.allowDemoFallbackHint')}
                        checked={s.allowDemoFallback}
                        onChange={s.setAllowDemoFallback}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-outline-variant/15 flex justify-end">
              <Button size="sm" variant="ghost" onClick={handleResetPrefs} className="text-on-surface-variant hover:text-error">
                <RotateCcw className="w-3.5 h-3.5" />
                {t('settings.resetPrefs')}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* ── 4. 快捷键自定义（冷启动可见 + 搜索 + 分类 + 冲突检测） ── */}
      {keybindings && (
        <div id="pref-section-keybindings">
          <div id="pref-field-keybindings" className={hl('keybindings')}>
            <Card icon={<Keyboard className="w-4 h-4" />} title={t('settings.keybindingsTitle')}>
              <p className="text-caption text-on-surface-variant">{t('settings.keybindingsDesc')}</p>

              {/* 搜索 + 分类过滤 */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 bg-surface rounded-cw-sm border border-outline-variant/35 focus-within:border-primary px-2.5 py-1.5">
                  <Search className="w-3.5 h-3.5 text-on-surface-variant/60 shrink-0" />
                  <input
                    data-testid="kb-search-input"
                    value={kbQuery}
                    onChange={(e) => setKbQuery(e.target.value)}
                    placeholder={t('settings.keybindingsSearch')}
                    className="w-44 bg-transparent text-caption text-on-surface outline-none placeholder:text-on-surface-variant/50"
                  />
                  {kbQuery && (
                    <button type="button" onClick={() => setKbQuery('')} className="text-on-surface-variant/60 hover:text-on-surface cursor-pointer">
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setKbCategory('ALL')}
                    className={cn(
                      'px-2.5 py-1 rounded-cw-full text-caption border cursor-pointer transition-colors',
                      kbCategory === 'ALL'
                        ? 'border-primary bg-primary/12 text-primary font-medium'
                        : 'border-outline-variant/30 text-on-surface-variant hover:text-on-surface',
                    )}
                  >
                    {t('settings.keybindingsAll')}
                  </button>
                  {kbCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setKbCategory(cat)}
                      className={cn(
                        'px-2.5 py-1 rounded-cw-full text-caption border cursor-pointer transition-colors',
                        kbCategory === cat
                          ? 'border-primary bg-primary/12 text-primary font-medium'
                          : 'border-outline-variant/30 text-on-surface-variant hover:text-on-surface',
                      )}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* 冲突提示横幅 */}
              {pendingConflict && (
                <div
                  data-testid="kb-conflict-banner"
                  className="flex flex-wrap items-center gap-2.5 rounded-cw-sm border border-warning/40 bg-warning/10 px-3 py-2.5 text-caption text-warning"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="flex-1">
                    {t('settings.keybindingsConflict', {
                      combo: comboKeyLabel(pendingConflict.combo),
                      target: pendingConflict.conflicts.map((c) => c.label).join(' / '),
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      for (const c of pendingConflict.conflicts) {
                        kb.setCombo(c.id, '');
                      }
                      kb.setCombo(pendingConflict.targetId, pendingConflict.combo);
                      setPendingConflict(null);
                    }}
                    className="px-2.5 py-1 rounded-cw-xs bg-warning text-black font-medium cursor-pointer hover:opacity-90"
                  >
                    {t('settings.keybindingsReplace')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingConflict(null)}
                    className="px-2 py-1 rounded-cw-xs border border-warning/40 text-warning cursor-pointer hover:bg-warning/10"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              )}

              <div className="space-y-1 max-h-80 overflow-y-auto pr-1">
                {filteredBindings.length === 0 && (
                  <p className="text-caption text-on-surface-variant/65 text-center py-4">
                    {t('common.noResults')}
                  </p>
                )}
                {filteredBindings.map((b) => {
                  const effective = keybindingEngine.effectiveCombo(b);
                  const isCustom = effective !== b.combo;
                  const recording = recordingId === b.id;
                  return (
                    <div
                      key={b.id}
                      className="flex items-center gap-2 px-3 py-2 rounded-cw-sm bg-surface border border-outline-variant/20"
                    >
                      <span className="text-caption text-on-surface-variant w-16 shrink-0 truncate">{b.category}</span>
                      <span className="text-body-sm text-on-surface flex-1 truncate">{b.label}</span>
                      {recording ? (
                        <span className="text-label-sm text-primary animate-pulse">
                          {t('settings.keybindingsPress')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          data-testid={`kb-btn-${b.id}`}
                          onClick={() => startRecord(b.id)}
                          className={cn(
                            'px-2 py-0.5 rounded-cw-xs text-label-sm font-mono transition-colors cursor-pointer',
                            isCustom
                              ? 'text-primary bg-primary/12'
                              : 'text-on-surface-variant bg-surface-container-high hover:text-on-surface',
                          )}
                          title={isCustom
                            ? t('settings.keybindingsCustomTip', { combo: comboKeyLabel(b.combo) })
                            : t('settings.keybindingsEditTip')}
                        >
                          {effective ? comboKeyLabel(effective) : '—'}
                        </button>
                      )}
                      {isCustom && !recording && (
                        <button
                          type="button"
                          onClick={() => kb.resetCombo(b.id)}
                          className="p-1 rounded-cw-xs text-caption text-on-surface-variant/60 hover:text-error transition-colors cursor-pointer"
                          title={t('settings.keybindingsResetOne')}
                        >
                          ⟲
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => { kb.resetAll(); setPendingConflict(null); }}
                  className="px-3 py-1 rounded-cw-xs text-label-sm text-error hover:bg-error/10 transition-colors cursor-pointer"
                >
                  {t('settings.keybindingsResetAll')}
                </button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* ── 5. 用量统计与素材源 ── */}
      {(usage || materialSources) && (
        <div id="pref-section-usage">
          <div id="pref-field-usage" className={hl('usage')}>
            <Card icon={<Gauge className="w-4 h-4" />} title={t('settings.usageTitle')}>
              {usage && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Button size="sm" variant="outline" onClick={() => void loadUsage()} disabled={usageLoading}>
                      <RefreshCw className={cn('w-3.5 h-3.5', usageLoading && 'animate-spin')} />
                      {t('common.refresh')}
                    </Button>
                    <Link
                      to="/pipeline-admin"
                      preload="intent"
                      className="inline-flex items-center gap-1 text-caption font-medium text-primary hover:underline"
                    >
                      {t('settings.usageViewPipeline')}
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                  {usageData ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <Stat label={t('settings.usagePipelines')} value={String(usageData.pipelines)} />
                      <Stat label={t('settings.usageRenders')} value={String(usageData.renders)} />
                      <Stat label={t('settings.usageTokensMonth')} value={usageData.llm_tokens_month.toLocaleString()} />
                      <Stat label={t('settings.usageTokensTotal')} value={usageData.llm_tokens_total.toLocaleString()} />
                    </div>
                  ) : (
                    <p className="text-caption text-on-surface-variant">
                      {usageLoading ? t('common.loading') : t('settings.usageOffline')}
                    </p>
                  )}
                </div>
              )}

              {materialSources && (
                <div className="space-y-2.5 pt-4 border-t border-outline-variant/15">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-label font-semibold text-on-surface">
                      <FolderOpen className="w-3.5 h-3.5 text-on-surface-variant" />
                      {t('settings.sourcesSubtitle')}
                    </span>
                    <Link
                      to="/settings/backend-config"
                      preload="intent"
                      className="inline-flex items-center gap-1 text-caption font-medium text-primary hover:underline"
                    >
                      {t('settings.sourcesConfigure')}
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                  {matSources.length === 0 && !matLoading && (
                    <p className="text-caption text-on-surface-variant">{t('settings.sourcesEmpty')}</p>
                  )}
                  {matLoading && <p className="text-caption text-on-surface-variant">{t('common.loading')}</p>}
                  {matSources.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {matSources.map((src) => (
                        <div key={src.id} className="flex items-center justify-between bg-surface rounded-cw-xs px-3 py-2 border border-outline-variant/20">
                          <span className="text-body-sm text-on-surface">{asText(src.name)}</span>
                          <span className="font-mono text-caption text-on-surface-variant">{src.id}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <Button size="sm" variant="outline" onClick={() => void loadMatSources()} disabled={matLoading}>
                    <RefreshCw className={cn('w-3.5 h-3.5', matLoading && 'animate-spin')} />
                    {t('settings.sourcesRefresh')}
                  </Button>
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

export function Card({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="bg-surface-container border border-outline-variant/25 rounded-cw-md overflow-hidden">
      <header className="flex items-center gap-2 px-5 py-3.5 border-b border-outline-variant/15 text-on-surface-variant">
        {icon}
        <h2 className="text-title-sm font-semibold text-on-surface tracking-tight">{title}</h2>
      </header>
      <div className="p-5 space-y-4">{children}</div>
    </section>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-label font-medium text-on-surface-variant mb-1.5">{label}</label>
      {children}
    </div>
  );
}

export function ToggleRow({ label, hint, checked, onChange }: {
  label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-body-sm text-on-surface">{label}</p>
        {hint && <p className="text-caption text-on-surface-variant mt-0.5">{hint}</p>}
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={cn(
          'relative w-11 h-6 rounded-cw-full shrink-0 transition-colors duration-short3 cursor-pointer',
          checked ? 'bg-primary' : 'bg-outline-variant',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all duration-short3',
            checked ? 'left-[22px]' : 'left-0.5',
          )}
        />
      </button>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3 rounded-cw-sm bg-surface border border-outline-variant/20">
      <p className="font-mono tabular-nums text-title-sm font-semibold text-on-surface">{asText(value)}</p>
      <p className="text-caption text-on-surface-variant mt-0.5">{label}</p>
    </div>
  );
}

/** C4: 把 KeyboardEvent.key 归一化为 combo 键名（与 KeybindingEngine.parseCombo 对齐）。 */
export function normalizeCaptureKey(key: string): string {
  const k = key.toLowerCase();
  const map: Record<string, string> = {
    ' ': 'space', esc: 'escape', delete: 'delete', backspace: 'backspace',
    arrowup: 'arrowup', arrowdown: 'arrowdown', arrowleft: 'arrowleft', arrowright: 'arrowright',
    enter: 'enter', tab: 'tab', home: 'home', end: 'end', pageup: 'pageup', pagedown: 'pagedown',
  };
  const mapped = map[k] ?? k;
  if (/^[a-z0-9.,/;'[\]\\`=-]$/.test(mapped)) return mapped;
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(mapped)) return mapped;
  if (['space', 'escape', 'delete', 'backspace', 'enter', 'tab', 'home', 'end', 'pageup', 'pagedown',
    'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(mapped)) return mapped;
  return '';
}

/** C4: 快捷键速查（组合键展示）。 */
export function comboKeyLabel(combo: string): string {
  return combo.split('+').map((p) => {
    const map: Record<string, string> = {
      ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt', space: '␣',
      arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓',
      escape: 'Esc', delete: 'Del', backspace: '⌫', enter: 'Enter', tab: 'Tab',
    };
    return map[p] ?? p.toUpperCase();
  }).join(' + ');
}
