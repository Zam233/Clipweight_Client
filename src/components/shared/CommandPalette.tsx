import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  Activity, ArrowRight, Film, FolderOpen, HelpCircle, Home, Languages,
  Mic, Moon, Puzzle, RefreshCw, Search, Settings, Shapes, SlidersHorizontal,
  Sparkles, User, X,
} from 'lucide-react';
import { SETTINGS_NAV_ITEMS } from '@/features/settings/settingsNav';
import { SETTING_SEARCH_ENTRIES, matchKeywords } from '@/features/settings/SettingsSearchIndex';
import { projectApi } from '@/services/api';
import { useSettingsStore, resolveEffectiveTheme } from '@/stores/settingsStore';
import { useHealthStore } from '@/stores/healthStore';
import { keybindingEngine } from '@/features/keyboard/KeybindingEngine';
import { toast } from '@/stores/toastStore';
import { asText } from '@/lib/render';
import { cn } from '@/lib/utils';

type GroupKind = 'pages' | 'settings' | 'projects' | 'actions';

interface PaletteItem {
  id: string;
  group: GroupKind;
  label: string;
  subtitle?: string;
  badge?: string;
  icon: typeof Home;
  keywords: string[];
  onSelect: () => void;
}

interface RecentProjLite {
  id: string;
  name: string;
  type: string;
}

/**
 * CommandPalette — 全局 `Ctrl+K` / `Cmd+K` 命令面板（M4 · PRD §3.3）。
 *
 * 挂载在 `rootRoute` 层，全站（含编辑器）可一键模糊搜索并瞬切页面、定位具体设置项、打开最近项目或执行快捷操作。
 */
export function CommandPalette() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentProjects, setRecentProjects] = useState<RecentProjLite[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
    setActiveIndex(0);
  }, []);

  // 全局快捷键 Ctrl+K / Cmd+K 与自定义事件触发
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => {
          const next = !prev;
          if (!next) setQuery('');
          return next;
        });
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        close();
      }
    };
    const onCustomOpen = () => setOpen(true);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('cw:open-command-palette', onCustomOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('cw:open-command-palette', onCustomOpen);
    };
  }, [open, close]);

  // 打开时通知 KeybindingEngine 抑制编辑器单键快捷键，并静默拉取最近 5 个项目
  useEffect(() => {
    if (!open) return;
    keybindingEngine.setModalOpen(true);
    setTimeout(() => inputRef.current?.focus(), 0);

    let alive = true;
    projectApi
      .list()
      .then((list) => {
        if (!alive || !Array.isArray(list)) return;
        setRecentProjects(
          list
            .filter((p) => p && p.id)
            .slice(0, 5)
            .map((p) => ({ id: p.id, name: asText(p.name), type: p.plugin_id ?? '' })),
        );
      })
      .catch(() => { /* offline */ });

    return () => {
      alive = false;
      keybindingEngine.setModalOpen(false);
    };
  }, [open]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const runNav = (to: string, search?: Record<string, string>) => {
      close();
      if (search) {
        void navigate({ to: to as never, search: search as never });
      } else {
        void navigate({ to: to as never });
      }
    };

    const primaryPages: PaletteItem[] = [
      { id: 'page-home', group: 'pages', label: t('nav.home'), subtitle: '/', icon: Home, keywords: ['home', i18nT('nav.home'), i18nT('nav.groupWorkspace')], onSelect: () => runNav('/') },
      { id: 'page-create', group: 'pages', label: t('nav.startCreate'), subtitle: '/create', icon: Sparkles, keywords: ['create', 'new', i18nT('nav.startCreate'), i18nT('create.title')], onSelect: () => runNav('/create') },
      { id: 'page-projects', group: 'pages', label: t('nav.projects'), subtitle: '/projects', icon: FolderOpen, keywords: ['projects', i18nT('nav.projects'), i18nT('components.k_22336e6b')], onSelect: () => runNav('/projects') },
      { id: 'page-types', group: 'pages', label: t('nav.types'), subtitle: '/types', icon: Shapes, keywords: ['types', 'category', i18nT('nav.types'), i18nT('admin_typeMaker.k_e4e46c72')], onSelect: () => runNav('/types') },
      { id: 'page-personas', group: 'pages', label: t('nav.personas'), subtitle: '/persona', icon: User, keywords: ['persona', i18nT('components.k_63f44a2d'), i18nT('nav.personas')], onSelect: () => runNav('/persona') },
      { id: 'page-voices', group: 'pages', label: t('nav.voices'), subtitle: '/voice', icon: Mic, keywords: ['voice', 'tts', i18nT('components.k_c4301894'), i18nT('components.k_0f10bb37')], onSelect: () => runNav('/voice') },
      { id: 'page-plugins', group: 'pages', label: t('nav.plugins'), subtitle: '/plugins', icon: Puzzle, keywords: ['plugins', 'extensions', i18nT('commonExtra.k_76fcd732')], onSelect: () => runNav('/plugins') },
      { id: 'page-settings', group: 'pages', label: t('nav.settings'), subtitle: '/settings', icon: Settings, keywords: ['settings', 'preferences', i18nT('nav.settings'), i18nT('components.k_dfdf11c5')], onSelect: () => runNav('/settings') },
      { id: 'page-help', group: 'pages', label: t('nav.help'), subtitle: '/help', icon: HelpCircle, keywords: ['help', 'docs', 'shortcut', i18nT('nav.help'), i18nT('components.k_b6edf34d')], onSelect: () => runNav('/help') },
    ];

    const consolePages: PaletteItem[] = SETTINGS_NAV_ITEMS
      .filter((item) => item.group !== 'preferences' && !item.standalone)
      .map((item) => ({
        id: `console-${item.id}`,
        group: 'pages' as const,
        label: t(item.labelKey),
        subtitle: item.descKey ? t(item.descKey) : item.fallbackDesc,
        badge: item.code,
        icon: item.icon,
        keywords: [item.code, item.fallbackLabel, ...item.keywords],
        onSelect: () => runNav(item.to),
      }));

    const settingItems: PaletteItem[] = SETTING_SEARCH_ENTRIES.map((entry) => ({
      id: entry.id,
      group: 'settings' as const,
      label: t(entry.labelKey),
      subtitle: `${t('nav.settingsTitle')} · ${entry.section}`,
      icon: SlidersHorizontal,
      keywords: entry.keywords,
      onSelect: () => runNav('/settings', { section: entry.section, highlight: entry.highlightKey }),
    }));

    const projectItems: PaletteItem[] = recentProjects.map((proj) => ({
      id: `proj-${proj.id}`,
      group: 'projects' as const,
      label: proj.name,
      subtitle: proj.type || proj.id,
      icon: Film,
      keywords: [proj.name, proj.type, proj.id],
      onSelect: () => {
        close();
        void navigate({ to: '/editor/$projectId', params: { projectId: proj.id } });
      },
    }));

    const actionItems: PaletteItem[] = [
      {
        id: 'act-toggle-theme',
        group: 'actions',
        label: t('command.actionToggleTheme'),
        icon: Moon,
        keywords: ['theme', 'dark', 'light', i18nT('components.k_e848ddd4'), i18nT('components.k_abad4ae2'), i18nT('settings.themeLight')],
        onSelect: () => {
          const st = useSettingsStore.getState();
          const current = resolveEffectiveTheme(st.theme);
          st.setTheme(current === 'dark' ? 'light' : 'dark');
          close();
        },
      },
      {
        id: 'act-switch-lang',
        group: 'actions',
        label: t('command.actionSwitchLang'),
        icon: Languages,
        keywords: ['language', 'english', 'chinese', 'zh', 'en', i18nT('persona.k_cd99b225'), i18nT('components.k_7be2d2d2'), i18nT('components.k_5d758b31')],
        onSelect: () => {
          const st = useSettingsStore.getState();
          void st.setLanguage(st.language === 'zh' ? 'en' : 'zh');
          close();
        },
      },
      {
        id: 'act-check-health',
        group: 'actions',
        label: t('command.actionCheckHealth'),
        icon: RefreshCw,
        keywords: ['health', 'engine', 'backend', i18nT('components.k_b3ff0c73'), i18nT('components.k_9413bdc3'), i18nT('components.k_28ff5ffe')],
        onSelect: () => {
          close();
          void useHealthStore.getState().refreshHealth().then((status) => {
            toast(status === 'online' ? t('nav.engineReady') : t('nav.engineOffline'), status === 'online' ? 'success' : 'error');
          });
        },
      },
    ];

    return [...primaryPages, ...consolePages, ...settingItems, ...projectItems, ...actionItems];
  }, [t, recentProjects, navigate, close]);

  const filtered = useMemo(() => {
    if (!query.trim()) {
      // 无搜索词时精简展示高频项（主页面 + 最近项目 + 快捷动作）
      return allItems.filter(
        (it) =>
          (it.group === 'pages' && it.id.startsWith('page-'))
          || it.group === 'projects'
          || it.group === 'actions',
      );
    }
    return allItems.filter((it) =>
      matchKeywords(query, [it.label, it.subtitle ?? '', it.badge ?? '', ...it.keywords]),
    );
  }, [allItems, query]);

  // 搜索变化时归零选中索引
  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].onSelect();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  if (!open) return null;

  const groupLabels: Record<GroupKind, string> = {
    pages: t('command.groupPages'),
    settings: t('command.groupSettings'),
    projects: t('command.groupProjects'),
    actions: t('command.groupActions'),
  };

  // 按分组归类渲染，但维持扁平顺序索引供键盘上下移动
  const orderedGroups: GroupKind[] = ['pages', 'settings', 'projects', 'actions'];

  return (
    <div
      data-testid="command-palette"
      role="dialog"
      aria-modal="true"
      aria-label={t('nav.quickJump')}
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
    >
      <div className="fixed inset-0 bg-scrim backdrop-blur-[2px]" onClick={close} aria-hidden />

      <div
        className="relative z-10 w-full max-w-xl rounded-cw-lg border border-outline-variant/40 bg-surface-container-high shadow-2xl shadow-black/50 overflow-hidden flex flex-col max-h-[70vh]"
        onKeyDown={handleKeyDown}
      >
        {/* 搜索输入栏 */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-outline-variant/25 bg-surface-container">
          <Search className="w-4 h-4 text-primary shrink-0" />
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('command.placeholder')}
            className="flex-1 bg-transparent text-body-sm text-on-surface outline-none placeholder:text-on-surface-variant/55"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('common.clear')}
              className="p-1 text-on-surface-variant/60 hover:text-on-surface cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-container-high border border-outline-variant/30 text-on-surface-variant">
            Esc
          </kbd>
        </div>

        {/* 结果列表 */}
        <div className="flex-1 overflow-y-auto p-2 space-y-3">
          {filtered.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <Activity className="w-6 h-6 mx-auto text-on-surface-variant/35" />
              <p className="text-caption text-on-surface-variant">{t('command.empty')}</p>
            </div>
          ) : (
            orderedGroups.map((group) => {
              const itemsInGroup = filtered.filter((it) => it.group === group);
              if (itemsInGroup.length === 0) return null;
              return (
                <div key={group} className="space-y-0.5">
                  <p className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-on-surface-variant/65">
                    {groupLabels[group]}
                  </p>
                  {itemsInGroup.map((item) => {
                    const idx = filtered.indexOf(item);
                    const active = idx === activeIndex;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={item.onSelect}
                        className={cn(
                          'w-full flex items-center gap-2.5 px-3 py-2 rounded-cw-sm text-left transition-colors cursor-pointer',
                          active
                            ? 'bg-primary/15 text-primary'
                            : 'text-on-surface hover:bg-surface-container',
                        )}
                      >
                        <Icon className="w-4 h-4 shrink-0 opacity-80" />
                        <div className="flex-1 min-w-0">
                          <p className="text-body-sm font-medium truncate">{item.label}</p>
                          {item.subtitle && (
                            <p className="text-caption text-on-surface-variant/75 truncate">{item.subtitle}</p>
                          )}
                        </div>
                        {item.badge && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface text-on-surface-variant/70 shrink-0">
                            {item.badge}
                          </span>
                        )}
                        {active && <ArrowRight className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        {/* 底部键盘提示 */}
        <footer className="flex items-center gap-4 px-4 py-2 border-t border-outline-variant/20 bg-surface-container text-[11px] font-mono text-on-surface-variant/70">
          <span>{t('command.hintNavigate')}</span>
          <span>{t('command.hintEnter')}</span>
          <span>{t('command.hintEsc')}</span>
        </footer>
      </div>
    </div>
  );
}
