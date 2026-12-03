// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { CommandPalette } from './CommandPalette';
import { loadAndSwitchLanguage } from '@/i18n';

const { navigateMock, listMock } = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  listMock: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
}));

vi.mock('@/services/api', () => ({
  projectApi: { list: listMock },
  healthApi: { check: vi.fn().mockResolvedValue({ status: 'ok', contract_version: '2' }) },
}));

beforeEach(async () => {
  vi.clearAllMocks();
  await loadAndSwitchLanguage('zh');
  listMock.mockResolvedValue([
    { id: 'proj_recent_1', name: '最新芯片评测', plugin_id: 'digital_review' },
  ]);
});

afterEach(() => cleanup());

describe('M4 CommandPalette 全局命令面板', () => {
  it('按 Ctrl+K 唤起，支持搜索设置项“令牌”并回车直达 /settings 高亮定位', async () => {
    render(<CommandPalette />);
    expect(screen.queryByTestId('command-palette')).toBeNull();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByTestId('command-palette-input');
    fireEvent.change(input, { target: { value: '令牌' } });

    expect(await screen.findByText(/本地 API 令牌/)).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(navigateMock).toHaveBeenCalledWith({
      to: '/settings',
      search: { section: 'connection', highlight: 'authToken' },
    });
    expect(screen.queryByTestId('command-palette')).toBeNull();
  });

  it('按控制台英文代码 PROV 搜索并跳转模型提供商页，支持 Esc 关闭', async () => {
    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByTestId('command-palette-input');
    fireEvent.change(input, { target: { value: 'PROV' } });

    expect(await screen.findByText('模型提供商')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('command-palette')).toBeNull());
  });

  it('无搜索词时展示最近项目，点击直进编辑器', async () => {
    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const projBtn = await screen.findByText('最新芯片评测');
    fireEvent.click(projBtn);
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/editor/$projectId',
      params: { projectId: 'proj_recent_1' },
    });
  });
});
