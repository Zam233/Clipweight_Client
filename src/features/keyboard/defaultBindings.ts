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

export const DEFAULT_KEYBINDINGS: readonly KeybindingMeta[] = [
  // 通用
  { id: 'undo', combo: 'ctrl+z', label: '撤销', category: '通用' },
  { id: 'redo', combo: 'ctrl+shift+z', label: '重做', category: '通用' },
  { id: 'save', combo: 'ctrl+s', label: '保存项目', category: '通用' },
  { id: 'cheatsheet', combo: 'ctrl+/', label: '快捷键速查表', category: '通用' },
  { id: 'export-page', combo: 'ctrl+e', label: '打开导出页面', category: '通用' },

  // 传输控制
  { id: 'play', combo: 'space', label: '播放 / 暂停', category: '传输控制' },
  { id: 'step-back', combo: 'arrowleft', label: '上一帧', category: '传输控制' },
  { id: 'step-fwd', combo: 'arrowright', label: '下一帧', category: '传输控制' },
  { id: 'seek-start', combo: 'home', label: '跳到开头', category: '传输控制' },
  { id: 'seek-end', combo: 'end', label: '跳到结尾', category: '传输控制' },
  { id: 'shuttle-rev', combo: 'j', label: '倒放 (J)', category: '传输控制' },
  { id: 'shuttle-stop', combo: 'k', label: '暂停 (K)', category: '传输控制' },
  { id: 'shuttle-fwd', combo: 'l', label: '播放 (L)', category: '传输控制' },
  { id: 'loop', combo: '/', label: '循环播放开关', category: '传输控制' },

  // 标记与轨道
  { id: 'marker-in', combo: 'i', label: '设置入点 (I)', category: '标记' },
  { id: 'marker-out', combo: 'o', label: '设置出点 (O)', category: '标记' },
  { id: 'mute-track', combo: 'ctrl+m', label: '静音轨道 (Ctrl+M)', category: '轨道' },
  { id: 'lock-track', combo: 'shift+l', label: '锁定轨道', category: '轨道' },

  // 工具与时间轴
  { id: 'tool-select', combo: 'v', label: '选择工具 (V)', category: '工具' },
  { id: 'tool-razor', combo: 'c', label: '剃刀工具 (C)', category: '工具' },
  { id: 'tool-range', combo: 'r', label: '范围选择 (R)', category: '工具' },
  { id: 'toggle-snap', combo: 'alt+s', label: '切换吸附 (Alt+S)', category: '时间轴' },
  { id: 'zoom-fit', combo: 'f', label: '跳至选中片段', category: '时间轴' },

  // 编辑
  { id: 'split', combo: 's', label: '分割片段 (S)', category: '编辑' },
  { id: 'delete', combo: 'delete', label: '删除片段', category: '编辑' },
  { id: 'delete-bs', combo: 'backspace', label: '删除片段 (退格)', category: '编辑' },
  { id: 'copy', combo: 'ctrl+c', label: '复制片段', category: '编辑' },
  { id: 'paste', combo: 'ctrl+v', label: '粘贴片段', category: '编辑' },
  { id: 'cut', combo: 'ctrl+x', label: '剪切片段', category: '编辑' },
  { id: 'copy-attrs', combo: 'ctrl+shift+c', label: '复制属性', category: '编辑' },
  { id: 'paste-attrs', combo: 'ctrl+shift+v', label: '粘贴属性', category: '编辑' },
  { id: 'duplicate', combo: 'ctrl+d', label: '复制片段到后方', category: '编辑' },
  { id: 'select-all', combo: 'ctrl+a', label: '全选片段', category: '编辑' },
  { id: 'deselect', combo: 'escape', label: '取消选择', category: '编辑' },
  { id: 'nudge-left', combo: 'shift+[', label: '左移一帧', category: '编辑' },
  { id: 'nudge-right', combo: 'shift+]', label: '右移一帧', category: '编辑' },
  { id: 'trim-start', combo: '[', label: '修剪入点 (左剪一帧)', category: '编辑' },
  { id: 'trim-end', combo: ']', label: '修剪出点 (右剪一帧)', category: '编辑' },
  { id: 'slip-left', combo: 'shift+alt+arrowleft', label: 'Slip 左移一帧', category: '编辑' },
  { id: 'slip-right', combo: 'shift+alt+arrowright', label: 'Slip 右移一帧', category: '编辑' },
  { id: 'slide-left', combo: 'ctrl+alt+arrowleft', label: 'Slide 左移一帧', category: '编辑' },
  { id: 'slide-right', combo: 'ctrl+alt+arrowright', label: 'Slide 右移一帧', category: '编辑' },
  { id: 'group-clips', combo: 'ctrl+g', label: '编组 (Ctrl+G)', category: '编辑' },
  { id: 'ungroup-clips', combo: 'ctrl+shift+g', label: '解组 (Ctrl+Shift+G)', category: '编辑' },
  { id: 'move-clip-up', combo: 'ctrl+arrowup', label: '上移轨道', category: '编辑' },
  { id: 'move-clip-down', combo: 'ctrl+arrowdown', label: '下移轨道', category: '编辑' },
  { id: 'add-keyframe', combo: 'ctrl+shift+k', label: '在播放头添加关键帧', category: '编辑' },
] as const;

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
