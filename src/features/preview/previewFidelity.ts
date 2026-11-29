/**
 * 预览保真度提示（O-特效预览还原度）。
 *
 * 预览是 Canvas 近似合成，导出是 ffmpeg 滤镜链，两者能力**不完全重合**。
 * 与其让用户以为"预览什么样、成片就什么样"，不如把差异显式标出来：
 *
 * - `noPreview`：导出有、预览没有（例如 LUT 调色 `metadata.lut_path`）——
 *   预览看不出效果，但成片会有；
 * - `noExport`：预览有、导出没有（例如星形/心形蒙版）——
 *   预览能看到，但导出会记 warning 并跳过。
 *
 * 纯函数、无副作用，测试可穷举。
 */
import type { Clip } from '@/types/timeline';
import { t as i18nT } from '@/i18n';

export interface FidelityReport {
  /** 仅渲染后可见（预览无法还原） */
  noPreview: string[];
  /** 仅预览可见（导出未支持） */
  noExport: string[];
}

/** 预览无法还原的导出特性 */
export function unpreviewableFeatures(clip: Clip): string[] {
  const out: string[] = [];
  const meta = (clip.metadata ?? {}) as Record<string, unknown>;
  if (typeof meta.lut_path === 'string' && meta.lut_path.trim()) {
    out.push(i18nT('feat_preview.k_4d76d97f'));
  }
  if (meta.blend_alpha === true) {
    out.push(i18nT('feat_preview.k_aeba97ee'));
  }
  if (typeof meta.soft_subtitle === 'string' && meta.soft_subtitle.trim()) {
    out.push(i18nT('feat_preview.k_185cea90'));
  }
  // 文字动效 provider 明确声明不支持预览时，不能把 mg_def 当精确预览。
  if (meta.fidelity === 'unsupported' || meta.preview_supported === false) {
    out.push(i18nT('feat_preview.k_7ff86b66'));
  }
  if (meta.motion_spec && !meta.mg_def) out.push(i18nT('feat_preview.k_a60479ea'));
  const ops = meta.preview_ops;
  if (Array.isArray(ops) && ops.some((op) => (
    op && typeof op === 'object' && (op as Record<string, unknown>).fidelity === 'unsupported'
  ))) {
    out.push(i18nT('feat_preview.k_005fd156'));
  }
  return out;
}

/** 导出未支持、仅预览可见的特性 */
export function previewOnlyFeatures(clip: Clip): string[] {
  const out: string[] = [];
  if (clip.mask_type === 'star') out.push(i18nT('feat_preview.k_008fc493'));
  if (clip.mask_type === 'heart') out.push(i18nT('feat_preview.k_f0d15ef6'));
  return out;
}

/** 汇总保真度提示（空数组表示预览与导出一致） */
export function previewFidelity(clip: Clip | null | undefined): FidelityReport {
  if (!clip) return { noPreview: [], noExport: [] };
  return {
    noPreview: unpreviewableFeatures(clip),
    noExport: previewOnlyFeatures(clip),
  };
}

/** 提示文案（预览角标用）；无差异返回空数组 */
export function fidelityBadges(clip: Clip | null | undefined): string[] {
  const { noPreview, noExport } = previewFidelity(clip);
  const badges: string[] = [];
  if (clip?.metadata?.fidelity === 'approx') badges.push(i18nT('feat_preview.k_27fbcd39'));
  if (noPreview.length > 0) badges.push(i18nT('feat_preview.k_47afac7d', { v0: noPreview.join('、') }));
  if (noExport.length > 0) badges.push(i18nT('feat_preview.k_471cac94', { v0: noExport.join('、') }));
  return badges;
}

/** WP-3.3：检查器与预览共享的内联保真度摘要（无差异返回 null）。 */
export function inlineFidelitySummary(clip: Clip | null | undefined): string | null {
  const badges = fidelityBadges(clip);
  return badges.length > 0 ? badges.join(' · ') : null;
}
