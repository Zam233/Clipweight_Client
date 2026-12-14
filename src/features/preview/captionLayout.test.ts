import { describe, it, expect } from 'vitest';
import {
  captionBaselineY,
  captionFontSize,
  resolveCaptionAnchorY,
  textLayout,
  wrapCaptionLines,
} from './captionLayout';

describe('captionBaselineY — ASS bottom anchor (h-text_h-20)', () => {
  it('anchors the caption baseline 20px above the frame bottom (1080 → 1060)', () => {
    expect(captionBaselineY(1080)).toBe(1060);
  });

  it('is frame-local (before the frame top offset fy is added)', () => {
    expect(captionBaselineY(1080) + 100).toBe(1160);
  });
});

describe('captionFontSize — min-dimension scaling for portrait frames', () => {
  it('scales by the smaller dimension so caption text fits portrait exports', () => {
    // 1080x1920 portrait: height-only scaling would give 48 * (1920/1080) ≈ 85.
    const size = captionFontSize(48, 1080, 1920);
    expect(size).toBe(48);
    expect(size).toBeLessThanOrEqual(1920);
  });

  it('matches the reference scale on a 16:9 1080p frame', () => {
    expect(captionFontSize(48, 1920, 1080)).toBe(48);
  });

  it('respects the transform scale factor', () => {
    expect(captionFontSize(48, 1920, 1080, 1.5)).toBe(72);
  });
});

describe('textLayout — X3 预览/导出锚点对齐（drawtext 语义）', () => {
  const base = { isCaption: false, stackIndex: 0, fontSize: 48, fw: 1920, fh: 1080 };

  it('track 0/1 无 position → bottom（h-text_h/2-20）', () => {
    expect(textLayout({ ...base, trackIndex: 0 }).y).toBe(1080 - 20 - 24);
    expect(textLayout({ ...base, trackIndex: 1 }).y).toBe(1080 - 20 - 24);
    expect(textLayout({ ...base, trackIndex: 1 }).align).toBe('center');
  });

  it('track 2 → top；track 3 → center；显式 position 优先于轨序', () => {
    expect(textLayout({ ...base, trackIndex: 2 }).y).toBe(20 + 24);
    expect(textLayout({ ...base, trackIndex: 3 }).y).toBe(540);
    const tl = textLayout({ ...base, trackIndex: 1, position: 'top_left' });
    expect(tl.align).toBe('left');
    expect(tl.x).toBe(20 + 24);
  });

  it('字幕无论在哪条轨道都底锚（与 ASS 导出对齐）', () => {
    // 回归：字幕曾沿用轨序回退（track 2 → top、track 3 → center），
    // 预览把字幕画到画面顶部/中间，与后端 ASS 的底部对齐不一致。
    const bottomCenter = 1080 - 20 - 24;
    for (const trackIndex of [0, 1, 2, 3, 4]) {
      expect(textLayout({ ...base, trackIndex, isCaption: true }).y).toBe(bottomCenter);
    }
    // 显式 position 仍然优先
    expect(
      textLayout({ ...base, trackIndex: 2, isCaption: true, position: 'center' }).y,
    ).toBe(540);
  });

  it('非字幕同轨堆叠 −35px/条向上（上限 500，P2-06 与 ASS MarginV 同向）；字幕不堆叠', () => {
    expect(textLayout({ ...base, trackIndex: 0, stackIndex: 2 }).y).toBe(1080 - 20 - 24 - 70);
    expect(textLayout({ ...base, trackIndex: 0, stackIndex: 99 }).y).toBe(1080 - 20 - 24 - 500);
    const cap = { ...base, trackIndex: 0, stackIndex: 3, isCaption: true };
    expect(textLayout(cap).y).toBe(1080 - 20 - 24);
  });

  it('9 宫格位置语义与导出 x/y 映射一致', () => {
    expect(textLayout({ ...base, trackIndex: 0, position: 'bottom_right' })).toMatchObject({ x: 1920 - 44, align: 'right' });
    expect(textLayout({ ...base, trackIndex: 0, position: 'left' }).y).toBe(540);
    expect(textLayout({ ...base, trackIndex: 0, position: 'right' }).x).toBe(1920 - 44);
  });

  it('未显式 position 时 text_align 左右习惯仍生效', () => {
    const l = textLayout({ ...base, trackIndex: 0, textAlign: 'left' });
    expect(l.align).toBe('left');
    expect(l.x).toBeCloseTo(1920 * 0.05, 5);
  });
});

describe('resolveCaptionAnchorY & wrapCaptionLines — 全局字幕版位与换行（S3）', () => {
  it('bottom/high/top 映射到不同垂直位置并叠加 offset_y_px', () => {
    const b = resolveCaptionAnchorY('bottom', 0, 1080, 60);
    const h = resolveCaptionAnchorY('high', 0, 1080, 60);
    const t = resolveCaptionAnchorY('top', 0, 1080, 60);
    expect(t).toBeLessThan(h);
    expect(h).toBeLessThan(b);
    expect(resolveCaptionAnchorY('bottom', -60, 1080, 60)).toBeLessThan(b);
    expect(resolveCaptionAnchorY('top', 40, 1080, 60)).toBeGreaterThan(t);
  });

  it('wrapCaptionLines 按 maxCharsPerLine 拆行并保留显式换行', () => {
    expect(wrapCaptionLines('一二三四五六七八九十', 6)).toEqual(['一二三四五六', '七八九十']);
    expect(wrapCaptionLines('第一行\n第二行', 18)).toEqual(['第一行', '第二行']);
  });
});
