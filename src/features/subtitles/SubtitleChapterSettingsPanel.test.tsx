// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { SubtitleChapterSettingsPanel } from './SubtitleChapterSettingsPanel';

vi.mock('@/services/api/font', () => ({
  fontApi: {
    checkBatch: vi.fn().mockResolvedValue({ results: [{ family: 'Noto Sans SC', installed: true }] }),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SubtitleChapterSettingsPanel — 规划书与编辑器共用设置面板（S3）', () => {
  it('plan 模式展示 16:9 预览区与字幕开关，关闭字幕时保留配置提示', () => {
    const canvasSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const onChangeSubtitle = vi.fn();
    const onChangeChapter = vi.fn();
    const { container } = render(
      <SubtitleChapterSettingsPanel
        mode="plan"
        subtitleConfig={{ enabled: false }}
        chapterConfig={{ chapter_tag_enabled: false, chapter_card_enabled: true }}
        onChangeSubtitle={onChangeSubtitle}
        onChangeChapter={onChangeChapter}
      />,
    );

    expect(screen.getByTestId('subtitle-settings-card')).toBeTruthy();
    expect(screen.getByTestId('chapter-settings-card')).toBeTruthy();
    expect(container.querySelector('canvas')).toBeTruthy();

    fireEvent.click(screen.getByTestId('sub-enabled-toggle'));
    expect(onChangeSubtitle).toHaveBeenCalledWith({ enabled: true });

    fireEvent.click(screen.getByTestId('chapter-tag-on'));
    expect(onChangeChapter).toHaveBeenCalledWith({ chapter_tag_enabled: true });
    canvasSpy.mockRestore();
  });

  it('editor 模式展示惰性生成状态徽标，并支持强制重算二次确认', () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onForceRegenerate = vi.fn();
    render(
      <SubtitleChapterSettingsPanel
        mode="editor"
        subtitleConfig={{ enabled: true, bilingual_lang: 'en', keyword_highlight: true }}
        chapterConfig={{ chapter_tag_enabled: true, chapter_card_enabled: false }}
        featureState={{
          subtitles: { status: 'ready', generated_at: '2026-12-14T00:00:00Z' },
          bilingual: { en: { status: 'ready', generated_at: '2026-12-14T00:00:00Z' } },
          keyword_highlight: { status: 'not_generated' },
          word_highlight: { status: 'not_generated' },
          chapters: { status: 'ready', generated_at: '2026-12-14T00:00:00Z' },
        }}
        onChangeSubtitle={vi.fn()}
        onChangeChapter={vi.fn()}
        onForceRegenerate={onForceRegenerate}
      />,
    );

    const regenBtns = screen.getAllByRole('button', { name: /强制重算|Regenerate/i });
    expect(regenBtns.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(regenBtns[0]);
    expect(confirmSpy).toHaveBeenCalled();
    expect(onForceRegenerate).toHaveBeenCalledWith('subtitles', undefined);
    confirmSpy.mockRestore();
  });

  it('展示 WCAG 对比度徽标与单字重字体提示', () => {
    render(
      <SubtitleChapterSettingsPanel
        mode="editor"
        subtitleConfig={{ enabled: true, font_family: 'Impact', font_color: '#FFFFFF' }}
        chapterConfig={{}}
        visualStyleBg="#0D1B14"
        onChangeSubtitle={vi.fn()}
        onChangeChapter={vi.fn()}
      />,
    );

    expect(screen.getByTestId('sub-single-weight-hint')).toBeTruthy();
    expect(screen.getByTestId('sub-wcag-contrast').textContent).toContain('WCAG');
  });
});
