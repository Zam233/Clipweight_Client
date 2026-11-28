import { createContext, Suspense, useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { Link, Outlet, useLocation, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  Activity, ArrowUpRight, Captions, ChevronDown, Film, Puzzle, Search,
  SlidersHorizontal, Sparkles, Type, Wrench, X,
} from 'lucide-react';
import { usePluginSlots } from '@/features/plugins/usePluginSlots';
import { safePluginPath, usableContributions } from '@/features/plugins/slots';
import {
  SETTINGS_GROUPS,
  SETTINGS_NAV_ITEMS,
  type SettingsNavItem,
} from '@/features/settings/settingsNav';
import {
  SETTING_SEARCH_ENTRIES,
  matchKeywords,
} from '@/features/settings/SettingsSearchIndex';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';

/**
 * 标记当前页面处于持久 SettingsLayout 内部：
 * 旧 `ConsoleShell` 检测到此上下文后自动透传 `children`，避免双层外壳与重复轮询。
 */
export const InsideSettingsLayoutContext = createContext(false);

const PLUGIN_NAV_ICONS: Record<string, typeof Puzzle> = {
  Activity, Wrench, SlidersHorizontal, Puzzle, Sparkles, Type, Film, Captions,
};

function SettingsContentSkeleton() {
  useTranslation();
  return (
    <div className="max-w-4xl mx-auto space-y-4 py-2" aria-busy="true">
      <Skeleton className="h-7 w-44" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <Skeleton className="h-44 w-full rounded-cw-md" />
      <Skeleton className="h-44 w-full rounded-cw-md" />
    </div>
  );
}

/**
 * SettingsLayout — 统一设置中心持久二级外壳（M1 · PRD §5.1）。
 *
 * 合并原 `/settings` 与 `ConsoleShell`：
 * - 左栏：设置全局搜索 + 5 大内核分组 + 底部插件扩展组，切换子页永不卸载、保留滚动位置；
 * - 右栏：局部 ErrorBoundary + 局部 Suspense + 内容微过渡；
 * - 裁定 D2：视频类型总览与插件管理直达 `/types`、`/plugins`。
 */
export function SettingsLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const searchParams = useMemo(() => new URLSearchParams(location.searchStr || ''), [location.searchStr]);
  const activeSection = searchParams.get('section') || 'connection';

  // D-3a：插件贡献的管理导航项（nav.settings）
  const pluginNav = usableContributions(
    usePluginSlots('nav.settings'),
    {},
    (c) => safePluginPath((c.payload as { to?: unknown } | undefined)?.to) !== null,
  );

  const filteredNavItems = useMemo(() => {
    if (!query.trim()) return SETTINGS_NAV_ITEMS;
    return SETTINGS_NAV_ITEMS.filter((item) =>
      matchKeywords(query, [
        t(item.labelKey),
        item.descKey ? t(item.descKey) : item.fallbackDesc,
        item.fallbackLabel,
        item.code,
        ...item.keywords,
      ]),
    );
  }, [query, t]);

  const filteredSettingHits = useMemo(() => {
    if (!query.trim()) return [];
    return SETTING_SEARCH_ENTRIES.filter((entry) =>
      matchKeywords(query, [t(entry.labelKey), ...entry.keywords]),
    );
  }, [query, t]);

  const filteredPluginNav = useMemo(() => {
    if (!query.trim()) return pluginNav;
    return pluginNav.filter((c) => matchKeywords(query, [asText(c.title), c.id, 'plugin', i18nT('commonExtra.k_76fcd732')]));
  }, [pluginNav, query]);

  const isItemActive = (item: SettingsNavItem) => {
    if (item.section) {
      return location.pathname === '/settings' && activeSection === item.section;
    }
    return location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
  };

  const handleItemClick = (item: SettingsNavItem) => {
    setMobileNavOpen(false);
    if (item.section) {
      void navigate({
        to: '/settings',
        search: { section: item.section } as never,
      });
      return;
    }
    void navigate({ to: item.to as never });
  };

  const handleSettingHitClick = (section: string, highlightKey: string) => {
    setMobileNavOpen(false);
    void navigate({
      to: '/settings',
      search: { section, highlight: highlightKey } as never,
    });
  };

  const navListContent = (
    <div className="space-y-4">
      {/* 搜索框命中本机偏好具体设置项时，顶部展示直达条目 */}
      {filteredSettingHits.length > 0 && (
        <div className="space-y-0.5">
          <p className="px-2.5 pb-1 text-[10px] font-medium uppercase tracking-[0.14em] text-primary">
            {t('command.groupSettings')}
          </p>
          {filteredSettingHits.map((hit) => (
            <button
              key={hit.id}
              type="button"
              onClick={() => handleSettingHitClick(hit.section, hit.highlightKey)}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-cw-sm text-left text-caption text-on-surface hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer"
            >
              <Search className="w-3 h-3 shrink-0 opacity-60" />
              <span className="truncate">{t(hit.labelKey)}</span>
            </button>
          ))}
        </div>
      )}

      {SETTINGS_GROUPS.map((group) => {
        const items = filteredNavItems.filter((it) => it.group === group.id);
        if (items.length === 0) return null;
        return (
          <div key={group.id} className="space-y-0.5">
            <p className="px-2.5 pb-1 text-[10px] font-medium uppercase tracking-[0.14em] text-on-surface-variant/60">
              {t(group.labelKey)}
            </p>
            {items.map((item) => {
              const Icon = item.icon;
              const active = isItemActive(item);
              const label = t(item.labelKey);
              if (item.section) {
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleItemClick(item)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-cw-sm text-left transition-colors duration-short3 cursor-pointer group',
                      active
                        ? 'bg-primary/12 text-primary ring-1 ring-primary/25'
                        : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container',
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-body-sm font-medium flex-1 truncate">{label}</span>
                  </button>
                );
              }
              return (
                <Link
                  key={item.id}
                  to={item.to as never}
                  preload="intent"
                  onClick={() => setMobileNavOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-cw-sm text-left transition-colors duration-short3 group',
                    active
                      ? 'bg-primary/12 text-primary ring-1 ring-primary/25'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container',
                  )}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-body-sm font-medium flex-1 truncate">{label}</span>
                  {item.standalone ? (
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-50 group-hover:opacity-100" />
                  ) : (
                    <span className={cn('font-mono text-[10px] shrink-0', active ? 'text-primary/80' : 'text-on-surface-variant/40')}>
                      {item.code}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        );
      })}

      {/* 插件贡献的管理页面（无贡献时不渲染分组标题） */}
      {filteredPluginNav.length > 0 && (
        <div className="space-y-0.5">
          <p className="px-2.5 pb-1 text-[10px] font-medium uppercase tracking-[0.14em] text-on-surface-variant/60">
            {t('nav.settingsGroupPlugins')}
          </p>
          {filteredPluginNav.map((c) => {
            const to = safePluginPath((c.payload as { to?: unknown } | undefined)?.to);
            if (!to) return null;
            const Icon = PLUGIN_NAV_ICONS[c.icon ?? ''] ?? Puzzle;
            const active = location.pathname === to;
            return (
              <Link
                key={c.id}
                to={to as never}
                preload="intent"
                onClick={() => setMobileNavOpen(false)}
                className={cn(
                  'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-cw-sm text-left transition-colors duration-short3',
                  active
                    ? 'bg-primary/12 text-primary ring-1 ring-primary/25'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container',
                )}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-body-sm font-medium flex-1 truncate">{asText(c.title)}</span>
              </Link>
            );
          })}
        </div>
      )}

      {filteredNavItems.length === 0 && filteredSettingHits.length === 0 && filteredPluginNav.length === 0 && (
        <p className="px-3 py-6 text-center text-caption text-on-surface-variant/70">
          {t('common.noResults')}
        </p>
      )}
    </div>
  );

  return (
    <InsideSettingsLayoutContext.Provider value={true}>
      <div data-testid="settings-layout" className="flex flex-col lg:flex-row h-full w-full min-h-0 overflow-hidden bg-surface">
        {/* 窄屏可展开设置菜单条 */}
        <div className="lg:hidden border-b border-outline-variant/25 bg-surface-container-low/80 px-4 py-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            className="w-full flex items-center justify-between text-body-sm font-semibold text-on-surface cursor-pointer"
          >
            <span>{t('nav.settingsTitle')}</span>
            <ChevronDown className={cn('w-4 h-4 transition-transform', mobileNavOpen && 'rotate-180')} />
          </button>
          {mobileNavOpen && (
            <div className="mt-3 pt-3 border-t border-outline-variant/20 max-h-[60vh] overflow-y-auto space-y-3">
              <div className="flex items-center gap-2 bg-surface rounded-cw-sm border border-outline-variant/30 px-2.5 py-1.5">
                <Search className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('nav.settingsSearchPlaceholder')}
                  className="flex-1 bg-transparent text-body-sm text-on-surface outline-none placeholder:text-on-surface-variant/50"
                />
                {query && (
                  <button type="button" onClick={() => setQuery('')} className="text-on-surface-variant hover:text-on-surface cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {navListContent}
            </div>
          )}
        </div>

        {/* 桌面端持久设置二级侧栏 */}
        <aside
          data-testid="settings-sidebar"
          className="hidden lg:flex w-[240px] shrink-0 flex-col h-full border-r border-outline-variant/25 bg-surface-container-low/50"
        >
          <div className="px-4 pt-4 pb-3 border-b border-outline-variant/15 shrink-0 space-y-2.5">
            <h1 className="text-title-sm font-bold text-on-surface tracking-tight">{t('nav.settingsTitle')}</h1>
            <div className="flex items-center gap-2 bg-surface rounded-cw-sm border border-outline-variant/30 focus-within:border-primary transition-colors px-2.5 py-1.5">
              <Search className="w-3.5 h-3.5 text-on-surface-variant/70 shrink-0" />
              <input
                data-testid="settings-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('nav.settingsSearchPlaceholder')}
                className="flex-1 min-w-0 bg-transparent text-caption text-on-surface outline-none placeholder:text-on-surface-variant/50"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={t('common.clear')}
                  className="text-on-surface-variant/60 hover:text-on-surface cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto px-2.5 py-3">
            {navListContent}
          </nav>
        </aside>

        {/* 右侧设置内容区 */}
        <main className="flex-1 min-w-0 h-full overflow-y-auto px-6 py-6 lg:px-8">
          <ErrorBoundary region={t('nav.settingsTitle')}>
            <Suspense fallback={<SettingsContentSkeleton />}>
              <div key={location.pathname} className="cw-route-enter max-w-5xl mx-auto">
                <Outlet />
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    </InsideSettingsLayoutContext.Provider>
  );
}
