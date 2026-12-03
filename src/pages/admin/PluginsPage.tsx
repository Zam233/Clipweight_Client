import { ConsoleShell, ConsoleHeading } from './ConsoleShell';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { PluginsPanel } from '@/features/settings/PluginsPanel';

/**
 * PluginsPage — `/settings/plugins`：插件管理的独立页外壳。
 *
 * 全部能力在 `PluginsPanel` 里（首页「插件」tab 渲染同一份），本文件只提供
 * 控制台外壳与页头。
 */
export function PluginsPage() {
  useTranslation();
  return (
    <ConsoleShell>
      <ConsoleHeading kicker="Extensions / Plugins" title={i18nT('nav.consolePlugins')}
        desc={i18nT('admin_plugins.k_f7961050')} />
      <PluginsPanel />
    </ConsoleShell>
  );
}
