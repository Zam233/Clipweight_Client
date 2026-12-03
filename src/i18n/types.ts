export type LocaleCode = 'zh' | 'en';

export interface LocaleMeta {
  code: LocaleCode;
  /** 英文/通用标识名 */
  label: string;
  /** 本语言原生展示名 */
  nativeLabel: string;
}

export const DEFAULT_LOCALE: LocaleCode = 'zh';

/**
 * 已注册可用语言表。
 * 新增语言只需在 `src/locales/<code >.json` 放置对应翻译文件，并在此处登记元数据。
 */
export const AVAILABLE_LOCALES: readonly LocaleMeta[] = [
  { code: 'zh', label: 'Chinese (Simplified)', nativeLabel: '简体中文' },
  { code: 'en', label: 'English', nativeLabel: 'English' },
] as const;

export function isSupportedLocale(value: unknown): value is LocaleCode {
  return typeof value === 'string' && AVAILABLE_LOCALES.some((l) => l.code === value);
}
