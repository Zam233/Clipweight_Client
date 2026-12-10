import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { pluginApi } from '@/services/api';
import { extractApiErrorMessage } from '@/services/api/errorMessage';
import type { PluginContributionItem, PluginHealthResponse, PluginPromptSymbolsResponse } from '@/services/api/project';
import { toast } from '@/stores/toastStore';
import { Button, ConfirmDialog } from '@/components/ui';
import { cn } from '@/lib/utils';
import { asText, textList } from '@/lib/render';
import type { PluginConfigField } from '@/types/api';
import {
  Puzzle, Power, Loader2, RefreshCw, Zap, Settings, X, Trash2, Eye,
  AlertTriangle, Activity, ShieldCheck, Link2, Wand2, GitBranch, FileText, Info, Search,
} from 'lucide-react';
import { invalidatePluginSlots } from '@/features/plugins/usePluginSlots';
import {
  normalizePluginList, attachPluginHealth, type PluginItem,
} from '@/features/plugins/pluginModel';
import {
  resolvePluginStatus,
  statusLabel,
  type PluginLifecycleStatus,
} from './pluginStatus';
import { PluginDetailDrawer, type PluginDrawerTab } from './PluginDetailDrawer';

type FilterKind = 'all' | PluginLifecycleStatus;

/**
 * PluginsPanel — 全宽 `max-w-[1200px]` 插件工作台 + 右侧 5-Tab 详情抽屉（WP-2.2 / D2 / D3）。
 */
export function PluginsPanel() {
  useTranslation();
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingAll, setLoadingAll] = useState(false);

  const [health, setHealth] = useState<PluginHealthResponse | null>(null);

  // 搜索与 5 态筛选
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterKind>('all');

  // D2：右侧单插件 5-Tab 详情抽屉
  const [drawerPluginId, setDrawerPluginId] = useState<string | null>(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState<PluginDrawerTab>('overview');

  // 卸载确认弹窗（替代 window.confirm）
  const [removeTarget, setRemoveTarget] = useState<PluginItem | null>(null);

  // 全局运维视图（健康聚合 / 全量贡献 / 全局错误通道 / 提示词符号）
  const [errorsOpen, setErrorsOpen] = useState(false);
  const [pluginErrors, setPluginErrors] = useState<Awaited<ReturnType<typeof pluginApi.errors>>>([]);
  const [errorsLoading, setErrorsLoading] = useState(false);

  const [healthOpen, setHealthOpen] = useState(false);
  const [contribOpen, setContribOpen] = useState(false);
  const [contributions, setContributions] = useState<PluginContributionItem[]>([]);
  const [contribOwner, setContribOwner] = useState<string>('');
  const [contribLoading, setContribLoading] = useState(false);

  const [promptSymsOpen, setPromptSymsOpen] = useState(false);
  const [promptSyms, setPromptSyms] = useState<PluginPromptSymbolsResponse | null>(null);
  const [promptSymsLoading, setPromptSymsLoading] = useState(false);
  const [previewSymName, setPreviewSymName] = useState<string>('');

  const loadGenRef = useRef(0);

  const load = useCallback(async () => {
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
  }, []);

  useEffect(() => { void load(); }, [load]);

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

  const performRemovePlugin = async (p: PluginItem) => {
    setRemoveTarget(null);
    setBusyId(p.id);
    try {
      await pluginApi.remove(p.id);
      if (drawerPluginId === p.id) setDrawerPluginId(null);
      invalidatePluginSlots();
      await load();
      toast(i18nT('settingsPanels.k_4ddd42c8', { v0: p.id }));
    } catch (e) {
      toast(extractApiErrorMessage(e, i18nT('settingsPanels.k_4ca89ab0')), 'error');
    } finally {
      setBusyId((cur) => (cur === p.id ? null : cur));
    }
  };

  const openDrawer = (p: PluginItem, tab: PluginDrawerTab = 'overview') => {
    setDrawerInitialTab(tab);
    setDrawerPluginId(p.id);
  };

  const statusCounts = useMemo(() => {
    const counts: Record<FilterKind, number> = {
      all: plugins.length,
      active: 0,
      degraded: 0,
      missing_deps: 0,
      error: 0,
      disabled: 0,
    };
    for (const p of plugins) {
      counts[resolvePluginStatus(p)] += 1;
    }
    return counts;
  }, [plugins]);

  const filteredPlugins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plugins.filter((p) => {
      if (statusFilter !== 'all' && resolvePluginStatus(p) !== statusFilter) return false;
      if (!q) return true;
      return (
        asText(p.name).toLowerCase().includes(q)
        || asText(p.id).toLowerCase().includes(q)
        || asText(p.description).toLowerCase().includes(q)
        || asText(p.kind).toLowerCase().includes(q)
      );
    });
  }, [plugins, search, statusFilter]);

  const drawerPlugin = useMemo(
    () => (drawerPluginId ? plugins.find((p) => p.id === drawerPluginId) ?? null : null),
    [plugins, drawerPluginId],
  );

  const loadedCount = plugins.filter((p) => p.loaded).length;
  const overall = asText(health?.overall);
  const overallTone = overall === 'ok' ? 'ok' : overall === 'error' ? 'error' : overall ? 'warn' : 'unknown';

  const FILTER_PILLS: Array<{ id: FilterKind; label: string }> = [
    { id: 'all', label: i18nT('plugins.filterAll') },
    { id: 'active', label: i18nT('plugins.statusActive') },
    { id: 'degraded', label: i18nT('plugins.statusDegraded') },
    { id: 'missing_deps', label: i18nT('plugins.statusMissingDeps') },
    { id: 'error', label: i18nT('plugins.statusError') },
    { id: 'disabled', label: i18nT('plugins.statusDisabled') },
  ];

  return (
    <div className="space-y-5 w-full max-w-[1200px]">
      {/* KPI 摘要条 + 精简操作组 */}
      <div className="flex flex-wrap items-center gap-4 bg-surface-container border border-outline-variant/30 rounded-cw-md px-5 py-3.5">
        <span className="w-10 h-10 rounded-cw-sm bg-primary-container flex items-center justify-center shrink-0">
          <Puzzle className="w-5 h-5 text-on-primary-container" />
        </span>
        <div className="flex-1 min-w-[220px]">
          <p className="text-body-sm font-semibold text-on-surface">{i18nT('settingsPanels.k_4e9ef8cf')}</p>
          <p className="font-mono text-caption text-on-surface-variant flex flex-wrap items-center gap-x-2">
            <span>{loadedCount}/{plugins.length} LOADED</span>
            {health && (
              <>
                <span>·</span>
                <span className={cn(
                  overallTone === 'ok' ? 'text-track-audio'
                    : overallTone === 'error' ? 'text-error'
                      : overallTone === 'warn' ? 'text-warning' : 'text-on-surface-variant',
                )}>
                  HEALTH:{overall.toUpperCase()}
                </span>
                {(health.errors_total ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => { setErrorsOpen(true); void loadErrors(); }}
                    className="text-error hover:underline cursor-pointer"
                  >
                    {i18nT('settingsPanels.k_e3ceeb7a', { v0: health.errors_total })}
                  </button>
                )}
                {typeof health.prompts_registered === 'number' && (
                  <span>· {health.prompts_registered} prompt</span>
                )}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
      </div>

      {/* 风格解释器活跃 owner */}
      {health?.style_interpreter && (health.style_interpreter.candidates?.length ?? 0) > 0 && (
        <div className="bg-surface-container border border-outline-variant/30 rounded-cw-sm px-4 py-3">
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

      {/* 搜索 + 5 态筛选胶囊 */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-on-surface-variant/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={i18nT('plugins.searchPlaceholder')}
            aria-label={i18nT('plugins.searchPlaceholder')}
            data-testid="plugins-search"
            className="w-full bg-surface-container rounded-cw-sm pl-9 pr-3 py-1.5 text-body-sm text-on-surface outline-none border border-outline-variant/30 focus:border-primary"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5" data-testid="plugins-filter-pills">
          {FILTER_PILLS.map((pill) => {
            const active = statusFilter === pill.id;
            const count = statusCounts[pill.id];
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={active}
                data-testid={`filter-pill-${pill.id}`}
                onClick={() => setStatusFilter(pill.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-cw-full text-caption border transition-colors cursor-pointer',
                  active
                    ? 'bg-primary/15 text-primary border-primary/40 font-medium'
                    : 'bg-surface-container text-on-surface-variant border-outline-variant/25 hover:text-on-surface',
                )}
              >
                <span>{pill.label}</span>
                <span className="font-mono text-[10px] opacity-80">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 全宽插件卡片列表 */}
      <div className="space-y-2.5">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 bg-surface-container rounded-cw-md animate-pulse" />)
        ) : filteredPlugins.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center gap-2 border border-dashed border-outline-variant/30 rounded-cw-md">
            <Puzzle className="w-8 h-8 text-on-surface-variant/40" />
            <p className="text-body-sm text-on-surface-variant">
              {plugins.length === 0 ? i18nT('settingsPanels.k_6f3f0739') : i18nT('common.noResults')}
            </p>
            {plugins.length === 0 && (
              <p className="text-caption text-on-surface-variant/60">{i18nT('settingsPanels.k_b1062c00')}</p>
            )}
          </div>
        ) : (
          filteredPlugins.map((p, i) => {
            const status = resolvePluginStatus(p);
            const issues = textList(p.health?.issues);
            const missingDeps = textList(p.health?.missing_dependencies);
            const showHumanName = asText(p.name) && asText(p.name) !== asText(p.id);
            return (
              <div
                key={p.id}
                data-testid={`plugin-card-${p.id}`}
                className={cn(
                  'relative flex items-center gap-4 bg-surface-container border rounded-cw-md px-5 py-4 overflow-hidden transition-all duration-short3 group hover:border-primary/40',
                  status === 'error'
                    ? 'border-error/40'
                    : status === 'missing_deps' || status === 'degraded'
                      ? 'border-warning/35'
                      : p.loaded
                        ? 'border-track-audio/35'
                        : 'border-outline-variant/30 opacity-85',
                )}
                style={{ animationDelay: `${i * 30}ms` }}
              >
                <span className={cn(
                  'absolute left-0 top-0 bottom-0 w-1 transition-colors duration-medium2',
                  status === 'error' ? 'bg-error'
                    : status === 'missing_deps' || status === 'degraded' ? 'bg-warning'
                      : p.loaded ? 'bg-track-audio' : 'bg-outline-variant/40',
                )} />

                <span className={cn(
                  'w-10 h-10 rounded-cw-sm flex items-center justify-center shrink-0 transition-colors',
                  p.loaded ? 'bg-track-audio/15 text-track-audio' : 'bg-surface-container-high text-on-surface-variant',
                )}>
                  <Puzzle className="w-5 h-5" />
                </span>

                {/* 主体点击打开 5-Tab 详情抽屉 */}
                <button
                  type="button"
                  onClick={() => openDrawer(p, 'overview')}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body-sm font-semibold text-on-surface truncate">
                      {showHumanName ? asText(p.name) : asText(p.id)}
                    </span>
                    {showHumanName && (
                      <span className="font-mono text-caption text-on-surface-variant/70 shrink-0">{asText(p.id)}</span>
                    )}
                    {p.version && <span className="font-mono text-caption text-on-surface-variant shrink-0">v{asText(p.version)}</span>}
                    {p.kind && <span className="text-caption text-on-surface-variant/55 font-mono">{asText(p.kind)}</span>}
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
                    <p className="text-caption text-on-surface-variant/75 mt-0.5 truncate" title={issues.join('；')}>
                      {i18nT('settingsPanels.k_3bd2c577')}{issues.join('；')}
                    </p>
                  )}
                </button>

                {/* 5 态语义徽标 */}
                <StatusPill status={status} pluginId={p.id} />

                {p.loaded && (
                  <button
                    type="button"
                    onClick={() => openDrawer(p, 'config')}
                    className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
                    title={i18nT('settingsPanels.k_d7d7ce79')}
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => openDrawer(p, 'contributions')}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
                  title={i18nT('settingsPanels.k_646b97af')}
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setRemoveTarget(p)}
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

      {/* D2：右侧单插件 5-Tab 详情抽屉 */}
      <PluginDetailDrawer
        plugin={drawerPlugin}
        initialTab={drawerInitialTab}
        busy={drawerPlugin ? busyId === drawerPlugin.id : false}
        onClose={() => setDrawerPluginId(null)}
        onToggle={(p) => void toggle(p)}
        onRequestRemove={(p) => setRemoveTarget(p)}
        onChanged={load}
      />

      {/* 卸载确认弹窗 */}
      <ConfirmDialog
        open={removeTarget !== null}
        title={i18nT('plugins.removePluginTitle')}
        description={removeTarget ? i18nT('settingsPanels.k_6103b5e6', { v0: asText(removeTarget.name) }) : undefined}
        confirmLabel={i18nT('plugins.removePluginConfirm')}
        variant="danger"
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => { if (removeTarget) void performRemovePlugin(removeTarget); }}
      />

      {/* 全局健康详情 */}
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

      {/* 全局提示词符号 */}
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
                  <div className="max-h-72 overflow-auto space-y-1.5">
                    {(promptSyms[group] ?? []).map((s) => {
                      const symName = asText(s.name);
                      const isExpanded = previewSymName === symName;
                      const layers = Array.isArray(s.layers) ? s.layers : [];
                      return (
                        <div
                          key={symName}
                          data-testid={`prompt-symbol-row-${symName}`}
                          className="rounded-cw-xs border border-outline-variant/20 bg-surface-container/50 px-2 py-1.5 text-caption"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={cn(
                              'shrink-0 w-1.5 h-1.5 rounded-full',
                              s.wired ? 'bg-track-audio' : 'bg-on-surface-variant/40',
                            )} />
                            <span className="font-mono text-on-surface break-all">{symName}</span>
                            {layers.length > 0 && (
                              <span className="inline-flex flex-wrap items-center gap-1" data-testid={`prompt-layers-${symName}`}>
                                {layers.map((ly) => {
                                  const layerKey = asText(ly.layer);
                                  const layerLabel = ({
                                    builtin: i18nT('closeoutR4.layerBuiltin'),
                                    category: i18nT('closeoutR4.layerCategory'),
                                    persona: i18nT('closeoutR4.layerPersona'),
                                    skill: i18nT('closeoutR4.layerSkill'),
                                    plugin: i18nT('closeoutR4.layerPlugin'),
                                  } as Record<string, string>)[layerKey] ?? layerKey;
                                  return (
                                    <span
                                      key={layerKey}
                                      className={cn(
                                        'rounded px-1 py-0.5 text-[10px] font-mono',
                                        ly.active
                                          ? 'bg-primary text-on-primary font-semibold'
                                          : ly.chars > 0
                                            ? 'bg-surface-container-high text-on-surface-variant'
                                            : 'bg-surface-container text-on-surface-variant/40',
                                      )}
                                    >
                                      {layerLabel}
                                      {ly.source_id && layerKey === 'plugin' ? `:${asText(ly.source_id)}` : ''}
                                    </span>
                                  );
                                })}
                              </span>
                            )}
                            {s.override && layers.length === 0 && (
                              <span className="shrink-0 px-1.5 rounded bg-primary-container text-on-primary-container font-mono">
                                {asText(s.override.plugin_id)}
                              </span>
                            )}
                            {!s.wired && (
                              <span className="shrink-0 text-on-surface-variant/60">{i18nT('settingsPanels.k_0d816c5b')}</span>
                            )}
                            {typeof s.preview === 'string' && s.preview.length > 0 && (
                              <button
                                type="button"
                                data-testid={`prompt-preview-btn-${symName}`}
                                onClick={() => setPreviewSymName((cur) => (cur === symName ? '' : symName))}
                                className="ml-auto shrink-0 text-[11px] text-primary hover:underline cursor-pointer"
                              >
                                {isExpanded ? i18nT('closeoutR4.hidePreview') : i18nT('closeoutR4.previewPrompt')}
                              </button>
                            )}
                          </div>
                          {isExpanded && s.preview && (
                            <pre
                              data-testid="prompt-symbol-preview"
                              className="mt-1.5 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded bg-surface p-2 font-mono text-[11px] text-on-surface-variant"
                            >
                              {asText(s.preview)}
                            </pre>
                          )}
                        </div>
                      );
                    })}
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

      {/* 全局贡献清单 */}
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

      {/* 全局错误通道 */}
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
    </div>
  );
}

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

function StatusPill({ status, pluginId }: { status: PluginLifecycleStatus; pluginId: string }) {
  useTranslation();
  return (
    <span
      data-testid={`plugin-status-${pluginId}`}
      data-status={status}
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-cw-full font-mono text-caption border shrink-0',
        status === 'active' && 'bg-track-audio/10 text-track-audio border-track-audio/30',
        status === 'degraded' && 'bg-warning/10 text-warning border-warning/30',
        status === 'missing_deps' && 'bg-warning/10 text-warning border-warning/30',
        status === 'error' && 'bg-error/10 text-error border-error/30',
        status === 'disabled' && 'bg-surface-container-high text-on-surface-variant border-outline-variant/30',
      )}
    >
      <i className={cn(
        'w-1.5 h-1.5 rounded-full',
        status === 'active' ? 'bg-track-audio animate-pulse'
          : status === 'error' ? 'bg-error'
            : status === 'degraded' || status === 'missing_deps' ? 'bg-warning'
              : 'bg-outline-variant',
      )} />
      {statusLabel(status)}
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
