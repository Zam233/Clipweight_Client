/**
 * PluginPortalHost — 全局插件浮窗停靠与 `data-cw-mount` 任意位置 Portal 投递宿主（M2-09 · FE-01）。
 *
 * 两项能力：
 * 1. 全站固定浮动停靠位：`shell.floating.top-right` / `shell.floating.bottom-right` /
 *    `shell.floating.bottom-left`（仅当存在可见贡献时渲染，零空节点）；
 * 2. 任意 DOM 锚点 Portal：页面任意元素只要标注 `data-cw-mount="namespace.area"`，
 *    插件声明对应 `slot: "namespace.area"` 即由本宿主经 React `createPortal` 自动投递渲染，
 *    插件卸载/禁用后同步清空，零宿主业务耦合。
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSettingsStore } from '@/stores/settingsStore';
import { useProjectStore } from '@/stores/projectStore';
import { useTaskStore } from '@/stores/taskStore';
import { apiBase } from '@/services/api/sse';
import { PluginMount, renderSingleMountContribution } from './PluginMount';
import { usableContributions, type SlotContribution } from './slots';
import { useAllPluginUiSlots } from './usePluginSlots';

const FLOATING_DOCKS: ReadonlyArray<{ id: string; className: string }> = [
  { id: 'shell.floating.top-right', className: 'fixed top-14 right-4 z-40 flex flex-col items-end gap-2' },
  { id: 'shell.floating.bottom-right', className: 'fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2' },
  { id: 'shell.floating.bottom-left', className: 'fixed bottom-5 left-5 z-40 flex flex-col items-start gap-2' },
];

const FLOATING_SET = new Set(FLOATING_DOCKS.map((d) => d.id));

interface PortalBinding {
  mountId: string;
  element: Element;
  contributions: SlotContribution[];
}

export function PluginPortalHost() {
  const allUiSlots = useAllPluginUiSlots();
  const apiBaseUrl = useSettingsStore((s) => s.apiBaseUrl);
  const authToken = useSettingsStore((s) => s.authToken);
  const projectId = useProjectStore((s) => s.projectId);
  const taskId = useTaskStore((s) => s.activeTaskId);
  const [domVersion, setDomVersion] = useState(0);

  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const visibilityCtx = useMemo(
    () => ({
      pathname,
      projectId: projectId ?? undefined,
      taskId: taskId ?? undefined,
    }),
    [pathname, projectId, taskId],
  );

  const hostInitialState = useMemo(() => {
    const resolvedUrl = (apiBaseUrl || apiBase() || '').trim() ||
      (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8080');
    return {
      client_api_url: resolvedUrl,
      client_api_token: authToken ?? '',
      project_id: projectId ?? '',
      task_id: taskId ?? '',
    };
  }, [apiBaseUrl, authToken, projectId, taskId]);

  // 按 slot 聚合非浮窗且具备可渲染内容的贡献
  const portalCandidatesBySlot = useMemo(() => {
    const visible = usableContributions(allUiSlots, visibilityCtx, (c) => {
      if (FLOATING_SET.has(c.slot)) return false;
      const isBundle = (c.payload as { bundle?: unknown } | undefined)?.bundle === true;
      return isBundle ? Boolean(c.owner) : Boolean(c.layout);
    });
    const map = new Map<string, SlotContribution[]>();
    for (const c of visible) {
      const list = map.get(c.slot) ?? [];
      list.push(c);
      map.set(c.slot, list);
    }
    return map;
  }, [allUiSlots, visibilityCtx]);

  // 仅当存在待投递贡献时监听 DOM 变化，避免无插件时产生任何开销
  const hasPortalCandidates = portalCandidatesBySlot.size > 0;
  useEffect(() => {
    if (!hasPortalCandidates || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const observer = new MutationObserver(() => {
      setDomVersion((v) => v + 1);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-cw-mount'],
    });
    return () => observer.disconnect();
  }, [hasPortalCandidates]);

  const bindings: PortalBinding[] = useMemo(() => {
    void domVersion;
    if (!hasPortalCandidates || typeof document === 'undefined') return [];
    const nodes = document.querySelectorAll('[data-cw-mount]');
    const out: PortalBinding[] = [];
    nodes.forEach((el) => {
      const mountId = el.getAttribute('data-cw-mount')?.trim() ?? '';
      if (!mountId) return;
      const list = portalCandidatesBySlot.get(mountId);
      if (list && list.length > 0) {
        out.push({ mountId, element: el, contributions: list });
      }
    });
    return out;
  }, [domVersion, hasPortalCandidates, portalCandidatesBySlot]);

  return (
    <>
      {FLOATING_DOCKS.map((dock) => (
        <PluginMount key={dock.id} id={dock.id} className={dock.className} />
      ))}
      {bindings.map((b, idx) =>
        createPortal(
          <div
            data-testid={`plugin-portal-${b.mountId}`}
            className="inline-flex items-center gap-1.5"
          >
            {b.contributions.map((c) => renderSingleMountContribution(c, hostInitialState, false))}
          </div>,
          b.element,
          `${b.mountId}:${idx}`,
        ),
      )}
    </>
  );
}
