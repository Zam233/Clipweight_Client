import { describe, expect, it } from 'vitest';
import { contrastRatio, evaluateWcagAA } from './colorContrast';

describe('colorContrast WCAG 2.1 (R2-FE-1)', () => {
  it('computes exact WCAG contrast ratios for standard pairs', () => {
    expect(contrastRatio('#FFFFFF', '#000000')).toBe(21);
    expect(contrastRatio('#000000', '#000000')).toBe(1);
    expect(contrastRatio('#fff', '#000')).toBe(21);
    expect(contrastRatio('invalid', '#000000')).toBeNull();
  });

  it('flags low contrast caption/surface combinations below AA 4.5:1', () => {
    const bad = evaluateWcagAA('#222222', '#0E101A', 4.5);
    expect(bad).not.toBeNull();
    expect(bad?.pass).toBe(false);

    const good = evaluateWcagAA('#FFFFFF', '#0E101A', 4.5);
    expect(good).not.toBeNull();
    expect(good?.pass).toBe(true);
  });
});
