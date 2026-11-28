import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { pluginApi } from '@/services/api';
import { getApiClient } from '@/services/api/client';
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
 * PluginsPanel — 插件管理的**唯一实现**，覆盖 `/settings/plugins` 的全部能力。
 *
 * 之前有两处插件界面：独立管理页（完整）与首页「插件」tab（只列出名字，不能启停、
 * 看不到配置与错误）。两套实现意味着两套能力，用户在首页看到插件却什么都做不了。
 * 现在首页与管理页都渲染本组件。
 *
 * 覆盖的能力（全部对应真实端点）：
 * - 加载/卸载与**启停持久化**（enable/disable）、全部加载（load-all）、卸载删除
 * - 运行时配置读取/保存/恢复默认（含 secret 掩码的诚实提示）
 * - 插件 UI 定义预览（新旧两种 ui.json 形态都接受）
 * - 错误通道（读取 + 清空）
 * - **健康聚合**（P10）：overall / 每插件 issues / 签名校验 / 依赖 / Hook·Agent 计数 /
 *   风格解释器活跃 owner——这些「装了但没生效」的原因以前根本看不到
 * - **贡献清单**（A-6/D-1）：谁注册了什么（kind:id → owner），支持按 owner 过滤
 */
export function PluginsPanel() {
  useTranslation();
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingAll, setLoadingAll] = useState(false);

  const [health, setHealth] = useState<PluginHealthResponse | null>(null);

  const [configId, setConfigId] = useState<string | null>(null);
  const [configFields, setConfigFields] = useState<Record<string, PluginConfigField>>({});
  const [configLoading, setConfigLoading] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  // 插件自检（PRD F11）：调用插件约定的 `<id>_doctor` 能力，把"目录填错在哪"
  // 直接显示在管理页，而不是等运行到工具时才报错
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
  // B5-T7：提示词符号清单与来源（插件覆盖了哪些符号 / 哪些还没接线）
  const [promptSymsOpen, setPromptSymsOpen] = useState(false);
  const [promptSyms, setPromptSyms] = useState<PluginPromptSymbolsResponse | null>(null);
  const [promptSymsLoading, setPromptSymsLoading] = useState(false);

  const loadErrors = async () => {
    setErrorsLoading(true);
    try {
      setPluginErrors(await pluginApi.errors(100));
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
    } catch { /* offline */ }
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
    setPreviewId(p.id);
    setPreviewLayout(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const ui = await pluginApi.getUI(p.id);
      // 兼容两种响应形态：旧格式顶层 widgets；新格式 slots[].layout.widgets
      const legacyWidgets = Array.isArray(ui?.widgets) ? ui!.widgets : [];
      const slotWidgets = ui?.slots?.flatMap((s) => s.layout?.widgets ?? []) ?? [];
      const widgets = legacyWidgets.length > 0 ? legacyWidgets : slotWidgets;
      if (widgets.length > 0) {
        setPreviewLayout({ title: ui?.title ?? ui?.slots?.[0]?.title ?? i18nT('settingsPanels.k_dd195ecf'), widgets } as UILayout);
      } else {
        setPreviewError(i18nT('settingsPanels.k_8beedd02'));
      }
    } catch (e: unknown) {
      setPreviewError(e instanceof Error ? e.message : i18nT('settingsPanels.k_5d6c5650'));
    } finally {
      setPreviewLoading(false);
    }
  };

  const runSelfCheck = async (p: PluginItem) => {
    setBusyId(p.id);
    try {
      const { data } = await getApiClient().post('/api/tool/execute', {
        name: `${p.id}_doctor`,
        params: {},
      });
      const out = (data as { output?: Record<string, unknown> })?.output ?? {};
      const available = Boolean(out.available);
      const layout = String(
        (out.layout ?? (out.paths as Record<string, unknown> | undefined)?.layout) ?? '',
      );
      const lines = [
        i18nT('settingsPanels.k_4d2dc3e9', { v0: p.id }),
        i18nT('residual.probeResultText', { v0: available ? i18nT('settingsPanels.k_e91365cf') : i18nT('settingsPanels.k_beff4a1c') }),
        layout ? i18nT('settingsPanels.k_70415414', { v0: layout }) : '',
        out.error ? i18nT('settingsPanels.k_3d60a8de', { v0: String(out.error) }) : '',
        out.layouts ? i18nT('settingsPanels.k_1aa623d6', { v0: Object.keys(out.layouts as object).length }) : '',
        out.kinds ? i18nT('settingsPanels.k_3d51a2da', { v0: (out.kinds as unknown[]).length }) : '',
        out.audit_rules ? i18nT('settingsPanels.k_5009568f', { v0: (out.audit_rules as unknown[]).length }) : '',
      ].filter(Boolean);
      setSelfCheck({ id: p.id, text: lines.join('\n') });
    } catch (e: unknown) {
      const detail = e as {
        response?: { data?: { detail?: unknown } };
        message?: string;
      };
      setSelfCheck({
        id: p.id,
        text: [
          i18nT('settingsPanels.k_4d2dc3e9', { v0: p.id }),
          i18nT('settingsPanels.k_4889eb15'),
          String(detail?.response?.data?.detail ?? detail?.message ?? e),
        ].join('\n'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const [loaded, discovered, healthRes] = await Promise.allSettled([
        pluginApi.list(),
        pluginApi.discover(),
        pluginApi.health(),
      ]);
      const loadedList = loaded.status === 'fulfilled' ? normalizePluginList(loaded.value) : [];
      const discoveredIds = discovered.status === 'fulfilled' ? (discovered.value as string[]) : [];
      // 合并：已加载的 + 发现但未加载的
      const loadedIds = new Set(loadedList.map((p) => p.id));
      const unloadedPlugins: PluginItem[] = discoveredIds
        .filter((id) => !loadedIds.has(id))
        .map((id) => ({ id, name: id, kind: 'capability', loaded: false, description: i18nT('settingsPanels.k_43e203c1') }));
      const merged = [...loadedList, ...unloadedPlugins];
      const healthData = healthRes.status === 'fulfilled' ? healthRes.value : null;
      setHealth(healthData);
      setPlugins(attachPluginHealth(merged, healthData?.plugins));
    } catch {
      setPlugins([]);
      setHealth(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const toggle = async (p: PluginItem) => {
    setBusyId(p.id);
    try {
      // PL-04：不再无条件翻转开关。后端 /enable 失败会 502 并回退禁用态，
      // 成功响应也必须带 enabled=true；随后以服务端实际列表为准刷新，
      // 避免"本地显示 ACTIVE 但服务端其实没加载"。
      if (p.loaded) {
        const res = await pluginApi.disable(p.id) as { status?: string; enabled?: string | boolean } | null;
        if (!res || (res.status && res.status !== 'ok')) {
          throw new Error(i18nT('settingsPanels.k_63db5cb5'));
        }
      } else {
        const res = await pluginApi.enable(p.id) as { status?: string; enabled?: string | boolean } | null;
        // 后端 /enable 成功返回 {status:'ok', enabled:'true'}；旧版本/测试桩可能
        // 只给 status。显式 enabled=false 才算失败，缺省按 status 判定。
        const explicitlyDisabled = res?.enabled === false || res?.enabled === 'false';
        if (!res || (res.status && res.status !== 'ok') || explicitlyDisabled) {
          throw new Error(i18nT('settingsPanels.k_882033f2'));
        }
      }
      // B8：插件启停必须失效前端 Slot 缓存，否则已挂载的宿主 Slot 仍显示
      // 旧贡献（G7「禁用后 UI 同步消失」此前只在测试里成立）
      invalidatePluginSlots();
      await load();
    } catch (e) {
      const anyE = e as { response?: { data?: { detail?: string } }; code?: string };
      const isNetwork = anyE?.code === 'ERR_NETWORK' || anyE?.code === 'ECONNABORTED';
      toast(isNetwork ? i18nT('settingsPanels.k_57a18800') : (anyE?.response?.data?.detail ?? i18nT('settingsPanels.k_7ca55f4c')), 'error');
    }
    setBusyId(null);
  };

  const loadAll = async () => {
    setLoadingAll(true);
    try {
      await pluginApi.loadAll();
      // C4：批量加载会改变贡献清单——失效前端 Slot 缓存，避免旧贡献残留。
      invalidatePluginSlots();
      await load(); // 批C：以服务端实际加载状态刷新列表（此前无条件全标 loaded）
    } catch {
      toast(i18nT('settingsPanels.k_63b78344'), 'error');
    }
    setLoadingAll(false);
  };

  /** B1/C4：卸载并清除插件数据（后端 DELETE 只清 PluginData，不删除安装目录），需要确认。 */
  const removePlugin = async (p: PluginItem) => {
    if (!window.confirm(i18nT('settingsPanels.k_6103b5e6', { v0: p.name }))) return;
    setBusyId(p.id);
    try {
      await pluginApi.remove(p.id);
      invalidatePluginSlots();
      await load();
      toast(i18nT('settingsPanels.k_4ddd42c8', { v0: p.id }));
    } catch (e) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast(detail ?? i18nT('settingsPanels.k_4ca89ab0'), 'error');
    }
    setBusyId(null);
  };

  const openConfig = async (p: PluginItem) => {
    setConfigId(p.id);
    setConfigFields({});
    setConfigError(null);
    setConfigLoading(true);
    try {
      const cfg = await pluginApi.getConfig(p.id) as unknown as PluginConfigResponse;
      setConfigFields(cfg.fields || {});
    } catch (e: unknown) {
      setConfigError(e instanceof Error ? e.message : i18nT('settingsPanels.k_fc8bd476'));
    } finally {
      setConfigLoading(false);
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
    // P1-10：secret 字段回显掩码、原样回传即「保留旧值」（后端 put_plugin_config 会
    // 用已存明文还原含 `****` 的提交值）。旧实现在这里弹「会把掩码存成密钥」的确认框，
    // 与后端实际行为相反；这里只做一次可读提示，不再伪造风险。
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
      closeConfig();
    } catch (e: unknown) {
      const resp = (e as { response?: { status?: number; data?: { detail?: { message?: string; errors?: string[] } | string } } }).response;
      if (resp?.status === 400) {
        const detail = resp.data?.detail;
        const errors = typeof detail === 'object' && detail !== null
          ? (detail as { errors?: string[] }).errors?.join('\n') || (detail as { message?: string }).message
          : String(detail || '');
        setConfigError(i18nT('settingsPanels.k_cb6bc2ba', { v0: errors }));
      } else {
        setConfigError(e instanceof Error ? e.message : i18nT('settingsPanels.k_40525a73'));
      }
    } finally {
      setConfigSaving(false);
    }
  };

  const deleteConfig = async () => {
    if (!configId) return;
    setConfigSaving(true);
    setConfigError(null);
    try {
      await pluginApi.deleteConfig(configId);
      const cfg = await pluginApi.getConfig(configId) as unknown as PluginConfigResponse;
      setConfigFields(cfg.fields || {});
    } catch (e: unknown) {
      setConfigError(e instanceof Error ? e.message : i18nT('settingsPanels.k_8b4dc9f1'));
    } finally {
      setConfigSaving(false);
    }
  };

  const closeConfig = () => {
    setConfigId(null);
    setConfigFields({});
    setConfigError(null);
  };

  const loadedCount = plugins.filter((p) => p.loaded).length;
  const overall = health?.overall ?? '';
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
                {health.errors_total > 0 && i18nT('settingsPanels.k_e3ceeb7a', { v0: health.errors_total })}
                {typeof health.prompts_registered === 'number' && ` · ${health.prompts_registered} prompt`}
              </>
            )}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} /> {i18nT('common.refresh')} </Button>
        <Button size="sm" variant="outline" onClick={() => { setHealthOpen(true); void load(); }}>
          <Activity className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_e0b10019')} </Button>
        <Button size="sm" variant="outline" onClick={() => { setContribOpen(true); void loadContributions(contribOwner); }}>
          <GitBranch className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_aad4c18a')} </Button>
        <Button size="sm" variant="outline" onClick={() => { setErrorsOpen(true); loadErrors(); }}>
          <AlertTriangle className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_179a984d')} </Button>
        <Button size="sm" variant="outline" onClick={() => { setPromptSymsOpen(true); void loadPromptSymbols(); }}>
          <FileText className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_839198f5')} </Button>
        <Button size="sm" onClick={loadAll} disabled={loadingAll}>
          {loadingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />} {i18nT('settingsPanels.k_46889152')} </Button>
      </div>

      {/* C3：风格解释器是多注册按 priority 取活跃项——不显示出来，装了第二个插件
          也不知道自己没生效 */}
      {health?.style_interpreter && (health.style_interpreter.candidates?.length ?? 0) > 0 && (
        <div className="mb-5 max-w-[820px] bg-surface-container border border-outline-variant/30 rounded-cw-sm px-4 py-3">
          <p className="flex items-center gap-1.5 text-label-sm text-on-surface-variant mb-1">
            <Wand2 className="w-3.5 h-3.5 text-primary" /> {i18nT('settingsPanels.k_990e6caa')} <span className="font-mono text-caption">
              {i18nT('settingsPanels.k_bba105af')}{health.style_interpreter.active || i18nT('settingsPanels.k_6238bf9a')}
            </span>
          </p>
          <p className="font-mono text-caption text-on-surface-variant/70">
            {i18nT('settingsPanels.k_7f489316')}{health.style_interpreter.candidates!.map((c) => `${c.owner}(p${c.priority})`).join(' · ')}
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
          plugins.map((p, i) => (
            <div key={p.id}
              className={cn('relative flex items-center gap-4 bg-surface-container border rounded-cw-md px-5 py-4 overflow-hidden transition-all duration-short3 group hover:-translate-y-0.5',
                p.loaded ? 'border-track-audio/35 hover:shadow-lg hover:shadow-track-audio/5' : 'border-outline-variant/30 opacity-80')}
              style={{ animationDelay: `${i * 40}ms` }}>
              <span className={cn('absolute left-0 top-0 bottom-0 w-1 transition-colors duration-medium2',
                p.health?.status === 'error' ? 'bg-error'
                  : p.loaded ? 'bg-track-audio' : 'bg-outline-variant/40')} />

              <span className={cn('w-10 h-10 rounded-cw-sm flex items-center justify-center shrink-0 transition-colors',
                p.loaded ? 'bg-track-audio/15 text-track-audio' : 'bg-surface-container-high text-on-surface-variant')}>
                <Puzzle className="w-5 h-5" />
              </span>

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <p className="font-mono text-body-sm font-semibold text-on-surface truncate">{asText(p.id)}</p>
                  {p.version && <span className="font-mono text-caption text-on-surface-variant shrink-0">v{p.version}</span>}
                  {p.kind && <span className="text-caption text-on-surface-variant/50 font-mono">{p.kind}</span>}
                  {p.agents && p.agents.length > 0 && (
                    <span className="font-mono text-caption text-primary/80 shrink-0"
                      title={p.agents.join(', ')}>
                      {p.agents.length} agent{p.agents.length > 1 ? 's' : ''}
                    </span>
                  )}
                  {/* B2：贡献计数 + 零贡献/声明未注册告警（P12 后端字段落地到界面） */}
                  {typeof p.contributions?.length === 'number' && (
                    <span className="font-mono text-caption text-on-surface-variant/70 shrink-0"
                      title={p.contributions.map((c) => `${c.kind}:${c.id}`).join('\n')}>
                      {p.contributions.length} {i18nT('settingsPanels.k_b66a4a1b')} </span>
                  )}
                  {/* P10：健康聚合里的签名与依赖状态 */}
                  {p.health?.signed === true && p.health.verified === false && (
                    <span className="font-mono text-caption text-error shrink-0 flex items-center gap-1"
                      title={i18nT('settingsPanels.k_5aa6963b')}>
                      <ShieldCheck className="w-3 h-3" /> {i18nT('settingsPanels.k_9d3b3159')} </span>
                  )}
                  {p.health?.dependency_ok === false && (
                    <span className="font-mono text-caption text-warning shrink-0 flex items-center gap-1"
                      title={i18nT('settingsPanels.k_52f36443', { v0: textList(p.health.missing_dependencies).join(', ') })}>
                      <Link2 className="w-3 h-3" /> {i18nT('settingsPanels.k_3823d8ff')} </span>
                  )}
                  {p.loaded && (p.health?.hooks ?? 0) > 0 && (
                    <span className="font-mono text-caption text-on-surface-variant/60 shrink-0"
                      title={i18nT('settingsPanels.k_2cb12485')}>
                      {p.health!.hooks} hook
                    </span>
                  )}
                  {/* C4：declared_only 可能是正常的未配置可选能力，用中性信息样式，
                      不再用红色错误 + AlertTriangle 误报「插件损坏」。 */}
                  {p.loaded && p.declaredOnly && p.declaredOnly.length > 0 && (
                    <span className="font-mono text-caption text-on-surface-variant/70 shrink-0 flex items-center gap-1"
                      data-testid={`declared-only-${p.id}`}
                      title={i18nT('settingsPanels.k_3d59de5a', { v0: p.declaredOnly.join('\n') })}>
                      <Info className="w-3 h-3" />
                      {p.declaredOnly.length} {i18nT('settingsPanels.k_6ed33937')} </span>
                  )}
                </div>
                {p.description && <p className="text-caption text-on-surface-variant truncate mt-0.5">{asText(p.description)}</p>}
                {p.health && p.health.issues.length > 0 && (
                  <p className="text-caption text-on-surface-variant/70 mt-0.5 truncate"
                    title={textList(p.health.issues).join('；')}>
                    {i18nT('settingsPanels.k_3bd2c577')}{textList(p.health.issues).join('；')}
                  </p>
                )}
              </div>

              <StatusPill ok={p.loaded} label={p.loaded ? 'ACTIVE' : 'OFF'} />

              {p.loaded && (
                <button onClick={() => openConfig(p)}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
                  title={i18nT('settingsPanels.k_d7d7ce79')}>
                  <Settings className="w-3.5 h-3.5" />
                </button>
              )}

              <button onClick={() => openPreview(p)}
                className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
                title={i18nT('settingsPanels.k_646b97af')}>
                <Eye className="w-3.5 h-3.5" />
              </button>

              {p.loaded && (
                <button onClick={() => void runSelfCheck(p)} disabled={busyId === p.id}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
                  title={i18nT('settingsPanels.k_c2d33da8')}>
                  {busyId === p.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                </button>
              )}

              <button onClick={() => removePlugin(p)} disabled={busyId === p.id}
                className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-error hover:bg-error/10 transition-colors cursor-pointer shrink-0"
                title={i18nT('settingsPanels.k_5819189b')}>
                <Trash2 className="w-3.5 h-3.5" />
              </button>

              <button onClick={() => toggle(p)} disabled={busyId === p.id}
                className={cn('relative w-12 h-[26px] rounded-cw-full transition-colors duration-short3 cursor-pointer shrink-0',
                  p.loaded ? 'bg-track-audio' : 'bg-outline-variant/50')}
                title={p.loaded ? i18nT('settingsPanels.k_8831b0f9') : i18nT('settingsPanels.k_ee9f46f0')}>
                {busyId === p.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white" />
                ) : (
                  <span className={cn('absolute top-[3px] w-5 h-5 rounded-full bg-white shadow transition-all duration-short3 flex items-center justify-center',
                    p.loaded ? 'left-[26px]' : 'left-[3px]')}>
                    <Power className={cn('w-2.5 h-2.5', p.loaded ? 'text-track-audio' : 'text-on-surface-variant')} />
                  </span>
                )}
              </button>
            </div>
          ))
        )}
      </div>

      {configId && (
        <Modal onClose={closeConfig} title={i18nT('settingsPanels.k_fb7f7dd9', { v0: configId })} maxWidth="max-w-lg">
          {configLoading ? (
            <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-4">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {i18nT('settingsPanels.k_3f90c86b')} </div>
          ) : Object.keys(configFields).length === 0 ? (
            <p className="text-label-sm text-on-surface-variant text-center py-4">{i18nT('settingsPanels.k_76d463c1')}</p>
          ) : (
            <>
              <div className="space-y-3">
                {Object.entries(configFields).map(([key, field]) => (
                  <div key={key}>
                    <label className="block text-label font-medium text-on-surface-variant mb-1">
                      {field.label || key}
                      {field.description && (
                        <span className="block text-caption text-on-surface-variant/60 font-normal mt-0.5">{field.description}</span>
                      )}
                      {field.secret && (
                        <span className="block text-caption text-on-surface-variant/60 font-normal mt-0.5">
                          {i18nT('settingsPanels.k_c5bd3975')} </span>
                      )}
                    </label>
                    <ConfigValueInput
                      type={field.type}
                      value={field.value}
                      onChange={(v) => updateField(key, v)}
                    />
                  </div>
                ))}
              </div>

              {configError && (
                <div className="bg-error/10 border border-error/30 rounded-cw-xs px-3 py-2 text-label-sm text-error whitespace-pre-wrap">{configError}</div>
              )}

              <div className="flex gap-2">
                <Button onClick={saveConfig} disabled={configSaving} className="flex-1">
                  {configSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {i18nT('settingsPanels.k_817af187')} </Button>
                <Button variant="outline" onClick={deleteConfig} disabled={configSaving} className="flex-1">
                  <Trash2 className="w-4 h-4" />
                  {i18nT('settings.apiUrlDefault')} </Button>
              </div>
            </>
          )}
        </Modal>
      )}

      {selfCheck && (
        <Modal onClose={() => setSelfCheck(null)} title={i18nT('settingsPanels.k_124d161b', { v0: selfCheck.id })}
          icon={<Activity className="w-4 h-4 text-primary" />}>
          <pre className="text-caption whitespace-pre-wrap break-words text-on-surface-variant font-mono">
            {selfCheck.text}
          </pre>
        </Modal>
      )}

      {healthOpen && (
        <Modal onClose={() => setHealthOpen(false)} title={i18nT('settingsPanels.k_9544defb')} maxWidth="max-w-2xl"
          icon={<Activity className="w-4 h-4 text-primary" />}>
          {!health ? (
            <p className="text-label-sm text-on-surface-variant py-4">{i18nT('settingsPanels.k_f35da9ec')}</p>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <Stat label={i18nT('settingsPanels.k_c9ac2f0e')} value={health.overall.toUpperCase()} />
                <Stat label={i18nT('settingsPanels.k_789c08c6')} value={String(health.plugins.length)} />
                <Stat label={i18nT('settingsPanels.k_a29e2f5f')} value={String(health.errors_total)} />
              </div>
              <div className="space-y-2">
                {health.plugins.map((h) => (
                  <div key={h.plugin_id} className="bg-surface rounded-cw-xs border border-outline-variant/20 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-label-sm text-on-surface">{asText(h.plugin_id)}</span>
                      {h.version && <span className="font-mono text-caption text-on-surface-variant">v{asText(h.version)}</span>}
                      <span className={cn('font-mono text-caption px-1.5 rounded-cw-xs',
                        h.status === 'ok' ? 'bg-track-audio/15 text-track-audio'
                          : h.status === 'error' ? 'bg-error/15 text-error' : 'bg-warning/15 text-warning')}>
                        {h.status.toUpperCase()}
                      </span>
                      <span className="font-mono text-caption text-on-surface-variant/70 ml-auto">
                        {h.hooks} hook · {h.agents} agent
                        {h.signed === null ? '' : h.signed ? (h.verified ? i18nT('settingsPanels.k_6e03ef49') : i18nT('settingsPanels.k_4db37026')) : i18nT('settingsPanels.k_1308ff44')}
                        {h.dependency_ok === null ? '' : h.dependency_ok ? i18nT('settingsPanels.k_76269e76') : i18nT('settingsPanels.k_b2645cdc')}
                      </span>
                    </div>
                    {h.issues.length > 0 && (
                      <p className="text-caption text-on-surface-variant/70 mt-1">· {textList(h.issues).join('；')}</p>
                    )}
                    {h.missing_dependencies.length > 0 && (
                      <p className="font-mono text-caption text-warning/80 mt-0.5">
                        {i18nT('settingsPanels.k_fd8ec211')}{textList(h.missing_dependencies).join(', ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              {health.style_interpreter && (
                <p className="font-mono text-caption text-on-surface-variant/70">
                  {i18nT('settingsPanels.k_035cb2a6')}{health.style_interpreter.active || i18nT('settingsPanels.k_6238bf9a')}
                </p>
              )}
            </div>
          )}
        </Modal>
      )}

      {promptSymsOpen && (
        <Modal onClose={() => setPromptSymsOpen(false)} title={i18nT('settingsPanels.k_bd96b833')} maxWidth="max-w-2xl"
          icon={<FileText className="w-4 h-4 text-primary" />}>
          {promptSymsLoading ? (
            <p className="text-caption text-on-surface-variant">{i18nT('common.loading')}</p>
          ) : !promptSyms ? (
            <p className="text-caption text-error">{i18nT('settingsPanels.k_24c070c2')}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3 mb-3 font-mono text-caption text-on-surface-variant">
                <span>{i18nT('settingsPanels.k_cec3d5c5')} {promptSyms.constants.length}</span>
                <span>builder {promptSyms.builders.length}</span>
                <span>{i18nT('settingsPanels.k_7db43d45')} {[...promptSyms.constants, ...promptSyms.builders].filter((s) => s.wired).length}</span>
                <span>{i18nT('settingsPanels.k_54c34bc5')} {[...promptSyms.constants, ...promptSyms.builders].filter((s) => s.override).length}</span>
              </div>
              <p className="text-caption text-on-surface-variant/70 mb-3">
                {i18nT('settingsPanels.k_d27cb2d4')} <code className="font-mono">clipwright/prompts.py</code>{i18nT('settingsPanels.k_f0f23aee')} <b>{i18nT('settingsPanels.k_2b9978b0')}</b>{i18nT('settingsPanels.k_98d77975')} </p>
              {(['constants', 'builders'] as const).map((group) => (
                <div key={group} className="mb-4">
                  <p className="text-label-sm text-on-surface-variant mb-1.5">
                    {group === 'constants' ? i18nT('settingsPanels.k_cec3d5c5') : 'builder'}
                  </p>
                  <div className="max-h-64 overflow-auto space-y-1">
                    {promptSyms[group].map((s) => (
                      <div key={s.name} className="flex items-start gap-2 text-caption">
                        <span className={cn(
                          'shrink-0 w-1.5 h-1.5 rounded-full mt-1.5',
                          s.wired ? 'bg-track-audio' : 'bg-on-surface-variant/40',
                        )} />
                        <span className="font-mono text-on-surface break-all">{s.name}</span>
                        {s.override && (
                          <span className="shrink-0 px-1.5 rounded bg-primary-container text-on-primary-container font-mono">
                            {s.override.plugin_id}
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
                      {e.plugin_id ? `[${e.plugin_id}] ` : ''}{asText(e.problem)}
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
        </Modal>
      )}

      {contribOpen && (
        <Modal onClose={() => setContribOpen(false)} title={i18nT('settingsPanels.k_92fad1f6')} maxWidth="max-w-2xl"
          icon={<GitBranch className="w-4 h-4 text-primary" />}>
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
            <Button size="sm" variant="outline" onClick={() => loadContributions(contribOwner)} disabled={contribLoading}>
              <RefreshCw className={cn('w-3.5 h-3.5', contribLoading && 'animate-spin')} /> {i18nT('settingsPanels.k_711363c4')} </Button>
          </div>
          {contribLoading ? (
            <p className="text-label-sm text-on-surface-variant py-4">{i18nT('settingsPanels.k_0985f7ba')}</p>
          ) : contributions.length === 0 ? (
            <p className="text-label-sm text-on-surface-variant/70 text-center py-6">{i18nT('settingsPanels.k_419f53be')}</p>
          ) : (
            <ul className="space-y-1.5 max-h-[55vh] overflow-y-auto">
              {contributions.map((c, i) => (
                <li key={`${c.kind}:${c.id}:${i}`}
                  className="flex items-center gap-2 bg-surface rounded-cw-xs border border-outline-variant/20 px-3 py-1.5">
                  <span className="font-mono text-caption text-primary shrink-0">{c.kind}</span>
                  <span className="font-mono text-label-sm text-on-surface truncate flex-1">
                    {c.title || c.id}
                  </span>
                  {c.slot && <span className="font-mono text-caption text-on-surface-variant/60 shrink-0">{c.slot}</span>}
                  <span className="font-mono text-caption text-on-surface-variant shrink-0">{c.owner}</span>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}

      {errorsOpen && (
        <Modal onClose={() => setErrorsOpen(false)} title={i18nT('settingsPanels.k_692ac964')} maxWidth="max-w-lg"
          icon={<AlertTriangle className="w-4 h-4 text-warning" />}
          headerExtra={(
            <Button size="sm" variant="outline" onClick={clearErrors} disabled={pluginErrors.length === 0}>
              <Trash2 className="w-3.5 h-3.5" /> {i18nT('common.clear')} </Button>
          )}>
          {errorsLoading ? (
            <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-4">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {i18nT('settingsPanels.k_413bba9d')} </div>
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
                      {new Date(e.ts * 1000).toLocaleTimeString()}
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
        <Modal onClose={() => setPreviewId(null)} title={i18nT('settingsPanels.k_80fcf6fc', { v0: previewId })} maxWidth="max-w-md"
          icon={<Box className="w-4 h-4 text-primary" />}>
          {previewLoading ? (
            <div className="flex items-center gap-2 text-label-sm text-on-surface-variant py-4">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {i18nT('settingsPanels.k_a6e0b3c6')} </div>
          ) : previewError ? (
            <p className="text-label-sm text-error py-4">{previewError}</p>
          ) : previewLayout ? (
            <div className="bg-surface rounded-cw-sm border border-outline-variant/20 p-3">
              {/* C4：管理页是只读预览——不给 owner（动作零请求），并显式 readOnly
                  让 button/file 禁用、外链图片不渲染，避免“看起来能点”。 */}
              <PluginLayoutRenderer layout={previewLayout} readOnly />
            </div>
          ) : null}
        </Modal>
      )}
    </>
  );
}

/** 统一的弹层外壳（配置/健康/贡献/错误/预览共用，避免五个几乎相同的 fixed 容器）。 */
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
      <div className={cn('w-full max-h-[85vh] overflow-y-auto bg-surface-container border border-outline-variant/40 rounded-cw-lg p-5 space-y-4 shadow-xl', maxWidth)}
        onClick={(e) => e.stopPropagation()}>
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
    <span className={cn('inline-flex items-center gap-1.5 px-2 py-0.5 rounded-cw-full font-mono text-caption border shrink-0',
      ok ? 'bg-track-audio/10 text-track-audio border-track-audio/30' : 'bg-surface-container-high text-on-surface-variant border-outline-variant/30')}>
      <i className={cn('w-1.5 h-1.5 rounded-full', ok ? 'bg-track-audio animate-pulse' : 'bg-outline-variant')} />
      {label}
    </span>
  );
}

function buildConfigYaml(fields: Record<string, PluginConfigField>): string | null {
  const keys = Object.keys(fields);
  if (keys.length === 0) return null;
  const lines = ['fields:'];
  for (const key of keys) {
    const f = fields[key];
    lines.push(`  ${key}:`);
    lines.push(`    type: ${f.type}`);
    lines.push(`    label: "${String(f.label).replace(/"/g, '\\"')}"`);
    if (f.description) lines.push(`    description: "${String(f.description).replace(/"/g, '\\"')}"`);
    // P1-10：secret 标记必须透传——丢失后后端不再加密该字段（明文落盘 + 明文回显）
    if (f.secret) lines.push('    secret: true');
    if (f.type === 'string') {
      lines.push(`    value: "${String(f.value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
    } else if (f.type === 'int' || f.type === 'float') {
      lines.push(`    value: ${f.value ?? (f.type === 'int' ? 0 : 0.0)}`);
    } else if (f.type === 'bool') {
      lines.push(`    value: ${f.value ? 'true' : 'false'}`);
    } else {
      lines.push(`    value: ${JSON.stringify(f.value)}`);
    }
  }
  return lines.join('\n');
}


