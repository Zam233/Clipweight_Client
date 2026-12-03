// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { PreferencesPanel } from './PreferencesPanel';
import { useSettingsStore } from '@/stores/settingsStore';
import { useKeybindingStore } from '@/features/keyboard/keybindingStore';
import { loadAndSwitchLanguage } from '@/i18n';

const { diagMock, listSourcesMock, getMock } = vi.hoisted(() => ({
  diagMock: vi.fn(),
  listSourcesMock: vi.fn(),
  getMock: vi.fn(),
}));

vi.mock('@/stores/healthStore', async () => {
  const actual = await vi.importActual<typeof import('@/stores/healthStore')>('@/stores/healthStore');
  return {
    ...actual,
    useHealthStore: (selector: (s: { diagnoseConnection: typeof diagMock }) => unknown) =>
      selector({ diagnoseConnection: diagMock }),
  };
});

vi.mock('@/services/api', () => ({
  assetApi: { listSources: listSourcesMock },
  resetApiClient: vi.fn(),
}));

vi.mock('@/services/api/client', () => ({
  getApiClient: () => ({ get: getMock }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to: string }) => (
    <a href={to} {...rest}>{children}</a>
  ),
}));

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  await loadAndSwitchLanguage('zh');
  useSettingsStore.setState({ authToken: null, language: 'zh', theme: 'dark' });
  useKeybindingStore.getState().resetAll();
  listSourcesMock.mockResolvedValue([]);
  getMock.mockRejectedValue(new Error('offline'));
  diagMock.mockResolvedValue({
    state: 'ok',
    latencyMs: 12,
    detail: { status: 'ok', contract_version: '2', llm: 'ok', ffmpeg: 'ok' },
    contractMismatch: false,
  });
});

afterEach(() => cleanup());

describe('M3 PreferencesPanel 功能补全', () => {
  it('本地 API 令牌输入写入内存 authToken，绝不写入 localStorage', () => {
    render(<PreferencesPanel />);
    const tokenInput = screen.getByTestId('settings-api-token') as HTMLInputElement;
    expect(tokenInput.type).toBe('password');

    fireEvent.change(tokenInput, { target: { value: 'local-secret-xyz' } });
    expect(useSettingsStore.getState().authToken).toBe('local-secret-xyz');
    expect(localStorage.getItem('clipwright.connectionPrefs') ?? '').not.toContain('local-secret-xyz');
    expect(localStorage.getItem('clipwright.editorPrefs') ?? '').not.toContain('local-secret-xyz');
  });

  it('测试连接展示四态诊断（在线+延迟+组件芯片 / 401 令牌失败）', async () => {
    render(<PreferencesPanel />);
    fireEvent.click(screen.getByTestId('settings-test-connection'));
    expect(await screen.findByTestId('diag-badge-ok')).toBeTruthy();
    expect(screen.getByTestId('settings-diag-components').textContent).toContain('大模型');

    diagMock.mockResolvedValueOnce({
      state: 'auth_fail',
      latencyMs: 9,
      detail: { status: 'ok', contract_version: '2' },
      contractMismatch: false,
    });
    fireEvent.click(screen.getByTestId('settings-test-connection'));
    expect(await screen.findByTestId('diag-badge-auth-fail')).toBeTruthy();
  });

  it('切换语言至 English 动态加载 en.json 并即时刷新界面文本', async () => {
    render(<PreferencesPanel />);
    expect(screen.getByText('后端连接与鉴权')).toBeTruthy();

    fireEvent.click(screen.getByTestId('lang-btn-en'));
    await waitFor(() => expect(screen.getByText('Backend Connection & Auth')).toBeTruthy());
    expect(useSettingsStore.getState().language).toBe('en');
  });

  it('冷启动无需打开编辑器即展示完整默认快捷键，支持搜索与录制冲突检测', async () => {
    render(<PreferencesPanel />);
    // 默认包含播放/暂停与分割片段
    expect(screen.getByTestId('kb-btn-play')).toBeTruthy();
    expect(screen.getByTestId('kb-btn-split')).toBeTruthy();

    // 尝试把 split 绑定为 space（已被 play 占用）→ 弹出冲突横幅
    fireEvent.click(screen.getByTestId('kb-btn-split'));
    await new Promise((r) => setTimeout(r, 10));
    fireEvent.keyDown(document, { key: ' ' });

    const banner = await screen.findByTestId('kb-conflict-banner');
    expect(banner.textContent).toContain('播放 / 暂停');
  });

  it('展开进阶选项可切换预览连续播放与演示回退开关', () => {
    render(<PreferencesPanel />);
    fireEvent.click(screen.getByTestId('settings-advanced-toggle'));
    expect(screen.getByText('预览连续解码播放')).toBeTruthy();
    expect(screen.getByText('预览性能诊断浮层')).toBeTruthy();
    expect(screen.getByText('后端离线时展示演示数据')).toBeTruthy();
  });
});
