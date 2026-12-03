/**
 * 副驾驶标签栏（PRD §19.2 / 需求 8；2026-10-31 用户定稿）
 *
 * - 固定标签只有两个且都不可关：**需求对话**、**轨迹**（紧挨其右）；
 * - 「执行日志」标签已撤删——日志内容并入轨迹的「日志」视图，功能没丢、标签少一个；
 * - 其余标签支持关闭；中键也可关；
 * - `+` 菜单用于新增（工作区 / 文档）；轨迹是固定标签，不再出现在菜单里。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { Plus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MAX_TABS, useCopilotStore, type CopilotTab } from '@/stores/copilotStore';
import { useProjectStore } from '@/stores/projectStore';
import { useEditorAiBadge } from '@/pages/editor/useEditorAiRuntime';
import { toast } from '@/stores/toastStore';

const NEW_TAB_MENU: Array<{ kind: CopilotTab['kind']; title: string; id: string }> = [
  { kind: 'workspace', get title() { return i18nT('feat_assets.k_a1ff8da4'); }, id: 'workspace' },
  { kind: 'docs', get title() { return i18nT('feat_copilot.k_10691272'); }, id: 'docs:list' },
];

export function CopilotTabBar() {
  useTranslation();
  const tabs = useCopilotStore((s) => s.tabs);
  const activeId = useCopilotStore((s) => s.activeId);
  const setActive = useCopilotStore((s) => s.setActive);
  const closeTab = useCopilotStore((s) => s.closeTab);
  const openTab = useCopilotStore((s) => s.openTab);
  const aiBadge = useEditorAiBadge();
  const hasAttention = aiBadge.pendingApprovals + aiBadge.pendingQuestions > 0;
  const [menuOpen, setMenuOpen] = React.useState(false);
  const menuWrapRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const addTab = (item: (typeof NEW_TAB_MENU)[number]) => {
    const projectId = useProjectStore.getState().projectId ?? useCopilotStore.getState().projectId ?? '';
    const opened = openTab({
      id: item.id,
      kind: item.kind,
      title: item.title,
      closable: true,
      ...(projectId ? { payload: { projectId } } : {}),
    });
    if (!opened && useCopilotStore.getState().tabs.length >= MAX_TABS) {
      toast(i18nT('feat_copilot.maxTabsReached', { v0: MAX_TABS }), 'info');
    }
    setMenuOpen(false);
  };

  return (
    <div className="flex items-center gap-1 border-b border-outline-variant/30 px-1 py-1">
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            role="tab"
            aria-selected={tab.id === activeId}
            data-tab-id={tab.id}
            data-closable={tab.closable ? 'true' : 'false'}
            className={cn(
              'group flex shrink-0 items-center gap-1 rounded-cw-sm px-2 py-1 text-caption cursor-pointer',
              tab.id === activeId
                ? 'bg-surface-container-high text-on-surface'
                : 'text-on-surface-variant hover:bg-surface-container',
            )}
            onClick={() => setActive(tab.id)}
            onAuxClick={(e) => {
              if (e.button === 1) closeTab(tab.id);
            }}
          >
            <span className="max-w-[140px] truncate">{tab.title}</span>
            {tab.id === 'trace' && aiBadge.running && tab.id !== activeId && (
              <span className="h-1.5 w-1.5 rounded-full bg-track-audio animate-pulse" data-testid="tab-running-dot" />
            )}
            {tab.id === 'trace' && hasAttention && tab.id !== activeId && (
              <span className="h-1.5 w-1.5 rounded-full bg-error" data-testid="tab-attention-dot" />
            )}
            {(tab.id === 'trace' || tab.id === 'requirements')
              && tab.id !== activeId
              && (aiBadge.streamLink === 'down' || aiBadge.streamLink === 'retry' || aiBadge.streamLink === 'stalled')
              && !(tab.id === 'trace' && hasAttention) && (
                <span
                  data-testid="tab-stream-health-dot"
                  data-link={aiBadge.streamLink}
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    aiBadge.streamLink === 'down' ? 'bg-error' : 'bg-warning animate-pulse',
                  )}
                />
              )}
            {tab.closable && (
              <button
                type="button"
                aria-label={i18nT('feat_copilot.k_f4e2ce29', { v0: tab.title })}
                data-close-for={tab.id}
                className="rounded p-0.5 opacity-60 hover:opacity-100 hover:bg-surface-container-highest"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
      </div>
      <div ref={menuWrapRef} className="relative shrink-0">
        <button
          type="button"
          aria-label={i18nT('feat_copilot.k_71f86583')}
          aria-expanded={menuOpen}
          className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 top-full z-30 mt-1 w-32 rounded-cw-sm border border-outline-variant/40 bg-surface-container p-1 shadow-lg"
          >
            {NEW_TAB_MENU.map((item) => (
              <button
                key={item.id}
                type="button"
                className="block w-full rounded px-2 py-1 text-left text-caption hover:bg-surface-container-high"
                onClick={() => addTab(item)}
              >
                {item.title}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
