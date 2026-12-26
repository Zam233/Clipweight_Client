import { describe, expect, it } from 'vitest';
import { anchorCss, cssTiming, safeImageSrc, transformCss } from './mgLayout';
import { buildOverlayPlan } from './mgDomPlan';

describe('MG CSS layout', () => {
  it('maps center anchors and transform order', () => {
    const a = anchorCss({ type: 'text', x: 'center', y: 'center' } as never, 1920, 1080);
    expect(a.style.left).toBe('50%');
    expect(a.style.transform).toContain('translateX(-50%)');
    const t = transformCss({ perspective: 800, translate_z: 20, rotate_x: 12, scale: 1.1 });
    expect(t.indexOf('perspective')).toBeLessThan(t.indexOf('translateZ'));
    expect(t.indexOf('translateZ')).toBeLessThan(t.indexOf('rotateX'));
  });
  it('rejects external/unsafe images and URL-normalization bypasses', () => {
    expect(safeImageSrc('https://x/a.png')).toBeNull();
    expect(safeImageSrc('\\\\evil.example\\p.png')).toBeNull();
    expect(safeImageSrc('\\evil.example\\p.png')).toBeNull();
    expect(safeImageSrc('ht\ttps://evil.example/p.png')).toBeNull();
    expect(safeImageSrc('https:\n//evil.example/p.png')).toBeNull();
    expect(safeImageSrc('blob:abc')).toBe('blob:abc');
    expect(safeImageSrc('avatar.png')).toBe('avatar.png');
  });
  it('builds keyframe plan with 3D approx and text', () => {
    const plan = buildOverlayPlan({
      width: 1920, height: 1080, duration_sec: 2,
      elements: [{ type: 'text', content: '测试', x: 100, y: 100, font_size: 48,
        keyframes: [
          { time: 0, opacity: 0, rotate_x: 10, translate_z: 20 },
          { time: 2, opacity: 1, rotate_x: 0, translate_z: 0 },
        ] }],
    }, {}, { width: 1920, height: 1080, fps: 30 });
    expect(plan.elements).toHaveLength(1);
    expect(plan.elements[0].text).toBe('测试');
    expect(plan.elements[0].tag).toBe('div');
    expect(plan.elements[0].fidelity.approx).toContain('3d:css3d');
  });

  it('positions right/bottom without -50% transform, consumes x_offset/y_offset, and sets bg inset', () => {
    const rb = anchorCss({ type: 'text', x: 'right', y: 'bottom', x_offset: 24, y_offset: 16 } as never, 1920, 1080);
    expect(rb.style.right).toBe('44px');
    expect(rb.style.bottom).toBe('76px');
    expect(rb.style.transform ?? '').not.toContain('translateX(-50%)');
    expect(rb.style.transform ?? '').not.toContain('translateY(-50%)');

    const centered = anchorCss({ type: 'text', x: 'center', y: 'center', x_offset: -120, y_offset: 40 } as never, 1920, 1080);
    expect(centered.style.left).toBe('calc(50% + -120px)');
    expect(centered.style.top).toBe('calc(50% + 40px)');
    expect(centered.style.transform).toContain('translateX(-50%)');
    expect(centered.style.transform).toContain('translateY(-50%)');

    const bg = anchorCss({ type: 'bg' } as never, 1920, 1080);
    expect(bg.style.inset).toBe('0');
    expect(bg.style.transform).toBeUndefined();

    expect(cssTiming('elastic-out')).toContain('cubic-bezier(');
    expect(cssTiming('bounce')).toContain('cubic-bezier(');
  });

  it('substitutes mg_params and spec.params defaults across text, colors, and image src', () => {
    const plan = buildOverlayPlan({
      width: 1920,
      height: 1080,
      duration_sec: 2,
      params: {
        author: { type: 'text', default: '默认作者' },
        accent: { type: 'color', default: '#ff00aa' },
      },
      elements: [
        {
          type: 'text',
          content: '{text} - {author}',
          font_color: '{accent}',
          x: 100,
          y: 100,
          keyframes: [{ time: 0, opacity: 0 }, { time: 2, opacity: 1 }],
        },
        {
          type: 'shape',
          color: '{accent}',
          x: 100,
          y: 200,
          width: 120,
          height: 40,
          keyframes: [{ time: 0, opacity: 0 }, { time: 2, opacity: 1 }],
        },
        {
          type: 'image',
          src: '{avatar}',
          x: 10,
          y: 10,
          width: 64,
          height: 64,
          keyframes: [{ time: 0, opacity: 0 }, { time: 2, opacity: 1 }],
        },
      ],
    }, { text: '你好', avatar: 'blob:avatar-1' }, { width: 1920, height: 1080, fps: 30 });

    expect(plan.elements).toHaveLength(3);
    expect(plan.elements[0].text).toBe('你好 - 默认作者');
    expect(plan.elements[0].baseStyle.color).toBe('#ff00aa');
    expect(plan.elements[1].baseStyle.background).toBe('#ff00aa');
    expect(plan.elements[2].attrs.src).toBe('blob:avatar-1');
  });

  it('renders bg, line, circle, ring, arc, and shape.color distinctly instead of 100x100 white boxes', () => {
    const kfs = [{ time: 0, opacity: 0 }, { time: 2, opacity: 1 }];
    const plan = buildOverlayPlan({
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        { type: 'bg', background: '#101422', keyframes: kfs },
        { type: 'line', width: 240, color: '#22d3ee', keyframes: kfs },
        { type: 'circle', width: 80, color: '#f97316', keyframes: kfs },
        { type: 'ring', width: 120, border_width: 6, border_color: '#10b981', keyframes: kfs },
        { type: 'arc', width: 140, border_width: 8, border_color: '#fbbf24', sweep_deg: 270, keyframes: kfs },
        { type: 'shape', width: 160, height: 90, color: '#ff6b00', border_radius: 12, keyframes: kfs },
      ],
    }, {}, { width: 1920, height: 1080, fps: 30 });

    expect(plan.elements).toHaveLength(6);
    expect(plan.elements[0].baseStyle.inset).toBe('0');
    expect(plan.elements[0].baseStyle.background).toBe('#101422');
    expect(plan.elements[1].baseStyle.width).toBe('240px');
    expect(plan.elements[1].baseStyle.height).toBe('2px');
    expect(plan.elements[1].baseStyle.background).toBe('#22d3ee');
    expect(plan.elements[2].baseStyle.borderRadius).toBe('50%');
    expect(plan.elements[2].baseStyle.background).toBe('#f97316');
    expect(plan.elements[3].baseStyle.background).toBe('transparent');
    expect(plan.elements[3].baseStyle.borderRadius).toBe('50%');
    expect(plan.elements[3].baseStyle.border).toBe('6px solid #10b981');
    expect(plan.elements[4].baseStyle.background).toBe('transparent');
    expect(plan.elements[4].baseStyle.borderTopColor).toBe('#fbbf24');
    expect(plan.elements[5].baseStyle.background).toBe('#ff6b00');
    expect(plan.elements[5].baseStyle.borderRadius).toBe('12px');
  });

  it('preserves original elementIndex after filtering out invalid or unsafe elements', () => {
    const plan = buildOverlayPlan({
      width: 1920,
      height: 1080,
      duration_sec: 2,
      elements: [
        { type: 'shape', width: 100, height: 100, keyframes: [{ time: 0, opacity: 1 }] },
        { type: 'image', src: 'https://blocked.example/x.png', keyframes: [{ time: 0, opacity: 0 }, { time: 2, opacity: 1 }] },
        {
          id: 'kept-text',
          type: 'text',
          content: '保留元素',
          x: 100,
          y: 100,
          keyframes: [
            { time: 1, opacity: 1, rotate_x: 15 },
            { time: 0, opacity: 0, rotate_x: 0 },
          ],
        },
      ],
    }, {}, { width: 1920, height: 1080, fps: 30 });

    expect(plan.elements).toHaveLength(1);
    expect(plan.elements[0].id).toBe('kept-text');
    expect(plan.elements[0].elementIndex).toBe(2);
    expect(plan.elements[0].keyframes[0].offset).toBe(0);
    expect(plan.elements[0].keyframes[1].offset).toBe(0.5);
    expect(plan.elements[0].keyframes[2].offset).toBe(1);
  });
});
