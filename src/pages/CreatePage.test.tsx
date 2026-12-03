// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { CreatePage } from './CreatePage';
import { useCreationDraftStore } from '@/stores/creationDraftStore';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    personaList: vi.fn(),
    projectCreate: vi.fn(),
    typeMakerList: vi.fn(),
    listSources: vi.fn(),
    assetUpload: vi.fn(),
    healthCheck: vi.fn(),
    predictScript: vi.fn(),
    topicSuggest: vi.fn(),
    healthStatus: vi.fn(),
    healthDetail: vi.fn(),
    toast: vi.fn(),
    navigate: vi.fn(),
  },
}));

vi.mock('@/services/api', () => ({
  healthApi: { check: mocks.healthCheck },
  personaApi: { list: mocks.personaList },
  projectApi: { create: mocks.projectCreate },
  assetApi: { listSources: mocks.listSources, upload: mocks.assetUpload },
  typeMakerApi: { list: mocks.typeMakerList },
  voiceApi: { list: vi.fn(() => Promise.resolve([])) },
  pipelineApi: { predictScript: mocks.predictScript, topicSuggest: mocks.topicSuggest },
  workspaceApi: {
    create: vi.fn(async () => ({ root: 'J:/tmp/ws', exists: true })),
    roots: vi.fn(async () => ({ roots: [] })),
  },
  getApiClient: vi.fn(() => ({ defaults: { baseURL: 'http://localhost:8080' } })),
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

vi.mock('@/features/plugins/usePluginSlots', () => ({
  usePluginSlots: () => [],
}));

vi.mock('@/stores/toastStore', () => ({ toast: mocks.toast }));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to: string }) => (
    <a href={to} {...rest}>{children}</a>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  useCreationDraftStore.getState().resetDraft();
  mocks.personaList.mockResolvedValue([]);
  mocks.typeMakerList.mockResolvedValue([
    { id: 'knowledge_longform', name: '知识区长片', description: '5-15s 镜头' },
  ]);
  mocks.listSources.mockResolvedValue([]);
  mocks.healthStatus.mockReturnValue('offline');
  mocks.healthDetail.mockReturnValue(null);
  mocks.predictScript.mockResolvedValue({});
  mocks.topicSuggest.mockResolvedValue({ topics: [] });
});

afterEach(() => cleanup());

describe('CreatePage PRD B4: 选题建议', () => {
  it('点「选题建议」调 topicSuggest 并渲染候选；点候选填入标题', async () => {
    mocks.topicSuggest.mockResolvedValue({
      topics: [{ title: '散热设计深度解析', reason: '新机热度高' }],
    });
    render(<CreatePage />);

    fireEvent.click(screen.getByTestId('topic-suggest'));
    await waitFor(() => expect(mocks.topicSuggest).toHaveBeenCalled());

    const ideas = await screen.findByTestId('topic-ideas');
    expect(ideas.textContent).toContain('散热设计深度解析');
    fireEvent.click(screen.getByText('散热设计深度解析'));
    const input = screen.getByPlaceholderText(/视频选题/) as HTMLInputElement;
    expect(input.value).toBe('散热设计深度解析');
  });

  it('后端报错 → 可读错误而不是静默', async () => {
    mocks.topicSuggest.mockRejectedValue({ response: { data: { detail: 'LLM 配额用尽' } } });
    render(<CreatePage />);
    fireEvent.click(screen.getByTestId('topic-suggest'));
    expect(await screen.findByTestId('topic-suggest-err')).toBeTruthy();
    expect(screen.getByTestId('topic-suggest-err').textContent).toContain('LLM 配额用尽');
  });
});

describe('CreatePage G6 & F-03: 文稿智能预判与防竞态', () => {
  it('长文稿 + 后端在线 → 渲染推荐卡片', async () => {
    mocks.healthStatus.mockReturnValue('online');
    mocks.predictScript.mockResolvedValue({
      video_type: 'knowledge_longform',
      estimated_duration_sec: 180,
      recommended_persona_tone: '专业',
      summary: '适合做知识区长片',
    });
    render(<CreatePage />);

    const textarea = screen.getByPlaceholderText(/粘贴口播文案/);
    fireEvent.change(textarea, { target: { value: 'x'.repeat(60) } });
    await waitFor(() => expect(mocks.predictScript).toHaveBeenCalled(), { timeout: 3000 });
    await waitFor(() => expect(screen.getByText('智能预判')).toBeTruthy());
    expect(screen.getByText(/适合做知识区长片/)).toBeTruthy();
  });

  it('F-03：换稿后旧预判响应被丢弃，不弹过期卡片', async () => {
    mocks.healthStatus.mockReturnValue('online');
    let resolveFirst: ((v: unknown) => void) | null = null;
    mocks.predictScript.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r as (v: unknown) => void; }));

    render(<CreatePage />);
    const textarea = screen.getByPlaceholderText(/粘贴口播文案/);
    fireEvent.change(textarea, { target: { value: 'y'.repeat(80) } });
    await waitFor(() => expect(mocks.predictScript).toHaveBeenCalledTimes(1), { timeout: 3000 });

    mocks.predictScript.mockResolvedValue(undefined);
    fireEvent.change(textarea, { target: { value: 'z'.repeat(120) } });
    resolveFirst!({ video_type: 'vlog', estimated_duration_sec: 99, summary: '过期预判内容' });
    await new Promise((r) => setTimeout(r, 120));
    expect(screen.queryByText('过期预判内容')).toBeNull();
  });
});

describe('CreatePage 配音上传与字幕切分', () => {
  it('默认可看到上传按钮，输入文案展示字幕切分预览', async () => {
    render(<CreatePage />);
    expect(screen.getByRole('button', { name: /上传配音文件/ })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/粘贴口播文案/), {
      target: { value: '第一句。第二句。第三句。' },
    });
    await waitFor(() => expect(screen.getByText(/字幕切分预览/)).toBeTruthy());
    expect(screen.getByText(/字幕切分预览/).textContent).toContain('3 段');
  });

  it('B9：同内容配音重传 → 显示「已存在，已复用」而不是报错', async () => {
    class FakeAudio {
      preload = '';
      duration = 0;
      onloadedmetadata: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) { queueMicrotask(() => this.onerror?.()); }
    }
    const audioSpy = vi.spyOn(window, 'Audio').mockImplementation(() => new FakeAudio() as unknown as HTMLAudioElement);
    Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:fake'), configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    try {
      mocks.assetUpload.mockResolvedValue({
        asset_id: 'asset_1',
        filename: 'voice.mp3',
        file_path: 'J:/lib/files/asset_1.mp3',
        media_type: 'audio',
        duration_sec: 12,
        deduplicated: true,
        status: 'reused',
        used_count: 2,
      });
      const { container } = render(<CreatePage />);
      const input = container.querySelector('input[accept=".wav,.mp3,.m4a,.mp4"]') as HTMLInputElement;
      const file = new File([new Uint8Array([1, 2, 3])], 'voice.mp3', { type: 'audio/mpeg' });
      fireEvent.change(input, { target: { files: [file] } });

      expect(await screen.findByTestId('audio-upload-note')).toBeTruthy();
      expect(screen.getByTestId('audio-upload-note').textContent).toBe('已存在，已复用');
      expect(screen.getByText('voice.mp3')).toBeTruthy();
    } finally {
      audioSpy.mockRestore();
    }
  });
});

describe('CreatePage 高级选项折叠、Sticky Launchpad 与跨页草稿保留', () => {
  it('展开高级选项可见工作区两个开关与镜头策略，默认不占主流程空间', () => {
    render(<CreatePage />);
    expect(screen.queryByText('自动索引新素材')).toBeNull();
    fireEvent.click(screen.getByTestId('advanced-options-toggle'));
    expect(screen.getByText('自动索引新素材')).toBeTruthy();
    expect(screen.getByText('视觉解读')).toBeTruthy();
    expect(screen.getByTestId('shot-floor-policy')).toBeTruthy();
    expect(screen.getByTestId('shot-cap-policy')).toBeTruthy();
  });

  it('F-04/F-08：Sticky Launchpad 实时反映配音状态与默认类型', async () => {
    render(<CreatePage />);
    expect(await screen.findByTestId('launch-summary-type')).toBeTruthy();
    expect(screen.getByTestId('launch-summary-type').textContent).toMatch(/使用默认|类型列表加载失败/);
    expect(screen.getByTestId('launch-summary-dub').textContent).toMatch(/已上传配音|自动配音|画面优先|无配音/);
  });

  it('切离页面（卸载）后再回到 CreatePage，已填写选题与文案完整保留', () => {
    const { unmount } = render(<CreatePage />);
    fireEvent.change(screen.getByPlaceholderText(/视频选题/), { target: { value: '跨页保留选题' } });
    fireEvent.change(screen.getByPlaceholderText(/粘贴口播文案/), { target: { value: '第一段文案内容。' } });
    unmount();

    render(<CreatePage />);
    expect((screen.getByPlaceholderText(/视频选题/) as HTMLInputElement).value).toBe('跨页保留选题');
    expect((screen.getByPlaceholderText(/粘贴口播文案/) as HTMLTextAreaElement).value).toBe('第一段文案内容。');
  });
});
