import { create } from 'zustand';
import { loadPref, savePref } from '@/services/storage/localPrefs';
import { DEFAULT_LOCALE, isSupportedLocale, loadAndSwitchLanguage, type LocaleCode } from '@/i18n';

export type ThemePreference = 'system' | 'dark' | 'light';

interface SettingsState {
  apiBaseUrl: string;
  theme: ThemePreference;
  language: LocaleCode;
  languageLoading: boolean;
  authToken: string | null;
  autoSave: boolean;
  autoSaveIntervalSec: number;
  maxUndoHistory: number;
  snapEnabled: boolean;
  snapThresholdPx: number;
  snapToGrid: boolean;
  snapGridSec: number;
  cheatSheetOpen: boolean;
  showFramesInRuler: boolean;
  /** O6: 预览性能诊断面板（每帧耗时/缓存命中率） */
  showPerfPanel: boolean;
  /**
   * 连续播放（devplan M1 回滚开关；**本键是新增项，不是历史开关**）。
   *
   * 开 = 新路径：视频元素连续解码 + 播放中不逐帧 seek + 解码池限流（≤2 路）；
   * 关 = 旧路径：每帧 seek 取帧（会看到「一帧一帧」，作为 A/B 与回滚手段）。
   * 现按 PRD W1.1 改为**默认开启**（缺省 true）；用户显式存过 false 则尊重其选择。
   */
  previewContinuousPlayback: boolean;
  defaultFps: number;
  defaultResolution: { width: number; height: number };
  /** 轮 89：后端离线时是否回退演示假数据（生产默认关；仅本地体验可开） */
  allowDemoFallback: boolean;
  /** 侧栏折叠偏好（持久化） */
  sidebarCollapsed: boolean;

  // Actions
  setApiBaseUrl: (url: string) => void;
  setTheme: (theme: ThemePreference) => void;
  setLanguage: (lang: LocaleCode) => Promise<boolean>;
  setAuthToken: (token: string | null) => void;
  setAutoSave: (enabled: boolean) => void;
  setAutoSaveIntervalSec: (sec: number) => void;
  setSnapEnabled: (enabled: boolean) => void;
  setSnapThreshold: (px: number) => void;
  setSnapToGrid: (enabled: boolean) => void;
  setSnapGridSec: (sec: number) => void;
  setCheatSheetOpen: (open: boolean) => void;
  setShowFramesInRuler: (v: boolean) => void;
  setShowPerfPanel: (v: boolean) => void;
  setPreviewContinuousPlayback: (v: boolean) => void;
  setDefaultFps: (fps: number) => void;
  setDefaultResolution: (res: { width: number; height: number }) => void;
  setAllowDemoFallback: (v: boolean) => void;
  setSidebarCollapsed: (v: boolean) => void;
  /** 恢复默认本机偏好（保留 API 连接地址与内存态令牌） */
  resetEditorPrefs: () => void;
}

export function resolveEffectiveTheme(pref: ThemePreference): 'dark' | 'light' {
  if (pref === 'light' || pref === 'dark') return pref;
  const prefersLight =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: light)').matches
      : false;
  return prefersLight ? 'light' : 'dark';
}

function applyThemeToDom(pref: ThemePreference) {
  if (typeof document === 'undefined') return;
  const effective = resolveEffectiveTheme(pref);
  document.documentElement.classList.toggle('dark', effective === 'dark');
  document.documentElement.classList.toggle('light', effective === 'light');
}

/** Load persisted editor preferences. */
function loadEditorPrefs() {
  const raw = loadPref<Record<string, unknown>>('editorPrefs', {});
  const num = (v: unknown, def: number, lo: number, hi: number) =>
    typeof v === 'number' && isFinite(v) ? Math.min(Math.max(v, lo), hi) : def;
  const theme: ThemePreference =
    raw.theme === 'light' ? 'light'
    : raw.theme === 'dark' ? 'dark'
    : raw.theme === 'system' ? 'system'
    : 'system';
  return {
    snapEnabled: typeof raw.snapEnabled === 'boolean' ? raw.snapEnabled : true,
    snapThresholdPx: num(raw.snapThresholdPx, 8, 0, 100),
    snapToGrid: typeof raw.snapToGrid === 'boolean' ? raw.snapToGrid : false,
    snapGridSec: num(raw.snapGridSec, 1, 0.05, 60),
    showFramesInRuler: typeof raw.showFramesInRuler === 'boolean' ? raw.showFramesInRuler : false,
    showPerfPanel: typeof raw.showPerfPanel === 'boolean' ? raw.showPerfPanel : false,
    autoSave: typeof raw.autoSave === 'boolean' ? raw.autoSave : true,
    autoSaveIntervalSec: num(raw.autoSaveIntervalSec, 30, 10, 300),
    defaultFps: typeof raw.defaultFps === 'number'
      && isFinite(raw.defaultFps) && raw.defaultFps >= 1 && raw.defaultFps <= 240
      ? Math.round(raw.defaultFps) : 30,
    defaultResolution: (() => {
      const res = raw.defaultResolution;
      if (!res || typeof res !== 'object' || Array.isArray(res)) return { width: 1920, height: 1080 };
      const r = res as Record<string, unknown>;
      const valid = (v: unknown) => typeof v === 'number' && isFinite(v) && v >= 16 && v <= 7680;
      if (!valid(r.width) || !valid(r.height)) return { width: 1920, height: 1080 };
      return { width: Math.round(r.width as number), height: Math.round(r.height as number) };
    })(),
    previewContinuousPlayback: typeof raw.previewContinuousPlayback === 'boolean'
      ? raw.previewContinuousPlayback
      : true,
    theme,
    language: isSupportedLocale(raw.language) ? raw.language : DEFAULT_LOCALE,
    allowDemoFallback: typeof raw.allowDemoFallback === 'boolean' ? raw.allowDemoFallback : false,
    sidebarCollapsed: typeof raw.sidebarCollapsed === 'boolean' ? raw.sidebarCollapsed : false,
  };
}

/** 加载持久化的连接配置（仅 API 地址）。WS 已移除（W9）。
 * 安全约束：access token 仅存内存，绝不落 localStorage（审计 P0 修复）。
 * 旧版本曾把 authToken 写入 connectionPrefs，这里读取时主动擦除残留。 */
function loadConnectionPrefs() {
  const raw = loadPref<Record<string, unknown>>('connectionPrefs', {});
  if (raw.authToken !== undefined) {
    savePref('connectionPrefs', {
      apiBaseUrl: typeof raw.apiBaseUrl === 'string' && raw.apiBaseUrl !== '' ? raw.apiBaseUrl : '',
    });
  }
  if (typeof raw.apiBaseUrl === 'string') {
    return { apiBaseUrl: raw.apiBaseUrl };
  }
  return {};
}

const prefs = loadEditorPrefs();
const connPrefs = loadConnectionPrefs();

export const useSettingsStore = create<SettingsState>((set, get) => ({
  apiBaseUrl: connPrefs.apiBaseUrl ?? import.meta.env.VITE_API_BASE_URL ?? '',
  theme: prefs.theme,
  language: prefs.language,
  languageLoading: false,
  authToken: null,
  autoSave: prefs.autoSave,
  autoSaveIntervalSec: prefs.autoSaveIntervalSec,
  maxUndoHistory: 200,
  snapEnabled: prefs.snapEnabled,
  snapThresholdPx: prefs.snapThresholdPx,
  snapToGrid: prefs.snapToGrid,
  snapGridSec: prefs.snapGridSec,
  cheatSheetOpen: false,
  showFramesInRuler: prefs.showFramesInRuler,
  showPerfPanel: prefs.showPerfPanel,
  previewContinuousPlayback: prefs.previewContinuousPlayback,
  defaultFps: prefs.defaultFps,
  defaultResolution: prefs.defaultResolution,
  allowDemoFallback: prefs.allowDemoFallback,
  sidebarCollapsed: prefs.sidebarCollapsed,

  setApiBaseUrl: (url) => { set({ apiBaseUrl: url }); persistConnectionPrefs(); },
  setTheme: (theme) => {
    applyThemeToDom(theme);
    set({ theme });
    persistEditorPrefs();
  },
  setLanguage: async (lang) => {
    if (!isSupportedLocale(lang)) return false;
    set({ languageLoading: true });
    try {
      await loadAndSwitchLanguage(lang);
      set({ language: lang, languageLoading: false });
      persistEditorPrefs();
      return true;
    } catch (err) {
      console.warn('[settingsStore] 语言切换失败:', err);
      set({ languageLoading: false });
      return false;
    }
  },
  // token 仅驻留内存，不持久化（审计 P0 修复）
  setAuthToken: (token) => { set({ authToken: token }); },
  setAutoSave: (enabled) => { set({ autoSave: enabled }); persistEditorPrefs(); },
  setAutoSaveIntervalSec: (sec) => {
    const clamped = Math.min(Math.max(Math.round(sec), 10), 300);
    set({ autoSaveIntervalSec: clamped });
    persistEditorPrefs();
  },
  setSnapEnabled: (enabled) => { set({ snapEnabled: enabled }); persistEditorPrefs(); },
  setSnapThreshold: (px) => { set({ snapThresholdPx: px }); persistEditorPrefs(); },
  setSnapToGrid: (enabled) => { set({ snapToGrid: enabled }); persistEditorPrefs(); },
  setSnapGridSec: (sec) => { set({ snapGridSec: sec }); persistEditorPrefs(); },
  setCheatSheetOpen: (open) => set({ cheatSheetOpen: open }),
  setShowFramesInRuler: (v) => { set({ showFramesInRuler: v }); persistEditorPrefs(); },
  setShowPerfPanel: (v) => { set({ showPerfPanel: v }); persistEditorPrefs(); },
  setPreviewContinuousPlayback: (v) => { set({ previewContinuousPlayback: v }); persistEditorPrefs(); },
  setDefaultFps: (fps) => { set({ defaultFps: fps }); persistEditorPrefs(); },
  setDefaultResolution: (res) => { set({ defaultResolution: res }); persistEditorPrefs(); },
  setAllowDemoFallback: (v) => { set({ allowDemoFallback: v }); persistEditorPrefs(); },
  setSidebarCollapsed: (v) => { set({ sidebarCollapsed: v }); persistEditorPrefs(); },
  resetEditorPrefs: () => {
    const prevLang = get().language;
    const defaults = {
      theme: 'system' as ThemePreference,
      autoSave: true,
      autoSaveIntervalSec: 30,
      snapEnabled: true,
      snapThresholdPx: 8,
      snapToGrid: false,
      snapGridSec: 1,
      showFramesInRuler: false,
      showPerfPanel: false,
      previewContinuousPlayback: true,
      defaultFps: 30,
      defaultResolution: { width: 1920, height: 1080 },
      allowDemoFallback: false,
      sidebarCollapsed: false,
      language: prevLang,
    };
    applyThemeToDom(defaults.theme);
    set(defaults);
    persistEditorPrefs();
  },
}));

function persistEditorPrefs() {
  const s = useSettingsStore.getState();
  savePref('editorPrefs', {
    snapEnabled: s.snapEnabled,
    snapThresholdPx: s.snapThresholdPx,
    snapToGrid: s.snapToGrid,
    snapGridSec: s.snapGridSec,
    showFramesInRuler: s.showFramesInRuler,
    showPerfPanel: s.showPerfPanel,
    previewContinuousPlayback: s.previewContinuousPlayback,
    theme: s.theme,
    language: s.language,
    allowDemoFallback: s.allowDemoFallback,
    defaultFps: s.defaultFps,
    defaultResolution: s.defaultResolution,
    autoSave: s.autoSave,
    autoSaveIntervalSec: s.autoSaveIntervalSec,
    sidebarCollapsed: s.sidebarCollapsed,
  });
}

/** 持久化连接配置到 localStorage（键：clipwright.connectionPrefs）。仅含 API 地址。 */
function persistConnectionPrefs() {
  const s = useSettingsStore.getState();
  savePref('connectionPrefs', {
    apiBaseUrl: s.apiBaseUrl,
  });
}

// Apply stored theme on module load + follow system theme when preference === 'system'
if (typeof document !== 'undefined') {
  applyThemeToDom(prefs.theme);
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener?.('change', () => {
      if (useSettingsStore.getState().theme === 'system') {
        applyThemeToDom('system');
      }
    });
  }
}
