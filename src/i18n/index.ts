/**
 * i18n 动态语言包引擎（PRD §6 / M0）。
 *
 * 设计要点：
 * 1. 所有语言 JSON 放在独立目录 `src/locales/*.json`；
 * 2. 通过 Vite `import.meta.glob('../locales/*.json')` 动态懒加载非默认语言，
 *    打包时每个语言 JSON 拆分为独立异步 chunk；
 * 3. `zh.json` 同时作为同步回退兜底（fallbackLng），保障首屏与单测零裸 key 闪烁；
 * 4. 切换语言时按需加载并缓存 bundle，加载失败时保持原语言不崩页。
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zhFallback from '@/locales/zh.json';
import { DEFAULT_LOCALE, isSupportedLocale, type LocaleCode } from './types';

export { AVAILABLE_LOCALES, DEFAULT_LOCALE, isSupportedLocale, type LocaleCode, type LocaleMeta } from './types';

type LocaleBundle = Record<string, unknown>;
type LocaleModuleLoader = () => Promise<{ default: LocaleBundle } | LocaleBundle>;

// Vite 动态发现 `src/locales/*.json`，构建时每个 JSON 自动产出独立 chunk。
const rawGlobLoaders = import.meta.glob<{ default: LocaleBundle } | LocaleBundle>('../locales/*.json');

/** 规范化为 `code -> loader` 映射，便于测试注入与扩展新语言。 */
function buildLocaleLoaders(): Record<string, LocaleModuleLoader> {
  const map: Record<string, LocaleModuleLoader> = {};
  for (const [path, loader] of Object.entries(rawGlobLoaders)) {
    const match = path.match(/\/([a-zA-Z0-9_-]+)\.json$/);
    if (match) map[match[1]] = loader;
  }
  return map;
}

const localeLoaders = buildLocaleLoaders();
const loadedBundles = new Set<string>([DEFAULT_LOCALE]);
const inFlightLoads = new Map<string, Promise<LocaleBundle>>();

// 同步初始化默认语言兜底：避免单测或首屏同步渲染时出现裸 key。
if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    lng: DEFAULT_LOCALE,
    fallbackLng: DEFAULT_LOCALE,
    resources: {
      [DEFAULT_LOCALE]: { translation: structuredClone(zhFallback) },
    },
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
    returnNull: false,
  });
}

function applyHtmlLang(lang: LocaleCode) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
  }
}

/** 列出当前通过 `src/locales/*.json` 自动发现到的语言码（含未加载的）。 */
export function discoveredLocaleCodes(): string[] {
  return Object.keys(localeLoaders).sort();
}

/** 查询某语言 JSON 是否已被动态加载进内存。 */
export function isLocaleLoaded(lang: string): boolean {
  return loadedBundles.has(lang);
}

/** 动态加载指定语言的 JSON bundle（并发去重 + 内存缓存）。 */
export async function loadLocaleBundle(lang: LocaleCode): Promise<LocaleBundle> {
  if (loadedBundles.has(lang) && i18n.hasResourceBundle(lang, 'translation')) {
    return i18n.getResourceBundle(lang, 'translation') as LocaleBundle;
  }
  const existing = inFlightLoads.get(lang);
  if (existing) return existing;

  const loader = localeLoaders[lang];
  if (!loader) {
    throw new Error(`Locale JSON not found for "${lang}"`);
  }

  const promise = loader()
    .then((mod) => {
      const bundle = ('default' in mod && mod.default && typeof mod.default === 'object'
        ? mod.default
        : mod) as LocaleBundle;
      i18n.addResourceBundle(lang, 'translation', bundle, true, true);
      loadedBundles.add(lang);
      return bundle;
    })
    .finally(() => {
      inFlightLoads.delete(lang);
    });

  inFlightLoads.set(lang, promise);
  return promise;
}

/**
 * 动态加载并切换当前界面语言。
 * 若目标语言尚未加载，先异步拉取对应 `src/locales/<lang>.json` 再切换。
 */
export async function loadAndSwitchLanguage(lang: LocaleCode): Promise<void> {
  if (!isSupportedLocale(lang)) {
    throw new Error(`Unsupported locale: ${String(lang)}`);
  }
  await loadLocaleBundle(lang);
  await i18n.changeLanguage(lang);
  applyHtmlLang(lang);
}

/**
 * 应用启动初始化：按持久化语言加载对应 JSON（失败回落 zh，不阻断首屏渲染）。
 */
export async function initI18n(initialLang?: string): Promise<LocaleCode> {
  const target: LocaleCode = isSupportedLocale(initialLang) ? initialLang : DEFAULT_LOCALE;
  try {
    await loadAndSwitchLanguage(target);
    return target;
  } catch (err) {
    console.warn('[i18n] 初始语言加载失败，回退默认中文:', err);
    await i18n.changeLanguage(DEFAULT_LOCALE);
    applyHtmlLang(DEFAULT_LOCALE);
    return DEFAULT_LOCALE;
  }
}

/** 非 React 场景（store / toast / 纯函数）的翻译辅助函数。 */
export function t(key: string, options?: Record<string, unknown>): string {
  return i18n.t(key, options) as string;
}

export { i18n };
export default i18n;
