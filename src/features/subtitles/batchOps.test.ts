import { describe, it, expect } from 'vitest';
import {
  computeMixedCaptionStyle,
  findReplaceCaptions,
  mergeAdjacentCaptions,
  shiftCaptionsTime,
} from './batchOps';
import { createDefaultClip, type Clip } from '@/types/timeline';

function makeClip(id: string, start: number, text: string, extra?: Partial<Clip>): Clip {
  return createDefaultClip({
    id,
    kind: 'caption',
    track_id: 't-cap',
    start_sec: start,
    duration_sec: 2,
    text,
    ...extra,
  });
}

describe('batchOps — 字幕批量操作纯函数引擎（S4）', () => {
  it('普通与正则查找替换同时覆盖主字幕与双语译文', () => {
    const clips = [
      makeClip('c1', 0, '人工智能AI真强', { metadata: { bilingual: { en: 'AI is strong' } } }),
      makeClip('c2', 2, 'ai 模型测试', { metadata: { bilingual: { en: 'ai test' } } }),
    ];

    const plain = findReplaceCaptions(clips, {
      find: 'ai',
      replace: 'Agent',
      regex: false,
      caseSensitive: false,
      includeBilingual: true,
    });
    expect(plain.hitCount).toBe(4);
    expect(plain.updatesById.c1.text).toBe('人工智能Agent真强');
    expect((plain.updatesById.c1.metadata as { bilingual: { en: string } }).bilingual.en).toBe('Agent is strong');

    const badRegex = findReplaceCaptions(clips, { find: '[unclosed', replace: 'x', regex: true });
    expect(badRegex.error).toBeTruthy();
    expect(badRegex.hitCount).toBe(0);
  });

  it('computeMixedCaptionStyle 识别共同值与 MIXED 差异值', () => {
    const clips = [
      makeClip('c1', 0, 'a', { font: 'Noto Sans SC', font_size: 48, font_color: '#FFFFFF' }),
      makeClip('c2', 2, 'b', { font: 'Noto Sans SC', font_size: 60, font_color: '#FFFFFF' }),
    ];
    const mixed = computeMixedCaptionStyle(clips);
    expect(mixed.font).toBe('Noto Sans SC');
    expect(mixed.font_color).toBe('#FFFFFF');
    expect(mixed.font_size).toBe('MIXED');
  });

  it('mergeAdjacentCaptions 合并相邻多条并延长时长', () => {
    const clips = [
      makeClip('c1', 0, '你好'),
      makeClip('c2', 2, '世界'),
      makeClip('c3', 4, '保留'),
    ];
    const merged = mergeAdjacentCaptions(clips, ['c1', 'c2']);
    expect(merged).toHaveLength(2);
    expect(merged[0].id).toBe('c1');
    expect(merged[0].text).toBe('你好世界');
    expect(merged[0].duration_sec).toBe(4);
  });

  it('shiftCaptionsTime 平移并钳位到 >= 0 且 200 条性能 < 100ms', () => {
    const many = Array.from({ length: 200 }, (_, i) =>
      makeClip(`c${i}`, i * 2, `第 ${i} 句测试字幕 Clipwright`),
    );
    const t0 = performance.now();
    const res = findReplaceCaptions(many, { find: 'Clipwright', replace: '帧艺' });
    const shifted = shiftCaptionsTime(many, null, -500);
    const elapsed = performance.now() - t0;

    expect(res.hitCount).toBe(200);
    expect(shifted.c0.start_sec).toBe(0);
    expect(shifted.c1.start_sec).toBe(1.5);
    expect(elapsed).toBeLessThan(100);
  });
});
