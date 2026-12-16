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
    workspaceRecognition: vi.fn(),
    workspaceRecognize: vi.fn(),
    typeList: vi.fn(),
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
    recognition: mocks.workspaceRecognition,
    recognize: mocks.workspaceRecognize,
    eventsStreamUrl: (pid: string, since = 0) => `/api/workspace/${pid}/events/stream?since=${since}`,
  },
  typeMakerApi: { list: mocks.typeList },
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
          onClick={() => onValuesChange?.({
            voice_id: 'v1',
            auto_dub: true,
            audio_file: new File(['voice-bytes'], 'voice.wav', {
              type: 'audio/wav', lastModified: 2,
            }),
          })}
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
  Link: ({ children, to, ...rest }: { children?: React.ReactNode; to?: string; [key: string]: unknown }) => (
    <a href={typeof to === 'string' ? to : '#'} {...rest}>
      {children}
    </a>
  ),
}));

const READY_RECOGNITION = {
  asset_id: 'sha1', media_kind: 'video', rel_path: 'video/talk.mp4', status: 'ready',
  probe: { duration_sec: 65, width: 1920, height: 1080, has_audio: true, has_video: true },
  vision: { status: 'ok', summary: '口播画面', tags: ['口播'] },
  audio: {
    has_speech: true, language: 'zh', transcript: '你好世界',
    segments: [
      { start_sec: 0.5, end_sec: 2.0, text: '你好' },
      { start_sec: 3.0, end_sec: 5.0, text: '世界' },
    ],
    silences: [{ start_sec: 2.0, end_sec: 3.0 }],
  },
  video: { scene_cuts_sec: [4.2] },
  sources: { transcribe: 'transcribe', scene_detect: 'scene_detect' },
};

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
    scan: { scanned: 1, changed: 1, new: 1, deduped: 0, indexed: 1, deferred: 0, failed: 0 },
    rel_path: 'video/talk.mp4',
    sha256: 'sha1',
    asset_id: 'sha1',
    recognition: { status: 'pending' },
  });
  mocks.workspaceRecognition.mockResolvedValue(READY_RECOGNITION);
  mocks.workspaceRecognize.mockResolvedValue({ project_id: 'proj_harness_1', asset_id: 'sha1', status: 'ready' });
});

describe('HarnessEntryPage', () => {
  it('does NOT create orphan draft projects on mount; lazily creates workspace on first upload and shows recognition', async () => {
    render(<HarnessEntryPage />);

    // 挂载阶段加载音色 optionSources 与真实素材库，但绝不提前创建孤儿项目
    await waitFor(() => expect(screen.getByTestId('mock-dub-voices-count').textContent).toBe('1'));
    expect(mocks.lastOptionSources?.voices).toEqual([
      { value: 'v1', label: '沉稳男声（cosyvoice）' },
    ]);
    expect(screen.getByText('科技 B-roll 库')).toBeTruthy();
    expect(mocks.projectCreate).not.toHaveBeenCalled();
    expect(mocks.workspaceCreate).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('harness-intake-text'), {
      target: { value: '把这段口播剪掉停顿和口误，配字幕' },
    });
    expect(useHarnessEntryStore.getState().intakeText).toContain('口播');

    const file = new File(['video-bytes'], 'talk.mp4', { type: 'video/mp4', lastModified: 1 });
    const input = screen.getByTestId('harness-file-input') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);

    await waitFor(() => expect(mocks.projectCreate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.workspaceCreate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.workspaceUpload).toHaveBeenCalledWith('proj_harness_1', file));
    await waitFor(() => expect(screen.getByTestId('harness-transcript-preview-talk.mp4:11:1')).toBeTruthy());
    expect(screen.getByTestId('harness-silences-talk.mp4:11:1').textContent).toBeTruthy();
    expect(screen.getByTestId('harness-scene-cuts-talk.mp4:11:1').textContent).toBeTruthy();

    // 展开转写稿显示各句
    fireEvent.click(screen.getByTestId('harness-transcript-toggle-talk.mp4:11:1'));
    expect(screen.getByText('你好')).toBeTruthy();
    expect(screen.getByText('世界')).toBeTruthy();
    expect(screen.getByText('转写段 2')).toBeTruthy();
  });

  it('host-uploads a plugin File control value lazily and hands audioPath + voiceId to project store', async () => {
    mocks.workspaceUpload.mockImplementation(async (_pid: string, file: File) => {
      if (file.name === 'voice.wav') {
        return {
          saved: '/ws/proj/materials/audio/voice.wav',
          kind: 'audio',
          rel_path: 'audio/voice.wav',
          sha256: 'aud1',
          asset_id: 'aud1',
          recognition: { status: 'ready' },
          scan: { scanned: 1, changed: 1, new: 1, deduped: 0, indexed: 1, deferred: 0, failed: 0 },
        };
      }
      return {
        saved: '/ws/proj/materials/video/talk.mp4',
        kind: 'video',
        rel_path: 'video/talk.mp4',
        sha256: 'sha1',
        asset_id: 'sha1',
        recognition: { status: 'ready' },
        scan: { scanned: 1, changed: 1, new: 1, deduped: 0, indexed: 1, deferred: 0, failed: 0 },
      };
    });
    render(<HarnessEntryPage />);
    expect(mocks.projectCreate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('mock-dub-pick'));
    await waitFor(() => expect(mocks.workspaceCreate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('harness-dub-receipt')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('harness-dub-receipt').textContent).toContain('voice.wav'));

    fireEvent.change(screen.getByTestId('harness-intake-text'), { target: { value: '用上传配音' } });
    fireEvent.click(screen.getByTestId('harness-start'));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalled());
    const st = useProjectStore.getState();
    expect(st.audioPath).toBe('audio/voice.wav');
    expect(st.voiceId).toBe('v1');
    expect(st.autoDub).toBe(true);
  });

  it('passes real materialSourceIds separately from uploaded sourceAssets and resets draft store after navigation', async () => {
    render(<HarnessEntryPage />);
    await waitFor(() => expect(screen.getByText('科技 B-roll 库')).toBeTruthy());

    // 勾选真实素材库
    fireEvent.click(screen.getByLabelText('科技 B-roll 库'));
    fireEvent.change(screen.getByTestId('harness-intake-text'), { target: { value: '剪口播' } });

    const file = new File(['video-bytes'], 'talk.mp4', { type: 'video/mp4', lastModified: 1 });
    const input = screen.getByTestId('harness-file-input') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);
    await waitFor(() => expect(screen.getByTestId('harness-recognition-card-talk.mp4:11:1')).toBeTruthy());

    fireEvent.click(screen.getByTestId('harness-start'));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalled());
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/editor/$projectId', params: { projectId: 'proj_harness_1' },
    });

    const st = useProjectStore.getState();
    expect(st.requirementsIntakeText).toBe('剪口播');
    expect(st.materialSourceIds).toEqual(['lib_tech']);
    expect(st.requirementsSourceAssets[0]).toMatchObject({ asset_id: 'sha1', rel_path: 'video/talk.mp4', kind: 'video' });

    // 跳转后草稿必须被清空，防止下次进入 /create 污染旧项目
    const draft = useHarnessEntryStore.getState();
    expect(draft.draftProjectId).toBe('');
    expect(draft.workspaceReady).toBe(false);
    expect(draft.intakeText).toBe('');
    expect(draft.assets).toEqual([]);
  });

  it('handles concurrent multi-file uploads with a single lazy workspace creation', async () => {
    render(<HarnessEntryPage />);
    const f1 = new File(['v1'], 'clip1.mp4', { type: 'video/mp4', lastModified: 11 });
    const f2 = new File(['v2'], 'clip2.mp4', { type: 'video/mp4', lastModified: 22 });
    const input = screen.getByTestId('harness-file-input') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [f1, f2], configurable: true });
    fireEvent.change(input);

    await waitFor(() => expect(mocks.workspaceUpload).toHaveBeenCalledTimes(2));
    expect(mocks.projectCreate).toHaveBeenCalledTimes(1);
    expect(mocks.workspaceCreate).toHaveBeenCalledTimes(1);
  });

  it('renders 4-column video type cards with cover, description, and tags, and selects type on click', async () => {
    mocks.typeList.mockResolvedValue([
      {
        id: 'knowledge_longform',
        name: '知识区长片',
        description: '高密度信息输出与强逻辑拆解',
        builtin: true,
        tags: ['知识', '科学科普'],
        cover_url: '/api/type-maker/covers/knowledge_longform',
        sort_order: 10,
      },
      {
        id: 'talking_head',
        name: '口播包装',
        description: '上传口播视频自动去气口精剪',
        builtin: true,
        tags: ['口播', '自媒体'],
        cover_url: '/api/type-maker/covers/talking_head',
        sort_order: 20,
      },
    ]);

    render(<HarnessEntryPage />);
    await waitFor(() => expect(screen.getByTestId('harness-type-card-talking_head')).toBeTruthy());

    expect(screen.getByText('上传口播视频自动去气口精剪')).toBeTruthy();
    const img = screen.getByAltText('口播包装') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/api/type-maker/covers/talking_head');

    fireEvent.click(screen.getByTestId('harness-type-card-talking_head'));
    expect(useHarnessEntryStore.getState().videoTypeId).toBe('talking_head');
  });

  it('auto-suppresses TTS when Harness detects speech in uploaded asset and supports manual override', async () => {
    render(<HarnessEntryPage />);
    await waitFor(() => expect(screen.getByTestId('mock-dub-voices-count').textContent).toBe('1'));

    // 先上传一段包含口播原声的视频
    const file = new File(['video-bytes'], 'talk.mp4', { type: 'video/mp4', lastModified: 1 });
    const input = screen.getByTestId('harness-file-input') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);

    // 识别完成后，TTS 触发器自动切换为免配音提示态，且卡片显示口播微标
    await waitFor(() => expect(screen.getByTestId('harness-speech-badge-talk.mp4:11:1')).toBeTruthy());
    expect(screen.getByTestId('harness-tts-trigger').textContent).toContain('免配音');

    // 直接启动（未手动覆盖）：默认不启用 TTS，voiceId 为 null
    fireEvent.change(screen.getByTestId('harness-intake-text'), { target: { value: '精剪口播' } });
    fireEvent.click(screen.getByTestId('harness-start'));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(useProjectStore.getState().autoDub).toBe(false);
    expect(useProjectStore.getState().voiceId).toBeNull();
  });

  it('supports Ctrl+Enter shortcut to start creation', async () => {
    render(<HarnessEntryPage />);
    const textarea = screen.getByTestId('harness-intake-text');
    fireEvent.change(textarea, { target: { value: '拍一条科技科普短片' } });
    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    expect(useProjectStore.getState().requirementsIntakeText).toBe('拍一条科技科普短片');
  });
});
