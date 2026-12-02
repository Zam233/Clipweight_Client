import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ConsoleShell, ConsoleHeading } from './ConsoleShell';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import { extractApiErrorMessage } from '@/services/api/errorMessage';
import {
  providersApi, providersForKind, buildSourcePayload, KIND_ROLES, ROLE_LABELS,
  validateGeneration, validateSourceForm, GENERATION_LIMITS,
  providerDisplayMeta, providerDisplayName, defaultConfigFromSchema,
  type AvailableProviders, type ProviderKind, type ProviderModel, type ProviderRole,
  type ProviderSource, type RoleBindings, type ModelGeneration,
  type ProviderDeclaredSchema, schemaFor, type ProviderCapabilities,
} from '@/services/api/providers';
import { ProviderSecretKeys } from '@/features/providers/ProviderSecretKeys';
import { ProviderSchemaFields } from '@/features/providers/ProviderSchemaFields';
import {
  Plus, Trash2, RefreshCw, Loader2, Save, KeyRound, Star, StarOff, Pencil, Check, X, Activity, SlidersHorizontal,
} from 'lucide-react';

const TABS: { kind: ProviderKind; label: string; hint: string }[] = [
  { kind: 'llm', label: 'LLM', get hint() { return i18nT('admin_providers.k_28ae5448'); } },
  { kind: 'embedding', get label() { return i18nT('admin_providers.k_d1e30103'); }, get hint() { return i18nT('admin_providers.k_b1ba9d29'); } },
  { kind: 'rerank', get label() { return i18nT('admin_providers.k_d676727c'); }, get hint() { return i18nT('admin_providers.k_62a7ea85'); } },
  { kind: 'tts', get label() { return i18nT('admin_providers.k_38340c27'); }, get hint() { return i18nT('admin_providers.k_7c4af14f'); } },
  { kind: 'image', get label() { return i18nT('admin_providers.k_fe8e0abd'); }, get hint() { return i18nT('admin_providers.k_1d1508d0'); } },
];

interface HeaderRow { key: string; value: string }

interface FormState {
  id: string;
  name: string;
  provider: string;
  baseUrl: string;
  timeoutSec: string;
  proxy: string;
  headers: HeaderRow[];
  keys: string[];
  models: ProviderModel[];
  /** 插件声明的 config（键 = schema 字段名） */
  config: Record<string, string>;
}

const EMPTY_FORM: FormState = {
  id: '', name: '', provider: '', baseUrl: '', timeoutSec: '',
  proxy: '', headers: [], keys: [''], models: [], config: {},
};

function toConfigStrings(raw: Record<string, unknown> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw ?? {})) out[k] = v == null ? '' : String(v);
  return out;
}

function toForm(src: ProviderSource): FormState {
  return {
    id: src.id,
    name: asText(src.name),
    provider: asText(src.provider),
    baseUrl: asText(src.base_url),
    timeoutSec: src.timeout_sec ? String(src.timeout_sec) : '',
    proxy: asText(src.proxy),
    headers: Object.entries(src.headers ?? {}).map(([key, value]) => ({ key, value: String(value) })),
    keys: (src.api_keys_masked?.length ? src.api_keys_masked : ['']).slice(),
    config: toConfigStrings(src.config),
    models: (src.models ?? []).map((m) => ({ ...m })),
  };
}

/**
 * ProvidersPage — 「模型提供商」控制台（WP-1.1 密钥芯片化、Schema/不变量 #13/#24 合规、代际锁防竞态）。
 */
export function ProvidersPage() {
  useTranslation();
  const [kind, setKind] = useState<ProviderKind>('llm');
  const [sources, setSources] = useState<ProviderSource[]>([]);
  const [roles, setRoles] = useState<RoleBindings>({});
  const [available, setAvailable] = useState<AvailableProviders | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [selectedId, setSelectedId] = useState('');
  /** WP-1.1 (B6)：粒度化并发忙碌集合，替代互相踩踏的单字符串 busy */
  const [busyKeys, setBusyKeys] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [editingModel, setEditingModel] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const [fetchState, setFetchState] = useState<'idle' | 'loading' | 'ok' | 'empty' | 'error'>('idle');
  const [editingGeneration, setEditingGeneration] = useState('');
  const [newModel, setNewModel] = useState('');
  const [schemas, setSchemas] = useState<Record<string, ProviderDeclaredSchema[]>>({});
  const [caps, setCaps] = useState<ProviderCapabilities | null>(null);
  const [genDraft, setGenDraft] = useState<Record<string, Partial<Record<keyof ModelGeneration, string>>>>({});
  const [genErrors, setGenErrors] = useState<Record<string, string>>({});

  /** WP-1.1 (B6)：当前活跃源与请求代际锁，阻止慢响应跨源污染 */
  const activeSourceRef = useRef('');
  activeSourceRef.current = selectedId;
  const sourceOpGenRef = useRef(0);

  const isBusy = (key: string) => busyKeys.has(key);
  const startBusy = (key: string) => setBusyKeys((prev) => {
    const next = new Set(prev);
    next.add(key);
    return next;
  });
  const stopBusy = (key: string) => setBusyKeys((prev) => {
    if (!prev.has(key)) return prev;
    const next = new Set(prev);
    next.delete(key);
    return next;
  });

  const resetTransientUi = () => {
    sourceOpGenRef.current += 1;
    setFetchState('idle');
    setEditingModel('');
    setRenameDraft('');
    setEditingGeneration('');
    setGenDraft({});
    setGenErrors({});
    setNewModel('');
  };

  const reload = useCallback(async () => {
    startBusy('load');
    try {
      const [list, avail, schemaMap] = await Promise.all([
        providersApi.list(),
        providersApi.available(),
        providersApi.schemas().catch(() => ({})),
      ]);
      setSources(list.sources);
      setRoles(list.roles);
      setAvailable(avail);
      setSchemas(schemaMap);
    } catch (e) {
      setError(extractApiErrorMessage(e, i18nT('admin_providers.k_f6b7a41e')));
    } finally {
      stopBusy('load');
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const kindSources = useMemo(
    () => sources.filter((s) => (s.kind ?? 'llm') === kind),
    [sources, kind],
  );
  const providerOptions = useMemo(() => providersForKind(available, kind), [available, kind]);
  const kindRoles = KIND_ROLES[kind];
  const declared = useMemo(() => schemaFor(schemas, kind, form.provider), [schemas, kind, form.provider]);
  const declaredKeys = useMemo(() => new Set(Object.keys(declared?.config_schema ?? {})), [declared]);
  const currentMeta = useMemo(() => providerDisplayMeta(available, kind, form.provider), [available, kind, form.provider]);
  const selectedSource = useMemo(() => sources.find((s) => s.id === selectedId) ?? null, [sources, selectedId]);

  useEffect(() => {
    let alive = true;
    if (!form.provider) { setCaps(null); return () => { alive = false; }; }
    void providersApi.capabilities(kind, form.provider)
      .then((res) => { if (alive) setCaps(res); })
      .catch(() => { if (alive) setCaps(null); });
    return () => { alive = false; };
  }, [kind, form.provider]);

  // B2：首次加载 available 后若处于新建态且 provider 为空，同步为当前 kind 首个可用 provider + 默认 config
  useEffect(() => {
    if (!selectedId && !form.provider && providerOptions.length > 0) {
      const first = providerOptions[0];
      const defCfg = defaultConfigFromSchema(schemaFor(schemas, kind, first));
      setForm((f) => (f.provider ? f : { ...f, provider: first, config: { ...defCfg, ...f.config } }));
    }
  }, [selectedId, form.provider, providerOptions, schemas, kind]);

  const selectSource = (src: ProviderSource) => {
    resetTransientUi();
    activeSourceRef.current = src.id;
    setSelectedId(src.id);
    const nextForm = toForm(src);
    const defCfg = defaultConfigFromSchema(schemaFor(schemas, src.kind ?? kind, nextForm.provider));
    setForm({ ...nextForm, config: { ...defCfg, ...nextForm.config } });
    setNotice('');
    setError('');
  };

  const startNew = (targetKind?: ProviderKind) => {
    resetTransientUi();
    activeSourceRef.current = '';
    const k = targetKind ?? kind;
    const opts = providersForKind(available, k);
    const first = opts[0] ?? '';
    const defCfg = defaultConfigFromSchema(schemaFor(schemas, k, first));
    setSelectedId('');
    setForm({ ...EMPTY_FORM, provider: first, keys: [''], config: defCfg });
    setNotice(i18nT('admin_providers.k_a85f983c'));
    setError('');
  };

  const handleProviderChange = (nextProvider: string) => {
    // WP-1.1 (B7)：切换 provider 时清理旧 provider 的私有 config 并按新 schema 填充默认值
    const defCfg = defaultConfigFromSchema(schemaFor(schemas, kind, nextProvider));
    setForm((f) => ({ ...f, provider: nextProvider, config: defCfg }));
  };

  const save = async () => {
    setError('');
    if (!form.name.trim()) { setError(i18nT('admin_providers.k_a6824fa7')); return; }
    if (!form.provider.trim()) {
      setError(i18nT('admin_providers.k_beaab51e', { v0: kind }));
      return;
    }
    const validationErr = validateSourceForm(form, declared);
    if (validationErr) { setError(validationErr); return; }

    startBusy('save');
    const wasNew = !selectedId;
    const hadTimeout = Boolean(selectedSource?.timeout_sec);
    try {
      const payload = buildSourcePayload({
        name: form.name, kind, provider: form.provider,
        baseUrl: form.baseUrl, timeoutSec: form.timeoutSec, proxy: form.proxy,
        headers: form.headers, keys: form.keys, config: form.config,
        clearEmptyTimeout: !wasNew && hadTimeout,
      });
      const saved = selectedId
        ? await providersApi.update(selectedId, payload)
        : await providersApi.create(payload);

      // WP-1.1 (B5)：先更新 selectedId 与掩码化表单（清除内存明文密钥），避免后续失败重试建重源
      activeSourceRef.current = saved.id;
      setSelectedId(saved.id);
      if (saved.api_keys_masked || saved.config || saved.base_url !== undefined) {
        setForm(toForm(saved));
      } else {
        setForm((f) => ({ ...f, id: saved.id, name: saved.name ?? f.name }));
      }
      // 仅在新建源且预填模型时补写 models，不在每次 update 时覆写后端模型清单
      if (wasNew && form.models.length > 0) {
        await providersApi.setModels(saved.id, form.models);
      }
      setNotice(i18nT('admin_providers.k_d77262b3', { v0: asText(saved.name) }));
      await reload();
    } catch (e) {
      setError(extractApiErrorMessage(e, i18nT('settingsPanels.k_40525a73')));
    } finally {
      stopBusy('save');
    }
  };

  const removeSource = async () => {
    if (!selectedId) return;
    const who = form.name || selectedId;
    if (!window.confirm(i18nT('admin_providers.k_5f88589c', { v0: who }))) return;
    startBusy('remove');
    setError('');
    setNotice('');
    try {
      await providersApi.remove(selectedId);
      resetTransientUi();
      activeSourceRef.current = '';
      setSelectedId('');
      setForm({ ...EMPTY_FORM, provider: providerOptions[0] ?? '', keys: [''] });
      setNotice(i18nT('admin_providers.k_68ac5619'));
      await reload();
    } catch (e) {
      setError(extractApiErrorMessage(e, i18nT('persona.k_72250c59')));
    } finally {
      stopBusy('remove');
    }
  };

  const fetchModels = async () => {
    if (!selectedId) { setError(i18nT('admin_providers.k_780bbeb6')); return; }
    const targetId = selectedId;
    const gen = ++sourceOpGenRef.current;
    startBusy('fetch');
    setError('');
    setNotice('');
    setFetchState('loading');
    try {
      const { status, models, note, errorCode } = await providersApi.fetchModels(targetId);
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      if (status === 'ok' && models.length) {
        setFetchState('ok');
        setForm((f) => ({ ...f, models }));
        setNotice(i18nT('admin_providers.k_505e1d8b', { v0: models.length }));
        await reload();
      } else {
        setFetchState(status === 'error' ? 'error' : 'empty');
        const hint = note || (status === 'unsupported'
          ? i18nT('admin_providers.k_fc077bc4')
          : i18nT('admin_providers.k_a611fab2'));
        const msg = errorCode ? `${hint} (${errorCode})` : hint;
        // WP-1.1 (B12)：error 状态走错误告警栏，非错误空态走状态栏
        if (status === 'error') setError(msg);
        else setNotice(msg);
      }
    } catch (e) {
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      setFetchState('error');
      setError(extractApiErrorMessage(e, i18nT('admin_providers.k_ec8760e5')));
    } finally {
      stopBusy('fetch');
    }
  };

  const addCustomModel = async () => {
    const id = newModel.trim();
    if (!id) return;
    if (!selectedId) { setError(i18nT('admin_providers.k_8d4e678b')); return; }
    // WP-1.1 (B15)：重复模型判重，避免抹掉既有名称与生成参数
    if (form.models.some((m) => m.id === id)) {
      setError(i18nT('admin_providers.duplicateModelExists', { v0: id }));
      return;
    }
    const targetId = selectedId;
    const gen = sourceOpGenRef.current;
    startBusy('model');
    setError('');
    setNotice('');
    try {
      const updated = await providersApi.upsertModel(targetId, { id, name: id, enabled: true });
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      setNewModel('');
      setNotice(i18nT('admin_providers.k_98fe1029', { v0: id }));
      await reload();
    } catch (e) {
      if (activeSourceRef.current === targetId) {
        setError(extractApiErrorMessage(e, i18nT('admin_providers.k_9ad94239')));
      }
    } finally {
      stopBusy('model');
    }
  };

  const toggleModel = async (model: ProviderModel) => {
    if (!selectedId) return;
    const targetId = selectedId;
    const gen = sourceOpGenRef.current;
    const prevEnabled = model.enabled ?? true;
    const next = !prevEnabled;
    setError('');
    setNotice('');
    startBusy(`toggle-${model.id}`);
    setForm((f) => ({
      ...f,
      models: f.models.map((m) => (m.id === model.id ? { ...m, enabled: next } : m)),
    }));
    try {
      const updated = await providersApi.upsertModel(targetId, { ...model, enabled: next });
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      await reload();
    } catch (e) {
      // WP-1.1 (B6)：乐观更新失败时回滚
      if (activeSourceRef.current === targetId && gen === sourceOpGenRef.current) {
        setForm((f) => ({
          ...f,
          models: f.models.map((m) => (m.id === model.id ? { ...m, enabled: prevEnabled } : m)),
        }));
        setError(extractApiErrorMessage(e, i18nT('admin_providers.k_d45f6098')));
      }
    } finally {
      stopBusy(`toggle-${model.id}`);
    }
  };

  const renameModel = async (model: ProviderModel, name: string) => {
    if (!selectedId) return;
    const trimmed = name.trim();
    setEditingModel('');
    if (!trimmed) return;
    const targetId = selectedId;
    const gen = sourceOpGenRef.current;
    setError('');
    setNotice('');
    startBusy(`rename-${model.id}`);
    try {
      const updated = await providersApi.upsertModel(targetId, { ...model, name: trimmed });
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      await reload();
    } catch (e) {
      if (activeSourceRef.current === targetId) {
        setError(extractApiErrorMessage(e, i18nT('projects.k_1664ff60')));
      }
    } finally {
      stopBusy(`rename-${model.id}`);
    }
  };

  const saveGeneration = async (model: ProviderModel) => {
    if (!selectedId) return;
    const draft = genDraft[model.id] ?? {};
    const { value, errors } = validateGeneration(draft);
    if (Object.keys(errors).length) {
      setGenErrors((e) => ({
        ...e,
        [model.id]: Object.values(errors).join('; '),
      }));
      return;
    }
    setGenErrors((e) => { const next = { ...e }; delete next[model.id]; return next; });
    const targetId = selectedId;
    const gen = sourceOpGenRef.current;
    startBusy(`gen-${model.id}`);
    try {
      const updated = await providersApi.upsertModel(targetId, {
        ...model,
        generation: value,
      });
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      setEditingGeneration('');
      await reload();
    } catch (e) {
      if (activeSourceRef.current === targetId) {
        setGenErrors((prev) => ({
          ...prev,
          [model.id]: extractApiErrorMessage(e, i18nT('admin_providers.k_db94d49c')),
        }));
      }
    } finally {
      stopBusy(`gen-${model.id}`);
    }
  };

  const removeModel = async (modelId: string) => {
    if (!selectedId) return;
    if (!window.confirm(i18nT('admin_providers.k_efb69b39', { v0: modelId }))) return;
    const targetId = selectedId;
    const gen = sourceOpGenRef.current;
    setError('');
    setNotice('');
    startBusy(`del-${modelId}`);
    try {
      const updated = await providersApi.deleteModel(targetId, modelId);
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      setNotice(i18nT('admin_providers.k_b8b8f35d', { v0: modelId }));
      await reload();
    } catch (e) {
      if (activeSourceRef.current === targetId) {
        setError(extractApiErrorMessage(e, i18nT('admin_providers.k_238c0cc1')));
      }
    } finally {
      stopBusy(`del-${modelId}`);
    }
  };

  const bindRole = async (role: ProviderRole, sourceId: string, model?: string) => {
    startBusy(`role-${role}`);
    setError('');
    setNotice('');
    try {
      const src = sources.find((s) => s.id === sourceId);
      const enabled = (src?.models ?? []).filter((m) => m.enabled ?? true);
      const chosen = sourceId ? (model ?? enabled[0]?.id ?? '') : '';
      await providersApi.setRole(role, sourceId, chosen);
      setNotice(sourceId
        ? i18nT('residual.roleBoundToast', { v0: ROLE_LABELS[role], v1: asText(src?.name) || sourceId, v2: chosen || i18nT('admin_providers.k_8c577dc7') })
        : i18nT('admin_providers.k_626181d4', { v0: ROLE_LABELS[role] }));
      await reload();
    } catch (e) {
      setError(extractApiErrorMessage(e, i18nT('admin_providers.k_eb648169')));
    } finally {
      stopBusy(`role-${role}`);
    }
  };

  const testSource = async () => {
    if (!selectedId) { setError(i18nT('admin_providers.k_860b46c9')); return; }
    const targetId = selectedId;
    startBusy('test');
    setError('');
    setNotice('');
    try {
      const result = await providersApi.testSource(targetId);
      if (activeSourceRef.current !== targetId) return;
      // WP-1.1 (B12)：测试失败走 error alert，不再用成功蓝条展示
      if (result.ok) {
        setNotice(i18nT('admin_providers.k_b921aab1', { v0: result.latencyMs ?? '-', v1: asText(result.detail) }));
      } else {
        setError(i18nT('admin_providers.k_fb4eb3d9', { v0: asText(result.detail) }));
      }
    } catch (e) {
      if (activeSourceRef.current === targetId) {
        setError(extractApiErrorMessage(e, i18nT('admin_providers.k_4184cd88')));
      }
    } finally {
      stopBusy('test');
    }
  };

  const setHeader = (i: number, patch: Partial<HeaderRow>) => {
    setForm((f) => ({ ...f, headers: f.headers.map((h, idx) => (idx === i ? { ...h, ...patch } : h)) }));
  };

  const capBadges = useMemo(() => {
    if (!caps?.capabilities) return [] as Array<{ key: string; label: string }>;
    const flags: Array<[keyof NonNullable<ProviderCapabilities['capabilities']>, string]> = [
      ['streaming', i18nT('admin_providers.k_e4d8c16c')],
      ['tool_calls', i18nT('admin_providers.k_3d4d1075')],
      ['vision', i18nT('persona.k_6e81cc46')],
      ['json_mode', i18nT('admin_providers.k_8b733552')],
      ['reasoning_effort', i18nT('admin_providers.k_6164ce65')],
      ['reasoning_content', i18nT('admin_providers.k_02b5966d')],
    ];
    const out = flags
      .filter(([key]) => Boolean(caps.capabilities?.[key]))
      .map(([key, label]) => ({ key: String(key), label }));
    if (typeof caps.capabilities.max_context_tokens === 'number' && caps.capabilities.max_context_tokens > 0) {
      const kTokens = caps.capabilities.max_context_tokens >= 1000
        ? `${Math.round(caps.capabilities.max_context_tokens / 1000)}k`
        : String(caps.capabilities.max_context_tokens);
      out.push({ key: 'max_context_tokens', label: i18nT('admin_providers.contextTokensBadge', { v0: kTokens }) });
    }
    if (typeof caps.capabilities.max_concurrency === 'number' && caps.capabilities.max_concurrency > 0) {
      out.push({ key: 'max_concurrency', label: i18nT('admin_providers.concurrencyBadge', { v0: caps.capabilities.max_concurrency }) });
    }
    return out;
  }, [caps]);

  const showCapabilitiesRow = Boolean(caps && (caps.error || capBadges.length > 0 || caps.plugin_id));
  const hideBuiltInBaseUrl = declaredKeys.has('base_url');
  const hideBuiltInKeys = declaredKeys.has('api_key') || declaredKeys.has('api_keys');

  return (
    <ConsoleShell>
      <ConsoleHeading
        kicker={i18nT('admin_providers.kickerProviders')}
        title={i18nT('nav.consoleProviders')}
        desc={i18nT('admin_providers.k_ff6231cd')}
      />

      {/* 顶部 tab：源类型 */}
      <div className="flex items-center gap-1 mb-4 border-b border-outline-variant/25">
        {TABS.map((t) => (
          <button
            key={t.kind}
            type="button"
            aria-pressed={kind === t.kind}
            onClick={() => { setKind(t.kind); startNew(t.kind); }}
            className={cn(
              'px-4 py-2 text-body-sm border-b-2 -mb-px transition-colors duration-short3 cursor-pointer',
              kind === t.kind
                ? 'border-primary text-on-surface font-medium'
                : 'border-transparent text-on-surface-variant hover:text-on-surface',
            )}
          >
            {t.label}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => void reload()} disabled={isBusy('load')}>
            {isBusy('load') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {i18nT('common.refresh')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => startNew()}>
            <Plus className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_1287610c')}
          </Button>
        </span>
      </div>

      <p className="text-caption text-on-surface-variant mb-4" data-testid="tab-hint">
        {TABS.find((t) => t.kind === kind)?.hint}
      </p>

      {(notice || error) && (
        <div
          className={cn(
            'mb-3 px-3 py-2 rounded-cw-xs text-caption border',
            error ? 'border-error/40 text-error bg-error/5' : 'border-primary/30 text-primary bg-primary/5',
          )}
          role={error ? 'alert' : 'status'}
        >
          {error || notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4">
        {/* 左侧：该类型的源列表 */}
        <aside className="bg-surface-container border border-outline-variant/30 rounded-cw-md overflow-hidden">
          <div className="px-3 py-2 border-b border-outline-variant/20 font-mono text-label-sm text-on-surface-variant">
            {i18nT('admin_providers.k_374a54c1')}{kindSources.length})
          </div>
          {kindSources.length === 0 && (
            <p className="p-4 text-caption text-on-surface-variant/70">{i18nT('admin_providers.k_81e5c7f1')}</p>
          )}
          <ul className="divide-y divide-outline-variant/15" data-testid="source-list">
            {kindSources.map((src) => {
              const active = src.id === selectedId;
              const pName = providerDisplayName(available, src.kind ?? kind, asText(src.provider));
              return (
                <li key={src.id}>
                  <button
                    type="button"
                    onClick={() => selectSource(src)}
                    data-testid={`source-${src.id}`}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'w-full text-left px-3 py-2.5 transition-colors cursor-pointer',
                      active ? 'bg-primary/10 text-on-surface' : 'hover:bg-surface-container-high text-on-surface-variant',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-body-sm font-medium truncate">{asText(src.name)}</span>
                      {src.has_keys && <KeyRound className="w-3.5 h-3.5 text-track-audio shrink-0" />}
                    </div>
                    <div className="mt-0.5 text-caption font-mono text-on-surface-variant/70 truncate">
                      {i18nT('admin_providers.sourceMetaSummary', {
                        v0: pName,
                        v1: src.key_count ?? 0,
                        v2: src.models?.length ?? 0,
                      })}
                    </div>
                    {src.plugin_id && (
                      <div className="mt-1">
                        <span
                          className="inline-block px-1.5 py-0.5 rounded-cw-xs bg-primary/10 text-[10px] font-mono text-primary"
                          data-testid={`source-plugin-${src.id}`}
                        >
                          {i18nT('admin_providers.k_9986b2b4')}{asText(src.plugin_id)}
                        </span>
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* 右侧：源设置 + 模型清单 + 角色 */}
        <div className="space-y-4">
          <section className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4">
            <h3 className="text-body-sm font-semibold text-on-surface mb-3">{i18nT('admin_providers.k_32720890')}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label={i18nT('admin_providers.k_41e69736')}>
                <input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="deepseek"
                  data-testid="f-name"
                  className={INPUT}
                />
              </Field>
              <Field label={i18nT('admin_providers.k_219c099b')}>
                <select
                  value={form.provider}
                  data-testid="f-provider"
                  onChange={(e) => handleProviderChange(e.target.value)}
                  className={INPUT}
                >
                  {providerOptions.length === 0 && <option value="">{i18nT('admin_providers.k_eebc4849')}</option>}
                  {providerOptions.map((p) => (
                    <option key={p} value={p}>{providerDisplayName(available, kind, p)}</option>
                  ))}
                </select>
                {(currentMeta?.local || currentMeta?.env_key) && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-variant">
                    {currentMeta.local && (
                      <span className="rounded-cw-xs bg-surface-container-high px-1.5 py-0.5 font-mono">
                        {i18nT('admin_providers.localProviderBadge')}
                      </span>
                    )}
                    {currentMeta.env_key && (
                      <span className="font-mono text-on-surface-variant/80">
                        {i18nT('admin_providers.envFallbackHint', { v0: asText(currentMeta.env_key) })}
                      </span>
                    )}
                  </div>
                )}
              </Field>

              {/* H-066：能力协商徽标（含上下文与并发，无空标签） */}
              {showCapabilitiesRow && caps && (
                <div className="md:col-span-2 flex flex-wrap items-center gap-1.5" data-testid="f-capabilities">
                  <span className="text-label-sm text-on-surface-variant">{i18nT('admin_providers.k_c4e69cee')}</span>
                  {caps.error ? (
                    <span className="text-caption text-error">{asText(caps.error)}</span>
                  ) : (
                    capBadges.map((b) => (
                      <span key={b.key} className="px-1.5 py-0.5 rounded-cw-xs bg-surface-container-high text-caption text-on-surface-variant">
                        {b.label}
                      </span>
                    ))
                  )}
                  {caps.plugin_id && (
                    <span className="px-1.5 py-0.5 rounded-cw-xs bg-primary/10 text-caption text-primary">
                      {i18nT('admin_providers.k_9986b2b4')}{asText(caps.plugin_id)}
                    </span>
                  )}
                </div>
              )}

              {!hideBuiltInBaseUrl && (
                <Field label="API Base URL">
                  <input
                    value={form.baseUrl}
                    onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
                    placeholder="https://api.deepseek.com"
                    data-testid="f-base-url"
                    className={INPUT}
                  />
                </Field>
              )}
              <Field label={i18nT('admin_providers.k_66c29fba')}>
                <input
                  value={form.timeoutSec}
                  onChange={(e) => setForm((f) => ({ ...f, timeoutSec: e.target.value }))}
                  placeholder="120"
                  data-testid="f-timeout"
                  className={INPUT}
                />
              </Field>
              <Field label={i18nT('admin_providers.k_903f8d36')}>
                <input
                  value={form.proxy}
                  onChange={(e) => setForm((f) => ({ ...f, proxy: e.target.value }))}
                  placeholder="http://127.0.0.1:7890"
                  data-testid="f-proxy"
                  className={INPUT}
                />
              </Field>
              <Field label={i18nT('admin_providers.k_6dba9164')}>
                <input value={selectedId || i18nT('admin_providers.k_90c16639')} readOnly data-testid="f-id" className={cn(INPUT, 'opacity-70')} />
              </Field>
            </div>

            {/* API Key 多条目安全管理（D1） */}
            {!hideBuiltInKeys && (
              <ProviderSecretKeys
                keys={form.keys}
                onChange={(nextKeys) => setForm((f) => ({ ...f, keys: nextKeys }))}
              />
            )}

            {/* 插件声明的 config 字段（不变量 #24） */}
            <ProviderSchemaFields
              declared={declared}
              config={form.config}
              onChange={(name, next) => setForm((f) => ({ ...f, config: { ...f.config, [name]: next } }))}
            />

            {/* 自定义请求头 */}
            <div className="mt-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-mono text-label-sm text-on-surface-variant">{i18nT('admin_providers.k_3d135198')}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setForm((f) => ({ ...f, headers: [...f.headers, { key: '', value: '' }] }))}
                >
                  <Plus className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_c6aa505f')}
                </Button>
              </div>
              <div className="space-y-2" data-testid="header-list">
                {form.headers.map((h, i) => (
                  <div key={`hdr-${i}`} className="flex items-center gap-2">
                    <input
                      value={h.key}
                      aria-label={i18nT('admin_providers.headerKeyPlaceholder')}
                      placeholder={i18nT('admin_providers.headerKeyPlaceholder')}
                      className={INPUT}
                      onChange={(e) => setHeader(i, { key: e.target.value })}
                    />
                    <input
                      value={h.value}
                      aria-label={i18nT('admin_providers.headerValuePlaceholder')}
                      placeholder={i18nT('admin_providers.headerValuePlaceholder')}
                      className={INPUT}
                      onChange={(e) => setHeader(i, { value: e.target.value })}
                    />
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={i18nT('admin_providers.k_ea382e21', { v0: i + 1 })}
                      onClick={() => setForm((f) => ({ ...f, headers: f.headers.filter((_, idx) => idx !== i) }))}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 mt-4">
              <Button size="sm" onClick={() => void save()} disabled={isBusy('save')}>
                {isBusy('save') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                {i18nT('common.save')}
              </Button>
              {selectedId && (
                <>
                  <Button size="sm" variant="outline" onClick={() => void testSource()} disabled={isBusy('test')} data-testid="test-source">
                    {isBusy('test') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                    {i18nT('settings.testConnection')}
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => void removeSource()} disabled={isBusy('remove')}>
                    <Trash2 className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_56e36be8')}
                  </Button>
                </>
              )}
            </div>
          </section>

          {/* 模型清单 */}
          <section className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-body-sm font-semibold text-on-surface">{i18nT('admin_providers.k_c775700f')}</h3>
              <span className="flex items-center gap-2">
                <span className="text-caption text-on-surface-variant/70" data-testid="fetch-state" data-state={fetchState}>
                  {fetchState === 'loading' && i18nT('admin_providers.k_6f4d0cc7')}
                  {fetchState === 'ok' && i18nT('admin_providers.k_4a35775b')}
                  {fetchState === 'empty' && i18nT('admin_providers.k_cfd4b522')}
                  {fetchState === 'error' && i18nT('admin_providers.k_729ca90d')}
                </span>
                <Button size="sm" variant="outline" onClick={() => void fetchModels()} disabled={isBusy('fetch')}>
                  {isBusy('fetch') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  {i18nT('admin_providers.k_941d9a6e')}
                </Button>
              </span>
            </div>
            <div className="flex items-center gap-2 mb-3">
              <input
                value={newModel}
                onChange={(e) => setNewModel(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void addCustomModel(); }}
                placeholder={i18nT('admin_providers.k_80eb488a')}
                aria-label={i18nT('admin_providers.k_80eb488a')}
                data-testid="new-model"
                className={INPUT}
              />
              <Button size="sm" variant="outline" onClick={() => void addCustomModel()} disabled={isBusy('model')}>
                <Plus className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_25be0fa2')}
              </Button>
            </div>
            <ul className="divide-y divide-outline-variant/15" data-testid="model-list">
              {form.models.length === 0 && (
                <li className="py-3 text-caption text-on-surface-variant/70">{i18nT('admin_providers.k_bc6d7cec')}</li>
              )}
              {form.models.map((m) => (
                <li key={m.id} className="py-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={i18nT('admin_providers.k_295b13b9', { v0: asText(m.id) })}
                      aria-pressed={m.enabled ?? true}
                      disabled={isBusy(`toggle-${m.id}`)}
                      onClick={() => void toggleModel(m)}
                      className="text-on-surface-variant hover:text-primary cursor-pointer disabled:opacity-40"
                    >
                      {(m.enabled ?? true)
                        ? <Star className="w-3.5 h-3.5 text-track-audio" />
                        : <StarOff className="w-3.5 h-3.5" />}
                    </button>
                    {editingModel === m.id ? (
                      <>
                        <input
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          className={INPUT}
                          data-testid={`rename-${m.id}`}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void renameModel(m, renameDraft);
                            if (e.key === 'Escape') setEditingModel('');
                          }}
                        />
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={i18nT('admin_providers.k_c3458f36', { v0: asText(m.id) })}
                          onClick={() => void renameModel(m, renameDraft)}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={i18nT('admin_providers.k_f07cacb9', { v0: asText(m.id) })}
                          onClick={() => setEditingModel('')}
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    ) : (
                      <>
                        <span className={cn('font-mono text-caption flex-1 truncate', (m.enabled ?? true) ? 'text-on-surface' : 'text-on-surface-variant/50 line-through')}>
                          {asText(m.id)}{m.name && m.name !== m.id ? ` (${asText(m.name)})` : ''}
                        </span>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={i18nT('admin_providers.k_d1d437b3', { v0: asText(m.id) })}
                          onClick={() => {
                            setEditingGeneration((cur) => (cur === m.id ? '' : m.id));
                            setGenDraft((d) => ({
                              ...d,
                              [m.id]: {
                                temperature: m.generation?.temperature?.toString() ?? '',
                                top_p: m.generation?.top_p?.toString() ?? '',
                                max_tokens: m.generation?.max_tokens?.toString() ?? '',
                              },
                            }));
                          }}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={i18nT('persona.k_a6aff3c0', { v0: asText(m.id) })}
                          onClick={() => { setEditingModel(m.id); setRenameDraft(asText(m.name) || m.id); }}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={isBusy(`del-${m.id}`)}
                          aria-label={i18nT('admin_providers.k_66ea6c90', { v0: asText(m.id) })}
                          onClick={() => void removeModel(m.id)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                  {editingGeneration === m.id && (
                    <div className="mt-2 ml-5 p-2.5 rounded-cw-xs bg-surface border border-outline-variant/25 space-y-2" data-testid={`generation-${m.id}`}>
                      <p className="text-[11px] text-on-surface-variant/80 leading-relaxed" data-testid={`generation-caveat-${m.id}`}>
                        {i18nT('admin_providers.k_48e61c05')}
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        {(['temperature', 'top_p', 'max_tokens'] as const).map((field) => {
                          const lim = GENERATION_LIMITS[field];
                          const val = genDraft[m.id]?.[field] ?? '';
                          return (
                            <label key={field} className="block">
                              <span className="block font-mono text-[11px] text-on-surface-variant mb-0.5">
                                {lim.label} ({lim.min}–{lim.max})
                              </span>
                              <input
                                value={val}
                                aria-label={`${lim.label} ${m.id}`}
                                placeholder={i18nT('admin_providers.k_be1cfaf8')}
                                onChange={(e) => setGenDraft((d) => ({
                                  ...d,
                                  [m.id]: { ...(d[m.id] ?? {}), [field]: e.target.value },
                                }))}
                                className={INPUT}
                              />
                            </label>
                          );
                        })}
                      </div>
                      {genErrors[m.id] && (
                        <p className="text-caption text-error" data-testid={`generation-error-${m.id}`}>
                          {genErrors[m.id]}
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        <Button size="sm" onClick={() => void saveGeneration(m)} disabled={isBusy(`gen-${m.id}`)}>
                          {i18nT('admin_providers.k_3fab71cb')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingGeneration('')}>
                          {i18nT('common.cancel')}
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>

          {/* 角色分配 */}
          <section className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4">
            <h3 className="text-body-sm font-semibold text-on-surface mb-1">{i18nT('admin_providers.k_77afe1b0')}</h3>
            <p className="text-caption text-on-surface-variant mb-3">
              {i18nT('admin_providers.k_1c1c7cdf')}
              <span className="text-on-surface-variant/70"> {i18nT('admin_providers.k_5a1fcb02')}</span>
            </p>
            <div className="space-y-2" data-testid="role-bindings">
              {kindRoles.map((role) => {
                const boundSource = sources.find((s) => s.id === roles[role]?.source_id);
                const modelOptions = (boundSource?.models ?? []).filter((m) => m.enabled ?? true);
                return (
                  <div key={role} className="flex flex-wrap items-center gap-3">
                    <span className="w-[110px] shrink-0 font-mono text-label-sm text-on-surface">
                      {ROLE_LABELS[role]}
                    </span>
                    <select
                      value={roles[role]?.source_id ?? ''}
                      data-testid={`role-${role}`}
                      aria-label={ROLE_LABELS[role]}
                      onChange={(e) => void bindRole(role, e.target.value, undefined)}
                      disabled={isBusy(`role-${role}`)}
                      className={cn(INPUT, 'max-w-[240px]')}
                    >
                      <option value="">{i18nT('persona.k_4141a513')}</option>
                      {kindSources.map((s) => (
                        <option key={s.id} value={s.id}>{asText(s.name)}</option>
                      ))}
                    </select>
                    <select
                      value={roles[role]?.model ?? ''}
                      data-testid={`role-model-${role}`}
                      disabled={!roles[role]?.source_id || isBusy(`role-${role}`)}
                      onChange={(e) => void bindRole(role, roles[role]?.source_id ?? '', e.target.value)}
                      className={cn(INPUT, 'max-w-[220px]')}
                      title={i18nT('admin_providers.k_02fb8a9e')}
                    >
                      <option value="">{i18nT('admin_providers.k_db0b7da9')}</option>
                      {modelOptions.map((m) => (
                        <option key={m.id} value={m.id}>{asText(m.id)}</option>
                      ))}
                    </select>
                    {boundSource && modelOptions.length === 0 && (
                      <span className="text-caption text-error shrink-0">{i18nT('admin_providers.k_2bad4aac')}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </ConsoleShell>
  );
}

const INPUT = 'w-full bg-surface rounded-cw-xs px-2.5 py-1.5 text-body-sm text-on-surface outline-none '
  + 'border border-outline-variant/30 focus:border-primary';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  useTranslation();
  return (
    <label className="block">
      <span className="block font-mono text-label-sm text-on-surface-variant mb-1">{label}</span>
      {children}
    </label>
  );
}
