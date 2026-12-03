// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { SettingsPage } from './SettingsPage';
import { SettingsLayout } from '@/layouts/SettingsLayout';
import { CONSOLE_NAV } from '@/features/settings/consoleNav';

afterEach(() => cleanup());

vi.mock('@/services/api', () => ({
  healthApi: { check: vi.fn().mockResolvedValue({ status: 'ok', contract_version: '2' }) },
  projectApi: { list: vi.fn().mockResolvedValue([]) },
  assetApi: { listSources: vi.fn().mockResolvedValue([]) },
  resetApiClient: vi.fn(),
  getApiClient: () => ({ get: vi.fn().mockResolvedValue({ data: { pipelines: 0, renders: 0, llm_tokens_month: 0, llm_tokens_total: 0 } }) }),
}));

vi.mock('@/services/api/client', () => ({
  getApiClient: () => ({ get: vi.fn().mockResolvedValue({ data: { pipelines: 0, renders: 0, llm_tokens_month: 0, llm_tokens_total: 0 } }) }),
}));

vi.mock('@/features/plugins/usePluginSlots', () => ({
  usePluginSlots: () => [],
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: '/settings', searchStr: '' }),
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to: string }) => (
    <a href={to} {...rest}>{children}</a>
  ),
  Outlet: () => <SettingsPage />,
}));

describe('SettingsPage (U2 / M3)', () => {
  it('does not render the removed WebSocket address field and includes local API token', () => {
    render(<SettingsPage />);
    expect(screen.queryByText('WebSocket 地址')).toBeNull();
    expect(screen.getByText('API 地址')).toBeTruthy();
    expect(screen.getByTestId('settings-api-token')).toBeTruthy();
  });
});

describe('SettingsLayout 统一设置中心结构（M1 / M3）', () => {
  it('左侧分组导航包含全部 CONSOLE_NAV 控制台入口（含脚本工具与定时调度）且顺序一致', () => {
    render(<SettingsLayout />);
    const sidebar = screen.getByTestId('settings-sidebar');
    const ordered = CONSOLE_NAV
      .map((item) => {
        const el = Array.from(sidebar.querySelectorAll('a, button')).find((n) =>
          n.textContent?.includes(item.label),
        );
        expect(el, `缺少设置导航项: ${item.label}`).toBeTruthy();
        return { label: item.label, el: el! };
      })
      .sort((a, b) =>
        (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1)
      .map((r) => r.label);
    expect(ordered).toEqual(CONSOLE_NAV.map((i) => i.label));
  });

  it('本机偏好与全部控制台入口同处一个持久外壳，不再重复渲染 17 张入口大卡片', () => {
    render(<SettingsLayout />);
    expect(screen.getByTestId('settings-sidebar')).toBeTruthy();
    expect(screen.getAllByText('本机偏好').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('settings-search-input')).toBeTruthy();
  });
});
