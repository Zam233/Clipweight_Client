/**
 * 编辑器全站弹层 Z-Index 分层协议（WP-0.2）。
 *
 * 严格单调递增，避免同层 z-50 互相遮挡（如 ReviewPanel 盖住高危 ExecPermissionDialog）：
 * - POPOVER (30): 历史/轨道/画布/版本/右键菜单/Tab + 菜单
 * - DRAWER  (40): 平板与窄屏抽屉、底部本地草稿恢复横幅
 * - REVIEW  (50): 简报/规划书审阅覆盖层、SRT 导入预览
 * - COMMAND (60): 全局 Ctrl+K 命令面板、快捷键速查表
 * - SECURITY(70): 高危命令双段授权弹窗（永久置顶，不可被任何界面遮挡）
 */
export const Z_POPOVER = 30;
export const Z_DRAWER = 40;
export const Z_REVIEW = 50;
export const Z_COMMAND = 60;
export const Z_SECURITY = 70;

export const Z_CLASS = {
  popoverScrim: 'z-[29]',
  popover: 'z-30',
  drawerScrim: 'z-[39]',
  drawer: 'z-40',
  review: 'z-50',
  command: 'z-[60]',
  security: 'z-[70]',
} as const;
