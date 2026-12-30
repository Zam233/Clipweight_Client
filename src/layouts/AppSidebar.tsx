import { useState, type ComponentType } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import * as Popover from '@radix-ui/react-popover';
import {
  Film, Home, FolderOpen, Shapes, User, Mic, Puzzle, Settings,
  HelpCircle, Sparkles, Search, PanelLeftClose, PanelLeftOpen,
  Play, X, RefreshCw, ArrowUpRight,
} from 'lucide-react';
import { usePluginSlots } from '@/features/plugins/usePluginSlots';
import { PluginMount } from '@/features/plugins/PluginMount';
import { safePluginPath, usableContributions } from '@/features/plugins/slots';
import { resolveSlotIcon } from '@/features/plugins/SlotIcon';
import { useSettingsStore } from '@/stores/settingsStore';
import { useProjectStore } from '@/stores/projectStore';
import { useCreationDraftStore } from '@/stores/creationDraftStore';
import { useHealthStore } from '@/stores/healthStore';
import { useBackendHealthDetail, buildHealthComponents } from '@/pages/useBackendHealth';
import { Tooltip } from '@/components/ui';
import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';

export interface AppSidebarProps {
  /** 在设置域自动收起为图标轨（宽屏避免双宽侧栏挤压视口） */
  autoCompact?: boolean;
  /** 移动端抽屉模式：始终展开且点击导航后关闭抽屉 */
  drawerMode?: boolean;
  onNavigate?: () => void;
}

export function openCommandPalette() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cw:open-command-palette'));
  }
}

export function AppSidebar({ autoCompact = false, drawerMode = false, onNavigate }: AppSidebarProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const pathname = location.pathname;

  const userCollapsed = useSettingsStore((s) => s.sidebarCollapsed);
  const setUserCollapsed = useSettingsStore((s) => s.setSidebarCollapsed);
  const [forceExpandInSettings, setForceExpandInSettings] = useState(false);

  const collapsed = drawerMode
    ? false
    : autoCompact
      ? !forceExpandInSettings
      : userCollapsed;

  const toggleCollapsed = () => {
    if (autoCompact) {
      setForceExpandInSettings((v) => !v);
    } else {
      setUserCollapsed(!userCollapsed);
    }
  };

  // 活跃项目快速返回
  const activeProjectId = useProjectStore((s) => s.projectId);
  const activeProjectName = useProjectStore((s) => s.projectName);
  const [dismissedProjectId, setDismissedProjectId] = useState<string | null>(null);
  const showReturnEditor = Boolean(
    activeProjectId
    && activeProjectId !== dismissedProjectId
    && !pathname.startsWith('/editor/')
    && !pathname.startsWith('/export/'),
  );

  // 未提交创作草稿指示点
  const hasDraft = useCreationDraftStore(
    (s) => Boolean(s.topic.trim() || s.script.trim() || s.creativePrompt.trim() || s.creativeAvoid.length > 0 || s.audio),
  );

  // 全局单例健康状态
  const health = useBackendHealthDetail();
  const refreshHealth = useHealthStore((s) => s.refreshHealth);
  const [refreshing, setRefreshing] = useState(false);
  const healthChips = buildHealthComponents(health.detail);
  const healthyCount = healthChips.filter((c) => c.tone === 'ok').length;

  // D-3a：插件主导航项（严格保留 usableContributions + safePluginPath 白名单）
  const pluginNav = usableContributions(
    usePluginSlots('nav.primary'),
    {},
    (c) => safePluginPath((c.payload as { to?: unknown } | undefined)?.to) !== null,
  );

  const isActive = (to: string) => {
    if (to === '/') return pathname === '/';
    if (to === '/settings') return pathname === '/settings' || pathname.startsWith('/settings/') || pathname === '/pipeline-admin';
    return pathname === to || pathname.startsWith(`${to}/`);
  };

  const handleRefreshHealth = async () => {
    setRefreshing(true);
    try {
      await refreshHealth();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <aside
      data-testid="app-sidebar"
      className={cn(
        'shrink-0 border-r border-outline-variant/25 bg-surface-container-low/95 flex flex-col h-full select-none transition-[width] duration-short4 ease-standard',
        collapsed ? 'w-[64px]' : 'w-[228px]',
      )}
    >
      {/* ── Brand + Collapse ── */}
      <div className={cn(
        'flex items-center h-14 shrink-0 border-b border-outline-variant/15',
        collapsed ? 'justify-center px-2' : 'justify-between px-4',
      )}>
        <Link
          to="/"
          preload="intent"
          onClick={onNavigate}
          className="flex items-center gap-2.5 min-w-0 group"
        >
          <span className="w-8 h-8 rounded-cw-sm bg-primary-container flex items-center justify-center shrink-0 ring-1 ring-primary/25 group-hover:ring-primary/50 transition-all">
            <Film className="w-4 h-4 text-on-primary-container" />
          </span>
          {!collapsed && (
            <div className="leading-tight truncate">
              <p className="text-body font-bold text-on-surface tracking-tight truncate">{t('common.appName')}</p>
              <p className="font-mono text-[9px] text-on-surface-variant/75 tracking-[0.22em]">{t('common.appBrand')}</p>
            </div>
          )}
        </Link>
        {!drawerMode && !collapsed && (
          <Tooltip content={t('nav.collapseSidebar')} side="right">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={t('nav.collapseSidebar')}
              className="p-1.5 rounded-cw-xs text-on-surface-variant/70 hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </Tooltip>
        )}
      </div>

      {/* ── Primary CTA + Quick Jump ── */}
      <div className={cn('pt-3 pb-2 space-y-1.5 shrink-0', collapsed ? 'px-2' : 'px-3')}>
        <PluginMount id="shell.sidebar-header" context={{ pathname }} className="w-full" />
        {collapsed ? (
          <Tooltip content={t('nav.startCreate')} side="right">
            <Link
              to="/create"
              preload="intent"
              onClick={onNavigate}
              aria-label={t('nav.startCreate')}
              className={cn(
                'relative w-10 h-10 mx-auto rounded-cw-sm flex items-center justify-center transition-all',
                isActive('/create')
                  ? 'bg-primary text-on-primary shadow-md shadow-primary/25'
                  : 'bg-primary-container text-on-primary-container hover:bg-primary hover:text-on-primary',
              )}
            >
              <Sparkles className="w-4 h-4" />
              {hasDraft && (
                <i
                  aria-label={t('nav.draftBadge')}
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-track-audio ring-2 ring-surface-container-low"
                />
              )}
            </Link>
          </Tooltip>
        ) : (
          <Link
            to="/create"
            preload="intent"
            onClick={onNavigate}
            className={cn(
              'relative w-full flex items-center gap-2 px-3 py-2 rounded-cw-sm text-body-sm font-medium transition-all',
              isActive('/create')
                ? 'bg-primary text-on-primary shadow-md shadow-primary/25'
                : 'bg-primary-container text-on-primary-container hover:bg-primary hover:text-on-primary',
            )}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="flex-1 truncate">{t('nav.startCreate')}</span>
            {hasDraft && (
              <span
                title={t('nav.draftBadge')}
                className="w-2 h-2 rounded-full bg-track-audio shrink-0"
              />
            )}
          </Link>
        )}

        {collapsed ? (
          <Tooltip content={`${t('nav.quickJump')} (Ctrl+K)`} side="right">
            <button
              type="button"
              onClick={openCommandPalette}
              aria-label={t('nav.quickJump')}
              className="w-10 h-9 mx-auto rounded-cw-sm flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/25 transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        ) : (
          <button
            type="button"
            onClick={openCommandPalette}
            data-testid="sidebar-quick-jump"
            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-cw-sm text-caption text-on-surface-variant/80 hover:text-on-surface bg-surface/60 hover:bg-surface-container border border-outline-variant/25 transition-colors cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="flex-1 text-left truncate">{t('nav.quickJump')}</span>
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant/80">
              Ctrl K
            </kbd>
          </button>
        )}
      </div>

      {/* ── Main Navigation ── */}
      <nav className={cn('flex-1 overflow-y-auto py-2 space-y-4', collapsed ? 'px-2' : 'px-3')}>
        <NavGroup label={t('nav.groupWorkspace')} collapsed={collapsed}>
          <SidebarLink to="/" icon={Home} label={t('nav.home')} active={isActive('/')} collapsed={collapsed} onNavigate={onNavigate} />
          <SidebarLink to="/projects" icon={FolderOpen} label={t('nav.projects')} active={isActive('/projects')} collapsed={collapsed} onNavigate={onNavigate} />
        </NavGroup>

        <NavGroup label={t('nav.groupAssets')} collapsed={collapsed}>
          <SidebarLink to="/types" icon={Shapes} label={t('nav.types')} active={isActive('/types')} collapsed={collapsed} onNavigate={onNavigate} />
          <SidebarLink to="/persona" icon={User} label={t('nav.personas')} active={isActive('/persona')} collapsed={collapsed} onNavigate={onNavigate} />
          <SidebarLink to="/voice" icon={Mic} label={t('nav.voices')} active={isActive('/voice')} collapsed={collapsed} onNavigate={onNavigate} />
          <SidebarLink to="/plugins" icon={Puzzle} label={t('nav.plugins')} active={isActive('/plugins')} collapsed={collapsed} onNavigate={onNavigate} />
          {pluginNav.map((c) => {
            const to = safePluginPath((c.payload as { to?: unknown } | undefined)?.to);
            if (!to) return null;
            return (
              <SidebarLink
                key={`${c.owner ?? ''}:${c.id}`}
                to={to}
                icon={resolveSlotIcon(c.icon, Puzzle)}
                label={asText(c.title)}
                active={isActive(to)}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
            );
          })}
        </NavGroup>
      </nav>

      {/* ── Bottom: Active Editor Return + Engine Health + System Links ── */}
      <div className={cn('border-t border-outline-variant/20 pt-2.5 pb-3 space-y-1.5 shrink-0', collapsed ? 'px-2' : 'px-3')}>
        {showReturnEditor && activeProjectId && (
          collapsed ? (
            <Tooltip content={`${t('nav.returnEditor')}: ${asText(activeProjectName)}`} side="right">
              <Link
                to="/editor/$projectId"
                params={{ projectId: activeProjectId }}
                onClick={onNavigate}
                aria-label={t('nav.returnEditor')}
                className="w-10 h-9 mx-auto rounded-cw-sm flex items-center justify-center bg-track-video/15 text-track-video border border-track-video/35 hover:bg-track-video/25 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
              </Link>
            </Tooltip>
          ) : (
            <div
              data-testid="return-editor-pill"
              className="flex items-center gap-1.5 rounded-cw-sm bg-track-video/12 border border-track-video/30 px-2.5 py-1.5 text-caption"
            >
              <Link
                to="/editor/$projectId"
                params={{ projectId: activeProjectId }}
                onClick={onNavigate}
                className="flex items-center gap-1.5 flex-1 min-w-0 text-track-video hover:underline"
              >
                <Play className="w-3 h-3 fill-current shrink-0" />
                <span className="truncate font-medium">
                  {t('nav.returnEditor')}：{asText(activeProjectName) || activeProjectId}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setDismissedProjectId(activeProjectId)}
                aria-label={t('nav.dismissEditor')}
                className="p-0.5 text-on-surface-variant/60 hover:text-on-surface cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )
        )}

        {/* Engine Health Capsule + Popover */}
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              data-testid="sidebar-health-trigger"
              aria-label={t('nav.enginePopoverTitle')}
              className={cn(
                'flex items-center gap-2 rounded-cw-sm border border-outline-variant/25 bg-surface/50 hover:bg-surface-container transition-colors cursor-pointer',
                collapsed ? 'w-10 h-9 mx-auto justify-center' : 'w-full px-2.5 py-1.5 text-left',
              )}
            >
              <i
                className={cn(
                  'w-2 h-2 rounded-full shrink-0',
                  health.status === 'online'
                    ? health.contractMismatch
                      ? 'bg-track-text'
                      : 'bg-track-audio'
                    : health.status === 'offline'
                      ? 'bg-error'
                      : 'bg-track-text animate-pulse',
                )}
              />
              {!collapsed && (
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-medium text-on-surface truncate leading-tight">
                    {health.status === 'online'
                      ? t('nav.engineReady')
                      : health.status === 'offline'
                        ? t('nav.engineOffline')
                        : t('nav.engineChecking')}
                  </p>
                  {health.status === 'online' && healthChips.length > 0 && (
                    <p className="font-mono tabular-nums text-[10px] text-on-surface-variant/75 leading-tight">
                      {t('nav.engineComponents', { ready: healthyCount, total: healthChips.length })}
                    </p>
                  )}
                </div>
              )}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="right"
              align="end"
              sideOffset={10}
              className="z-50 w-72 rounded-cw-md border border-outline-variant/35 bg-surface-container-high p-3.5 shadow-2xl shadow-black/40"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-label font-semibold text-on-surface">{t('nav.enginePopoverTitle')}</span>
                <button
                  type="button"
                  onClick={() => void handleRefreshHealth()}
                  className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer"
                  title={t('common.refresh')}
                >
                  <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />
                </button>
              </div>
              {health.status === 'online' ? (
                <div className="space-y-2">
                  {healthChips.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {healthChips.map((item) => (
                        <span
                          key={item.key}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-cw-full px-2 py-0.5 text-[11px] border',
                            item.tone === 'ok'
                              ? 'text-track-audio border-track-audio/30 bg-track-audio/10'
                              : item.tone === 'warn'
                                ? 'text-track-text border-track-text/30 bg-track-text/10'
                                : item.tone === 'error'
                                  ? 'text-error border-error/30 bg-error/10'
                                  : 'text-on-surface-variant border-outline-variant/30 bg-surface',
                          )}
                        >
                          <i className="w-1.5 h-1.5 rounded-full bg-current" />
                          {item.label}
                          <span className="opacity-75">{item.valueLabel}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-caption text-on-surface-variant leading-relaxed">
                  {t('nav.enginePopoverOffline')}
                </p>
              )}
              <div className="mt-3 pt-2.5 border-t border-outline-variant/20 flex justify-end">
                <Link
                  to="/settings"
                  preload="intent"
                  onClick={onNavigate}
                  className="inline-flex items-center gap-1 text-caption font-medium text-primary hover:underline"
                >
                  {t('nav.engineConfigure')}
                  <ArrowUpRight className="w-3 h-3" />
                </Link>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <SidebarLink to="/settings" icon={Settings} label={t('nav.settings')} active={isActive('/settings')} collapsed={collapsed} onNavigate={onNavigate} />
        <SidebarLink to="/help" icon={HelpCircle} label={t('nav.help')} active={isActive('/help')} collapsed={collapsed} onNavigate={onNavigate} />
        <PluginMount id="shell.sidebar-footer" context={{ pathname }} className="w-full pt-1" />

        {!drawerMode && collapsed && (
          <Tooltip content={t('nav.expandSidebar')} side="right">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={t('nav.expandSidebar')}
              className="w-10 h-8 mx-auto rounded-cw-xs flex items-center justify-center text-on-surface-variant/70 hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </Tooltip>
        )}
      </div>
    </aside>
  );
}

function NavGroup({ label, collapsed, children }: {
  label: string;
  collapsed: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-0.5">
      {!collapsed && (
        <p className="px-2.5 pb-1 text-[10px] font-medium uppercase tracking-[0.14em] text-on-surface-variant/60">
          {label}
        </p>
      )}
      {children}
    </div>
  );
}

function SidebarLink({
  to,
  icon: Icon,
  label,
  active,
  collapsed,
  onNavigate,
}: {
  to: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const linkEl = (
    <Link
      to={to as never}
      preload="intent"
      onClick={onNavigate}
      aria-label={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center rounded-cw-sm text-body-sm font-medium transition-colors duration-short3',
        collapsed ? 'w-10 h-9 mx-auto justify-center' : 'w-full gap-2.5 px-2.5 py-2',
        active
          ? 'bg-primary/14 text-primary ring-1 ring-primary/25'
          : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container',
      )}
    >
      <Icon className="w-4 h-4 shrink-0" />
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  );

  if (collapsed) {
    return (
      <Tooltip content={label} side="right">
        {linkEl}
      </Tooltip>
    );
  }
  return linkEl;
}
