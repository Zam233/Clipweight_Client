export type PrefSectionId = 'connection' | 'appearance' | 'editor' | 'keybindings' | 'usage';

export interface SettingSearchEntry {
  id: string;
  section: PrefSectionId;
  highlightKey: string;
  labelKey: string;
  keywords: string[];
}

/**
 * 本机偏好具体设置项检索表：供设置中心搜索框与全局 `Ctrl+K` 命令面板共用。
 */
export const SETTING_SEARCH_ENTRIES: readonly SettingSearchEntry[] = [
  {
    id: 'setting-api-url',
    section: 'connection',
    highlightKey: 'apiBaseUrl',
    labelKey: 'settings.apiUrlLabel',
    keywords: ['api', 'url', 'endpoint', 'host', '8080', '后端', '地址'],
  },
  {
    id: 'setting-api-token',
    section: 'connection',
    highlightKey: 'authToken',
    labelKey: 'settings.apiTokenLabel',
    keywords: ['token', 'auth', 'bearer', '401', 'clipwright_api_token', '令牌', '鉴权', '密钥'],
  },
  {
    id: 'setting-theme',
    section: 'appearance',
    highlightKey: 'theme',
    labelKey: 'settings.themeLabel',
    keywords: ['theme', 'dark', 'light', 'system', '主题', '暗色', '亮色', '外观'],
  },
  {
    id: 'setting-language',
    section: 'appearance',
    highlightKey: 'language',
    labelKey: 'settings.languageLabel',
    keywords: ['language', 'locale', 'i18n', 'zh', 'en', 'english', '语言', '中文', '英文'],
  },
  {
    id: 'setting-fps',
    section: 'editor',
    highlightKey: 'defaultFps',
    labelKey: 'settings.defaultFps',
    keywords: ['fps', 'framerate', '24', '30', '60', '帧率'],
  },
  {
    id: 'setting-resolution',
    section: 'editor',
    highlightKey: 'defaultResolution',
    labelKey: 'settings.defaultResolution',
    keywords: ['resolution', '1080p', '4k', 'vertical', '分辨率', '竖屏', '横屏'],
  },
  {
    id: 'setting-snap',
    section: 'editor',
    highlightKey: 'snapEnabled',
    labelKey: 'settings.snapEnabled',
    keywords: ['snap', 'magnet', 'grid', '吸附', '对齐', '网格'],
  },
  {
    id: 'setting-autosave',
    section: 'editor',
    highlightKey: 'autoSave',
    labelKey: 'settings.autoSave',
    keywords: ['autosave', 'save', 'interval', '自动保存', '间隔'],
  },
  {
    id: 'setting-continuous',
    section: 'editor',
    highlightKey: 'previewContinuousPlayback',
    labelKey: 'settings.continuousPlayback',
    keywords: ['preview', 'continuous', 'playback', 'decode', '连续播放', '解码', '预览'],
  },
  {
    id: 'setting-perf',
    section: 'editor',
    highlightKey: 'showPerfPanel',
    labelKey: 'settings.showPerfPanel',
    keywords: ['perf', 'fps', 'overlay', 'diagnostic', '性能', '诊断'],
  },
  {
    id: 'setting-demo',
    section: 'editor',
    highlightKey: 'allowDemoFallback',
    labelKey: 'settings.allowDemoFallback',
    keywords: ['demo', 'offline', 'fallback', '演示', '离线'],
  },
  {
    id: 'setting-keybindings',
    section: 'keybindings',
    highlightKey: 'keybindings',
    labelKey: 'settings.keybindingsTitle',
    keywords: ['shortcut', 'keybinding', 'hotkey', '快捷键', '组合键'],
  },
  {
    id: 'setting-usage',
    section: 'usage',
    highlightKey: 'usage',
    labelKey: 'settings.usageTitle',
    keywords: ['usage', 'tokens', 'llm', 'sources', 'pexels', '用量', '素材源'],
  },
] as const;

export function matchKeywords(query: string, texts: string[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return texts.some((txt) => txt.toLowerCase().includes(q));
}
