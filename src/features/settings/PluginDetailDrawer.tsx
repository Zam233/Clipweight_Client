/**
 * PluginDetailDrawer — 右侧单插件 5-Tab 详情抽屉（WP-2.2 / D2 / D3）。
 *
 * 5 个 Tab：
 * 1. 概览 (overview)：5 态徽标、签名详情、依赖清单、Hooks/Agents、按 D3 动态展示「运行自检」；
 * 2. 配置 (config)：带 secret 掩码密码框 + 草稿 JSON 编辑器 + 脏态提示 + ConfirmDialog 确认重置；
 * 3. 贡献与影响 (contributions)：自动按 owner=p.id 分组，并按槽位分 Tab 提供只读 UI 预览；
 * 4. 权限与安全 (security)：接入 pluginApi.permissions() 与 pluginApi.capabilities()；
 * 5. 错误日志 (errors)：按当前插件过滤，支持展开/复制堆栈与「清空此插件错误」。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import {
  Activity, AlertTriangle, Box, Check, Copy, GitBranch, Info, Link2, Loader2,
  Power, Puzzle, RefreshCw, Save, Settings, ShieldCheck, Trash2, X,
} from 'lucide-react';
import { pluginApi } from '@/services/api';
import { getApiClient } from '@/services/api/client';
import { extractApiErrorMessage } from '@/services/api/errorMessage';
import type { PluginContributionItem } from '@/services/api/project';
import type { PluginConfigField, PluginConfigResponse } from '@/types/api';
import { Button, ConfirmDialog } from '@/components/ui';
import { ConfigValueInput } from '@/components/ConfigValueInput';
import { PluginLayoutRenderer } from '@/features/plugins';
import { invalidatePluginSlots } from '@/features/plugins/usePluginSlots';
import type { UILayout } from '@/features/plugins/types';
import type { PluginItem } from '@/features/plugins/pluginModel';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';
import { toast } from '@/stores/toastStore';
import { asText, textList } from '@/lib/render';
import { cn } from '@/lib/utils';
import {
  hasDoctorCapability,
  resolvePluginStatus,
  resolveSignatureState,
  signatureLabel,
  SLOT_FRIENDLY_NAME,
  statusLabel,
} from './pluginStatus';
import { buildConfigYaml } from './PluginsPanel';

export type PluginDrawerTab = 'overview' | 'config' | 'contributions' | 'security' | 'errors';

interface SlotPreview {
  key: string;
  label: string;
  layout: UILayout;
}

export interface PluginDetailDrawerProps {
  plugin: PluginItem | null;
  initialTab?: PluginDrawerTab;
  busy?: boolean;
  onClose: () => void;
  onToggle: (p: PluginItem) => void;
  onRequestRemove: (p: PluginItem) => void;
  onChanged: () => Promise<void>;
}

export function PluginDetailDrawer({
  plugin,
  initialTab = 'overview',
  busy = false,
  onClose,
  onToggle,
  onRequestRemove,
  onChanged,
}: PluginDetailDrawerProps) {
  useTranslation();
  const open = Boolean(plugin);
  useModalKeybindingGuard(open);

  const [tab, setTab] = useState<PluginDrawerTab>(initialTab);

  // Overview: D3 self-check
  const [doctorBusy, setDoctorBusy] = useState(false);
  const [doctorResult, setDoctorResult] = useState<string | null>(null);

  // Config tab
  const [configFields, setConfigFields] = useState<Record<string, PluginConfigField>>({});
  const [configBaseline, setConfigBaseline] = useState<string>('');
  const [configLoading, setConfigLoading] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Contributions + UI Preview tab
  const [contribs, setContribs] = useState<PluginContributionItem[]>([]);
  const [contribsLoading, setContribsLoading] = useState(false);
  const [slotPreviews, setSlotPreviews] = useState<SlotPreview[]>([]);
  const [activePreviewIdx, setActivePreviewIdx] = useState(0);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Security tab
  const [allowedPerms, setAllowedPerms] = useState<string[]>([]);
  const [capabilities, setCapabilities] = useState<unknown>(null);
  const [secLoading, setSecLoading] = useState(false);

  // Errors tab
  const [errors, setErrors] = useState<Awaited<ReturnType<typeof pluginApi.errors>>>([]);
  const [errorsLoading, setErrorsLoading] = useState(false);
  const [expandedErr, setExpandedErr] = useState<Record<number, boolean>>({});
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const reqGenRef = useRef(0);

  useEffect(() => {
    setTab(initialTab);
    setDoctorResult(null);
    setConfigError(null);
    setExpandedErr({});
    setCopiedIdx(null);
  }, [plugin?.id, initialTab]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !resetConfirmOpen) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, resetConfirmOpen]);

  const loadConfig = useCallback(async (pluginId: string) => {
    const gen = ++reqGenRef.current;
    setConfigLoading(true);
    setConfigError(null);
    try {
      const cfg = await pluginApi.getConfig?.(pluginId) as unknown as PluginConfigResponse | undefined;
      if (gen !== reqGenRef.current) return;
      const fields = cfg?.fields || {};
      setConfigFields(fields);
      setConfigBaseline(JSON.stringify(fields));
    } catch (e) {
      if (gen !== reqGenRef.current) return;
      setConfigError(extractApiErrorMessage(e, i18nT('settingsPanels.k_fc8bd476')));
    } finally {
      if (gen === reqGenRef.current) setConfigLoading(false);
    }
  }, []);

  const loadContribsAndPreview = useCallback(async (pluginId: string) => {
    const gen = ++reqGenRef.current;
    setContribsLoading(true);
    setPreviewLoading(true);
    setPreviewError(null);
    setSlotPreviews([]);
    setActivePreviewIdx(0);
    const [cRes, uiRes] = await Promise.allSettled([
      pluginApi.contributions?.({ owner: pluginId }) ?? Promise.resolve({ contributions: [] }),
      pluginApi.getUI?.(pluginId) ?? Promise.resolve(null),
    ]);
    if (gen !== reqGenRef.current) return;
    if (cRes.status === 'fulfilled' && Array.isArray(cRes.value?.contributions)) {
      setContribs(cRes.value.contributions);
    } else {
      setContribs([]);
    }
    setContribsLoading(false);

    if (uiRes.status === 'fulfilled' && uiRes.value) {
      const ui = uiRes.value;
      const previews: SlotPreview[] = [];
      if (Array.isArray(ui.slots) && ui.slots.length > 0) {
        ui.slots.forEach((s, idx) => {
          const widgets = Array.isArray(s?.layout?.widgets) ? s.layout!.widgets : [];
          if (widgets.length > 0) {
            previews.push({
              key: `${asText(s.id || s.slot)}-${idx}`,
              label: asText(s.title) || SLOT_FRIENDLY_NAME[asText(s.slot)] || asText(s.slot) || `#${idx + 1}`,
              layout: { title: asText(s.title) || asText(ui.title), widgets } as UILayout,
            });
          }
        });
      }
      if (previews.length === 0 && Array.isArray(ui.widgets) && ui.widgets.length > 0) {
        previews.push({
          key: 'legacy',
          label: asText(ui.title) || i18nT('settingsPanels.k_dd195ecf'),
          layout: { title: asText(ui.title) || i18nT('settingsPanels.k_dd195ecf'), widgets: ui.widgets } as UILayout,
        });
      }
      if (previews.length > 0) {
        setSlotPreviews(previews);
      } else {
        setPreviewError(i18nT('settingsPanels.k_8beedd02'));
      }
    } else if (uiRes.status === 'rejected') {
      setPreviewError(extractApiErrorMessage(uiRes.reason, i18nT('settingsPanels.k_5d6c5650')));
    } else {
      setPreviewError(i18nT('settingsPanels.k_8beedd02'));
    }
    setPreviewLoading(false);
  }, []);

  const loadSecurity = useCallback(async () => {
    const gen = ++reqGenRef.current;
    setSecLoading(true);
    const [pRes, capRes] = await Promise.allSettled([
      typeof pluginApi.permissions === 'function' ? pluginApi.permissions() : Promise.resolve({ allowed: [] }),
      typeof pluginApi.capabilities === 'function' ? pluginApi.capabilities() : Promise.resolve(null),
    ]);
    if (gen !== reqGenRef.current) return;
    setAllowedPerms(
      pRes.status === 'fulfilled' && Array.isArray(pRes.value?.allowed)
        ? pRes.value.allowed.map((x) => asText(x))
        : [],
    );
    setCapabilities(capRes.status === 'fulfilled' ? capRes.value : null);
    setSecLoading(false);
  }, []);

  const loadPluginErrors = useCallback(async (pluginId: string) => {
    const gen = ++reqGenRef.current;
    setErrorsLoading(true);
    try {
      const list = await pluginApi.errors?.(100);
      if (gen !== reqGenRef.current) return;
      const filtered = (Array.isArray(list) ? list : []).filter((e) => asText(e.plugin_id) === pluginId);
      setErrors(filtered);
    } catch {
      if (gen !== reqGenRef.current) return;
      setErrors([]);
    } finally {
      if (gen === reqGenRef.current) setErrorsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!plugin) return;
    if (tab === 'config' && plugin.loaded) void loadConfig(plugin.id);
    if (tab === 'contributions') void loadContribsAndPreview(plugin.id);
    if (tab === 'security') void loadSecurity();
    if (tab === 'errors') void loadPluginErrors(plugin.id);
  }, [plugin, tab, loadConfig, loadContribsAndPreview, loadSecurity, loadPluginErrors]);

  const isConfigDirty = useMemo(
    () => Boolean(configBaseline) && JSON.stringify(configFields) !== configBaseline,
    [configFields, configBaseline],
  );

  const groupedContribs = useMemo(() => {
    const map = new Map<string, PluginContributionItem[]>();
    for (const c of contribs) {
      const k = asText(c.kind) || 'other';
      const arr = map.get(k) ?? [];
      arr.push(c);
      map.set(k, arr);
    }
    return [...map.entries()];
  }, [contribs]);

  if (!plugin) return null;

  const status = resolvePluginStatus(plugin);
  const sig = resolveSignatureState(plugin);
  const canDoctor = hasDoctorCapability(plugin);
  const issues = textList(plugin.health?.issues);
  const missingDeps = textList(plugin.health?.missing_dependencies);

  const runDoctor = async () => {
    setDoctorBusy(true);
    try {
      const { data } = await getApiClient().post('/api/tool/execute', {
        name: `${plugin.id}_doctor`,
        params: {},
      });
      const out = (data as { output?: Record<string, unknown> })?.output ?? {};
      const available = Boolean(out.available);
      const layout = asText(out.layout ?? (out.paths as Record<string, unknown> | undefined)?.layout);
      const lines = [
        i18nT('settingsPanels.k_4d2dc3e9', { v0: plugin.id }),
        i18nT('residual.probeResultText', { v0: available ? i18nT('settingsPanels.k_e91365cf') : i18nT('settingsPanels.k_beff4a1c') }),
        layout ? i18nT('settingsPanels.k_70415414', { v0: layout }) : '',
        out.error ? i18nT('settingsPanels.k_3d60a8de', { v0: asText(out.error) }) : '',
        out.layouts && typeof out.layouts === 'object' ? i18nT('settingsPanels.k_1aa623d6', { v0: Object.keys(out.layouts as object).length }) : '',
        Array.isArray(out.kinds) ? i18nT('settingsPanels.k_3d51a2da', { v0: out.kinds.length }) : '',
        Array.isArray(out.audit_rules) ? i18nT('settingsPanels.k_5009568f', { v0: out.audit_rules.length }) : '',
      ].filter(Boolean);
      setDoctorResult(lines.join('\n'));
    } catch (e) {
      setDoctorResult([
        i18nT('settingsPanels.k_4d2dc3e9', { v0: plugin.id }),
        i18nT('settingsPanels.k_4889eb15'),
        extractApiErrorMessage(e, i18nT('settingsPanels.k_4889eb15')),
      ].join('\n'));
    } finally {
      setDoctorBusy(false);
    }
  };

  const saveConfig = async () => {
    const masked = Object.values(configFields).some(
      (f) => f.secret && typeof f.value === 'string' && f.value.includes('****'),
    );
    if (masked) toast(i18nT('settingsPanels.k_d8fc72b4'), 'info');
    const yaml = buildConfigYaml(configFields);
    if (!yaml) return;
    setConfigSaving(true);
    setConfigError(null);
    try {
      await pluginApi.saveConfig(plugin.id, yaml);
      invalidatePluginSlots();
      setConfigBaseline(JSON.stringify(configFields));
      toast(i18nT('settingsPanels.configSaved'), 'success');
      await onChanged();
    } catch (e) {
      setConfigError(extractApiErrorMessage(e, i18nT('settingsPanels.k_40525a73')));
    } finally {
      setConfigSaving(false);
    }
  };

  const confirmResetConfig = async () => {
    setResetConfirmOpen(false);
    setConfigSaving(true);
    setConfigError(null);
    try {
      await pluginApi.deleteConfig(plugin.id);
      await loadConfig(plugin.id);
      invalidatePluginSlots();
      toast(i18nT('settingsPanels.configReset'), 'success');
      await onChanged();
    } catch (e) {
      setConfigError(extractApiErrorMessage(e, i18nT('settingsPanels.k_8b4dc9f1')));
    } finally {
      setConfigSaving(false);
    }
  };

  const clearCurrentPluginErrors = async () => {
    try {
      await pluginApi.clearErrors(plugin.id);
      setErrors([]);
      await onChanged();
    } catch (e) {
      toast(extractApiErrorMessage(e, i18nT('settingsPanels.clearErrorsFailed')), 'error');
    }
  };

  const TABS: Array<{ id: PluginDrawerTab; label: string }> = [
    { id: 'overview', label: i18nT('plugins.tabOverview') },
    { id: 'config', label: i18nT('plugins.tabConfig') },
    { id: 'contributions', label: i18nT('plugins.tabContributions') },
    { id: 'security', label: i18nT('plugins.tabSecurity') },
    { id: 'errors', label: i18nT('plugins.tabErrors') },
  ];

  const activePreview = slotPreviews[activePreviewIdx] ?? slotPreviews[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
      onClick={onClose}
      data-testid="plugin-detail-drawer-backdrop"
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={asText(plugin.name)}
        data-testid="plugin-detail-drawer"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[600px] h-full bg-surface-container border-l border-outline-variant/40 flex flex-col shadow-2xl"
      >
        {/* Header */}
        <header className="flex items-start gap-3 px-5 py-4 border-b border-outline-variant/25 shrink-0">
          <span className={cn(
            'w-10 h-10 rounded-cw-sm flex items-center justify-center shrink-0',
            plugin.loaded ? 'bg-track-audio/15 text-track-audio' : 'bg-surface-container-high text-on-surface-variant',
          )}>
            <Puzzle className="w-5 h-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-title-sm font-semibold text-on-surface truncate">{asText(plugin.name)}</h2>
              {plugin.version && (
                <span className="font-mono text-caption text-on-surface-variant">v{asText(plugin.version)}</span>
              )}
              <span
                data-testid="drawer-status-badge"
                className={cn(
                  'rounded-cw-full px-2 py-0.5 text-[11px] font-medium border',
                  status === 'active' && 'bg-track-audio/10 text-track-audio border-track-audio/30',
                  status === 'degraded' && 'bg-warning/10 text-warning border-warning/30',
                  status === 'missing_deps' && 'bg-warning/10 text-warning border-warning/30',
                  status === 'error' && 'bg-error/10 text-error border-error/30',
                  status === 'disabled' && 'bg-surface-container-high text-on-surface-variant border-outline-variant/30',
                )}
              >
                {statusLabel(status)}
              </span>
            </div>
            <p className="font-mono text-caption text-on-surface-variant/75 mt-0.5 truncate">
              {asText(plugin.id)}{plugin.kind ? ` · ${asText(plugin.kind)}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={i18nT('plugins.closeDrawer')}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* 5 Tabs */}
        <nav className="flex items-center gap-1 px-4 border-b border-outline-variant/25 overflow-x-auto shrink-0" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              data-testid={`drawer-tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={cn(
                'px-3 py-2.5 text-label-sm border-b-2 -mb-px whitespace-nowrap transition-colors cursor-pointer',
                tab === t.id
                  ? 'border-primary text-on-surface font-medium'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface',
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'overview' && (
            <>
              {plugin.description && (
                <p className="text-body-sm text-on-surface-variant leading-relaxed">{asText(plugin.description)}</p>
              )}

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-cw-sm bg-surface border border-outline-variant/20 px-3 py-2.5">
                  <p className="font-mono text-title-sm text-on-surface">{plugin.contributions?.length ?? 0}</p>
                  <p className="text-caption text-on-surface-variant">{i18nT('settingsPanels.k_b66a4a1b')}</p>
                </div>
                <div className="rounded-cw-sm bg-surface border border-outline-variant/20 px-3 py-2.5">
                  <p className="font-mono text-title-sm text-on-surface">{plugin.health?.hooks ?? 0}</p>
                  <p className="text-caption text-on-surface-variant">Hooks</p>
                </div>
                <div className="rounded-cw-sm bg-surface border border-outline-variant/20 px-3 py-2.5">
                  <p className="font-mono text-title-sm text-on-surface">{plugin.agents?.length ?? plugin.health?.agents ?? 0}</p>
                  <p className="text-caption text-on-surface-variant">Agents</p>
                </div>
              </div>

              <div className="rounded-cw-sm bg-surface border border-outline-variant/20 p-3 space-y-2 text-caption">
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {signatureLabel(sig)}
                  </span>
                  <span className={cn(
                    'font-mono',
                    sig === 'verified' ? 'text-track-audio' : sig === 'failed' ? 'text-error' : 'text-on-surface-variant',
                  )}>
                    {sig.toUpperCase()}
                  </span>
                </div>
                {missingDeps.length > 0 && (
                  <div className="flex items-start gap-1.5 text-warning">
                    <Link2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <span>{i18nT('settingsPanels.k_fd8ec211')}{missingDeps.join(', ')}</span>
                  </div>
                )}
                {issues.length > 0 && (
                  <div className="space-y-1 text-on-surface-variant">
                    {issues.map((issue, idx) => (
                      <p key={idx} className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-warning" />
                        <span>{issue}</span>
                      </p>
                    ))}
                  </div>
                )}
                {plugin.declaredOnly && plugin.declaredOnly.length > 0 && (
                  <div className="pt-1 border-t border-outline-variant/15">
                    <p className="text-on-surface-variant font-medium mb-1 flex items-center gap-1">
                      <Info className="w-3.5 h-3.5" />
                      {i18nT('plugins.declaredOnlyTitle')}
                    </p>
                    <p className="font-mono text-on-surface-variant/80 break-all">{plugin.declaredOnly.join(' · ')}</p>
                  </div>
                )}
              </div>

              {/* D3：仅当插件注册 <id>_doctor 时才展示「运行自检」 */}
              {canDoctor && (
                <div className="rounded-cw-sm bg-surface border border-outline-variant/25 p-3 space-y-2" data-testid="drawer-doctor-section">
                  <div className="flex items-center justify-between">
                    <span className="text-label-sm font-medium text-on-surface flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-primary" />
                      {i18nT('plugins.doctorTitle')}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => void runDoctor()} disabled={doctorBusy} data-testid="drawer-run-doctor">
                      {doctorBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                      {i18nT('plugins.runDoctor')}
                    </Button>
                  </div>
                  {doctorResult && (
                    <pre className="text-caption font-mono whitespace-pre-wrap break-words text-on-surface-variant bg-surface-container rounded-cw-xs p-2.5">
                      {doctorResult}
                    </pre>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-outline-variant/20">
                <Button size="sm" variant={plugin.loaded ? 'outline' : 'default'} onClick={() => onToggle(plugin)} disabled={busy}>
                  <Power className="w-3.5 h-3.5" />
                  {plugin.loaded ? i18nT('settingsPanels.k_8831b0f9') : i18nT('settingsPanels.k_ee9f46f0')}
                </Button>
                <Button size="sm" variant="destructive" className="ml-auto" onClick={() => onRequestRemove(plugin)} disabled={busy}>
                  <Trash2 className="w-3.5 h-3.5" />
                  {i18nT('plugins.removePluginConfirm')}
                </Button>
              </div>
            </>
          )}

          {tab === 'config' && (
            <>
              {!plugin.loaded ? (
                <p className="text-label-sm text-on-surface-variant py-6 text-center">{i18nT('settingsPanels.k_43e203c1')}</p>
              ) : configLoading ? (
                <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-6">
                  <Loader2 className="w-4 h-4 animate-spin" /> {i18nT('settingsPanels.k_3f90c86b')}
                </div>
              ) : Object.keys(configFields).length === 0 ? (
                <p className="text-label-sm text-on-surface-variant text-center py-6">{i18nT('settingsPanels.k_76d463c1')}</p>
              ) : (
                <>
                  {isConfigDirty && (
                    <div className="rounded-cw-xs bg-warning/10 border border-warning/30 px-3 py-1.5 text-caption text-warning">
                      {i18nT('plugins.configDirty')}
                    </div>
                  )}
                  <div className="space-y-3">
                    {Object.entries(configFields).map(([key, field]) => (
                      <div key={key}>
                        <label className="block text-label font-medium text-on-surface-variant mb-1">
                          {asText(field.label) || key}
                          {field.description && (
                            <span className="block text-caption text-on-surface-variant/60 font-normal mt-0.5">{asText(field.description)}</span>
                          )}
                          {field.secret && (
                            <span className="block text-caption text-on-surface-variant/60 font-normal mt-0.5">
                              {i18nT('settingsPanels.k_c5bd3975')}
                            </span>
                          )}
                        </label>
                        <ConfigValueInput
                          type={field.type}
                          value={field.value}
                          secret={Boolean(field.secret)}
                          onChange={(v) => {
                            setConfigFields((prev) => ({ ...prev, [key]: { ...prev[key], value: v } }));
                            setConfigError(null);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  {configError && (
                    <div className="bg-error/10 border border-error/30 rounded-cw-xs px-3 py-2 text-label-sm text-error whitespace-pre-wrap">
                      {configError}
                    </div>
                  )}
                  <div className="flex gap-2 pt-2">
                    <Button onClick={() => void saveConfig()} disabled={configSaving} className="flex-1" data-testid="drawer-save-config">
                      {configSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                      {i18nT('settingsPanels.k_817af187')}
                    </Button>
                    <Button variant="outline" onClick={() => setResetConfirmOpen(true)} disabled={configSaving} className="flex-1">
                      <Trash2 className="w-4 h-4" />
                      {i18nT('settings.apiUrlDefault')}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}

          {tab === 'contributions' && (
            <>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-label font-semibold text-on-surface flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5 text-primary" />
                    {i18nT('settingsPanels.k_92fad1f6')} ({contribs.length})
                  </h3>
                  <Button size="sm" variant="ghost" onClick={() => void loadContribsAndPreview(plugin.id)} disabled={contribsLoading}>
                    <RefreshCw className={cn('w-3.5 h-3.5', contribsLoading && 'animate-spin')} />
                  </Button>
                </div>
                {contribsLoading ? (
                  <p className="text-caption text-on-surface-variant">{i18nT('settingsPanels.k_0985f7ba')}</p>
                ) : groupedContribs.length === 0 ? (
                  <p className="text-caption text-on-surface-variant/70">{i18nT('settingsPanels.k_419f53be')}</p>
                ) : (
                  <div className="space-y-3">
                    {groupedContribs.map(([kindKey, list]) => (
                      <div key={kindKey} className="rounded-cw-sm bg-surface border border-outline-variant/20 p-3 space-y-1.5">
                        <p className="font-mono text-caption text-primary uppercase">{kindKey} ({list.length})</p>
                        <ul className="space-y-1">
                          {list.map((c, idx) => (
                            <li key={`${asText(c.id)}-${idx}`} className="flex items-center gap-2 text-caption">
                              <span className="font-mono text-on-surface truncate flex-1">{asText(c.title) || asText(c.id)}</span>
                              {c.slot && (
                                <span className="font-mono text-on-surface-variant/70 shrink-0">
                                  {SLOT_FRIENDLY_NAME[asText(c.slot)] ?? asText(c.slot)}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 只读 UI 预览（多槽位分 Tab） */}
              <div className="pt-3 border-t border-outline-variant/20 space-y-2.5">
                <h3 className="text-label font-semibold text-on-surface flex items-center gap-1.5">
                  <Box className="w-3.5 h-3.5 text-primary" />
                  {i18nT('plugins.uiPreviewTitle')}
                </h3>
                {previewLoading ? (
                  <div className="flex items-center gap-2 text-caption text-on-surface-variant py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> {i18nT('settingsPanels.k_a6e0b3c6')}
                  </div>
                ) : previewError ? (
                  <p className="text-caption text-on-surface-variant/80">{previewError}</p>
                ) : activePreview ? (
                  <div className="space-y-2">
                    {slotPreviews.length > 1 && (
                      <div className="flex flex-wrap gap-1">
                        {slotPreviews.map((sp, idx) => (
                          <button
                            key={sp.key}
                            type="button"
                            onClick={() => setActivePreviewIdx(idx)}
                            className={cn(
                              'px-2 py-1 rounded-cw-xs text-caption cursor-pointer transition-colors',
                              idx === activePreviewIdx
                                ? 'bg-primary/15 text-primary font-medium'
                                : 'bg-surface text-on-surface-variant hover:text-on-surface',
                            )}
                          >
                            {sp.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="bg-surface rounded-cw-sm border border-outline-variant/20 p-3">
                      <PluginLayoutRenderer layout={activePreview.layout} readOnly />
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          )}

          {tab === 'security' && (
            <>
              {secLoading ? (
                <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-4">
                  <Loader2 className="w-4 h-4 animate-spin" /> {i18nT('common.loading')}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-cw-sm bg-surface border border-outline-variant/20 p-3 space-y-1.5">
                    <p className="text-label-sm font-medium text-on-surface">{i18nT('plugins.permissionsAllowed')}</p>
                    {allowedPerms.length === 0 ? (
                      <p className="text-caption text-on-surface-variant/70">{i18nT('plugins.noPermissionsData')}</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {allowedPerms.map((perm) => (
                          <span key={perm} className="rounded-cw-xs bg-surface-container-high px-2 py-0.5 font-mono text-caption text-on-surface">
                            {perm}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-cw-sm bg-surface border border-outline-variant/20 p-3 space-y-1.5">
                    <p className="text-label-sm font-medium text-on-surface">{i18nT('plugins.capabilitiesRegistered')}</p>
                    {!capabilities ? (
                      <p className="text-caption text-on-surface-variant/70">{i18nT('plugins.noCapabilitiesData')}</p>
                    ) : (
                      <pre className="text-caption font-mono whitespace-pre-wrap break-all text-on-surface-variant max-h-72 overflow-auto">
                        {asText(capabilities)}
                      </pre>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'errors' && (
            <>
              <div className="flex items-center justify-between">
                <p className="text-label-sm font-medium text-on-surface">
                  {i18nT('plugins.tabErrors')} ({errors.length})
                </p>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => void loadPluginErrors(plugin.id)} disabled={errorsLoading}>
                    <RefreshCw className={cn('w-3.5 h-3.5', errorsLoading && 'animate-spin')} />
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void clearCurrentPluginErrors()} disabled={errors.length === 0}>
                    <Trash2 className="w-3.5 h-3.5" /> {i18nT('plugins.clearPluginErrors')}
                  </Button>
                </div>
              </div>
              {errorsLoading ? (
                <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-4">
                  <Loader2 className="w-4 h-4 animate-spin" /> {i18nT('settingsPanels.k_413bba9d')}
                </div>
              ) : errors.length === 0 ? (
                <p className="text-label-sm text-on-surface-variant/70 text-center py-8">{i18nT('plugins.noPluginErrors')}</p>
              ) : (
                <ul className="space-y-2">
                  {errors.map((e, idx) => {
                    const expanded = Boolean(expandedErr[idx]);
                    const detailsText = asText(e.details);
                    return (
                      <li key={idx} className="bg-surface rounded-cw-xs border border-error/25 px-3 py-2.5 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-caption text-error">{asText(e.phase)}</span>
                          <span className="text-caption text-on-surface-variant/60 font-mono ml-auto">
                            {typeof e.ts === 'number' ? new Date(e.ts * 1000).toLocaleTimeString() : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const payload = `${asText(e.plugin_id)} [${asText(e.phase)}]\n${asText(e.message)}${detailsText ? `\n${detailsText}` : ''}`;
                              void navigator.clipboard?.writeText(payload);
                              setCopiedIdx(idx);
                              setTimeout(() => setCopiedIdx((c) => (c === idx ? null : c)), 1500);
                            }}
                            className="inline-flex items-center gap-1 text-caption text-on-surface-variant hover:text-primary cursor-pointer"
                            title={i18nT('plugins.copyStack')}
                          >
                            {copiedIdx === idx ? <Check className="w-3 h-3 text-track-audio" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </div>
                        <p className="text-label-sm text-on-surface">{asText(e.message)}</p>
                        {detailsText && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setExpandedErr((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                              className="text-caption text-primary hover:underline cursor-pointer"
                            >
                              {expanded ? i18nT('persona.k_5d581564') : i18nT('feat_agent.k_cabb83a7')}
                            </button>
                            {expanded && (
                              <pre className="mt-1 text-caption text-on-surface-variant/75 font-mono whitespace-pre-wrap break-all bg-surface-container p-2 rounded-cw-xs max-h-56 overflow-auto">
                                {detailsText}
                              </pre>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      </aside>

      <ConfirmDialog
        open={resetConfirmOpen}
        title={i18nT('plugins.resetConfigTitle')}
        description={i18nT('plugins.resetConfigDesc')}
        confirmLabel={i18nT('plugins.resetConfigConfirm')}
        variant="danger"
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => void confirmResetConfig()}
      />
    </div>
  );
}
