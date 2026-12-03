// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { HomePage } from './HomePage';
import { useCreationDraftStore } from '@/stores/creationDraftStore';

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  sessionStorage.clear();
  useCreationDraftStore.getState().resetDraft();
});

const { mocks } = vi.hoisted(() => ({
  mocks: {
    personaList: vi.fn(),
    projectList: vi.fn(),
    projectRemove: vi.fn(),
    projectTrash: vi.fn(),
    projectDuplicate: vi.fn(),
    getThumbnailUrl: vi.fn(),
    typeMakerList: vi.fn(),
    voiceList: vi.fn(),
    healthCheck: vi.fn(),
    healthStatus: vi.fn(),
    healthDetail: vi.fn(),
    toast: vi.fn(),
    pluginList: vi.fn(),
    navigate: vi.fn(),
  },
}));

vi.mock('@/services/api', () => ({
  healthApi: { check: mocks.healthCheck },
  personaApi: { list: mocks.personaList },
  projectApi: {
    list: mocks.projectList,
    remove: mocks.projectRemove,
    trashProject: mocks.projectTrash,
    duplicate: mocks.projectDuplicate,
    getThumbnailUrl: mocks.getThumbnailUrl,
    create: vi.fn(),
  },
  typeMakerApi: { list: mocks.typeMakerList },
  voiceApi: { list: mocks.voiceList },
  pluginApi: { list: mocks.pluginList },
}));

vi.mock('./useBackendHealth', async () => {
  const actual = await vi.importActual<typeof import('./useBackendHealth')>('./useBackendHealth');
  return {
    ...actual,
    useBackendHealthDetail: () => {
      const status = mocks.healthStatus();
      return { status, detail: status === 'online' ? mocks.healthDetail() : null, contractMismatch: false };
    },
    useBackendHealth: () => mocks.healthStatus(),
  };
});

vi.mock('@/stores/toastStore', () => ({ toast: mocks.toast }));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
}));

const BACKEND_PROJECTS = [
  { id: 'proj_a', name: '项目A', plugin_id: 'knowledge_longform', duration_sec: 10, track_count: 2, updated_at: '2024-01-02T00:00:00Z' },
  { id: 'proj_b', name: '项目B', plugin_id: 'kichiku_fastcut', duration_sec: 20, track_count: 3, updated_at: '2024-01-01T00:00:00Z' },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.personaList.mockResolvedValue([{ persona_id: 'p1', persona_name: '测试人格' }]);
  mocks.projectList.mockResolvedValue(BACKEND_PROJECTS);
  mocks.getThumbnailUrl.mockReturnValue('http://localhost:8080/api/project/proj_a/thumbnail');
  mocks.typeMakerList.mockResolvedValue([{ id: 'knowledge_longform', name: '知识区长片' }]);
  mocks.voiceList.mockResolvedValue([]);
  mocks.pluginList.mockResolvedValue([{ manifest: { id: 'web_media' }, enabled: true }]);
  mocks.healthStatus.mockReturnValue('offline');
  mocks.healthDetail.mockReturnValue(null);
});

afterEach(() => cleanup());

async function confirmDelete(projectName: string) {
  fireEvent.click(screen.getByRole('button', { name: `删除项目 ${projectName}` }));
  const cancel = screen.getByRole('button', { name: '取消' });
  const deleteConfirm = cancel.previousElementSibling as HTMLElement;
  fireEvent.click(deleteConfirm);
}

describe('HomePage handleDeleteProject (U1)', () => {
  it('removes the project from the list when delete succeeds', async () => {
    mocks.projectTrash.mockResolvedValue({ ok: true });
    render(<HomePage />);
    await screen.findByText('项目A');

    await confirmDelete('项目A');

    await waitFor(() => expect(mocks.projectTrash).toHaveBeenCalledWith('proj_a'));
    await waitFor(() => expect(screen.queryByText('项目A')).toBeNull());
    expect(screen.getByText('项目B')).toBeTruthy();
    expect(mocks.toast).toHaveBeenCalled();
  });

  it('keeps the project in the list and shows an error toast when delete fails', async () => {
    mocks.projectTrash.mockRejectedValue(new Error('后端不可达'));
    render(<HomePage />);
    await screen.findByText('项目A');

    await confirmDelete('项目A');

    await waitFor(() => expect(mocks.projectTrash).toHaveBeenCalledWith('proj_a'));
    await waitFor(() => expect(screen.getByText('项目A')).toBeTruthy());
    expect(mocks.toast).toHaveBeenCalledWith('删除失败：后端不可达，项目已保留', 'error');
  });
});

describe('HomePage project card keys (U8)', () => {
  it('renders two same-name projects without a duplicate-key warning', async () => {
    mocks.projectList.mockResolvedValue([
      { id: 'proj_1', name: '同名项目', plugin_id: 'knowledge_longform', duration_sec: 10, track_count: 1, updated_at: '2024-01-01T00:00:00Z' },
      { id: 'proj_2', name: '同名项目', plugin_id: 'kichiku_fastcut', duration_sec: 20, track_count: 2, updated_at: '2024-01-02T00:00:00Z' },
    ]);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(<HomePage />);
      expect(await screen.findAllByText('同名项目')).toHaveLength(2);
      const dupWarnings = errorSpy.mock.calls.filter((args) =>
        args.some((a) => typeof a === 'string' && /same key|two children with the same key/i.test(a)),
      );
      expect(dupWarnings).toHaveLength(0);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe('HomePage empty-state copy (U12)', () => {
  it('demo mode shows the demo-data empty state when the backend list fails', async () => {
    mocks.projectList.mockRejectedValue(new Error('offline'));
    render(<HomePage />);
    expect(await screen.findByText('演示数据 · 暂无后端项目')).toBeTruthy();
    expect(screen.queryByText('还没有项目')).toBeNull();
  });

  it('live mode shows the real empty state when the backend returns no projects', async () => {
    mocks.projectList.mockResolvedValue([]);
    render(<HomePage />);
    expect(await screen.findByText('还没有项目')).toBeTruthy();
    expect(screen.queryByText('演示数据 · 暂无后端项目')).toBeNull();
  });
});

describe('M2 Studio Editorial 首页总控台（裁定 D2/D3/D4）', () => {
  it('裁定 D4：Quick-Start 输入选题回车预填 creationDraftStore 并无缝跳转 /create', async () => {
    render(<HomePage />);
    const input = await screen.findByTestId('home-quick-prompt');
    fireEvent.change(input, { target: { value: '深度拆解芯片散热设计' } });
    fireEvent.submit(input.closest('form')!);

    expect(useCreationDraftStore.getState().topic).toBe('深度拆解芯片散热设计');
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/create' });
  });

  it('展示 4 项创作资产盘点卡并直达规范路径 /types、/persona、/voice、/plugins', async () => {
    render(<HomePage />);
    await screen.findByText('创作资产总览');
    fireEvent.click(screen.getByRole('button', { name: /视频类型/ }));
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/types' });
    fireEvent.click(screen.getByRole('button', { name: /已启用插件/ }));
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/plugins' });
  });

  it('F-12：移除旧首页底部编辑器快捷键页脚，加载中不闪演示数据', () => {
    mocks.projectList.mockImplementation(() => new Promise(() => {}));
    render(<HomePage />);
    expect(screen.queryByText('演示数据')).toBeNull();
    expect(screen.queryByText(/空格 = 播放\/暂停/)).toBeNull();
  });
});
