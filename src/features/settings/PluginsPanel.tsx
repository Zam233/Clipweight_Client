import { useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { pluginApi } from '@/services/api';
import { getApiClient } from '@/services/api/client';
import { extractApiErrorMessage } from '@/services/api/errorMessage';
import type { PluginContributionItem, PluginHealthResponse, PluginPromptSymbolsResponse } from '@/services/api/project';
import { toast } from '@/stores/toastStore';
import { Button } from '@/components/ui';
import { ConfigValueInput } from '@/components/ConfigValueInput';
import { cn } from '@/lib/utils';
import { asText, textList } from '@/lib/render';
import type { PluginConfigField, PluginConfigResponse } from '@/types/api';
import {
  Puzzle, Power, Loader2, RefreshCw, Zap, Settings, X, Save, Trash2, Eye, Box,
  AlertTriangle, Activity, ShieldCheck, Link2, Wand2, GitBranch, FileText, Info } from 'lucide-react';
import { PluginLayoutRenderer } from '@/features/plugins';
import { invalidatePluginSlots } from '@/features/plugins/usePluginSlots';
import type { UILayout } from '@/features/plugins/types';
import {
  normalizePluginList, attachPluginHealth, type PluginItem,
} from '@/features/plugins/pluginModel';

/**
 * PluginsPanel — 插件管理的**唯一实现**，覆盖 `/plugins` 与 `/settings/plugins` 的全部能力。
 */
export function PluginsPanel() {
  useTranslation();
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selfCheckBusyId, setSelfCheckBusyId] = useState<string | null>(null);
  const [loadingAll, setLoadingAll] = useState(false);

  const [health, setHealth] = useState<PluginHealthResponse | null>(null);

  const [configId, setConfigId] = useState<string | null>(null);
  const [configFields, setConfigFields] = useState<Record<string, PluginConfigField>>({});
  const [configLoading, setConfigLoading] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  const [selfCheck, setSelfCheck] = useState<{ id: string; text: string } | null>(null);

  // M12: 插件 UI 预览
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewLayout, setPreviewLayout] = useState<UILayout | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // M7: 插件错误通道
  const [errorsOpen, setErrorsOpen] = useState(false);
  const [pluginErrors, setPluginErrors] = useState<Awaited<ReturnType<typeof pluginApi.errors>>>([]);
  const [errorsLoading, setErrorsLoading] = useState(false);

  // P10: 健康详情 / 贡献清单
  const [healthOpen, setHealthOpen] = useState(false);
  const [contribOpen, setContribOpen] = useState(false);
  const [contributions, setContributions] = useState<PluginContributionItem[]>([]);
  const [contribOwner, setContribOwner] = useState<string>('');
  const [contribLoading, setContribLoading] = useState(false);
  // B5-T7：提示词符号清单与来源
  const [promptSymsOpen, setPromptSymsOpen] = useState(false);
  const [promptSyms, setPromptSyms] = useState<PluginPromptSymbolsResponse | null>(null);
  const [promptSymsLoading, setPromptSymsLoading] = useState(false);

  // P13：请求代际锁，防止慢响应覆盖新状态
  const loadGenRef = useRef(0);
  const configGenRef = useRef(0);
  const previewGenRef = useRef(0);

  const loadErrors = async () => {
    setErrorsLoading(true);
    try {
      const list = await pluginApi.errors(100);
      setPluginErrors(Array.isArray(list) ? list : []);
    } catch {
      setPluginErrors([]);
    } finally {
      setErrorsLoading(false);
    }
  };

  const clearErrors = async () => {
    try {
      await pluginApi.clearErrors();
      setPluginErrors([]);
      // P15：清空错误后同步刷新健康计数
      setHealth((prev) => (prev ? { ...prev, errors_total: 0 } : prev));
      void load();
    } catch (e) {
      toast(extractApiErrorMessage(e, i18nT('settingsPanels.clearErrorsFailed')), 'error');
    }
  };

  const loadContributions = async (owner = '') => {
    setContribLoading(true);
    try {
      const res = await pluginApi.contributions(owner ? { owner } : {});
      setContributions(Array.isArray(res?.contributions) ? res.contributions : []);
    } catch {
      setContributions([]);
    } finally {
      setContribLoading(false);
    }
  };

  const loadPromptSymbols = async () => {
    setPromptSymsLoading(true);
    try {
      const res = await pluginApi.promptSymbols();
      setPromptSyms(res ?? null);
    } catch {
      setPromptSyms(null);
    } finally {
      setPromptSymsLoading(false);
    }
  };

  const openPreview = async (p: PluginItem) => {
    const gen = ++previewGenRef.current;
    setPreviewId(p.id);
    setPreviewLayout(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const ui = await pluginApi.getUI(p.id);
      if (gen !== previewGenRef.current) return;
      const legacyWidgets = Array.isArray(ui?.widgets) ? ui!.widgets : [];
      const slotWidgets = Array.isArray(ui?.slots)
        ? ui!.slots.flatMap((s) => (Array.isArray(s?.layout?.widgets) ? s.layout!.widgets : []))
        : [];
      const widgets = legacyWidgets.length > 0 ? legacyWidgets : slotWidgets;
      if (widgets.length > 0) {
        setPreviewLayout({
          title: asText(ui?.title ?? ui?.slots?.[0]?.title) || i18nT('settingsPanels.k_dd195ecf'),
          widgets,
        } as UILayout);
      } else {
        setPreviewError(i18nT('settingsPanels.k_8beedd02'));
      }
    } catch (e: unknown) {
      if (gen !== previewGenRef.current) return;
      setPreviewError(extractApiErrorMessage(e, i18nT('settingsPanels.k_5d6c5650')));
    } finally {
      if (gen === previewGenRef.current) setPreviewLoading(false);
    }
  };

  const runSelfCheck = async (p: PluginItem) => {
    setSelfCheckBusyId(p.id);
    try {
      const { data } = await getApiClient().post('/api/tool/execute', {
        name: `${p.id}_doctor`,
        params: {},
      });
      const out = (data as { output?: Record<string, unknown> })?.output ?? {};
      const available = Boolean(out.available);
      const layout = asText(out.layout ?? (out.paths as Record<string, unknown> | undefined)?.layout);
      const lines = [
        i18nT('settingsPanels.k_4d2dc3e9', { v0: p.id }),
        i18nT('residual.probeResultText', { v0: available ? i18nT('settingsPanels.k_e91365cf') : i18nT('settingsPanels.k_beff4a1c') }),
        layout ? i18nT('settingsPanels.k_70415414', { v0: layout }) : '',
        out.error ? i18nT('settingsPanels.k_3d60a8de', { v0: asText(out.error) }) : '',
        out.layouts && typeof out.layouts === 'object' ? i18nT('settingsPanels.k_1aa623d6', { v0: Object.keys(out.layouts as object).length }) : '',
        Array.isArray(out.kinds) ? i18nT('settingsPanels.k_3d51a2da', { v0: out.kinds.length }) : '',
        Array.isArray(out.audit_rules) ? i18nT('settingsPanels.k_5009568f', { v0: out.audit_rules.length }) : '',
      ].filter(Boolean);
      setSelfCheck({ id: p.id, text: lines.join('\n') });
    } catch (e: unknown) {
      setSelfCheck({
        id: p.id,
        text: [
          i18nT('settingsPanels.k_4d2dc3e9', { v0: p.id }),
          i18nT('settingsPanels.k_4889eb15'),
          extractApiErrorMessage(e, i18nT('settingsPanels.k_4889eb15')),
        ].join('\n'),
      });
    } finally {
      setSelfCheckBusyId((cur) => (cur === p.id ? null : cur));
    }
  };

  const load = async () => {
    const gen = ++loadGenRef.current;
    setLoading(true);
    try {
      const [loaded, discovered, healthRes] = await Promise.allSettled([
        pluginApi.list(),
        pluginApi.discover(),
        pluginApi.health(),
      ]);
      if (gen !== loadGenRef.current) return;
      const loadedList = loaded.status === 'fulfilled' ? normalizePluginList(loaded.value) : [];
      const discoveredIds = discovered.status === 'fulfilled' && Array.isArray(discovered.value)
        ? (discovered.value as unknown[]).map((x) => asText(x)).filter(Boolean)
        : [];
      const loadedIds = new Set(loadedList.map((p) => p.id));
      const unloadedPlugins: PluginItem[] = discoveredIds
        .filter((id) => !loadedIds.has(id))
        .map((id) => ({ id, name: id, kind: 'capability', loaded: false, description: i18nT('settingsPanels.k_43e203c1') }));
      const merged = [...loadedList, ...unloadedPlugins];
      const healthData = healthRes.status === 'fulfilled' ? healthRes.value : null;
      setHealth(healthData);
      setPlugins(attachPluginHealth(merged, healthData?.plugins));
    } catch {
      if (gen !== loadGenRef.current) return;
      setPlugins([]);
      setHealth(null);
    } finally {
      if (gen === loadGenRef.current) setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const toggle = async (p: PluginItem) => {
    setBusyId(p.id);
    try {
      if (p.loaded) {
        const res = await pluginApi.disable(p.id) as { status?: string; enabled?: string | boolean } | null;
        if (!res || (res.status && res.status !== 'ok')) {
          throw new Error(i18nT('settingsPanels.k_63db5cb5'));
        }
      } else {
        const res = await pluginApi.enable(p.id) as { status?: string; enabled?: string | boolean } | null;
        const explicitlyDisabled = res?.enabled === false || res?.enabled === 'false';
        if (!res || (res.status && res.status !== 'ok') || explicitlyDisabled) {
          throw new Error(i18nT('settingsPanels.k_882033f2'));
        }
      }
      invalidatePluginSlots();
      await load();
    } catch (e) {
      const anyE = e as { code?: string };
      const isNetwork = anyE?.code === 'ERR_NETWORK' || anyE?.code === 'ECONNABORTED';
      toast(
        isNetwork
          ? i18nT('settingsPanels.k_57a18800')
          : extractApiErrorMessage(e, i18nT('settingsPanels.k_7ca55f4c')),
        'error',
      );
    } finally {
      setBusyId((cur) => (cur === p.id ? null : cur));
    }
  };

  const loadAll = async () => {
    setLoadingAll(true);
    try {
      await pluginApi.loadAll();
      invalidatePluginSlots();
      await load();
    } catch (e) {
      toast(extractApiErrorMessage(e, i18nT('settingsPanels.k_63b78344')), 'error');
    } finally {
      setLoadingAll(false);
    }
  };

  const removePlugin = async (p: PluginItem) => {
    if (!window.confirm(i18nT('settingsPanels.k_6103b5e6', { v0: asText(p.name) }))) return;
    setBusyId(p.id);
    try {
      await pluginApi.remove(p.id);
      invalidatePluginSlots();
      await load();
      toast(i18nT('settingsPanels.k_4ddd42c8', { v0: p.id }));
    } catch (e) {
      toast(extractApiErrorMessage(e, i18nT('settingsPanels.k_4ca89ab0')), 'error');
    } finally {
      setBusyId((cur) => (cur === p.id ? null : cur));
    }
  };

  const openConfig = async (p: PluginItem) => {
    const gen = ++configGenRef.current;
    setConfigId(p.id);
    setConfigFields({});
    setConfigError(null);
    setConfigLoading(true);
    try {
      const cfg = await pluginApi.getConfig(p.id) as unknown as PluginConfigResponse;
      if (gen !== configGenRef.current) return;
      setConfigFields(cfg?.fields || {});
    } catch (e: unknown) {
      if (gen !== configGenRef.current) return;
      setConfigError(extractApiErrorMessage(e, i18nT('settingsPanels.k_fc8bd476')));
    } finally {
      if (gen === configGenRef.current) setConfigLoading(false);
    }
  };

  const updateField = (key: string, value: unknown) => {
    setConfigFields((prev) => ({
      ...prev,
      [key]: { ...prev[key], value },
    }));
    setConfigError(null);
  };

  const saveConfig = async () => {
    if (!configId) return;
    const masked = Object.values(configFields).some(
      (f) => f.secret && typeof f.value === 'string' && f.value.includes('****'),
    );
    if (masked) toast(i18nT('settingsPanels.k_d8fc72b4'), 'info');
    const yaml = buildConfigYaml(configFields);
    if (!yaml) return;
    setConfigSaving(true);
    setConfigError(null);
    try {
      await pluginApi.saveConfig(configId, yaml);
      // P6：保存配置后失效插槽缓存并刷新列表与健康状态，给出明确成功反馈
      invalidatePluginSlots();
      await load();
      toast(i18nT('settingsPanels.configSaved'), 'success');
      closeConfig();
    } catch (e: unknown) {
      const resp = (e as { response?: { status?: number; data?: { detail?: { message?: string; errors?: string[] } | string } } }).response;
      if (resp?.status === 400) {
        const detail = resp.data?.detail;
        const errors = typeof detail === 'object' && detail !== null
          ? (detail as { errors?: string[] }).errors?.join('\n') || asText((detail as { message?: unknown }).message)
          : asText(detail);
        setConfigError(i18nT('settingsPanels.k_cb6bc2ba', { v0: errors }));
      } else {
        setConfigError(extractApiErrorMessage(e, i18nT('settingsPanels.k_40525a73')));
      }
    } finally {
      setConfigSaving(false);
    }
  };

  const deleteConfig = async () => {
    if (!configId) return;
    const targetId = configId;
    const gen = ++configGenRef.current;
    setConfigSaving(true);
    setConfigError(null);
    try {
      await pluginApi.deleteConfig(targetId);
      const cfg = await pluginApi.getConfig(targetId) as unknown as PluginConfigResponse;
      if (gen === configGenRef.current) {
        setConfigFields(cfg?.fields || {});
      }
      invalidatePluginSlots();
      await load();
      toast(i18nT('settingsPanels.configReset'), 'success');
    } catch (e: unknown) {
      if (gen === configGenRef.current) {
        setConfigError(extractApiErrorMessage(e, i18nT('settingsPanels.k_8b4dc9f1')));
      }
    } finally {
      setConfigSaving(false);
    }
  };

  const closeConfig = () => {
    configGenRef.current += 1;
    setConfigId(null);
    setConfigFields({});
    setConfigError(null);
  };

  const loadedCount = plugins.filter((p) => p.loaded).length;
  const overall = asText(health?.overall);
  const overallTone = overall === 'ok' ? 'ok' : overall === 'error' ? 'error' : overall ? 'warn' : 'unknown';

  return (
    <>
      <div className="flex items-center gap-4 mb-6 bg-surface-container border border-outline-variant/30 rounded-cw-md px-5 py-3.5">
        <span className="w-10 h-10 rounded-cw-sm bg-primary-container flex items-center justify-center">
          <Puzzle className="w-5 h-5 text-on-primary-container" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-body-sm font-semibold text-on-surface">{i18nT('settingsPanels.k_4e9ef8cf')}</p>
          <p className="font-mono text-caption text-on-surface-variant">
            {loadedCount}/{plugins.length} LOADED
            {health && (
              <>
                {' · '}
                <span className={cn(
                  overallTone === 'ok' ? 'text-track-audio'
                    : overallTone === 'error' ? 'text-error'
                      : overallTone === 'warn' ? 'text-warning' : 'text-on-surface-variant',
                )}>
                  HEALTH:{overall.toUpperCase()}
                </span>
                {(health.errors_total ?? 0) > 0 && i18nT('settingsPanels.k_e3ceeb7a', { v0: health.errors_total })}
                {typeof health.prompts_registered === 'number' && ` · ${health.prompts_registered} prompt`}
              </>
            )}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} /> {i18nT('common.refresh')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => { setHealthOpen(true); void load(); }}>
          <Activity className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_e0b10019')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => { setContribOpen(true); void loadContributions(contribOwner); }}>
          <GitBranch className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_aad4c18a')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => { setErrorsOpen(true); void loadErrors(); }}>
          <AlertTriangle className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_179a984d')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => { setPromptSymsOpen(true); void loadPromptSymbols(); }}>
          <FileText className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_839198f5')}
        </Button>
        <Button size="sm" onClick={() => void loadAll()} disabled={loadingAll}>
          {loadingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />} {i18nT('settingsPanels.k_46889152')}
        </Button>
      </div>

      {health?.style_interpreter && (health.style_interpreter.candidates?.length ?? 0) > 0 && (
        <div className="mb-5 max-w-[820px] bg-surface-container border border-outline-variant/30 rounded-cw-sm px-4 py-3">
          <p className="flex items-center gap-1.5 text-label-sm text-on-surface-variant mb-1">
            <Wand2 className="w-3.5 h-3.5 text-primary" /> {i18nT('settingsPanels.k_990e6caa')}{' '}
            <span className="font-mono text-caption">
              {i18nT('settingsPanels.k_bba105af')}{asText(health.style_interpreter.active) || i18nT('settingsPanels.k_6238bf9a')}
            </span>
          </p>
          <p className="font-mono text-caption text-on-surface-variant/70">
            {i18nT('settingsPanels.k_7f489316')}{health.style_interpreter.candidates!.map((c) => `${asText(c.owner)}(p${c.priority ?? 0})`).join(' · ')}
          </p>
        </div>
      )}

      <div className="space-y-2.5 max-w-[820px]">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 bg-surface-container rounded-cw-md animate-pulse" />)
        ) : plugins.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center gap-2
            border border-dashed border-outline-variant/30 rounded-cw-md">
            <Puzzle className="w-8 h-8 text-on-surface-variant/40" />
            <p className="text-body-sm text-on-surface-variant">{i18nT('settingsPanels.k_6f3f0739')}</p>
            <p className="text-caption text-on-surface-variant/60">{i18nT('settingsPanels.k_b1062c00')}</p>
          </div>
        ) : (
          plugins.map((p, i) => {
            const issues = textList(p.health?.issues);
            const missingDeps = textList(p.health?.missing_dependencies);
            return (
              <div
                key={p.id}
                className={cn(
                  'relative flex items-center gap-4 bg-surface-container border rounded-cw-md px-5 py-4 overflow-hidden transition-all duration-short3 group hover:-translate-y-0.5',
                  p.loaded ? 'border-track-audio/35 hover:shadow-lg hover:shadow-track-audio/5' : 'border-outline-variant/30 opacity-80',
                )}
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <span className={cn(
                  'absolute left-0 top-0 bottom-0 w-1 transition-colors duration-medium2',
                  p.health?.status === 'error' ? 'bg-error' : p.loaded ? 'bg-track-audio' : 'bg-outline-variant/40',
                )} />

                <span className={cn(
                  'w-10 h-10 rounded-cw-sm flex items-center justify-center shrink-0 transition-colors',
                  p.loaded ? 'bg-track-audio/15 text-track-audio' : 'bg-surface-container-high text-on-surface-variant',
                )}>
                  <Puzzle className="w-5 h-5" />
                </span>

                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <p className="font-mono text-body-sm font-semibold text-on-surface truncate">{asText(p.id)}</p>
                    {p.version && <span className="font-mono text-caption text-on-surface-variant shrink-0">v{asText(p.version)}</span>}
                    {p.kind && <span className="text-caption text-on-surface-variant/50 font-mono">{asText(p.kind)}</span>}
                    {p.agents && p.agents.length > 0 && (
                      <span className="font-mono text-caption text-primary/80 shrink-0" title={p.agents.join(', ')}>
                        {p.agents.length} agent{p.agents.length > 1 ? 's' : ''}
                      </span>
                    )}
                    {typeof p.contributions?.length === 'number' && (
                      <span
                        className="font-mono text-caption text-on-surface-variant/70 shrink-0"
                        title={p.contributions.map((c) => `${asText(c.kind)}:${asText(c.id)}`).join('\n')}
                      >
                        {p.contributions.length} {i18nT('settingsPanels.k_b66a4a1b')}
                      </span>
                    )}
                    {p.health?.signed === true && p.health.verified === false && (
                      <span className="font-mono text-caption text-error shrink-0 flex items-center gap-1" title={i18nT('settingsPanels.k_5aa6963b')}>
                        <ShieldCheck className="w-3 h-3" /> {i18nT('settingsPanels.k_9d3b3159')}
                      </span>
                    )}
                    {p.health?.dependency_ok === false && (
                      <span
                        className="font-mono text-caption text-warning shrink-0 flex items-center gap-1"
                        title={i18nT('settingsPanels.k_52f36443', { v0: missingDeps.join(', ') })}
                      >
                        <Link2 className="w-3 h-3" /> {i18nT('settingsPanels.k_3823d8ff')}
                      </span>
                    )}
                    {p.loaded && (p.health?.hooks ?? 0) > 0 && (
                      <span className="font-mono text-caption text-on-surface-variant/60 shrink-0" title={i18nT('settingsPanels.k_2cb12485')}>
                        {p.health!.hooks} hook
                      </span>
                    )}
                    {p.loaded && p.declaredOnly && p.declaredOnly.length > 0 && (
                      <span
                        className="font-mono text-caption text-on-surface-variant/70 shrink-0 flex items-center gap-1"
                        data-testid={`declared-only-${p.id}`}
                        title={i18nT('settingsPanels.k_3d59de5a', { v0: p.declaredOnly.join('\n') })}
                      >
                        <Info className="w-3 h-3" />
                        {p.declaredOnly.length} {i18nT('settingsPanels.k_6ed33937')}
                      </span>
                    )}
                  </div>
                  {p.description && <p className="text-caption text-on-surface-variant truncate mt-0.5">{asText(p.description)}</p>}
                  {issues.length > 0 && (
                    <p className="text-caption text-on-surface-variant/70 mt-0.5 truncate" title={issues.join('；')}>
                      {i18nT('settingsPanels.k_3bd2c577')}{issues.join('；')}
                    </p>
                  )}
                </div>

                <StatusPill ok={p.loaded} label={p.loaded ? 'ACTIVE' : 'OFF'} />

                {p.loaded && (
                  <button
                    type="button"
                    onClick={() => void openConfig(p)}
                    className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
                    title={i18nT('settingsPanels.k_d7d7ce79')}
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void openPreview(p)}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
                  title={i18nT('settingsPanels.k_646b97af')}
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>

                {p.loaded && (
                  <button
                    type="button"
                    onClick={() => void runSelfCheck(p)}
                    disabled={selfCheckBusyId === p.id}
                    className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    title={i18nT('settingsPanels.k_c2d33da8')}
                  >
                    {selfCheckBusyId === p.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void removePlugin(p)}
                  disabled={busyId === p.id}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-error hover:bg-error/10 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                  title={i18nT('settingsPanels.k_5819189b')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => void toggle(p)}
                  disabled={busyId === p.id}
                  className={cn(
                    'relative w-12 h-[26px] rounded-cw-full transition-colors duration-short3 cursor-pointer shrink-0',
                    p.loaded ? 'bg-track-audio' : 'bg-outline-variant/50',
                  )}
                  title={p.loaded ? i18nT('settingsPanels.k_8831b0f9') : i18nT('settingsPanels.k_ee9f46f0')}
                >
                  {busyId === p.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white" />
                  ) : (
                    <span className={cn(
                      'absolute top-[3px] w-5 h-5 rounded-full bg-white shadow transition-all duration-short3 flex items-center justify-center',
                      p.loaded ? 'left-[26px]' : 'left-[3px]',
                    )}>
                      <Power className={cn('w-2.5 h-2.5', p.loaded ? 'text-track-audio' : 'text-on-surface-variant')} />
                    </span>
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>

      {configId && (
        <Modal onClose={closeConfig} title={i18nT('settingsPanels.k_fb7f7dd9', { v0: configId })} maxWidth="max-w-lg">
          {configLoading ? (
            <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-4">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {i18nT('settingsPanels.k_3f90c86b')}
            </div>
          ) : Object.keys(configFields).length === 0 ? (
            <p className="text-label-sm text-on-surface-variant text-center py-4">{i18nT('settingsPanels.k_76d463c1')}</p>
          ) : (
            <>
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
                      onChange={(v) => updateField(key, v)}
                    />
                  </div>
                ))}
              </div>

              {configError && (
                <div className="bg-error/10 border border-error/30 rounded-cw-xs px-3 py-2 text-label-sm text-error whitespace-pre-wrap">{configError}</div>
              )}

              <div className="flex gap-2">
                <Button onClick={() => void saveConfig()} disabled={configSaving} className="flex-1">
                  {configSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {i18nT('settingsPanels.k_817af187')}
                </Button>
                <Button variant="outline" onClick={() => void deleteConfig()} disabled={configSaving} className="flex-1">
                  <Trash2 className="w-4 h-4" />
                  {i18nT('settings.apiUrlDefault')}
                </Button>
              </div>
            </>
          )}
        </Modal>
      )}

      {selfCheck && (
        <Modal
          onClose={() => setSelfCheck(null)}
          title={i18nT('settingsPanels.k_124d161b', { v0: selfCheck.id })}
          icon={<Activity className="w-4 h-4 text-primary" />}
        >
          <pre className="text-caption whitespace-pre-wrap break-words text-on-surface-variant font-mono">
            {selfCheck.text}
          </pre>
        </Modal>
      )}

      {healthOpen && (
        <Modal
          onClose={() => setHealthOpen(false)}
          title={i18nT('settingsPanels.k_9544defb')}
          maxWidth="max-w-2xl"
          icon={<Activity className="w-4 h-4 text-primary" />}
        >
          {!health ? (
            <p className="text-label-sm text-on-surface-variant py-4">{i18nT('settingsPanels.k_f35da9ec')}</p>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <Stat label={i18nT('settingsPanels.k_c9ac2f0e')} value={(asText(health.overall) || 'UNKNOWN').toUpperCase()} />
                <Stat label={i18nT('settingsPanels.k_789c08c6')} value={String(health.plugins?.length ?? 0)} />
                <Stat label={i18nT('settingsPanels.k_a29e2f5f')} value={String(health.errors_total ?? 0)} />
              </div>
              <div className="space-y-2">
                {(health.plugins ?? []).map((h) => {
                  const statusStr = asText(h.status) || 'unknown';
                  const hIssues = textList(h.issues);
                  const hMissing = textList(h.missing_dependencies);
                  return (
                    <div key={asText(h.plugin_id)} className="bg-surface rounded-cw-xs border border-outline-variant/20 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-label-sm text-on-surface">{asText(h.plugin_id)}</span>
                        {h.version && <span className="font-mono text-caption text-on-surface-variant">v{asText(h.version)}</span>}
                        <span className={cn(
                          'font-mono text-caption px-1.5 rounded-cw-xs',
                          statusStr === 'ok' ? 'bg-track-audio/15 text-track-audio'
                            : statusStr === 'error' ? 'bg-error/15 text-error' : 'bg-warning/15 text-warning',
                        )}>
                          {statusStr.toUpperCase()}
                        </span>
                        <span className="font-mono text-caption text-on-surface-variant/70 ml-auto">
                          {h.hooks ?? 0} hook · {h.agents ?? 0} agent
                          {h.signed === null || h.signed === undefined ? '' : h.signed ? (h.verified ? i18nT('settingsPanels.k_6e03ef49') : i18nT('settingsPanels.k_4db37026')) : i18nT('settingsPanels.k_1308ff44')}
                          {h.dependency_ok === null || h.dependency_ok === undefined ? '' : h.dependency_ok ? i18nT('settingsPanels.k_76269e76') : i18nT('settingsPanels.k_b2645cdc')}
                        </span>
                      </div>
                      {hIssues.length > 0 && (
                        <p className="text-caption text-on-surface-variant/70 mt-1">· {hIssues.join('；')}</p>
                      )}
                      {hMissing.length > 0 && (
                        <p className="font-mono text-caption text-warning/80 mt-0.5">
                          {i18nT('settingsPanels.k_fd8ec211')}{hMissing.join(', ')}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
              {health.style_interpreter && (
                <p className="font-mono text-caption text-on-surface-variant/70">
                  {i18nT('settingsPanels.k_035cb2a6')}{asText(health.style_interpreter.active) || i18nT('settingsPanels.k_6238bf9a')}
                </p>
              )}
            </div>
          )}
        </Modal>
      )}

      {promptSymsOpen && (
        <Modal
          onClose={() => setPromptSymsOpen(false)}
          title={i18nT('settingsPanels.k_bd96b833')}
          maxWidth="max-w-2xl"
          icon={<FileText className="w-4 h-4 text-primary" />}
        >
          {promptSymsLoading ? (
            <p className="text-caption text-on-surface-variant">{i18nT('common.loading')}</p>
          ) : !promptSyms ? (
            <p className="text-caption text-error">{i18nT('settingsPanels.k_24c070c2')}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3 mb-3 font-mono text-caption text-on-surface-variant">
                <span>{i18nT('settingsPanels.k_cec3d5c5')} {(promptSyms.constants ?? []).length}</span>
                <span>builder {(promptSyms.builders ?? []).length}</span>
                <span>{i18nT('settingsPanels.k_7db43d45')} {[...(promptSyms.constants ?? []), ...(promptSyms.builders ?? [])].filter((s) => s.wired).length}</span>
                <span>{i18nT('settingsPanels.k_54c34bc5')} {[...(promptSyms.constants ?? []), ...(promptSyms.builders ?? [])].filter((s) => s.override).length}</span>
              </div>
              <p className="text-caption text-on-surface-variant/70 mb-3">
                {i18nT('settingsPanels.k_d27cb2d4')} <code className="font-mono">clipwright/prompts.py</code>{i18nT('settingsPanels.k_f0f23aee')} <b>{i18nT('settingsPanels.k_2b9978b0')}</b>{i18nT('settingsPanels.k_98d77975')}
              </p>
              {(['constants', 'builders'] as const).map((group) => (
                <div key={group} className="mb-4">
                  <p className="text-label-sm text-on-surface-variant mb-1.5">
                    {group === 'constants' ? i18nT('settingsPanels.k_cec3d5c5') : 'builder'}
                  </p>
                  <div className="max-h-64 overflow-auto space-y-1">
                    {(promptSyms[group] ?? []).map((s) => (
                      <div key={asText(s.name)} className="flex items-start gap-2 text-caption">
                        <span className={cn(
                          'shrink-0 w-1.5 h-1.5 rounded-full mt-1.5',
                          s.wired ? 'bg-track-audio' : 'bg-on-surface-variant/40',
                        )} />
                        <span className="font-mono text-on-surface break-all">{asText(s.name)}</span>
                        {s.override && (
                          <span className="shrink-0 px-1.5 rounded bg-primary-container text-on-primary-container font-mono">
                            {asText(s.override.plugin_id)}
                          </span>
                        )}
                        {!s.wired && (
                          <span className="shrink-0 text-on-surface-variant/60">{i18nT('settingsPanels.k_0d816c5b')}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {(promptSyms.errors?.length ?? 0) > 0 && (
                <div className="mt-3 border-t border-outline-variant/30 pt-2">
                  <p className="text-label-sm text-error mb-1">{i18nT('settingsPanels.k_06d8fc76')}</p>
                  {promptSyms.errors!.slice(-8).map((e, i) => (
                    <p key={i} className="font-mono text-caption text-error/80 break-all">
                      {e.plugin_id ? `[${asText(e.plugin_id)}] ` : ''}{asText(e.problem)}
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
        </Modal>
      )}

      {contribOpen && (
        <Modal
          onClose={() => setContribOpen(false)}
          title={i18nT('settingsPanels.k_92fad1f6')}
          maxWidth="max-w-2xl"
          icon={<GitBranch className="w-4 h-4 text-primary" />}
        >
          <div className="flex items-center gap-2 mb-3">
            <span className="text-caption text-on-surface-variant">{i18nT('settingsPanels.k_3ddc5afe')}</span>
            <input
              value={contribOwner}
              onChange={(e) => setContribOwner(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void loadContributions(contribOwner); }}
              placeholder={i18nT('settingsPanels.k_1f746ec5')}
              className="flex-1 bg-surface rounded-cw-xs px-2.5 py-1.5 text-label-sm font-mono text-on-surface
                outline-none border border-outline-variant/30 focus:border-primary"
            />
            <Button size="sm" variant="outline" onClick={() => void loadContributions(contribOwner)} disabled={contribLoading}>
              <RefreshCw className={cn('w-3.5 h-3.5', contribLoading && 'animate-spin')} /> {i18nT('settingsPanels.k_711363c4')}
            </Button>
          </div>
          {contribLoading ? (
            <p className="text-label-sm text-on-surface-variant py-4">{i18nT('settingsPanels.k_0985f7ba')}</p>
          ) : contributions.length === 0 ? (
            <p className="text-label-sm text-on-surface-variant/70 text-center py-6">{i18nT('settingsPanels.k_419f53be')}</p>
          ) : (
            <ul className="space-y-1.5 max-h-[55vh] overflow-y-auto">
              {contributions.map((c, i) => (
                <li
                  key={`${asText(c.kind)}:${asText(c.id)}:${i}`}
                  className="flex items-center gap-2 bg-surface rounded-cw-xs border border-outline-variant/20 px-3 py-1.5"
                >
                  <span className="font-mono text-caption text-primary shrink-0">{asText(c.kind)}</span>
                  <span className="font-mono text-label-sm text-on-surface truncate flex-1">
                    {asText(c.title) || asText(c.id)}
                  </span>
                  {c.slot && <span className="font-mono text-caption text-on-surface-variant/60 shrink-0">{asText(c.slot)}</span>}
                  <span className="font-mono text-caption text-on-surface-variant shrink-0">{asText(c.owner)}</span>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}

      {errorsOpen && (
        <Modal
          onClose={() => setErrorsOpen(false)}
          title={i18nT('settingsPanels.k_692ac964')}
          maxWidth="max-w-lg"
          icon={<AlertTriangle className="w-4 h-4 text-warning" />}
          headerExtra={(
            <Button size="sm" variant="outline" onClick={() => void clearErrors()} disabled={pluginErrors.length === 0}>
              <Trash2 className="w-3.5 h-3.5" /> {i18nT('common.clear')}
            </Button>
          )}
        >
          {errorsLoading ? (
            <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-4">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {i18nT('settingsPanels.k_413bba9d')}
            </div>
          ) : pluginErrors.length === 0 ? (
            <p className="text-label-sm text-on-surface-variant/70 text-center py-6">{i18nT('settingsPanels.k_a6863d7f')}</p>
          ) : (
            <ul className="space-y-2">
              {pluginErrors.map((e, i) => (
                <li key={i} className="bg-surface rounded-cw-xs border border-error/20 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-label-sm text-on-surface">{asText(e.plugin_id)}</span>
                    <span className="text-caption font-mono text-error/80">{asText(e.phase)}</span>
                    <span className="text-caption text-on-surface-variant/50 font-mono ml-auto">
                      {typeof e.ts === 'number' ? new Date(e.ts * 1000).toLocaleTimeString() : ''}
                    </span>
                  </div>
                  <p className="text-label-sm text-on-surface mt-1">{asText(e.message)}</p>
                  {e.details && <p className="text-caption text-on-surface-variant/60 font-mono mt-1 break-all">{asText(e.details)}</p>}
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}

      {previewId && (
        <Modal
          onClose={() => { previewGenRef.current += 1; setPreviewId(null); }}
          title={i18nT('settingsPanels.k_80fcf6fc', { v0: previewId })}
          maxWidth="max-w-md"
          icon={<Box className="w-4 h-4 text-primary" />}
        >
          {previewLoading ? (
            <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-4">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {i18nT('settingsPanels.k_a6e0b3c6')}
            </div>
          ) : previewError ? (
            <p className="text-label-sm text-error py-4">{previewError}</p>
          ) : previewLayout ? (
            <div className="bg-surface rounded-cw-sm border border-outline-variant/20 p-3">
              <PluginLayoutRenderer layout={previewLayout} readOnly />
            </div>
          ) : null}
        </Modal>
      )}
    </>
  );
}

/** 统一的弹层外壳 */
function Modal({ title, icon, children, onClose, maxWidth = 'max-w-lg', headerExtra }: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  onClose: () => void;
  maxWidth?: string;
  headerExtra?: React.ReactNode;
}) {
  useTranslation();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        className={cn('w-full max-h-[85vh] overflow-y-auto bg-surface-container border border-outline-variant/40 rounded-cw-lg p-5 space-y-4 shadow-xl', maxWidth)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-title-sm font-semibold text-on-surface">
            {icon}{title}
          </h2>
          <div className="flex items-center gap-1">
            {headerExtra}
            <button onClick={onClose} className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  useTranslation();
  return (
    <div className="bg-surface rounded-cw-xs border border-outline-variant/20 px-3 py-2">
      <p className="font-mono text-title-sm text-on-surface">{asText(value)}</p>
      <p className="text-caption text-on-surface-variant">{label}</p>
    </div>
  );
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  useTranslation();
  return (
    <span className={cn(
      'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-cw-full font-mono text-caption border shrink-0',
      ok ? 'bg-track-audio/10 text-track-audio border-track-audio/30' : 'bg-surface-container-high text-on-surface-variant border-outline-variant/30',
    )}>
      <i className={cn('w-1.5 h-1.5 rounded-full', ok ? 'bg-track-audio animate-pulse' : 'bg-outline-variant')} />
      {label}
    </span>
  );
}

/** 安全转义 YAML 双引号标量（P5：覆盖 \\ / \" / \\n / \\r / \\t） */
export function yamlDoubleQuote(value: unknown): string {
  const s = typeof value === 'string' ? value : asText(value);
  return `"${s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')}"`;
}

/** P5：安全的插件配置 YAML 序列化（过滤 undefined、正确转义多行与反斜杠）。 */
export function buildConfigYaml(fields: Record<string, PluginConfigField>): string | null {
  const entries = Object.entries(fields).filter(([, f]) => f !== undefined && f !== null);
  if (entries.length === 0) return null;
  const lines = ['fields:'];
  for (const [key, f] of entries) {
    lines.push(`  ${key}:`);
    lines.push(`    type: ${f.type || 'string'}`);
    lines.push(`    label: ${yamlDoubleQuote(f.label ?? key)}`);
    if (f.description) lines.push(`    description: ${yamlDoubleQuote(f.description)}`);
    // P1-10：secret 标记必须透传——丢失后后端不再加密该字段
    if (f.secret) lines.push('    secret: true');
    if (f.type === 'string') {
      lines.push(`    value: ${yamlDoubleQuote(f.value ?? '')}`);
    } else if (f.type === 'int' || f.type === 'float') {
      const num = typeof f.value === 'number' && Number.isFinite(f.value)
        ? f.value
        : (f.type === 'int' ? 0 : 0.0);
      lines.push(`    value: ${num}`);
    } else if (f.type === 'bool') {
      lines.push(`    value: ${f.value ? 'true' : 'false'}`);
    } else {
      const jsonVal = f.value === undefined ? 'null' : JSON.stringify(f.value);
      lines.push(`    value: ${jsonVal ?? 'null'}`);
    }
  }
  return lines.join('\n');
}
