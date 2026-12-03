// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  RouterProvider,
} from '@tanstack/react-router';
import { AppShellLayout } from './AppShellLayout';
import { SettingsLayout } from './SettingsLayout';
import { StandardLayout } from './StandardLayout';
import { useProjectStore } from '@/stores/projectStore';

vi.mock('@/hooks/useMediaQuery', () => ({
  useMediaQuery: () => true,
}));

vi.mock('@/features/plugins/usePluginSlots', () => ({
  usePluginSlots: () => [],
}));

vi.mock('@/services/api', () => ({
  healthApi: { check: vi.fn().mockResolvedValue({ status: 'ok', contract_version: '2', llm: 'ok' }) },
  projectApi: { list: vi.fn().mockResolvedValue([]) },
}));

function buildTestRouter(initialEntry = '/') {
  const root = createRootRoute({ component: () => <Outlet /> });
  const shell = createRoute({ getParentRoute: () => root, id: '_app-shell', component: AppShellLayout });
  const home = createRoute({ getParentRoute: () => shell, path: '/', component: () => <div data-testid="page-home">HOME</div> });
  const types = createRoute({ getParentRoute: () => shell, path: '/types', component: () => <div data-testid="page-types">TYPES</div> });
  const plugins = createRoute({ getParentRoute: () => shell, path: '/plugins', component: () => <div data-testid="page-plugins">PLUGINS</div> });
  const legacyTypes = createRoute({
    getParentRoute: () => shell,
    path: '/settings/types',
    beforeLoad: () => { throw redirect({ to: '/types' }); },
  });
  const legacyPlugins = createRoute({
    getParentRoute: () => shell,
    path: '/settings/plugins',
    beforeLoad: () => { throw redirect({ to: '/plugins' }); },
  });
  const settingsShell = createRoute({ getParentRoute: () => shell, id: '_settings-layout', component: SettingsLayout });
  const settingsIndex = createRoute({ getParentRoute: () => settingsShell, path: '/settings', component: () => <div data-testid="page-settings">SETTINGS</div> });
  const settingsModels = createRoute({ getParentRoute: () => settingsShell, path: '/settings/models', component: () => <div data-testid="page-models">MODELS</div> });
  const standardOnly = createRoute({
    getParentRoute: () => root,
    path: '/standalone',
    component: () => <StandardLayout title="独立页"><div>BODY</div></StandardLayout>,
  });

  const tree = root.addChildren([
    shell.addChildren([
      home,
      types,
      plugins,
      legacyTypes,
      legacyPlugins,
      settingsShell.addChildren([settingsIndex, settingsModels]),
    ]),
    standardOnly,
  ]);
  return createRouter({
    routeTree: tree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });
}

describe('M1 AppShellLayout & SettingsLayout 持久外壳与无缝切换', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    useProjectStore.setState({ projectId: null, projectName: '' });
  });

  afterEach(() => {
    cleanup();
  });

  it('跨页面切换时 AppSidebar DOM 实例保持挂载不销毁重建', async () => {
    const testRouter = buildTestRouter('/');
    render(<RouterProvider router={testRouter} />);

    const sidebarBefore = await screen.findByTestId('app-sidebar');
    expect(screen.getByTestId('page-home')).toBeTruthy();

    await testRouter.navigate({ to: '/types' });
    await waitFor(() => expect(screen.getByTestId('page-types')).toBeTruthy());

    const sidebarAfter = screen.getByTestId('app-sidebar');
    expect(sidebarAfter).toBe(sidebarBefore);
  });

  it('在设置中心子页间切换时 SettingsSidebar 保持同一实例不重挂', async () => {
    const testRouter = buildTestRouter('/settings');
    render(<RouterProvider router={testRouter} />);

    const settingsSidebarBefore = await screen.findByTestId('settings-sidebar');
    expect(screen.getByTestId('page-settings')).toBeTruthy();

    await testRouter.navigate({ to: '/settings/models' });
    await waitFor(() => expect(screen.getByTestId('page-models')).toBeTruthy());

    expect(screen.getByTestId('settings-sidebar')).toBe(settingsSidebarBefore);
  });

  it('裁定 D2：访问 /settings/types 与 /settings/plugins 自动重定向至 /types、/plugins', async () => {
    const r1 = buildTestRouter('/settings/types');
    const { unmount } = render(<RouterProvider router={r1} />);
    await waitFor(() => expect(screen.getByTestId('page-types')).toBeTruthy());
    expect(r1.state.location.pathname).toBe('/types');
    unmount();

    const r2 = buildTestRouter('/settings/plugins');
    render(<RouterProvider router={r2} />);
    await waitFor(() => expect(screen.getByTestId('page-plugins')).toBeTruthy());
    expect(r2.state.location.pathname).toBe('/plugins');
  });

  it('存在活跃编辑项目时侧栏展示「返回编辑」胶囊', async () => {
    useProjectStore.setState({ projectId: 'proj_demo123', projectName: '测试剪辑项目' });
    const testRouter = buildTestRouter('/');
    render(<RouterProvider router={testRouter} />);

    const pill = await screen.findByTestId('return-editor-pill');
    expect(pill.textContent).toContain('测试剪辑项目');
  });

  it('StandardLayout 返回按钮使用 SPA 路由导航而非原生硬刷新', async () => {
    const testRouter = buildTestRouter('/standalone');
    render(<RouterProvider router={testRouter} />);
    const backBtn = await screen.findByLabelText('返回');
    expect(backBtn.tagName).toBe('BUTTON');
    backBtn.click();
    await waitFor(() => expect(testRouter.state.location.pathname).toBe('/'));
  });
});
