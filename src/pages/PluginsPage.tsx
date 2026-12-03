import { useTranslation } from 'react-i18next';
import { PluginsPanel } from '@/features/settings/PluginsPanel';

/**
 * PluginsPage — 规范唯一入口 `/plugins`（裁定 D2）。
 * 主侧栏与设置中心统一指向此页，`/settings/plugins` 自动重定向至此。
 */
export function PluginsPage() {
  const { t } = useTranslation();

  return (
    <div className="h-full overflow-y-auto bg-surface">
      <div className="max-w-[1200px] mx-auto px-6 lg:px-8 py-7 space-y-6">
        <header className="pb-5 border-b border-outline-variant/20">
          <p className="font-mono text-label-sm tracking-[0.22em] text-primary uppercase mb-1">
            {t('plugins.kicker')}
          </p>
          <h1 className="text-headline font-bold text-on-surface tracking-tight">
            {t('plugins.title')}
          </h1>
          <p className="text-body-sm text-on-surface-variant mt-1 max-w-[600px]">
            {t('plugins.desc')}
          </p>
        </header>
        <PluginsPanel />
      </div>
    </div>
  );
}
