/**
 * PluginMount — 通用任意位置插件挂载器（M2-08 · FE-01 / FE-02 / FE-04）。
 *
 * 宿主只需在任意区域放置 `<PluginMount id="namespace.area" />`（或标 `data-cw-mount`
 * 由 PluginPortalHost 投递），即可按插件声明的 `presentation` 渲染完整交互：
 * - `inline`（默认原位内联）
 * - `button-popover`（紧凑触发按钮 → 原地弹出小面板，如顶部栏 `[CLI]` 图标）
 * - `button-drawer`（触发按钮 → 右侧抽屉）
 * - `button-modal`（触发按钮 → 居中模态框）
 * - `floating-dock`（悬浮胶囊按钮 → 弹出小面板）
 * - `bundle-iframe`（CSP 沙箱 iframe）
 *
 * 安全红线：宿主零业务硬编码；所有插件文案经 `asText()` / `sanitizeLayout()` 收口；
 * 所有弹出层自动接入 `useModalKeybindingGuard` 防编辑器快捷键误触发。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { RefreshCw, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import { Tooltip } from '@/components/ui';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';
import { useSettingsStore } from '@/stores/settingsStore';
import { useProjectStore } from '@/stores/projectStore';
import { useTaskStore } from '@/stores/taskStore';
import { apiBase } from '@/services/api/sse';
import { PluginBundleFrame } from './PluginBundleFrame';
import { PluginLayoutRenderer } from './PluginLayoutRenderer';
import { SlotIcon } from './SlotIcon';
import {
  usableContributions,
  type MountPresentation,
  type SlotContribution,
  type SlotVisibilityContext,
} from './slots';
import { usePluginSlots } from './usePluginSlots';
import type { UIAction, UILayout } from './types';

function useHostVisibilityContext(extra?: SlotVisibilityContext): SlotVisibilityContext {
  const projectId = useProjectStore((s) => s.projectId);
  const taskId = useTaskStore((s) => s.activeTaskId);
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  return useMemo(
    () => ({
      pathname,
      projectId: projectId ?? undefined,
      taskId: taskId ?? undefined,
      ...extra,
    }),
    [pathname, projectId, taskId, extra],
  );
}

function useHostInitialState(): Record<string, unknown> {
  const apiBaseUrl = useSettingsStore((s) => s.apiBaseUrl);
  const authToken = useSettingsStore((s) => s.authToken);
  const projectId = useProjectStore((s) => s.projectId);
  const taskId = useTaskStore((s) => s.activeTaskId);
  return useMemo(() => {
    const resolvedUrl = (apiBaseUrl || apiBase() || '').trim() ||
      (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8080');
    return {
      client_api_url: resolvedUrl,
      client_api_token: authToken ?? '',
      project_id: projectId ?? '',
      task_id: taskId ?? '',
    };
  }, [apiBaseUrl, authToken, projectId, taskId]);
}

function isRenderableContribution(c: SlotContribution): boolean {
  const isBundle = (c.payload as { bundle?: unknown } | undefined)?.bundle === true;
  if (isBundle) return Boolean(c.owner);
  return Boolean(c.layout);
}

/** 返回某个挂载点当前可见且可渲染的贡献列表（供顶栏等判断是否占位）。 */
export function usePluginMountItems(
  id: string,
  context?: SlotVisibilityContext,
): SlotContribution[] {
  const items = usePluginSlots(id);
  const mergedCtx = useHostVisibilityContext(context);
  return useMemo(
    () => usableContributions(items, mergedCtx, isRenderableContribution),
    [items, mergedCtx],
  );
}

function PanelBody({
  contribution,
  hostInitialState,
  readOnly,
  refreshToken,
}: {
  contribution: SlotContribution;
  hostInitialState: Record<string, unknown>;
  readOnly: boolean;
  refreshToken: number;
}) {
  const itemKey = `${contribution.owner ?? ''}:${contribution.id}`;
  const isBundle = (contribution.payload as { bundle?: unknown } | undefined)?.bundle === true;
  if (isBundle) {
    if (!contribution.owner) return null;
    return (
      <PluginBundleFrame
        pluginId={contribution.owner}
        contributionId={contribution.id}
        title={asText(contribution.title)}
      />
    );
  }
  if (!contribution.layout) return null;
  return (
    <PluginLayoutRenderer
      layout={contribution.layout as unknown as UILayout}
      owner={contribution.owner}
      stateKey={itemKey}
      contributionId={contribution.id}
      readOnly={readOnly}
      initialState={hostInitialState}
      onOpenAction={contribution.onOpenAction as UIAction | undefined}
      refreshToken={refreshToken}
    />
  );
}

function TriggerButton({
  contribution,
  open,
  onClick,
  floating = false,
}: {
  contribution: SlotContribution;
  open: boolean;
  onClick?: () => void;
  floating?: boolean;
}) {
  const trigger = contribution.trigger;
  const iconName = trigger?.icon ?? contribution.icon;
  const badgeText = trigger?.badgeText;
  const rawLabel = trigger?.label;
  const label = rawLabel !== undefined ? asText(rawLabel) : asText(contribution.title);
  const tooltip = trigger?.tooltip ? asText(trigger.tooltip) : asText(contribution.title);
  const compact = Boolean(trigger?.compact);
  const variant = trigger?.variant ?? 'outline';

  const variantCls =
    variant === 'primary'
      ? 'bg-primary text-on-primary hover:bg-primary/90 border-primary/40'
      : variant === 'ghost'
        ? 'bg-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container border-transparent'
        : 'bg-surface-container/80 text-on-surface hover:bg-surface-container-high border-outline-variant/35';

  const btn = (
    <button
      type="button"
      onClick={onClick}
      aria-label={tooltip || label}
      aria-expanded={open}
      data-testid={`plugin-mount-trigger-${contribution.id}`}
      data-plugin-owner={contribution.owner ?? ''}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 border font-medium transition-colors cursor-pointer select-none',
        floating
          ? 'rounded-cw-full px-3 py-2 shadow-lg shadow-black/25 text-caption'
          : compact
            ? 'h-7 rounded-cw-sm px-2 text-caption'
            : 'h-8 rounded-cw-sm px-2.5 text-caption',
        variantCls,
        open && 'ring-1 ring-primary/50 text-primary border-primary/40',
      )}
    >
      {(iconName || badgeText) && (
        <SlotIcon
          name={iconName}
          badgeText={badgeText}
          className={iconName === 'CliBadge' ? 'w-7 h-5 shrink-0' : 'w-4 h-4 shrink-0'}
        />
      )}
      {label && !compact && <span className="truncate max-w-[140px]">{label}</span>}
    </button>
  );

  if (tooltip) {
    return (
      <Tooltip content={tooltip} side="bottom">
        {btn}
      </Tooltip>
    );
  }
  return btn;
}

function PopoverMountItem({
  contribution,
  hostInitialState,
  readOnly,
  floating = false,
}: {
  contribution: SlotContribution;
  hostInitialState: Record<string, unknown>;
  readOnly: boolean;
  floating?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  useModalKeybindingGuard(open);

  const panel = contribution.panel;
  const panelTitle = panel?.title ? asText(panel.title) : asText(contribution.title);
  const panelSubtitle = panel?.subtitle ? asText(panel.subtitle) : '';
  const width = Math.min(680, Math.max(280, Number(panel?.width) || 440));
  const canRefresh = Boolean(panel?.refreshable ?? contribution.onOpenAction);

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <span>
          <TriggerButton contribution={contribution} open={open} floating={floating} />
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={panel?.side ?? (floating ? 'top' : 'bottom')}
          align={panel?.align ?? 'end'}
          sideOffset={8}
          collisionPadding={12}
          data-testid={`plugin-mount-panel-${contribution.id}`}
          style={{ width, maxWidth: 'calc(100vw - 24px)' }}
          className="z-50 rounded-cw-md border border-outline-variant/40 bg-surface-container-high shadow-2xl shadow-black/40 overflow-hidden"
        >
          <header className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-surface-container border-b border-outline-variant/25">
            <div className="min-w-0">
              <div className="text-body-sm font-semibold text-on-surface truncate">{panelTitle}</div>
              {panelSubtitle && (
                <div className="text-[11px] text-on-surface-variant truncate">{panelSubtitle}</div>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {canRefresh && (
                <button
                  type="button"
                  aria-label="刷新"
                  onClick={() => setRefreshToken((n) => n + 1)}
                  className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              )}
              <Popover.Close asChild>
                <button
                  type="button"
                  aria-label="关闭"
                  className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </Popover.Close>
            </div>
          </header>
          <div className="p-3.5 max-h-[75vh] overflow-y-auto">
            {open && (
              <PanelBody
                contribution={contribution}
                hostInitialState={hostInitialState}
                readOnly={readOnly}
                refreshToken={refreshToken}
              />
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function OverlayMountItem({
  contribution,
  hostInitialState,
  readOnly,
  mode,
}: {
  contribution: SlotContribution;
  hostInitialState: Record<string, unknown>;
  readOnly: boolean;
  mode: 'drawer' | 'modal';
}) {
  const [open, setOpen] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  useModalKeybindingGuard(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const panel = contribution.panel;
  const panelTitle = panel?.title ? asText(panel.title) : asText(contribution.title);
  const width = Math.min(680, Math.max(300, Number(panel?.width) || 460));
  const canRefresh = Boolean(panel?.refreshable ?? contribution.onOpenAction);

  return (
    <>
      <TriggerButton contribution={contribution} open={open} onClick={() => setOpen(true)} />
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={panelTitle}
          data-testid={`plugin-mount-panel-${contribution.id}`}
          className={cn(
            'fixed inset-0 z-[60] flex bg-black/45',
            mode === 'drawer' ? 'justify-end' : 'items-center justify-center p-4',
          )}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            style={{ width, maxWidth: '94vw' }}
            className={cn(
              'bg-surface-container-high border border-outline-variant/40 shadow-2xl flex flex-col overflow-hidden',
              mode === 'drawer' ? 'h-full border-l rounded-l-cw-md' : 'max-h-[85vh] rounded-cw-md',
            )}
          >
            <header className="flex items-center justify-between gap-2 px-4 py-3 bg-surface-container border-b border-outline-variant/25">
              <span className="text-body-sm font-semibold text-on-surface truncate">{panelTitle}</span>
              <div className="flex items-center gap-1">
                {canRefresh && (
                  <button
                    type="button"
                    aria-label="刷新"
                    onClick={() => setRefreshToken((n) => n + 1)}
                    className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="关闭"
                  onClick={() => setOpen(false)}
                  className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>
            <div className="p-4 flex-1 overflow-y-auto">
              <PanelBody
                contribution={contribution}
                hostInitialState={hostInitialState}
                readOnly={readOnly}
                refreshToken={refreshToken}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function renderSingleMountContribution(
  c: SlotContribution,
  hostInitialState: Record<string, unknown>,
  readOnly = false,
): ReactNode {
  const itemKey = `${c.owner ?? ''}:${c.id}`;
  const presentation: MountPresentation =
    c.presentation ??
    ((c.payload as { bundle?: unknown } | undefined)?.bundle === true ? 'bundle-iframe' : 'inline');

  if (presentation === 'button-popover') {
    return (
      <PopoverMountItem
        key={itemKey}
        contribution={c}
        hostInitialState={hostInitialState}
        readOnly={readOnly}
      />
    );
  }
  if (presentation === 'floating-dock') {
    return (
      <PopoverMountItem
        key={itemKey}
        contribution={c}
        hostInitialState={hostInitialState}
        readOnly={readOnly}
        floating
      />
    );
  }
  if (presentation === 'button-drawer') {
    return (
      <OverlayMountItem
        key={itemKey}
        contribution={c}
        hostInitialState={hostInitialState}
        readOnly={readOnly}
        mode="drawer"
      />
    );
  }
  if (presentation === 'button-modal') {
    return (
      <OverlayMountItem
        key={itemKey}
        contribution={c}
        hostInitialState={hostInitialState}
        readOnly={readOnly}
        mode="modal"
      />
    );
  }
  if (presentation === 'bundle-iframe') {
    if (!c.owner) return null;
    const title = asText(c.title);
    return (
      <div key={itemKey} className="space-y-1">
        <div className="text-label-sm text-on-surface-variant">{title}</div>
        <PluginBundleFrame pluginId={c.owner} contributionId={c.id} title={title} />
      </div>
    );
  }

  // 默认 inline 形态
  const title = asText(c.title);
  return (
    <section
      key={itemKey}
      data-testid={`plugin-mount-inline-${c.id}`}
      className="rounded-cw-md border border-outline-variant/30 overflow-hidden"
    >
      {title && (
        <header className="px-3 py-2 bg-surface-container-high border-b border-outline-variant/20">
          <span className="text-label font-medium text-on-surface">{title}</span>
        </header>
      )}
      <div className="p-3">
        <PanelBody
          contribution={c}
          hostInitialState={hostInitialState}
          readOnly={readOnly}
          refreshToken={0}
        />
      </div>
    </section>
  );
}

export interface PluginMountProps {
  /** 挂载点 ID（内置 SlotName 或合法点分命名空间如 `shell.topbar-actions`）。 */
  id: string;
  context?: SlotVisibilityContext;
  className?: string;
  fallback?: ReactNode;
  readOnly?: boolean;
}

export function PluginMount({
  id,
  context,
  className,
  fallback = null,
  readOnly = false,
}: PluginMountProps) {
  const visible = usePluginMountItems(id, context);
  const hostInitialState = useHostInitialState();
  if (visible.length === 0) return <>{fallback}</>;

  return (
    <div
      data-testid={`plugin-mount-${id}`}
      className={cn('inline-flex items-center gap-1.5', className)}
    >
      {visible.map((c) => renderSingleMountContribution(c, hostInitialState, readOnly))}
    </div>
  );
}
