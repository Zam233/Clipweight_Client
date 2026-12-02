/**
 * pluginStatus — 统一插件 5 态生命周期与签名状态判定纯函数（WP-2.2 / D2 / D3）。
 */
import type { PluginItem } from '@/features/plugins/pluginModel';
import { t as i18nT } from '@/i18n';

export type PluginLifecycleStatus =
  | 'active'
  | 'degraded'
  | 'missing_deps'
  | 'error'
  | 'disabled';

export type PluginSignatureState = 'verified' | 'unsigned' | 'failed' | 'unknown';

export function resolvePluginStatus(p: PluginItem): PluginLifecycleStatus {
  if (!p.loaded) return 'disabled';
  if (p.health?.status === 'error') return 'error';
  if (p.health?.signed === true && p.health.verified === false) return 'error';
  if (
    p.health?.dependency_ok === false
    || (Array.isArray(p.health?.missing_dependencies) && p.health!.missing_dependencies.length > 0)
  ) {
    return 'missing_deps';
  }
  if (
    p.health?.status === 'degraded'
    || (Array.isArray(p.declaredOnly) && p.declaredOnly.length > 0)
    || (Array.isArray(p.health?.issues) && p.health!.issues.length > 0)
  ) {
    return 'degraded';
  }
  return 'active';
}

export function resolveSignatureState(p: PluginItem): PluginSignatureState {
  if (p.health?.signed === true) {
    return p.health.verified === false ? 'failed' : 'verified';
  }
  if (p.health?.signed === false) return 'unsigned';
  return 'unknown';
}

/**
 * D3：仅当插件已启用且注册了 `<id>_doctor` 能力时才展示「运行自检」入口，
 * 避免对无自检工具的插件点出 404 错误。
 */
export function hasDoctorCapability(p: PluginItem): boolean {
  if (!p.loaded) return false;
  const target = `${p.id}_doctor`;
  return Boolean(p.contributions?.some((c) => c.id === target || c.id === 'doctor'));
}

export function statusLabel(status: PluginLifecycleStatus): string {
  switch (status) {
    case 'active': return i18nT('plugins.statusActive');
    case 'degraded': return i18nT('plugins.statusDegraded');
    case 'missing_deps': return i18nT('plugins.statusMissingDeps');
    case 'error': return i18nT('plugins.statusError');
    case 'disabled': return i18nT('plugins.statusDisabled');
  }
}

export function signatureLabel(sig: PluginSignatureState): string {
  switch (sig) {
    case 'verified': return i18nT('plugins.sigVerified');
    case 'unsigned': return i18nT('plugins.sigUnsigned');
    case 'failed': return i18nT('plugins.sigFailed');
    case 'unknown': return i18nT('plugins.sigUnknown');
  }
}

export const SLOT_FRIENDLY_NAME: Readonly<Record<string, string>> = {
  'nav.primary': '主导航栏 (nav.primary)',
  'nav.settings': '设置中心导航 (nav.settings)',
  page: '独立页面 (page)',
  'editor.left-panel': '编辑器左栏 (editor.left-panel)',
  'editor.right-panel': '编辑器右栏 (editor.right-panel)',
  'editor.bottom-panel': '编辑器底栏 (editor.bottom-panel)',
  'editor.toolbar': '编辑器工具栏 (editor.toolbar)',
  'timeline.tool': '时间轴工具 (timeline.tool)',
  'timeline.context-menu': '时间轴右键菜单 (timeline.context-menu)',
  'props.section': '属性面板分区 (props.section)',
  'export.preset': '导出预设 (export.preset)',
  'settings.section': '设置页分区 (settings.section)',
  'create.dub': '创作页配音步骤 (create.dub)',
  'app.overlay': '全局浮层 (app.overlay)',
  shortcut: '快捷键 (shortcut)',
};
