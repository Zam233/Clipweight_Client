import { useCallback, useEffect, useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ConsoleShell, ConsoleHeading } from './ConsoleShell';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import {
  providersApi, providersForKind, buildSourcePayload, KIND_ROLES, ROLE_LABELS,
  validateGeneration, GENERATION_LIMITS,
  type AvailableProviders, type ProviderKind, type ProviderModel, type ProviderRole,
  type ProviderSource, type RoleBindings, type ModelGeneration,
  type ProviderDeclaredSchema, schemaFor, type ProviderCapabilities,
} from '@/services/api/providers';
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

/** config 值统一成字符串（表单只处理文本；secret 字段回显的是掩码） */
function toConfigStrings(raw: Record<string, unknown> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw ?? {})) out[k] = v == null ? '' : String(v);
  return out;
}

function toForm(src: ProviderSource): FormState {
  return {
    id: src.id,
    name: src.name ?? '',
    provider: src.provider ?? '',
    baseUrl: src.base_url ?? '',
    timeoutSec: src.timeout_sec ? String(src.timeout_sec) : '',
    proxy: src.proxy ?? '',
    headers: Object.entries(src.headers ?? {}).map(([key, value]) => ({ key, value: String(value) })),
    // 掩码回显：后端只给掩码，编辑时原样回传即「保留旧值」
    keys: (src.api_keys_masked?.length ? src.api_keys_masked : ['']).slice(),
    config: toConfigStrings(src.config),
    models: (src.models ?? []).map((m) => ({ ...m })),
  };
}

/**
 * ProvidersPage — 「模型提供商」控制台（对齐 AstronBot 的信息结构）。
 *
 * 顶部 tab = 源类型（LLM / 嵌入 / 重排序 / 语音）；左侧 = 该类型的源列表；
 * 右侧 = 源设置（ID / API Key 多条 / Base URL / 超时 / 代理 / 自定义请求头）
 * + 模型清单（获取 / 自定义 / 启用 / 编辑 / 删除）+ 角色分配。
 * provider 下拉选项来自 `/api/providers/available`（门面驱动，含插件贡献）。
 */
export function ProvidersPage() {
  useTranslation();
  const [kind, setKind] = useState<ProviderKind>('llm');
  const [sources, setSources] = useState<ProviderSource[]>([]);
  const [roles, setRoles] = useState<RoleBindings>({});
  const [available, setAvailable] = useState<AvailableProviders | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [editingModel, setEditingModel] = useState('');
  /** PL-05：重命名输入受控，确认按钮与 Enter 必须提交同一个新值（旧实现确认按钮读 m.name 旧值）。 */
  const [renameDraft, setRenameDraft] = useState('');
  /** B6：模型列表探测四态（idle = 还没点过） */
  const [fetchState, setFetchState] = useState<'idle' | 'loading' | 'ok' | 'empty' | 'error'>('idle');
  /** B4：正在编辑生成参数的模型 id（空 = 全部收起） */
  const [editingGeneration, setEditingGeneration] = useState('');
  const [newModel, setNewModel] = useState('');
  /** B1-T6：插件声明的 provider config schema（schema 驱动表单） */
  const [schemas, setSchemas] = useState<Record<string, ProviderDeclaredSchema[]>>({});
  /** H-066：当前 provider 的能力协商结果（后端按实现返回） */
  const [caps, setCaps] = useState<ProviderCapabilities | null>(null);

  const reload = useCallback(async () => {
    setBusy('load');
    setError('');
    try {
      const [list, avail, schemaMap] = await Promise.all([
        providersApi.list(),
        providersApi.available(),
        // 插件声明不可用时不该整页失败：退化为「只有内置字段」
        providersApi.schemas().catch(() => ({})),
      ]);
      setSources(list.sources);
      setRoles(list.roles);
      setAvailable(avail);
      setSchemas(schemaMap);
    } catch (e) {
      setError(e instanceof Error ? e.message : i18nT('admin_providers.k_f6b7a41e'));
    } finally {
      setBusy('');
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const kindSources = useMemo(
    () => sources.filter((s) => (s.kind ?? 'llm') === kind),
    [sources, kind],
  );
  const providerOptions = useMemo(() => providersForKind(available, kind), [available, kind]);
  const kindRoles = KIND_ROLES[kind];
  /** 当前 (kind, provider) 的插件声明；空 = 只有内置字段 */
  const declared = useMemo(() => schemaFor(schemas, kind, form.provider), [schemas, kind, form.provider]);
  const declaredFields = useMemo(() => Object.entries(declared?.config_schema ?? {}), [declared]);
  // H-066：能力协商结果随「类型 + 提供商」变化重新拉取；失败静默（诊断信息不该阻塞表单）
  useEffect(() => {
    let alive = true;
    if (!form.provider) { setCaps(null); return () => { alive = false; }; }
    void providersApi.capabilities(kind, form.provider)
      .then((res) => { if (alive) setCaps(res); })
      .catch(() => { if (alive) setCaps(null); });
    return () => { alive = false; };
  }, [kind, form.provider]);

  const selectSource = (src: ProviderSource) => {
    setSelectedId(src.id);
    setForm(toForm(src));
    setNotice('');
    setError('');
  };

  // B2：首次加载 available 后若仍处于新建态且 provider 为空，同步为当前 kind 首个可用 provider
  useEffect(() => {
    if (!selectedId && !form.provider && providerOptions.length > 0) {
      setForm((f) => (f.provider ? f : { ...f, provider: providerOptions[0] }));
    }
  }, [selectedId, form.provider, providerOptions]);

  const startNew = (targetKind?: ProviderKind) => {
    const k = targetKind ?? kind;
    const opts = providersForKind(available, k);
    setSelectedId('');
    setForm({ ...EMPTY_FORM, provider: opts[0] ?? '', keys: [''] });
    setNotice(i18nT('admin_providers.k_a85f983c'));
    setError('');
  };

  const save = async () => {
    if (!form.name.trim()) { setError(i18nT('admin_providers.k_a6824fa7')); return; }
    if (!form.provider.trim()) {
      setError(i18nT('admin_providers.k_beaab51e', { v0: kind }));
      return;
    }
    setBusy('save');
    setError('');
    try {
      const payload = buildSourcePayload({
        name: form.name, kind, provider: form.provider,
        baseUrl: form.baseUrl, timeoutSec: form.timeoutSec, proxy: form.proxy,
        headers: form.headers, keys: form.keys, config: form.config,
      });
      const saved = selectedId
        ? await providersApi.update(selectedId, payload)
        : await providersApi.create(payload);
      if (form.models.length) await providersApi.setModels(saved.id, form.models);
      setNotice(i18nT('admin_providers.k_d77262b3', { v0: saved.name }));
      setSelectedId(saved.id);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : i18nT('settingsPanels.k_40525a73'));
    } finally {
      setBusy('');
    }
  };

  const removeSource = async () => {
    if (!selectedId) return;
    // PL-06（审计 PRD §5D P2）：删除源是不可逆操作且会解绑角色，旧实现直接 DELETE。
    const who = form.name || selectedId;
    if (!window.confirm(
      i18nT('admin_providers.k_5f88589c', { v0: who }),
    )) return;
    setBusy('remove');
    try {
      await providersApi.remove(selectedId);
      setSelectedId('');
      setForm(EMPTY_FORM);
      setNotice(i18nT('admin_providers.k_68ac5619'));
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : i18nT('persona.k_72250c59'));
    } finally {
      setBusy('');
    }
  };

  const fetchModels = async () => {
    if (!selectedId) { setError(i18nT('admin_providers.k_780bbeb6')); return; }
    setBusy('fetch');
    setError('');
    setFetchState('loading');
    try {
      // B6：四态（loading/ok/empty/error）。只有 ok 才覆盖清单；
      // 失败保留已有模型，且**不**提示"已获取"。
      const { status, models, note, errorCode } = await providersApi.fetchModels(selectedId);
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
        setNotice(errorCode ? `${hint}（${errorCode}）` : hint);
        // 不清空 form.models / 不 reload：保留用户已存的模型与手动配置
      }
    } catch (e) {
      setFetchState('error');
      setError(e instanceof Error ? e.message : i18nT('admin_providers.k_ec8760e5'));
    } finally {
      setBusy('');
    }
  };

  const addCustomModel = async () => {
    const id = newModel.trim();
    if (!id) return;
    if (!selectedId) { setError(i18nT('admin_providers.k_8d4e678b')); return; }
    setBusy('model');
    try {
      const updated = await providersApi.upsertModel(selectedId, { id, name: id, enabled: true });
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      setNewModel('');
      setNotice(i18nT('admin_providers.k_98fe1029', { v0: id }));
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : i18nT('admin_providers.k_9ad94239'));
    } finally {
      setBusy('');
    }
  };

  const toggleModel = async (model: ProviderModel) => {
    if (!selectedId) return;
    const next = !(model.enabled ?? true);
    setForm((f) => ({
      ...f,
      models: f.models.map((m) => (m.id === model.id ? { ...m, enabled: next } : m)),
    }));
    try {
      const updated = await providersApi.upsertModel(selectedId, { ...model, enabled: next });
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : i18nT('admin_providers.k_d45f6098'));
    }
  };

  const renameModel = async (model: ProviderModel, name: string) => {
    if (!selectedId) return;
    const trimmed = name.trim();
    setEditingModel('');
    if (!trimmed) return;
    try {
      const updated = await providersApi.upsertModel(selectedId, { ...model, name: trimmed });
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : i18nT('projects.k_1664ff60'));
    }
  };

  /** B4：逐模型生成参数编辑（空串 = 不提交该键；非法值 inline 报错且不落库） */
  const [genDraft, setGenDraft] = useState<Record<string, Partial<Record<keyof ModelGeneration, string>>>>({});
  const [genErrors, setGenErrors] = useState<Record<string, string>>({});

  const saveGeneration = async (model: ProviderModel) => {
    if (!selectedId) return;
    const draft = genDraft[model.id] ?? {};
    const { value, errors } = validateGeneration(draft);
    if (Object.keys(errors).length) {
      setGenErrors((e) => ({
        ...e,
        [model.id]: Object.values(errors).join('；'),
      }));
      return;
    }
    setGenErrors((e) => { const next = { ...e }; delete next[model.id]; return next; });
    setBusy(`gen-${model.id}`);
    try {
      const updated = await providersApi.upsertModel(selectedId, {
        ...model,
        generation: value,
      });
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      setEditingGeneration('');
      await reload();
    } catch (e) {
      setGenErrors((prev) => ({
        ...prev,
        [model.id]: e instanceof Error ? e.message : i18nT('admin_providers.k_db94d49c'),
      }));
    } finally {
      setBusy('');
    }
  };

  const removeModel = async (modelId: string) => {
    if (!selectedId) return;
    // PL-06：删模型同样不可逆（该模型若正被角色绑定，会立刻不可用）。
    if (!window.confirm(
      i18nT('admin_providers.k_efb69b39', { v0: modelId }),
    )) return;
    try {
      const updated = await providersApi.deleteModel(selectedId, modelId);
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      setNotice(i18nT('admin_providers.k_b8b8f35d', { v0: modelId }));
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : i18nT('admin_providers.k_238c0cc1'));
    }
  };

  const bindRole = async (role: ProviderRole, sourceId: string, model?: string) => {
    setBusy(`role-${role}`);
    setError('');
    try {
      const src = sources.find((s) => s.id === sourceId);
      const enabled = (src?.models ?? []).filter((m) => m.enabled ?? true);
      // B2：模型可选——不传时退回该源第一个启用模型（此前无选择入口）
      const chosen = sourceId ? (model ?? enabled[0]?.id ?? '') : '';
      await providersApi.setRole(role, sourceId, chosen);
      setNotice(sourceId
        ? i18nT('residual.roleBoundToast', { v0: ROLE_LABELS[role], v1: src?.name ?? sourceId, v2: chosen || i18nT('admin_providers.k_8c577dc7') })
        : i18nT('admin_providers.k_626181d4', { v0: ROLE_LABELS[role] }));
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : i18nT('admin_providers.k_eb648169'));
    } finally {
      setBusy('');
    }
  };

  const testSource = async () => {
    if (!selectedId) { setError(i18nT('admin_providers.k_860b46c9')); return; }
    setBusy('test');
    setError('');
    try {
      const result = await providersApi.testSource(selectedId);
      setNotice(result.ok
        ? i18nT('admin_providers.k_b921aab1', { v0: result.latencyMs ?? '-', v1: result.detail })
        : i18nT('admin_providers.k_fb4eb3d9', { v0: result.detail }));
    } catch (e) {
      setError(e instanceof Error ? e.message : i18nT('admin_providers.k_4184cd88'));
    } finally {
      setBusy('');
    }
  };

  const setHeader = (i: number, patch: Partial<HeaderRow>) => {
    setForm((f) => ({ ...f, headers: f.headers.map((h, idx) => (idx === i ? { ...h, ...patch } : h)) }));
  };

  return (
    <ConsoleShell>
      <ConsoleHeading kicker="Settings / Providers" title={i18nT('nav.consoleProviders')}
        desc={i18nT('admin_providers.k_ff6231cd')} />

      {/* 顶部 tab：源类型 */}
      <div className="flex items-center gap-1 mb-4 border-b border-outline-variant/25">
        {TABS.map((t) => (
          <button key={t.kind} type="button" onClick={() => { setKind(t.kind); startNew(t.kind); }}
            className={cn(
              'px-4 py-2 text-body-sm border-b-2 -mb-px transition-colors duration-short3',
              kind === t.kind
                ? 'border-primary text-on-surface font-medium'
                : 'border-transparent text-on-surface-variant hover:text-on-surface',
            )}>
            {t.label}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => void reload()} disabled={busy === 'load'}>
            {busy === 'load' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {i18nT('common.refresh')} </Button>
          <Button size="sm" variant="outline" onClick={() => startNew()}>
            <Plus className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_1287610c')} </Button>
        </span>
      </div>

      <p className="text-caption text-on-surface-variant mb-4" data-testid="tab-hint">
        {TABS.find((t) => t.kind === kind)?.hint}
      </p>

      {(notice || error) && (
        <div className={cn(
          'mb-3 px-3 py-2 rounded-cw-xs text-caption border',
          error ? 'border-error/40 text-error bg-error/5' : 'border-primary/30 text-primary bg-primary/5',
        )} role={error ? 'alert' : 'status'}>
          {error || notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4">
        {/* 左侧：提供商源列表 */}
        <aside className="bg-surface-container border border-outline-variant/30 rounded-cw-md overflow-hidden">
          <div className="px-3 py-2 border-b border-outline-variant/25 font-mono text-label-sm text-on-surface-variant tracking-wider">
            {i18nT('admin_providers.k_374a54c1')}{kindSources.length})
          </div>
          <ul data-testid="source-list">
            {kindSources.length === 0 && (
              <li className="px-3 py-4 text-caption text-on-surface-variant/70">{i18nT('admin_providers.k_81e5c7f1')}</li>
            )}
            {kindSources.map((src) => {
              const boundRoles = kindRoles.filter((r) => roles[r]?.source_id === src.id);
              return (
                <li key={src.id}>
                  <button type="button" onClick={() => selectSource(src)} data-testid={`source-${src.id}`}
                    className={cn(
                      'w-full text-left px-3 py-2.5 border-b border-outline-variant/15 transition-colors duration-short3',
                      selectedId === src.id ? 'bg-primary/10' : 'hover:bg-surface-container-high',
                    )}>
                    <span className="flex items-center gap-2">
                      <span className="text-body-sm text-on-surface truncate">{src.name}</span>
                      {src.has_keys && <KeyRound className="w-3 h-3 text-track-audio shrink-0" aria-label={i18nT('admin_providers.k_a1fd4bfa')} />}
                    </span>
                    <span className="block font-mono text-caption text-on-surface-variant/70 mt-0.5">
                      {src.provider} · {src.key_count ?? 0} key(s) · {(src.models ?? []).length} model(s)
                    </span>
                    {/* H-036：这条源的实现由谁提供（插件 id）——没装/内置时后端给空串 */}
                    <span className="block text-caption text-on-surface-variant/60 mt-0.5">
                      {src.plugin_id ? i18nT('settingsPanels.k_4d2dc3e9', { v0: src.plugin_id }) : i18nT('admin_providers.k_8d2ef1b2')}
                    </span>
                    {boundRoles.length > 0 && (
                      <span className="block text-caption text-primary mt-0.5">
                        {boundRoles.map((r) => ROLE_LABELS[r]).join(' / ')}
                      </span>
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
                <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="deepseek" data-testid="f-name" className={INPUT} />
              </Field>
              <Field label={i18nT('admin_providers.k_219c099b')}>
                <select value={form.provider} data-testid="f-provider"
                  onChange={(e) => setForm((f) => ({ ...f, provider: e.target.value }))}
                  className={INPUT}>
                  {providerOptions.length === 0 && <option value="">{i18nT('admin_providers.k_eebc4849')}</option>}
                  {providerOptions.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </Field>
              {/* H-066：能力协商徽标——按实现真实返回，不按 provider 名字猜 */}
              {caps && (
                <div className="md:col-span-2 flex flex-wrap items-center gap-1.5" data-testid="f-capabilities">
                  <span className="text-label-sm text-on-surface-variant">{i18nT('admin_providers.k_c4e69cee')}</span>
                  {caps.error ? (
                    <span className="text-caption text-error">{asText(caps.error)}</span>
                  ) : !caps.capabilities ? (
                    <span className="text-caption text-on-surface-variant/60">{i18nT('common.unknown')}</span>
                  ) : (
                    [
                      ['streaming', i18nT('admin_providers.k_e4d8c16c')],
                      ['tool_calls', i18nT('admin_providers.k_3d4d1075')],
                      ['vision', i18nT('persona.k_6e81cc46')],
                      ['json_mode', i18nT('admin_providers.k_8b733552')],
                      ['reasoning_effort', i18nT('admin_providers.k_6164ce65')],
                      ['reasoning_content', i18nT('admin_providers.k_02b5966d')],
                    ]
                      .filter(([key]) => Boolean(caps.capabilities?.[key as keyof NonNullable<ProviderCapabilities['capabilities']>]))
                      .map(([key, label]) => (
                        <span key={key} className="px-1.5 py-0.5 rounded-cw-xs bg-surface-container-high text-caption text-on-surface-variant">
                          {label}
                        </span>
                      ))
                  )}
                  {caps.plugin_id && (
                    <span className="px-1.5 py-0.5 rounded-cw-xs bg-primary/10 text-caption text-primary">
                      {i18nT('admin_providers.k_9986b2b4')}{caps.plugin_id}
                    </span>
                  )}
                </div>
              )}
              <Field label="API Base URL">
                <input value={form.baseUrl} onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
                  placeholder="https://api.deepseek.com" data-testid="f-base-url" className={INPUT} />
              </Field>
              <Field label={i18nT('admin_providers.k_66c29fba')}>
                <input value={form.timeoutSec} onChange={(e) => setForm((f) => ({ ...f, timeoutSec: e.target.value }))}
                  placeholder="120" data-testid="f-timeout" className={INPUT} />
              </Field>
              <Field label={i18nT('admin_providers.k_903f8d36')}>
                <input value={form.proxy} onChange={(e) => setForm((f) => ({ ...f, proxy: e.target.value }))}
                  placeholder="http://127.0.0.1:7890" data-testid="f-proxy" className={INPUT} />
              </Field>
              <Field label={i18nT('admin_providers.k_6dba9164')}>
                <input value={selectedId || i18nT('admin_providers.k_90c16639')} readOnly data-testid="f-id" className={cn(INPUT, 'opacity-70')} />
              </Field>
            </div>

            {/* API Key：可多条 */}
            <div className="mt-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-mono text-label-sm text-on-surface-variant">
                {i18nT('admin_providers.k_4dea4fbc')} </span>
                <Button size="sm" variant="ghost"
                  onClick={() => setForm((f) => ({ ...f, keys: [...f.keys, ''] }))}>
                  <Plus className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_0f17b63b')} </Button>
              </div>
              <div className="space-y-2" data-testid="key-list">
                {form.keys.map((k, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input value={k} type="password" autoComplete="off"
                      onChange={(e) => setForm((f) => ({
                        ...f, keys: f.keys.map((x, idx) => (idx === i ? e.target.value : x)),
                      }))}
                      placeholder={k.includes('****') ? k : 'sk-...'} className={INPUT} />
                    <Button size="icon-sm" variant="ghost" aria-label={i18nT('admin_providers.k_35953fce', { v0: i + 1 })}
                      onClick={() => setForm((f) => ({ ...f, keys: f.keys.filter((_, idx) => idx !== i) }))}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            {/* 插件声明的 config 字段（B1-T6：字段来自 schema，不写死厂商字段） */}
            {declaredFields.length > 0 && (
              <div className="mt-3" data-testid="plugin-config-fields">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-mono text-label-sm text-on-surface-variant">
                    {i18nT('admin_providers.k_61a140f9')} {declared?.plugin_id ?? 'plugin'} {i18nT('admin_providers.k_e2004c49')} </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {declaredFields.map(([name, spec]) => {
                    const value = form.config[name] ?? '';
                    const label = spec.label || name;
                    const setValue = (next: string) => setForm((f) => ({
                      ...f, config: { ...f.config, [name]: next },
                    }));
                    if (Array.isArray(spec.options) && spec.options.length) {
                      return (
                        <Field key={name} label={`${label}${spec.required ? ' *' : ''}`}>
                          <select value={value} className={INPUT}
                            data-testid={`f-plugin-${name}`}
                            onChange={(e) => setValue(e.target.value)}>
                            <option value="">{i18nT('admin_providers.k_be1cfaf8')}</option>
                            {spec.options.map((opt) => {
                              const optValue = typeof opt === 'string' ? opt : opt.value;
                              const optLabel = typeof opt === 'string' ? opt : (opt.label || opt.value);
                              return <option key={optValue} value={optValue}>{optLabel}</option>;
                            })}
                          </select>
                        </Field>
                      );
                    }
                    return (
                      <Field key={name} label={`${label}${spec.required ? ' *' : ''}`}>
                        <input
                          value={value}
                          type={spec.secret ? 'password' : 'text'}
                          autoComplete="off"
                          className={INPUT}
                          data-testid={`f-plugin-${name}`}
                          placeholder={value.includes('****') ? value : (spec.placeholder || name)}
                          onChange={(e) => setValue(e.target.value)}
                        />
                      </Field>
                    );
                  })}
                </div>
                {declared?.unknown_capability_keys?.length ? (
                  <p className="mt-2 text-label-sm text-on-surface-variant/70">
                    {i18nT('admin_providers.k_f7c26bbd')}{declared.unknown_capability_keys.join('、')}{i18nT('admin_providers.k_559c6a0b')} </p>
                ) : null}
              </div>
            )}

            {/* 自定义请求头 */}
            <div className="mt-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-mono text-label-sm text-on-surface-variant">{i18nT('admin_providers.k_3d135198')}</span>
                <Button size="sm" variant="ghost"
                  onClick={() => setForm((f) => ({ ...f, headers: [...f.headers, { key: '', value: '' }] }))}>
                  <Plus className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_c6aa505f')} </Button>
              </div>
              <div className="space-y-2" data-testid="header-list">
                {form.headers.map((h, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input value={h.key} placeholder="X-Tenant" className={INPUT}
                      onChange={(e) => setHeader(i, { key: e.target.value })} />
                    <input value={h.value} placeholder="value" className={INPUT}
                      onChange={(e) => setHeader(i, { value: e.target.value })} />
                    <Button size="icon-sm" variant="ghost" aria-label={i18nT('admin_providers.k_ea382e21', { v0: i + 1 })}
                      onClick={() => setForm((f) => ({ ...f, headers: f.headers.filter((_, idx) => idx !== i) }))}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 mt-4">
              <Button size="sm" onClick={() => void save()} disabled={busy === 'save'}>
                {busy === 'save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                {i18nT('common.save')} </Button>
              {selectedId && (
                <>
                  <Button size="sm" variant="outline" onClick={() => void testSource()}
                    disabled={busy === 'test'} data-testid="test-source">
                    {busy === 'test' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                    {i18nT('settings.testConnection')} </Button>
                  <Button size="sm" variant="destructive" onClick={() => void removeSource()} disabled={busy === 'remove'}>
                    <Trash2 className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_56e36be8')} </Button>
                </>
              )}
            </div>
          </section>

          {/* 模型清单 */}
          <section className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-body-sm font-semibold text-on-surface">{i18nT('admin_providers.k_c775700f')}</h3>
              <span className="flex items-center gap-2">
                <span
                  className="text-caption text-on-surface-variant/70"
                  data-testid="fetch-state"
                  data-state={fetchState}
                >
                  {fetchState === 'loading' && i18nT('admin_providers.k_6f4d0cc7')}
                  {fetchState === 'ok' && i18nT('admin_providers.k_4a35775b')}
                  {fetchState === 'empty' && i18nT('admin_providers.k_cfd4b522')}
                  {fetchState === 'error' && i18nT('admin_providers.k_729ca90d')}
                </span>
                <Button size="sm" variant="outline" onClick={() => void fetchModels()} disabled={busy === 'fetch'}>
                  {busy === 'fetch' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  {i18nT('admin_providers.k_941d9a6e')} </Button>
              </span>
            </div>
            <div className="flex items-center gap-2 mb-3">
              <input value={newModel} onChange={(e) => setNewModel(e.target.value)}
                placeholder={i18nT('admin_providers.k_80eb488a')} data-testid="new-model" className={INPUT} />
              <Button size="sm" variant="outline" onClick={() => void addCustomModel()} disabled={busy === 'model'}>
                <Plus className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_25be0fa2')} </Button>
            </div>
            <ul className="divide-y divide-outline-variant/15" data-testid="model-list">
              {form.models.length === 0 && (
                <li className="py-3 text-caption text-on-surface-variant/70">{i18nT('admin_providers.k_bc6d7cec')}</li>
              )}
              {form.models.map((m) => (
                <li key={m.id} className="py-2">
                  <div className="flex items-center gap-2">
                  <button type="button" aria-label={i18nT('admin_providers.k_295b13b9', { v0: m.id })} onClick={() => void toggleModel(m)}
                    className="text-on-surface-variant hover:text-primary">
                    {(m.enabled ?? true)
                      ? <Star className="w-3.5 h-3.5 text-track-audio" />
                      : <StarOff className="w-3.5 h-3.5" />}
                  </button>
                  {editingModel === m.id ? (
                    <>
                      <input autoFocus value={renameDraft} onChange={(e) => setRenameDraft(e.target.value)} className={INPUT}
                        data-testid={`rename-${m.id}`}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void renameModel(m, renameDraft);
                          if (e.key === 'Escape') setEditingModel('');
                        }} />
                      <Button size="icon-sm" variant="ghost" aria-label={i18nT('admin_providers.k_c3458f36', { v0: m.id })}
                        onClick={() => void renameModel(m, renameDraft)}>
                        <Check className="w-3.5 h-3.5" />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={i18nT('admin_providers.k_f07cacb9', { v0: m.id })}
                        onClick={() => setEditingModel('')}>
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </>
                  ) : (
                    <>
                      <span className={cn('font-mono text-caption flex-1 truncate',
                        (m.enabled ?? true) ? 'text-on-surface' : 'text-on-surface-variant/50 line-through')}>
                        {m.id}{m.name && m.name !== m.id ? ` (${m.name})` : ''}
                      </span>
                      {/* B4：逐模型生成参数（temperature/top_p/max_tokens） */}
                      <Button size="icon-sm" variant="ghost" aria-label={i18nT('admin_providers.k_d1d437b3', { v0: m.id })}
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
                        }}>
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={i18nT('persona.k_a6aff3c0', { v0: m.id })}
                        onClick={() => { setEditingModel(m.id); setRenameDraft(m.name || m.id); }}>
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={i18nT('admin_providers.k_66ea6c90', { v0: m.id })}
                        onClick={() => void removeModel(m.id)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </>
                  )}
                  </div>
                  {editingGeneration === m.id && (
                    <div className="mt-2 pl-6" data-testid={`generation-${m.id}`}>
                      <p className="mb-1 text-caption text-warning" data-testid={`generation-caveat-${m.id}`}>
                        {i18nT('admin_providers.k_48e61c05')} </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {(Object.keys(GENERATION_LIMITS) as Array<keyof ModelGeneration>).map((key) => (
                          <label key={key} className="flex items-center gap-1 text-caption text-on-surface-variant">
                            <span className="font-mono">{GENERATION_LIMITS[key].label}</span>
                            <input
                              className={cn(INPUT, 'w-24')}
                              inputMode="decimal"
                              aria-label={`${GENERATION_LIMITS[key].label} ${m.id}`}
                              placeholder={String(key === 'max_tokens' ? 4096 : key === 'temperature' ? 0.7 : 1)}
                              value={genDraft[m.id]?.[key] ?? ''}
                              onChange={(e) => setGenDraft((d) => ({
                                ...d,
                                [m.id]: { ...(d[m.id] ?? {}), [key]: e.target.value },
                              }))}
                            />
                          </label>
                        ))}
                        <Button size="sm" variant="outline" disabled={busy === `gen-${m.id}`}
                          onClick={() => void saveGeneration(m)}>
                          <Check className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_3fab71cb')} </Button>
                        <Button size="sm" variant="ghost"
                          onClick={() => {
                            setEditingGeneration('');
                            setGenErrors((e) => { const next = { ...e }; delete next[m.id]; return next; });
                          }}>
                          {i18nT('common.cancel')} </Button>
                      </div>
                      {genErrors[m.id] && (
                        <p className="mt-1 text-caption text-error" data-testid={`generation-error-${m.id}`}>
                          {genErrors[m.id]}
                        </p>
                      )}
                      {m.generation && !genErrors[m.id] && (
                        <p className="mt-1 text-caption text-on-surface-variant/70">
                          {i18nT('admin_providers.k_be6ec1c1')}{Object.entries(m.generation)
                            .map(([k, v]) => `${k}=${v}`).join(' · ')}
                          <span className="ml-1 text-on-surface-variant/50">{i18nT('admin_providers.k_57c1a340')}</span>
                        </p>
                      )}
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
              {i18nT('admin_providers.k_1c1c7cdf')} <span className="text-on-surface-variant/70">
                {' '}{i18nT('admin_providers.k_5a1fcb02')} </span>
            </p>
            <div className="space-y-2" data-testid="role-bindings">
              {kindRoles.map((role) => {
                const boundSource = sources.find((s) => s.id === roles[role]?.source_id);
                const modelOptions = (boundSource?.models ?? []).filter((m) => m.enabled ?? true);
                return (
                  <div key={role} className="flex items-center gap-3">
                    <span className="w-[110px] shrink-0 font-mono text-label-sm text-on-surface">
                      {ROLE_LABELS[role]}
                    </span>
                    <select value={roles[role]?.source_id ?? ''} data-testid={`role-${role}`}
                      onChange={(e) => void bindRole(role, e.target.value, undefined)}
                      disabled={busy === `role-${role}`}
                      className={cn(INPUT, 'max-w-[240px]')}>
                      <option value="">{i18nT('persona.k_4141a513')}</option>
                      {kindSources.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                    {/* B2：模型可选（多模型源要分别给 main/flash/vision 指定） */}
                    <select
                      value={roles[role]?.model ?? ''}
                      data-testid={`role-model-${role}`}
                      disabled={!roles[role]?.source_id || busy === `role-${role}`}
                      onChange={(e) => void bindRole(role, roles[role]?.source_id ?? '', e.target.value)}
                      className={cn(INPUT, 'max-w-[220px]')}
                      title={i18nT('admin_providers.k_02fb8a9e')}
                    >
                      <option value="">{i18nT('admin_providers.k_db0b7da9')}</option>
                      {modelOptions.map((m) => (
                        <option key={m.id} value={m.id}>{m.id}</option>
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






