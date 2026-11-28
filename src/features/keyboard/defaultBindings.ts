import { t as i18nT } from '@/i18n';

/**
 * 编辑器默认快捷键元数据表（M3 · WP-3.1）。
 *
 * 抽离静态元数据供设置页冷启动直接展示与自定义——不再要求用户必须先打开一次编辑器才能看到快捷键列表。
 */
export interface KeybindingMeta {
  id: string;
  combo: string;
  label: string;
  category: string;
}

function binding(id: string, combo: string, labelKey: string, categoryKey: string): KeybindingMeta {
  return {
    id,
    combo,
    get label() { return i18nT(labelKey); },
    get category() { return i18nT(categoryKey); },
  };
}

export const DEFAULT_KEYBINDINGS: readonly KeybindingMeta[] = [
  // 通用
  binding('undo', 'ctrl+z', 'keybindings.undo', 'keybindings.catGeneral'),
  binding('redo', 'ctrl+shift+z', 'keybindings.redo', 'keybindings.catGeneral'),
  binding('save', 'ctrl+s', 'keybindings.save', 'keybindings.catGeneral'),
  binding('cheatsheet', 'ctrl+/', 'keybindings.cheatsheet', 'keybindings.catGeneral'),
  binding('export-page', 'ctrl+e', 'keybindings.exportPage', 'keybindings.catGeneral'),

  // 传输控制
  binding('play', 'space', 'keybindings.play', 'keybindings.catTransport'),
  binding('step-back', 'arrowleft', 'keybindings.stepBack', 'keybindings.catTransport'),
  binding('step-fwd', 'arrowright', 'keybindings.stepFwd', 'keybindings.catTransport'),
  binding('seek-start', 'home', 'keybindings.seekStart', 'keybindings.catTransport'),
  binding('seek-end', 'end', 'keybindings.seekEnd', 'keybindings.catTransport'),
  binding('shuttle-rev', 'j', 'keybindings.shuttleRev', 'keybindings.catTransport'),
  binding('shuttle-stop', 'k', 'keybindings.shuttleStop', 'keybindings.catTransport'),
  binding('shuttle-fwd', 'l', 'keybindings.shuttleFwd', 'keybindings.catTransport'),
  binding('loop', '/', 'keybindings.loop', 'keybindings.catTransport'),

  // 标记与轨道
  binding('marker-in', 'i', 'keybindings.markerIn', 'keybindings.catMarker'),
  binding('marker-out', 'o', 'keybindings.markerOut', 'keybindings.catMarker'),
  binding('mute-track', 'ctrl+m', 'keybindings.muteTrack', 'keybindings.catTrack'),
  binding('lock-track', 'shift+l', 'keybindings.lockTrack', 'keybindings.catTrack'),

  // 工具与时间轴
  binding('tool-select', 'v', 'keybindings.toolSelect', 'keybindings.catTools'),
  binding('tool-razor', 'c', 'keybindings.toolRazor', 'keybindings.catTools'),
  binding('tool-range', 'r', 'keybindings.toolRange', 'keybindings.catTools'),
  binding('toggle-snap', 'alt+s', 'keybindings.toggleSnap', 'keybindings.catTimeline'),
  binding('zoom-fit', 'f', 'keybindings.zoomFit', 'keybindings.catTimeline'),

  // 编辑
  binding('split', 's', 'keybindings.split', 'keybindings.catEdit'),
  binding('delete', 'delete', 'keybindings.delete', 'keybindings.catEdit'),
  binding('delete-bs', 'backspace', 'keybindings.deleteBs', 'keybindings.catEdit'),
  binding('copy', 'ctrl+c', 'keybindings.copy', 'keybindings.catEdit'),
  binding('paste', 'ctrl+v', 'keybindings.paste', 'keybindings.catEdit'),
  binding('cut', 'ctrl+x', 'keybindings.cut', 'keybindings.catEdit'),
  binding('copy-attrs', 'ctrl+shift+c', 'keybindings.copyAttrs', 'keybindings.catEdit'),
  binding('paste-attrs', 'ctrl+shift+v', 'keybindings.pasteAttrs', 'keybindings.catEdit'),
  binding('duplicate', 'ctrl+d', 'keybindings.duplicate', 'keybindings.catEdit'),
  binding('select-all', 'ctrl+a', 'keybindings.selectAll', 'keybindings.catEdit'),
  binding('deselect', 'escape', 'keybindings.deselect', 'keybindings.catEdit'),
  binding('nudge-left', 'shift+[', 'keybindings.nudgeLeft', 'keybindings.catEdit'),
  binding('nudge-right', 'shift+]', 'keybindings.nudgeRight', 'keybindings.catEdit'),
  binding('trim-start', '[', 'keybindings.trimStart', 'keybindings.catEdit'),
  binding('trim-end', ']', 'keybindings.trimEnd', 'keybindings.catEdit'),
  binding('slip-left', 'shift+alt+arrowleft', 'keybindings.slipLeft', 'keybindings.catEdit'),
  binding('slip-right', 'shift+alt+arrowright', 'keybindings.slipRight', 'keybindings.catEdit'),
  binding('slide-left', 'ctrl+alt+arrowleft', 'keybindings.slideLeft', 'keybindings.catEdit'),
  binding('slide-right', 'ctrl+alt+arrowright', 'keybindings.slideRight', 'keybindings.catEdit'),
  binding('group-clips', 'ctrl+g', 'keybindings.groupClips', 'keybindings.catEdit'),
  binding('ungroup-clips', 'ctrl+shift+g', 'keybindings.ungroupClips', 'keybindings.catEdit'),
  binding('move-clip-up', 'ctrl+arrowup', 'keybindings.moveClipUp', 'keybindings.catEdit'),
  binding('move-clip-down', 'ctrl+arrowdown', 'keybindings.moveClipDown', 'keybindings.catEdit'),
  binding('add-keyframe', 'ctrl+shift+k', 'keybindings.addKeyframe', 'keybindings.catEdit'),
];

/** 归一化组合键字符串用于精确冲突比较（修饰键排序 + 小写主键）。 */
export function normalizeComboString(combo: string): string {
  const parts = combo.toLowerCase().split('+').map((p) => p.trim()).filter(Boolean);
  const hasCtrl = parts.includes('ctrl') || parts.includes('mod') || parts.includes('meta');
  const hasShift = parts.includes('shift');
  const hasAlt = parts.includes('alt');
  const key = parts.find((p) => !['ctrl', 'mod', 'meta', 'shift', 'alt'].includes(p)) ?? '';
  if (!key) return '';
  return [hasCtrl ? 'ctrl' : '', hasShift ? 'shift' : '', hasAlt ? 'alt' : '', key]
    .filter(Boolean)
    .join('+');
}

/** 查找与候选组合键冲突的其它动作（排除 targetId 本身）。 */
export function findKeybindingConflicts(
  targetId: string,
  candidateCombo: string,
  items: readonly KeybindingMeta[],
  resolveEffective: (item: KeybindingMeta) => string,
): KeybindingMeta[] {
  const normalized = normalizeComboString(candidateCombo);
  if (!normalized) return [];
  return items.filter(
    (item) => item.id !== targetId && normalizeComboString(resolveEffective(item)) === normalized,
  );
}
