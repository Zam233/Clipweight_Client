import type { Activity } from 'lucide-react';
import { SETTINGS_NAV_ITEMS } from './settingsNav';

export interface ConsoleNavItem {
  to: string;
  label: string;
  icon: typeof Activity;
  code: string;
  /** 一句话说明（设置页入口与命令面板用） */
  desc: string;
}

/**
 * 向后兼容导出：由 `settingsNav.ts`（单一事实来源）派生全部非本机偏好控制台项。
 */
export const CONSOLE_NAV: readonly ConsoleNavItem[] = SETTINGS_NAV_ITEMS
  .filter((item) => item.group !== 'preferences')
  .map((item) => ({
    to: item.to,
    label: item.fallbackLabel,
    icon: item.icon,
    code: item.code,
    desc: item.fallbackDesc,
  }));
