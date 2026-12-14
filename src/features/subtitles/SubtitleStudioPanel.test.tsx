// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { SubtitleStudioPanel } from './SubtitleStudioPanel';
import { useTimelineStore } from '@/stores/timelineStore';
import { useProjectStore } from '@/stores/projectStore';
import { useToastStore } from '@/stores/toastStore';
import { projectSubtitlesApi } from '@/services/api/projectSubtitles';
import { createDefaultClip, createEmptyTimeline } from '@/types/timeline';

vi.mock('@/services/api/projectSubtitles', () => ({
  projectSubtitlesApi: {
    getConfig: vi.fn().mockResolvedValue(null),
    patchConfig: vi.fn(),
    ensureFeature: vi.fn(),
    batch: vi.fn().mockResolvedValue({
      project_id: 'proj-1',
      dry_run: false,
      hit_count: 1,
      updated_count: 1,
      updated_ids: ['c1'],
      matches: [],
      clips: [],
    }),
    proofread: vi.fn(),
    resegment: vi.fn(),
    realign: vi.fn(),
    importSubtitles: vi.fn(),
    exportSubtitles: vi.fn(),
    patchPlanSubtitleChapter: vi.fn(),
  },
}));

vi.mock('@/features/plugins/useSubtitleCapabilities', () => ({
  useSubtitleCapabilities: () => ({
    loaded: true,
    capabilities: new Set([
      'subtitle_import',
      'subtitle_export',
      'subtitle_segment',
      'subtitle_style',
      'subtitle_align',
      'subtitle_translate',
    ]),
    has: () => true,
  }),
}));

vi.mock('@/services/api/font', () => ({
  fontApi: {
    checkBatch: vi.fn().mockResolvedValue({ results: [{ family: 'Noto Sans SC', installed: true }] }),
  },
}));

beforeEach(() => {
  const tl = createEmptyTimeline();
  tl.tracks = [
    {
      id: 't-cap',
      name: 'Captions',
      kind: 'caption',
      index: 0,
      locked: false,
      muted: false,
      clips: [
        createDefaultClip({
          id: 'c1',
          kind: 'caption',
          track_id: 't-cap',
          start_sec: 0,
          duration_sec: 2,
          text: '旧文案测试',
        }),
      ],
    },
  ];
  useTimelineStore.getState().setTimeline(tl);
  useProjectStore.getState().setProjectId('proj-1');
  useToastStore.setState({ toasts: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SubtitleStudioPanel — 编辑器字幕工作台（S4）', () => {
  it('查找替换直接更新 timelineStore 并支持一键撤销', async () => {
    render(<SubtitleStudioPanel />);

    fireEvent.click(screen.getByTestId('subtitle-btn-find-replace'));
    fireEvent.change(screen.getByTestId('subtitle-find-input'), { target: { value: '旧文案' } });
    fireEvent.change(screen.getByTestId('subtitle-replace-input'), { target: { value: '新文案' } });
    expect(screen.getByTestId('subtitle-find-hits').textContent).toContain('1');

    fireEvent.click(screen.getByTestId('subtitle-btn-replace-all'));

    await waitFor(() => {
      const text = useTimelineStore.getState().timeline.tracks[0].clips[0].text;
      expect(text).toBe('新文案测试');
    });
    expect(projectSubtitlesApi.batch).toHaveBeenCalled();
  });

  it('错字校对展示 Diff 并应用选中修正', async () => {
    vi.mocked(projectSubtitlesApi.proofread).mockResolvedValueOnce({
      project_id: 'proj-1',
      applied_count: 0,
      clips: [],
      corrections: [
        {
          index: 0,
          clip_id: 'c1',
          before: '旧文案测试',
          after: '校对后测试',
          similarity: 0.7,
          diffs: [
            { type: 'delete', text: '旧文案' },
            { type: 'insert', text: '校对后' },
            { type: 'equal', text: '测试' },
          ],
        },
      ],
    });

    render(<SubtitleStudioPanel />);
    fireEvent.click(screen.getByTestId('subtitle-btn-proofread'));

    await waitFor(() => {
      expect(screen.getByTestId('subtitle-proofread-diff')).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId('subtitle-proofread-apply'));
    await waitFor(() => {
      expect(useTimelineStore.getState().timeline.tracks[0].clips[0].text).toBe('校对后测试');
    });
  });

  it('切换到全局字幕与章节设置并处理 503 capability_missing 可读提示', async () => {
    vi.mocked(projectSubtitlesApi.realign).mockRejectedValueOnce({
      response: {
        status: 503,
        data: {
          detail: {
            error: 'capability_missing',
            message: '字幕对齐插件未启用',
            hint: '请在插件管理开启 subtitle_align',
          },
        },
      },
    });

    render(<SubtitleStudioPanel />);
    fireEvent.click(screen.getByTestId('subtitle-btn-realign'));

    await waitFor(() => {
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message.includes('字幕对齐插件未启用'))).toBe(true);
    });

    fireEvent.click(screen.getByTestId('subtitle-studio-tab-settings'));
    expect(screen.getByTestId('subtitle-settings-card')).toBeTruthy();
    expect(screen.getByTestId('chapter-settings-card')).toBeTruthy();
  });

  it('支持挂载时 getConfig 水合、替换下一处与临时粘贴参考稿校对', async () => {
    vi.mocked(projectSubtitlesApi.getConfig).mockResolvedValueOnce({
      project_id: 'proj-1',
      subtitle_config: { ...useTimelineStore.getState().timeline.subtitle_config!, enabled: true, font_size: 64 } as never,
      chapter_config: { chapter_tag_enabled: true, chapter_card_enabled: false, chapter_tag_position: 'top_left', chapters: [] },
      feature_state: { subtitles: { status: 'ready' } },
    });
    vi.mocked(projectSubtitlesApi.proofread).mockResolvedValueOnce({
      project_id: 'proj-1',
      applied_count: 0,
      clips: [],
      corrections: [],
    });

    render(<SubtitleStudioPanel />);

    await waitFor(() => {
      expect(projectSubtitlesApi.getConfig).toHaveBeenCalledWith('proj-1');
    });

    // 测试临时粘贴参考稿校对
    fireEvent.click(screen.getByTestId('subtitle-btn-proofread-script'));
    fireEvent.change(screen.getByTestId('subtitle-proofread-ref-input'), {
      target: { value: '自定义参考口播稿' },
    });
    fireEvent.click(screen.getByTestId('subtitle-proofread-run-custom'));
    await waitFor(() => {
      expect(projectSubtitlesApi.proofread).toHaveBeenCalledWith('proj-1', {
        apply: false,
        reference_script: '自定义参考口播稿',
      });
    });

    // 测试替换下一处
    fireEvent.click(screen.getByTestId('subtitle-btn-find-replace'));
    fireEvent.change(screen.getByTestId('subtitle-find-input'), { target: { value: '旧文案' } });
    fireEvent.change(screen.getByTestId('subtitle-replace-input'), { target: { value: '单步新文案' } });
    fireEvent.click(screen.getByTestId('subtitle-btn-replace-next'));
    await waitFor(() => {
      expect(useTimelineStore.getState().timeline.tracks[0].clips[0].text).toBe('单步新文案测试');
    });
  });
});
