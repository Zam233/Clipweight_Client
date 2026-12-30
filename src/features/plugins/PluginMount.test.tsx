// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PluginMount } from './PluginMount';
import { PluginPortalHost } from './PluginPortalHost';
import { isValidMountId, matchesRoutePattern, type SlotContribution } from './slots';
import { invalidatePluginSlots } from './usePluginSlots';

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();

vi.mock('@/services/api', () => ({
  getApiClient: () => ({
    get: apiGetMock,
    post: apiPostMock,
  }),
}));

vi.mock('@/services/api/sse', () => ({
  apiBase: () => 'http://localhost:8080',
}));

describe('M2 前端任意位置扩展体系（PluginMount & PluginPortalHost）', () => {
  beforeEach(() => {
    apiGetMock.mockReset();
    apiPostMock.mockReset();
    invalidatePluginSlots();
    if (typeof window !== 'undefined') {
      window.localStorage.clear();
    }
  });

  afterEach(() => {
    cleanup();
    invalidatePluginSlots();
  });

  it('isValidMountId 与 matchesRoutePattern 严格按白名单放行与拦截', () => {
    expect(isValidMountId('nav.primary')).toBe(true);
    expect(isValidMountId('shell.topbar-actions')).toBe(true);
    expect(isValidMountId('shell.floating.bottom-right')).toBe(true);
    expect(isValidMountId('custom.promo_zone')).toBe(true);

    expect(isValidMountId('')).toBe(false);
    expect(isValidMountId('NoUppercase.Slot')).toBe(false);
    expect(isValidMountId('singleword')).toBe(false);
    expect(isValidMountId('bad space.slot')).toBe(false);
    expect(isValidMountId('../escape.slot')).toBe(false);

    expect(matchesRoutePattern('*', '/projects')).toBe(true);
    expect(matchesRoutePattern('/editor/*', '/editor/p1')).toBe(true);
    expect(matchesRoutePattern('/editor/*', '/projects')).toBe(false);
    expect(matchesRoutePattern('/settings', '/settings')).toBe(true);
    expect(matchesRoutePattern('/settings', '/settings/plugins')).toBe(false);
  });

  it('顶栏 button-popover 渲染 CliBadge 图标、自动只读拉取动态提示词并支持 tabs + 一键复制', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    const cliContrib: SlotContribution = {
      kind: 'ui_slot',
      slot: 'shell.topbar-actions',
      id: 'cli_bridge_launcher',
      owner: 'cli_bridge',
      title: 'Agent CLI',
      order: 10,
      presentation: 'button-popover',
      routePattern: '*',
      trigger: { icon: 'CliBadge', label: 'CLI', tooltip: '外部 Agent CLI 接入提示词', compact: true },
      panel: { title: '外部 Agent CLI 接入', width: 440, refreshable: true },
      onOpenAction: {
        endpoint: '/api/tool/execute',
        method: 'POST',
        readOnly: true,
        body: { name: 'cli_bridge_info', params: { client_api_url: '${client_api_url}' } },
        resultMap: {
          status_badge: 'output.status_badge',
          prompt_generic: 'output.prompt_generic',
          prompt_stage: 'output.prompt_stage',
        },
      },
      layout: {
        title: 'CLI 接入',
        widgets: [
          { type: 'badge', textField: 'status_badge', tone: 'ok' },
          {
            type: 'tabs',
            defaultTab: 'generic',
            items: [
              {
                id: 'generic',
                label: '通用 Agent',
                children: [
                  {
                    type: 'copyable',
                    label: '复制给你的 Agent',
                    contentField: 'prompt_generic',
                    copyLabel: '复制提示词',
                    copiedLabel: '已复制',
                  },
                ],
              },
              {
                id: 'stage',
                label: '单阶段调度',
                children: [
                  {
                    type: 'copyable',
                    label: '单阶段命令示例',
                    contentField: 'prompt_stage',
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    apiGetMock.mockResolvedValue({ data: { contributions: [cliContrib] } });
    apiPostMock.mockResolvedValue({
      data: {
        status: 'success',
        output: {
          status_badge: 'CLI 就绪',
          prompt_generic: '使用 cw --url http://localhost:8080 --token demo-tok 接管 Clipwright',
          prompt_stage: 'cw agent run material --task t1 --json',
        },
      },
    });

    render(<PluginMount id="shell.topbar-actions" />);

    const trigger = await screen.findByTestId('plugin-mount-trigger-cli_bridge_launcher');
    expect(screen.getByTestId('slot-icon-cli-badge')).toBeTruthy();

    fireEvent.click(trigger);

    await waitFor(() => {
      expect(apiPostMock).toHaveBeenCalledWith(
        '/api/plugin/proxy/cli_bridge/post',
        expect.objectContaining({
          action: 'tool_read',
          contribution_id: 'cli_bridge_launcher',
        }),
      );
    });
    // 只读工具加载绝不弹 window.confirm
    expect(confirmSpy).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(screen.getByTestId('plugin-copyable-content').textContent).toContain('demo-tok');
    });
    expect(screen.getByTestId('plugin-widget-badge').textContent).toContain('CLI 就绪');

    // 一键复制
    fireEvent.click(screen.getByTestId('plugin-copyable-btn'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        '使用 cw --url http://localhost:8080 --token demo-tok 接管 Clipwright',
      );
    });

    // 切换标签页
    fireEvent.click(screen.getByRole('tab', { name: '单阶段调度' }));
    expect(screen.getByTestId('plugin-copyable-content').textContent).toContain('cw agent run material');

    confirmSpy.mockRestore();
  });

  it('PluginPortalHost 可投递到任意 data-cw-mount 节点，且插件禁用后即时卸载', async () => {
    const portalContrib: SlotContribution = {
      kind: 'ui_slot',
      slot: 'custom.promo-zone',
      id: 'promo_card',
      owner: 'promo_plug',
      title: '自定义注入卡片',
      presentation: 'inline',
      layout: {
        widgets: [{ type: 'text', content: '任意位置注入成功' }],
      },
    };

    apiGetMock.mockResolvedValueOnce({ data: { contributions: [portalContrib] } });

    render(
      <div>
        <div data-cw-mount="custom.promo-zone" data-testid="arbitrary-host-node" />
        <PluginPortalHost />
      </div>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('arbitrary-host-node').textContent).toContain('任意位置注入成功');
    });

    // 模拟在管理页禁用插件：后端返回空列表 + 广播失效
    apiGetMock.mockResolvedValueOnce({ data: { contributions: [] } });
    invalidatePluginSlots();

    await waitFor(() => {
      expect(screen.getByTestId('arbitrary-host-node').textContent).toBe('');
    });
  });
});
