import { createContext, Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from '@tanstack/react-router';
import { Menu, Film, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { PluginMount, usePluginMountItems } from '@/features/plugins/PluginMount';
import { AppSidebar, openCommandPalette } from './AppSidebar';

/**
 * 标记子组件已处于 AppShellLayout 内部（例如 StandardLayout 可据此省略重复顶栏/返回按钮）。
 */
export const InsideAppShellContext = createContext(false);

function ContentPendingFallback() {
  return (
    <div className="p-8 max-w-5xl mx-auto space-y-5" aria-busy="true">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
        <Skeleton className="h-36 w-full rounded-cw-md" />
        <Skeleton className="h-36 w-full rounded-cw-md" />
        <Skeleton className="h-36 w-full rounded-cw-md" />
      </div>
    </div>
  );
}

/**
 * AppShellLayout — 持久主工作台外壳（M1）。
 *
 * 所有非沉浸式路由（首页 / 创作 / 项目 / 类型 / 人格 / 音色 / 插件 / 设置 / 帮助）
 * 共享同一挂载实例：切页时主侧栏零卸载、零重绘，仅内容区执行局部 Suspense 与轻量入场过渡。
 */
export function AppShellLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const topbarItems = usePluginMountItems('shell.topbar-actions', { pathname: location.pathname, isDesktop });

  const inSettingsArea =
    location.pathname === '/settings'
    || location.pathname.startsWith('/settings/')
    || location.pathname === '/pipeline-admin';

  // 进入设置域时在设置二级栏内部切页不重复触发外层动画；只按一级路由段做轻量过渡
  const topSegment = inSettingsArea ? '__settings__' : location.pathname;

  // 回到桌面宽度或路由变更时自动关闭移动抽屉
  useEffect(() => {
    if (isDesktop && mobileMenuOpen) setMobileMenuOpen(false);
  }, [isDesktop, mobileMenuOpen]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  return (
    <InsideAppShellContext.Provider value={true}>
      <div className="relative h-full w-full flex flex-col lg:flex-row bg-surface text-on-surface overflow-hidden">
        {/* Studio Editorial 极克制顶部环境漫射（无噪点网格） */}
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden>
          <div
            className="absolute -top-48 left-1/4 w-[760px] h-[360px] rounded-full opacity-[0.055] dark:opacity-[0.07]"
            style={{ background: 'radial-gradient(ellipse, var(--cw-primary) 0%, transparent 70%)' }}
          />
        </div>

        {/* 窄屏顶部精简条 */}
        {!isDesktop && (
          <header className="relative z-20 h-12 shrink-0 flex items-center justify-between px-3 border-b border-outline-variant/25 bg-surface-container-low/95">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('nav.openMenu')}
              className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-cw-xs bg-primary-container flex items-center justify-center">
                <Film className="w-3.5 h-3.5 text-on-primary-container" />
              </span>
              <span className="text-body-sm font-bold text-on-surface">{t('common.appName')}</span>
            </div>
            <div className="flex items-center gap-1">
              <PluginMount id="shell.topbar-actions" context={{ pathname: location.pathname, isDesktop }} />
              <button
                type="button"
                onClick={openCommandPalette}
                aria-label={t('nav.quickJump')}
                className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>
            </div>
          </header>
        )}

        {/* 桌面持久主侧栏 */}
        {isDesktop && (
          <div className="relative z-20 h-full shrink-0">
            <AppSidebar autoCompact={inSettingsArea} />
          </div>
        )}

        {/* 窄屏左侧滑出抽屉 */}
        {!isDesktop && mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-scrim"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden
            />
            <div className="relative z-10 h-full shadow-2xl">
              <AppSidebar drawerMode onNavigate={() => setMobileMenuOpen(false)} />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={t('common.close')}
                className="absolute top-3 right-3 p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* 内容主区：顶部插件扩展栏 + 局部 ErrorBoundary + 局部 Suspense */}
        <div className="relative z-10 flex-1 min-w-0 h-full overflow-hidden flex flex-col">
          {isDesktop && topbarItems.length > 0 && (
            <header
              data-testid="app-shell-topbar"
              className="h-11 shrink-0 flex items-center justify-end gap-2 px-4 border-b border-outline-variant/20 bg-surface-container-low/80 backdrop-blur-sm"
            >
              <PluginMount
                id="shell.topbar-actions"
                context={{ pathname: location.pathname, isDesktop }}
              />
            </header>
          )}
          <ErrorBoundary region={t('common.appName')}>
            <Suspense fallback={<ContentPendingFallback />}>
              <div key={topSegment} className="cw-route-enter flex-1 min-h-0 h-full overflow-hidden flex flex-col">
                <Outlet />
              </div>
            </Suspense>
          </ErrorBoundary>
        </div>
      </div>
    </InsideAppShellContext.Provider>
  );
}
