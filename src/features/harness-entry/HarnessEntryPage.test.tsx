// @vitest-environment jsdom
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
    navigate: vi.fn(),
    toast: vi.fn(),
  },
}));

vi.mock('@/services/api', () => ({
  projectApi: { create: mocks.projectCreate },
  workspaceApi: {
    create: mocks.workspaceCreate,
    upload: mocks.workspaceUpload,
    recognition: mocks.workspaceRecognition,
    recognize: mocks.workspaceRecognize,
  },
  typeMakerApi: { list: mocks.typeList },
}));

vi.mock('@/features/plugins/Slot', () => ({
  Slot: ({
    fallback,
    onValuesChange,
  }: { fallback?: React.ReactNode; onValuesChange?: (v: Record<string, unknown>) => void }) => (
    <>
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
  ),
}));

vi.mock('@/stores/toastStore', () => ({ toast: mocks.toast }));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => mocks.navigate }));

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
  useHarnessEntryStore.getState().resetHarnessEntry();
  useProjectStore.getState().resetProject();
  mocks.projectCreate.mockResolvedValue({ id: 'proj_harness_1' });
  mocks.workspaceCreate.mockResolvedValue({ project_id: 'proj_harness_1', root: '/ws/proj' });
  mocks.typeList.mockResolvedValue([]);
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
  it('creates draft workspace, uploads file and shows recognition summary + transcript', async () => {
    render(<HarnessEntryPage />);
    await waitFor(() => expect(mocks.workspaceCreate).toHaveBeenCalled());
    expect(mocks.projectCreate).toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('harness-intake-text'), {
      target: { value: '把这段口播剪掉停顿和口误，配字幕' },
    });
    expect(useHarnessEntryStore.getState().intakeText).toContain('口播');

    const file = new File(['video-bytes'], 'talk.mp4', { type: 'video/mp4', lastModified: 1 });
    const input = screen.getByTestId('harness-file-input') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);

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

  it('host-uploads a plugin File control value and shows receipt, handing audioPath to project store', async () => {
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
    await waitFor(() => expect(mocks.workspaceCreate).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('mock-dub-pick'));
    await waitFor(() => expect(screen.getByTestId('harness-dub-receipt')).toBeTruthy());
    await waitFor(() => expect(mocks.workspaceUpload).toHaveBeenCalled());
    const dubCall = mocks.workspaceUpload.mock.calls.find((c) => (c[1] as File).name === 'voice.wav');
    expect(dubCall).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('harness-dub-receipt').textContent).toContain('voice.wav'));

    fireEvent.change(screen.getByTestId('harness-intake-text'), { target: { value: '用上传配音' } });
    fireEvent.click(screen.getByTestId('harness-start'));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalled());
    const st = useProjectStore.getState();
    expect(st.audioPath).toBe('audio/voice.wav');
    expect(st.voiceId).toBe('v1');
    expect(st.autoDub).toBe(true);
  });

  it('starts creation by handing intake text and source assets to project store', async () => {
    render(<HarnessEntryPage />);
    await waitFor(() => expect(mocks.workspaceCreate).toHaveBeenCalled());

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
    expect(st.requirementsSourceAssets[0]).toMatchObject({ asset_id: 'sha1', rel_path: 'video/talk.mp4', kind: 'video' });
  });
});
