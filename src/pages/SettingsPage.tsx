import { useMemo } from 'react';
import { useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { PreferencesPanel } from '@/features/settings/PreferencesPanel';
import { Slot } from '@/features/plugins/Slot';
import type { PrefSectionId } from '@/features/settings/SettingsSearchIndex';

const VALID_SECTIONS: readonly PrefSectionId[] = ['connection', 'appearance', 'editor', 'keybindings', 'usage'];

/**
 * SettingsPage — `/settings`：统一设置中心的本机偏好主页（M3）。
 *
 * - 外壳与全部系统控制台入口由持久 `SettingsLayout` 左侧分组导航承担（不再重复渲染 17 张大卡片）；
 * - 支持 `?section=...&highlight=...` 锚点定位与设置项高亮；
 * - 插件贡献的 `settings.section` 分区固定排在最后，无贡献零占位。
 */
export function SettingsPage() {
  const { t } = useTranslation();
  const location = useLocation();

  const { focusSection, highlightKey } = useMemo(() => {
    const params = new URLSearchParams(location.searchStr || '');
    const rawSec = params.get('section');
    const sec = VALID_SECTIONS.includes(rawSec as PrefSectionId) ? (rawSec as PrefSectionId) : null;
    const hl = params.get('highlight');
    return { focusSection: sec, highlightKey: hl };
  }, [location.searchStr]);

  return (
    <div className="max-w-3xl space-y-6 pb-10">
      <header className="pb-4 border-b border-outline-variant/20">
        <h1 className="text-headline font-bold text-on-surface tracking-tight">
          {t('settings.pageTitle')}
        </h1>
        <p className="text-body-sm text-on-surface-variant mt-1">
          {t('settings.pageDesc')}
        </p>
      </header>

      <PreferencesPanel focusSection={focusSection} highlightKey={highlightKey} />

      {/* 插件 Hook 进设置页的分区——固定排在最后，无贡献不占位 */}
      <section>
        <Slot name="settings.section" />
      </section>
    </div>
  );
}
