/**
 * MG 预览还原度台账（devplan T2.4；WP-3.3 修复多片段标签覆盖 Bug）。
 *
 * 纪律（PRD §5.4 / devplan T2.4）：
 * - 只有真有差异时才显示角标（默认不打扰）；
 * - 台账按 clip 维度存在内存里，切项目/卸载时清空；
 * - 多片段并行上报时按 clipId 各自保存标签并求去重并集（最多 6 条），不再互相覆盖。
 */
import { create } from 'zustand';
import { t as i18nT } from '@/i18n';
import { fidelityHasIssue, type MgFidelity } from './mgRenderer';

interface MgFidelityState {
  /** 有还原度问题的 clip 数 */
  clipCount: number;
  /** 具体问题（跨全部有问题片段去重后的可读标签，最多 6 条） */
  labels: string[];
  /** clip.id（缺失时用 asset_id）→ 上次上报的问题签名（避免每帧重复 set 造成重渲染风暴） */
  signatures: Record<string, string>;
  /** clip.id（缺失时用 asset_id）→ 该片段自身的问题标签列表 */
  labelsByAsset: Record<string, string[]>;
  report: (clipId: string, fidelity: MgFidelity) => void;
  clear: () => void;
}

function labelsOf(fidelity: MgFidelity): string[] {
  const out: string[] = [];
  if (fidelity.missingSpec) out.push(i18nT('feat_preview.k_9d42d9a1'));
  if ((fidelity.unsupportedTypes?.length ?? 0) > 0) {
    out.push(i18nT('feat_preview.k_1dcdbd94', { v0: fidelity.unsupportedTypes.join('/') }));
  }
  if ((fidelity.blockedResources?.length ?? 0) > 0) out.push(i18nT('feat_preview.k_6b3b72d4'));
  if ((fidelity.unknownEasings?.length ?? 0) > 0) {
    out.push(i18nT('feat_preview.k_f7ddc7b7', { v0: fidelity.unknownEasings.slice(0, 3).join('/') }));
  }
  if ((fidelity.unsupportedProps?.length ?? 0) > 0) {
    out.push(i18nT('feat_preview.unsupportedProps', { v0: fidelity.unsupportedProps.slice(0, 3).join('/') }));
  }
  if ((fidelity.approxProps?.length ?? 0) > 0) {
    out.push(i18nT('feat_preview.approxProps', { v0: fidelity.approxProps.slice(0, 3).join('/') }));
  }
  return out;
}

export const useMgFidelityStore = create<MgFidelityState>((set, get) => ({
  clipCount: 0,
  labels: [],
  signatures: {},
  labelsByAsset: {},
  report: (clipId, fidelity) => {
    const has = fidelityHasIssue(fidelity);
    const clipLabels = has ? labelsOf(fidelity) : [];
    const signature = clipLabels.join('|');
    const prev = Object.hasOwn(get().signatures, clipId) ? get().signatures[clipId] : '';
    // 签名没变就什么也不做：这个函数在合成循环里每帧都会被调用
    if (prev === signature) return;

    const signatures = { ...get().signatures, [clipId]: signature };
    const labelsByAsset = { ...get().labelsByAsset, [clipId]: clipLabels };
    // 元素白名单和嵌套检查统一由 mgRenderer 负责。修正后的图层只清除自己的旧记录。
    if (!has) {
      delete signatures[clipId];
      delete labelsByAsset[clipId];
    }

    const merged = new Set<string>();
    let clipCount = 0;
    for (const [id, sig] of Object.entries(signatures)) {
      if (!sig) continue;
      clipCount += 1;
      for (const lbl of labelsByAsset[id] ?? []) {
        merged.add(lbl);
      }
    }
    set({
      signatures,
      labelsByAsset,
      clipCount,
      labels: Array.from(merged).slice(0, 6),
    });
  },
  clear: () => set({ clipCount: 0, labels: [], signatures: {}, labelsByAsset: {} }),
}));

/** 合成循环里用的免 React 上报入口。 */
export function reportMgFidelity(clipId: string, fidelity: MgFidelity): void {
  useMgFidelityStore.getState().report(clipId, fidelity);
}

export function resetMgFidelity(): void {
  useMgFidelityStore.getState().clear();
}
