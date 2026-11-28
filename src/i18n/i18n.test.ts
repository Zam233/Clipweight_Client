// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import zh from '@/locales/zh.json';
import en from '@/locales/en.json';
import {
  i18n,
  t,
  initI18n,
  loadAndSwitchLanguage,
  isLocaleLoaded,
  discoveredLocaleCodes,
  DEFAULT_LOCALE,
} from './index';

function collectLeafKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

describe('i18n 动态语言包与 JSON 键完整性', () => {
  beforeEach(async () => {
    await loadAndSwitchLanguage(DEFAULT_LOCALE);
  });

  it('通过 src/locales/*.json 自动发现 zh 与 en 语言包', () => {
    const codes = discoveredLocaleCodes();
    expect(codes).toContain('zh');
    expect(codes).toContain('en');
  });

  it('默认语言为 zh 且无需等待即可同步翻译', () => {
    expect(i18n.language).toBe('zh');
    expect(t('nav.home')).toBe('首页');
    expect(t('home.tracksCount', { count: 4 })).toBe('4 轨');
  });

  it('动态加载并切换至 en 后立即生效，并更新 html lang', async () => {
    await loadAndSwitchLanguage('en');
    expect(isLocaleLoaded('en')).toBe(true);
    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(t('nav.home')).toBe('Home');
    expect(t('home.tracksCount', { count: 4 })).toBe('4 tracks');
  });

  it('initI18n 收到非法语言码时安全回落默认 zh', async () => {
    const resolved = await initI18n('xx-invalid');
    expect(resolved).toBe('zh');
    expect(i18n.language).toBe('zh');
    expect(document.documentElement.lang).toBe('zh-CN');
  });

  it('缺失键自动回退至 zh（绝不返回空值）', async () => {
    await loadAndSwitchLanguage('en');
    i18n.addResource('zh', 'translation', '__onlyInZh', '仅中文存在');
    expect(t('__onlyInZh')).toBe('仅中文存在');
  });

  it('zh.json 与 en.json 叶节点键集合 100% 一致，且所有中文值非空', () => {
    const zhKeys = collectLeafKeys(zh as Record<string, unknown>);
    const enKeys = collectLeafKeys(en as Record<string, unknown>);
    expect(enKeys).toEqual(zhKeys);
    for (const k of zhKeys) {
      const val = k.split('.').reduce<unknown>((acc, part) => (acc as Record<string, unknown>)[part], zh);
      expect(typeof val).toBe('string');
      expect((val as string).trim().length).toBeGreaterThan(0);
    }
  });
});
