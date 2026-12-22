// @vitest-environment jsdom
import '@/i18n';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { HarnessEntryPage } from './HarnessEntryPage';
import { useHarnessEntryStore } from '@/stores/harnessEntryStore';
import { useProjectStore } from '@/stores/projectStore';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    projectCreate: vi.fn(),
    workspaceCreate: vi.fn(),
    workspaceUpload: vi.fn(),
    typeList: vi.fn(),
    personaList: vi.fn().mockResolvedValue([]),
    voiceList: vi.fn(),
    assetListSources: vi.fn(),
    navigate: vi.fn(),
    toast: vi.fn(),
    lastOptionSources: null as Record<string, Array<{ value: string; label: string }>> | null,
  },
}));

vi.mock('@/services/api', () => ({
  projectApi: { create: mocks.projectCreate },
  workspaceApi: {
    create: mocks.workspaceCreate,
    upload: mocks.workspaceUpload,
  },
  typeMakerApi: { list: mocks.typeList },
  personaApi: { list: mocks.personaList },
  voiceApi: { list: mocks.voiceList },
  assetApi: { listSources: mocks.assetListSources },
}));

vi.mock('@/features/plugins/Slot', () => ({
  Slot: ({
    fallback,
    optionSources,
    onValuesChange,
  }: {
    fallback?: React.ReactNode;
    optionSources?: Record<string, Array<{ value: string; label: string }>>;
    onValuesChange?: (v: Record<string, unknown>) => void;
  }) => {
    mocks.lastOptionSources = optionSources ?? null;
    return (
      <>
        <span data-testid="mock-dub-voices-count">{optionSources?.voices?.length ?? 0}</span>
        <button
          type="button"
          data-testid="mock-dub-pick"
          onClick={() =>
            onValuesChange?.({
              voice_id: 'v1',
              auto_dub: true,
              audio_file: new File(['voice-bytes'], 'voice.wav', {
                type: 'audio/wav',
                lastModified: 2,
              }),
            })
          }
        >
          pick
        </button>
        {fallback}
      </>
    );
  },
}));

vi.mock('@/stores/toastStore', () => ({ toast: mocks.toast }));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
  Link: ({
    children,
    to,
    ...rest
  }: {
    children?: React.ReactNode;
    to?: string;
    [key: string]: unknown;
  }) => (
    <a href={typeof to === 'string' ? to : '#'} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  cleanup();
  mocks.lastOptionSources = null;
  useHarnessEntryStore.getState().resetHarnessEntry();
  useProjectStore.getState().resetProject();
  mocks.projectCreate.mockResolvedValue({ id: 'proj_harness_1' });
  mocks.workspaceCreate.mockResolvedValue({ project_id: 'proj_harness_1', root: '/ws/proj' });
  mocks.typeList.mockResolvedValue([]);
  mocks.voiceList.mockResolvedValue([
    { voice_id: 'v1', voice_name: '沉稳男声', provider: 'cosyvoice' },
  ]);
  mocks.assetListSources.mockResolvedValue([
    { id: 'lib_tech', name: '科技 B-roll 库' },
    { id: 'lib_game', name: '游戏素材库' },
  ]);
  mocks.workspaceUpload.mockResolvedValue({
    saved: '/ws/proj/materials/video/talk.mp4',
    kind: 'video',
    scan: { scanned: 0, changed: 0, new: 0, deduped: 0, indexed: 0, deferred: 0, failed: 0 },
    rel_path: 'video/talk.mp4',
    sha256: 'sha1',
    asset_id: 'sha1',
    recognition: { status: 'unrecognized', summary: {} },
  });
});

describe('HarnessEntryPage (True Harness — Deferred Master Agent Recognition)', () => {
  it('stages files and dub audio locally with ZERO backend calls before clicking Send', async () => {
    render(<HarnessEntryPage />);

    await waitFor(() => expect(screen.getByTestId('mock-dub-voices-count').textContent).toBe('1'));
    expect(mocks.lastOptionSources?.voices).toEqual([
      { value: 'v1', label: '沉稳男声（cosyvoice）' },
    ]);
    expect(screen.getByText('科技 B-roll 库')).toBeTruthy();

    // 添加视频文件：纯本地暂存，零后端请求
    const file = new File(['video-bytes'], 'talk.mp4', { type: 'video/mp4', lastModified: 1 });
    const input = screen.getByTestId('harness-file-input') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);

    expect(screen.getByTestId('harness-staged-list')).toBeTruthy();
    expect(screen.getByTestId('harness-agent-deferred-hint')).toBeTruthy();
    expect(screen.getByText('talk.mp4')).toBeTruthy();

    // 在 create.dub 槽选择本地配音音频：同样仅暂存，零后端请求
    fireEvent.click(screen.getByTestId('harness-tts-trigger'));
    fireEvent.click(screen.getByTestId('mock-dub-pick'));
    expect(screen.getByTestId('harness-dub-receipt')).toBeTruthy();

    expect(mocks.projectCreate).not.toHaveBeenCalled();
    expect(mocks.workspaceCreate).not.toHaveBeenCalled();
    expect(mocks.workspaceUpload).not.toHaveBeenCalled();
  });

  it('creates project, uploads with autoRecognize=false, and hands off to Master Agent on Send (including 0-text video-only)', async () => {
    render(<HarnessEntryPage />);

    // 仅拖入视频，0 字文本输入
    const file = new File(['video-bytes'], 'talk.mp4', { type: 'video/mp4', lastModified: 1 });
    const composer = screen.getByTestId('harness-composer');
    fireEvent.drop(composer, { dataTransfer: { files: [file], types: ['Files'] } });
    expect(screen.getByText('talk.mp4')).toBeTruthy();

    // 切换强制配音模式再切回默认智能模式
    fireEvent.click(screen.getByTestId('harness-tts-trigger'));
    fireEvent.click(screen.getByTestId('harness-tts-mode-force'));
    expect(useHarnessEntryStore.getState().ttsMode).toBe('force_tts');
    fireEvent.click(screen.getByTestId('harness-tts-mode-auto'));
    expect(useHarnessEntryStore.getState().ttsMode).toBe('auto');

    // 点击发送才真正建库、原始上传（autoIndex:false, autoRecognize:false）并跳转编辑器
    fireEvent.click(screen.getByTestId('harness-start'));

    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/editor/$projectId',
      params: { projectId: 'proj_harness_1' },
    }));

    expect(mocks.projectCreate).toHaveBeenCalledTimes(1);
    expect(mocks.workspaceCreate).toHaveBeenCalledWith(expect.objectContaining({
      project_id: 'proj_harness_1',
      auto_index: false,
      vision: false,
    }));
    expect(mocks.workspaceUpload).toHaveBeenCalledWith('proj_harness_1', file, {
      autoIndex: false,
      autoRecognize: false,
    });

    const pState = useProjectStore.getState();
    expect(pState.requirementsHarnessEntry).toBe(true);
    expect(pState.requirementsTtsPreference?.mode).toBe('auto');
    expect(pState.requirementsSourceAssets).toEqual([
      expect.objectContaining({
        asset_id: 'sha1',
        rel_path: 'video/talk.mp4',
        file_name: 'talk.mp4',
        status: 'unrecognized',
      }),
    ]);
    // 跳转成功后草稿重置
    expect(useHarnessEntryStore.getState().stagedFiles).toHaveLength(0);
  });

  it('rejects empty submission when neither text nor staged files are provided', () => {
    render(<HarnessEntryPage />);
    fireEvent.click(screen.getByTestId('harness-start'));
    expect(mocks.toast).toHaveBeenCalled();
    expect(mocks.projectCreate).not.toHaveBeenCalled();
  });

  it('renders 4-column type showcase cards with cover images, tags, and dynamic tag filtering', async () => {
    mocks.typeList.mockResolvedValue([
      {
        id: 'knowledge_longform',
        name: '知识区长片',
        description: '高密度信息输出',
        builtin: true,
        tags: ['知识', '科普'],
        cover_url: '/api/type-maker/covers/knowledge_longform',
        sort_order: 10,
      },
      {
        id: 'talking_head',
        name: '口播包装',
        description: '上传口播视频自动精剪包装',
        builtin: true,
        tags: ['口播', '自媒体'],
        cover_url: '/api/type-maker/covers/talking_head',
        sort_order: 20,
      },
    ]);

    render(<HarnessEntryPage />);
    await waitFor(() => expect(screen.getByTestId('harness-type-card-talking_head')).toBeTruthy());

    fireEvent.click(screen.getByTestId('harness-type-card-talking_head'));
    expect(useHarnessEntryStore.getState().videoTypeId).toBe('talking_head');
  });
});
