import type { ClipKind } from '@/types/timeline';

/** 属性面板分区标识——每个分区对应一组控件（完整覆盖 13 个 SectionId）。 */
export type SectionId =
  | 'timing'
  | 'notes'
  | 'playback'
  | 'transform'
  | 'fx'
  | 'text'
  | 'captionStyle'
  | 'shape'
  | 'waveform'
  | 'image'
  | 'transitions'
  | 'animation'
  | 'keyframes';

/** WP-3.3：右栏属性检查器顶层分组 Tab（2–4 个）。 */
export type InspectorTabId = 'basic' | 'visual' | 'text' | 'motion';

export interface InspectorTabDef {
  id: InspectorTabId;
  labelKey: string;
}

/**
 * sectionsForKind — 按素材类型返回属性面板应渲染的分区集合。
 *
 * WP-3.3 增强：
 * - video：transform + fx（同时在画面与蒙版 Tab 开放蒙版编辑）；
 * - image：image（适配/裁切）+ transform + fx（含蒙版）；
 * - text / caption：开放基础 transform + text + captionStyle；
 * - shape：开放基础 transform + shape；
 * - waveform：waveform；
 * - audio / animation：公共基础分区。
 */
export function sectionsForKind(kind: ClipKind): SectionId[] {
  switch (kind) {
    case 'video':
      return ['timing', 'notes', 'playback', 'transform', 'fx', 'transitions', 'animation', 'keyframes'];
    case 'image':
      return ['timing', 'notes', 'playback', 'image', 'transform', 'fx', 'transitions', 'animation', 'keyframes'];
    case 'text':
    case 'caption':
      return ['timing', 'notes', 'playback', 'transform', 'text', 'captionStyle', 'transitions', 'animation', 'keyframes'];
    case 'shape':
      return ['timing', 'notes', 'playback', 'transform', 'shape', 'transitions', 'animation', 'keyframes'];
    case 'waveform':
      return ['timing', 'notes', 'playback', 'waveform', 'transitions', 'animation', 'keyframes'];
    case 'audio':
    case 'animation':
      return ['timing', 'notes', 'playback', 'transitions', 'animation', 'keyframes'];
  }
}

/** 按片段类型生成 2–4 个顶层分组 Tab。 */
export function inspectorTabsForKind(kind: ClipKind): InspectorTabDef[] {
  const basic: InspectorTabDef = { id: 'basic', labelKey: 'feat_properties.tabBasic' };
  const visual: InspectorTabDef = { id: 'visual', labelKey: 'feat_properties.tabVisual' };
  const text: InspectorTabDef = { id: 'text', labelKey: 'feat_properties.tabText' };
  const motion: InspectorTabDef = { id: 'motion', labelKey: 'feat_properties.tabMotion' };

  switch (kind) {
    case 'text':
    case 'caption':
      return [basic, text, visual, motion];
    case 'video':
    case 'image':
    case 'shape':
    case 'waveform':
      return [basic, visual, motion];
    case 'audio':
    case 'animation':
      return [basic, motion];
  }
}
