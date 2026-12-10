/**
 * WCAG 2.1 色彩相对亮度与对比度纯函数（R2-FE-1 · #10，与后端 schema/requirements.py 同公式）。
 */

const HEX_RE = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = HEX_RE.exec(String(hex || '').trim());
  if (!m) return null;
  let raw = m[1];
  if (raw.length === 3) {
    raw = raw.split('').map((c) => c + c).join('');
  }
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

export function relativeLuminance(hex: string): number | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

export function contrastRatio(fgHex: string, bgHex: string): number | null {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  if (l1 === null || l2 === null) return null;
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

export interface WcagCheck {
  ratio: number;
  threshold: number;
  pass: boolean;
}

export function evaluateWcagAA(fgHex: string, bgHex: string, threshold = 4.5): WcagCheck | null {
  const ratio = contrastRatio(fgHex, bgHex);
  if (ratio === null) return null;
  return { ratio, threshold, pass: ratio >= threshold };
}
