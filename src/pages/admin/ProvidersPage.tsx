import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ConsoleShell, ConsoleHeading } from './ConsoleShell';
import { Button, ConfirmDialog } from '@/components/ui';
import { toast } from '@/stores/toastStore';
import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import { extractApiErrorMessage } from '@/services/api/errorMessage';
import {
  providersApi, providersForKind, buildSourcePayload, rolesForKind, ROLE_LABELS,
  validateGeneration, validateSourceForm, GENERATION_LIMITS,
  providerDisplayMeta, providerDisplayName, defaultConfigFromSchema,
  type AvailableProviders, type ProviderKind, type ProviderModel, type ProviderRole,
  type ProviderSource, type RoleBindings, type ModelGeneration,
  type ProviderDeclaredSchema, schemaFor, type ProviderCapabilities,
} from '@/services/api/providers';
import { ProviderSecretKeys } from '@/features/providers/ProviderSecretKeys';
import { ProviderSchemaFields } from '@/features/providers/ProviderSchemaFields';
import {
  Plus, Trash2, RefreshCw, Loader2, Save, KeyRound, Pencil, Check, X,
  Activity, SlidersHorizontal, ChevronDown, ChevronRight, Search,
  ExternalLink, AlertTriangle, CheckCircle2, XCircle,
} from 'lucide-react';

const TABS: { kind: ProviderKind; label: string; hint: string }[] = [
  { kind: 'llm', label: 'LLM', get hint() { return i18nT('admin_providers.k_28ae5448'); } },
  { kind: 'embedding', get label() { return i18nT('admin_providers.k_d1e30103'); }, get hint() { return i18nT('admin_providers.k_b1ba9d29'); } },
  { kind: 'rerank', get label() { return i18nT('admin_providers.k_d676727c'); }, get hint() { return i18nT('admin_providers.k_62a7ea85'); } },
  { kind: 'tts', get label() { return i18nT('admin_providers.k_38340c27'); }, get hint() { return i18nT('admin_providers.k_7c4af14f'); } },
  { kind: 'image', get label() { return i18nT('admin_providers.k_fe8e0abd'); }, get hint() { return i18nT('admin_providers.k_1d1508d0'); } },
  {
    kind: 'subject_detector',
    label: '主体检测',
    hint: '配置主体检测 Provider（下拉与配置字段由后端 available.provider_meta 与 /api/providers/schemas 自动驱动）。',
  },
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

/** 仅比较源设置字段（models 改动即刻持久化，不计入源表单脏态） */
function formSettingsSignature(f: FormState): string {
  return JSON.stringify({
    name: f.name,
    provider: f.provider,
    baseUrl: f.baseUrl,
    timeoutSec: f.timeoutSec,
    proxy: f.proxy,
    headers: f.headers,
    keys: f.keys,
    config: f.config,
  });
}

function countAdvancedOverrides(f: Pick<FormState, 'timeoutSec' | 'proxy' | 'headers'>): number {
  let n = 0;
  if (f.timeoutSec.trim()) n += 1;
  if (f.proxy.trim()) n += 1;
  n += f.headers.filter((h) => h.key.trim() || h.value.trim()).length;
  return n;
}

type ConfirmState =
  | null
  | { kind: 'dirty'; onProceed: () => void }
  | { kind: 'deleteSource' }
  | { kind: 'deleteModel'; modelId: string };

/**
 * ProvidersPage — 「模型提供商」控制台（WP-1.1 密钥芯片化与竞态收口 + WP-2.1 脏态守卫/折叠高级项/模型目录搜索与批量操作/孤儿角色告警）。
 */
export function ProvidersPage() {
  useTranslation();
  const [kind, setKind] = useState<ProviderKind>('llm');
  const [sources, setSources] = useState<ProviderSource[]>([]);
  const [roles, setRoles] = useState<RoleBindings>({});
  const [available, setAvailable] = useState<AvailableProviders | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [baselineForm, setBaselineForm] = useState<FormState>(EMPTY_FORM);
  const [selectedId, setSelectedId] = useState('');
  const [busyKeys, setBusyKeys] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [editingModel, setEditingModel] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const [fetchState, setFetchState] = useState<'idle' | 'loading' | 'ok' | 'empty' | 'error'>('idle');
  const [editingGeneration, setEditingGeneration] = useState('');
  const [newModel, setNewModel] = useState('');
  const [modelQuery, setModelQuery] = useState('');
  const [schemas, setSchemas] = useState<Record<string, ProviderDeclaredSchema[]>>({});
  const [caps, setCaps] = useState<ProviderCapabilities | null>(null);
  const [genDraft, setGenDraft] = useState<Record<string, Partial<Record<keyof ModelGeneration, string>>>>({});
  const [genErrors, setGenErrors] = useState<Record<string, string>>({});
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; latencyMs?: number }>>({});

  const activeSourceRef = useRef('');
  activeSourceRef.current = selectedId;
  const sourceOpGenRef = useRef(0);
  const didAutoSelectRef = useRef(false);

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

  const isDirty = useMemo(
    () => formSettingsSignature(form) !== formSettingsSignature(baselineForm),
    [form, baselineForm],
  );

  const resetTransientUi = () => {
    sourceOpGenRef.current += 1;
    setFetchState('idle');
    setEditingModel('');
    setRenameDraft('');
    setEditingGeneration('');
    setGenDraft({});
    setGenErrors({});
    setNewModel('');
    setModelQuery('');
  };

  const applySelectedSource = useCallback((
    src: ProviderSource,
    targetKind: ProviderKind,
    schemaMap: Record<string, ProviderDeclaredSchema[]>,
  ) => {
    resetTransientUi();
    activeSourceRef.current = src.id;
    setSelectedId(src.id);
    const nextForm = toForm(src);
    const defCfg = defaultConfigFromSchema(schemaFor(schemaMap, src.kind ?? targetKind, nextForm.provider));
    const hydrated: FormState = { ...nextForm, config: { ...defCfg, ...nextForm.config } };
    setForm(hydrated);
    setBaselineForm(hydrated);
    // 有高级项覆盖时自动展开，让用户一目了然看到当前生效的 timeout/proxy/headers
    setAdvancedOpen(countAdvancedOverrides(hydrated) > 0);
    setNotice('');
    setError('');
  }, []);

  const applyNewSource = useCallback((
    targetKind: ProviderKind,
    avail: AvailableProviders | null,
    schemaMap: Record<string, ProviderDeclaredSchema[]>,
    showNotice = true,
  ) => {
    resetTransientUi();
    activeSourceRef.current = '';
    const opts = providersForKind(avail, targetKind);
    const first = opts[0] ?? '';
    const defCfg = defaultConfigFromSchema(schemaFor(schemaMap, targetKind, first));
    const nextForm: FormState = { ...EMPTY_FORM, provider: first, keys: [''], config: defCfg };
    setSelectedId('');
    setForm(nextForm);
    setBaselineForm(nextForm);
    setAdvancedOpen(false);
    setNotice(showNotice ? i18nT('admin_providers.k_a85f983c') : '');
    setError('');
  }, []);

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
      // WP-2.1：首次加载默认选中当前 Tab 首个已有源（无源则保持新建态）
      if (!didAutoSelectRef.current) {
        didAutoSelectRef.current = true;
        if (!activeSourceRef.current) {
          const firstInKind = list.sources.find((s) => (s.kind ?? 'llm') === 'llm');
          if (firstInKind) {
            applySelectedSource(firstInKind, 'llm', schemaMap);
          } else {
            applyNewSource('llm', avail, schemaMap, false);
          }
        }
      }
    } catch (e) {
      setError(extractApiErrorMessage(e, i18nT('admin_providers.k_f6b7a41e')));
    } finally {
      stopBusy('load');
    }
  }, [applySelectedSource, applyNewSource]);

  useEffect(() => { void reload(); }, [reload]);

  const kindCounts = useMemo(() => {
    const counts: Record<ProviderKind, number> = {
      llm: 0,
      embedding: 0,
      rerank: 0,
      tts: 0,
      image: 0,
      subject_detector: 0,
    };
    for (const s of sources) {
      const k = (s.kind ?? 'llm') as ProviderKind;
      if (k in counts) counts[k] += 1;
    }
    return counts;
  }, [sources]);

  const kindSources = useMemo(
    () => sources.filter((s) => (s.kind ?? 'llm') === kind),
    [sources, kind],
  );
  const providerOptions = useMemo(() => providersForKind(available, kind), [available, kind]);
  const kindRoles = useMemo(() => rolesForKind(available, kind), [available, kind]);
  const declared = useMemo(() => schemaFor(schemas, kind, form.provider), [schemas, kind, form.provider]);
  const declaredKeys = useMemo(() => new Set(Object.keys(declared?.config_schema ?? {})), [declared]);
  const currentMeta = useMemo(() => providerDisplayMeta(available, kind, form.provider), [available, kind, form.provider]);
  const selectedSource = useMemo(() => sources.find((s) => s.id === selectedId) ?? null, [sources, selectedId]);
  const advancedOverrideCount = useMemo(() => countAdvancedOverrides(form), [form]);

  useEffect(() => {
    let alive = true;
    if (!form.provider) { setCaps(null); return () => { alive = false; }; }
    void providersApi.capabilities(kind, form.provider)
      .then((res) => { if (alive) setCaps(res); })
      .catch(() => { if (alive) setCaps(null); });
    return () => { alive = false; };
  }, [kind, form.provider]);

  // B2：新建态下 available 到达时同步首个 provider 且对齐 baseline（避免无故标脏）
  useEffect(() => {
    if (!selectedId && !form.provider && providerOptions.length > 0) {
      const first = providerOptions[0];
      const defCfg = defaultConfigFromSchema(schemaFor(schemas, kind, first));
      setForm((f) => (f.provider ? f : { ...f, provider: first, config: { ...defCfg, ...f.config } }));
      setBaselineForm((b) => (b.provider ? b : { ...b, provider: first, config: { ...defCfg, ...b.config } }));
    }
  }, [selectedId, form.provider, providerOptions, schemas, kind]);

  const guardDirty = (action: () => void) => {
    if (isDirty) {
      setConfirmState({ kind: 'dirty', onProceed: action });
      return;
    }
    action();
  };

  const selectSource = (src: ProviderSource) => {
    if (src.id === selectedId && !isDirty) return;
    guardDirty(() => applySelectedSource(src, kind, schemas));
  };

  const startNew = (targetKind?: ProviderKind) => {
    const k = targetKind ?? kind;
    guardDirty(() => applyNewSource(k, available, schemas, true));
  };

  const switchTab = (nextKind: ProviderKind) => {
    if (nextKind === kind) return;
    guardDirty(() => {
      setKind(nextKind);
      const firstInKind = sources.find((s) => (s.kind ?? 'llm') === nextKind);
      if (firstInKind) {
        applySelectedSource(firstInKind, nextKind, schemas);
      } else {
        applyNewSource(nextKind, available, schemas, false);
      }
    });
  };

  const handleProviderChange = (nextProvider: string) => {
    const defCfg = defaultConfigFromSchema(schemaFor(schemas, kind, nextProvider));
    setForm((f) => ({ ...f, provider: nextProvider, config: defCfg }));
  };

  const discardChanges = () => {
    setForm(baselineForm);
    setError('');
    setNotice('');
  };

  const save = async (): Promise<string | null> => {
    setError('');
    if (!form.name.trim()) { setError(i18nT('admin_providers.k_a6824fa7')); return null; }
    if (!form.provider.trim()) {
      setError(i18nT('admin_providers.k_beaab51e', { v0: kind }));
      return null;
    }
    const validationErr = validateSourceForm(form, declared);
    if (validationErr) { setError(validationErr); return null; }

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

      activeSourceRef.current = saved.id;
      setSelectedId(saved.id);
      let syncedForm: FormState;
      if (saved.api_keys_masked || saved.config || saved.base_url !== undefined) {
        const next = toForm(saved);
        const defCfg = defaultConfigFromSchema(schemaFor(schemas, kind, next.provider));
        syncedForm = { ...next, config: { ...defCfg, ...next.config } };
      } else {
        syncedForm = { ...form, id: saved.id, name: saved.name ?? form.name };
      }
      setForm(syncedForm);
      setBaselineForm(syncedForm);

      if (wasNew && form.models.length > 0) {
        await providersApi.setModels(saved.id, form.models);
      }
      const msg = i18nT('admin_providers.k_d77262b3', { v0: asText(saved.name) });
      setNotice(msg);
      toast(msg, 'success');
      await reload();
      return saved.id;
    } catch (e) {
      const msg = extractApiErrorMessage(e, i18nT('settingsPanels.k_40525a73'));
      setError(msg);
      toast(msg, 'error');
      return null;
    } finally {
      stopBusy('save');
    }
  };

  const performRemoveSource = async () => {
    if (!selectedId) return;
    startBusy('remove');
    setError('');
    setNotice('');
    try {
      await providersApi.remove(selectedId);
      const msg = i18nT('admin_providers.k_68ac5619');
      applyNewSource(kind, available, schemas, false);
      setNotice(msg);
      toast(msg, 'success');
      await reload();
    } catch (e) {
      const msg = extractApiErrorMessage(e, i18nT('persona.k_72250c59'));
      setError(msg);
      toast(msg, 'error');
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
        const msg = i18nT('admin_providers.k_505e1d8b', { v0: models.length });
        setNotice(msg);
        toast(msg, 'success');
        await reload();
      } else {
        setFetchState(status === 'error' ? 'error' : 'empty');
        const hint = note || (status === 'unsupported'
          ? i18nT('admin_providers.k_fc077bc4')
          : i18nT('admin_providers.k_a611fab2'));
        const msg = errorCode ? `${hint} (${errorCode})` : hint;
        if (status === 'error') {
          setError(msg);
          toast(msg, 'error');
        } else {
          setNotice(msg);
        }
      }
    } catch (e) {
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      setFetchState('error');
      const msg = extractApiErrorMessage(e, i18nT('admin_providers.k_ec8760e5'));
      setError(msg);
      toast(msg, 'error');
    } finally {
      stopBusy('fetch');
    }
  };

  const addCustomModel = async () => {
    const id = newModel.trim();
    if (!id) return;
    if (!selectedId) { setError(i18nT('admin_providers.k_8d4e678b')); return; }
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
      const msg = i18nT('admin_providers.k_98fe1029', { v0: id });
      setNotice(msg);
      toast(msg, 'success');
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

  const batchToggleModels = async (enableAll: boolean) => {
    if (!selectedId || form.models.length === 0) return;
    const targetId = selectedId;
    const gen = sourceOpGenRef.current;
    const prevModels = form.models;
    const nextModels = prevModels.map((m) => ({ ...m, enabled: enableAll }));
    setError('');
    startBusy('batch-models');
    setForm((f) => ({ ...f, models: nextModels }));
    try {
      await providersApi.setModels(targetId, nextModels);
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      await reload();
    } catch (e) {
      if (activeSourceRef.current === targetId && gen === sourceOpGenRef.current) {
        setForm((f) => ({ ...f, models: prevModels }));
        setError(extractApiErrorMessage(e, i18nT('admin_providers.k_d45f6098')));
      }
    } finally {
      stopBusy('batch-models');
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

  const performRemoveModel = async (modelId: string) => {
    if (!selectedId) return;
    const targetId = selectedId;
    const gen = sourceOpGenRef.current;
    setError('');
    setNotice('');
    startBusy(`del-${modelId}`);
    try {
      const updated = await providersApi.deleteModel(targetId, modelId);
      if (activeSourceRef.current !== targetId || gen !== sourceOpGenRef.current) return;
      setForm((f) => ({ ...f, models: updated.models ?? f.models }));
      const msg = i18nT('admin_providers.k_b8b8f35d', { v0: modelId });
      setNotice(msg);
      toast(msg, 'success');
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
      const msg = sourceId
        ? i18nT('residual.roleBoundToast', { v0: ROLE_LABELS[role], v1: asText(src?.name) || sourceId, v2: chosen || i18nT('admin_providers.k_8c577dc7') })
        : i18nT('admin_providers.k_626181d4', { v0: ROLE_LABELS[role] });
      setNotice(msg);
      toast(msg, 'success');
      await reload();
    } catch (e) {
      const msg = extractApiErrorMessage(e, i18nT('admin_providers.k_eb648169'));
      setError(msg);
      toast(msg, 'error');
    } finally {
      stopBusy(`role-${role}`);
    }
  };

  const testSource = async (overrideId?: string) => {
    const targetId = overrideId ?? selectedId;
    if (!targetId) { setError(i18nT('admin_providers.k_860b46c9')); return; }
    startBusy('test');
    setError('');
    setNotice('');
    try {
      const result = await providersApi.testSource(targetId);
      if (activeSourceRef.current !== targetId) return;
      setTestResults((prev) => ({ ...prev, [targetId]: { ok: result.ok, latencyMs: result.latencyMs } }));
      if (result.ok) {
        const msg = i18nT('admin_providers.k_b921aab1', { v0: result.latencyMs ?? '-', v1: asText(result.detail) });
        setNotice(msg);
        toast(msg, 'success');
      } else {
        const msg = i18nT('admin_providers.k_fb4eb3d9', { v0: asText(result.detail) });
        setError(msg);
        toast(msg, 'error');
      }
    } catch (e) {
      if (activeSourceRef.current === targetId) {
        setTestResults((prev) => ({ ...prev, [targetId]: { ok: false } }));
        const msg = extractApiErrorMessage(e, i18nT('admin_providers.k_4184cd88'));
        setError(msg);
        toast(msg, 'error');
      }
    } finally {
      stopBusy('test');
    }
  };

  const saveAndTest = async () => {
    const savedId = await save();
    if (savedId) await testSource(savedId);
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
  const supportsGenerationParams = kind === 'llm' || Boolean(caps?.capabilities?.generation_params);

  // 计算当前源每个模型已被哪些角色绑定
  const modelRoleBadges = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!selectedId) return map;
    for (const [roleKey, binding] of Object.entries(roles)) {
      if (binding?.source_id === selectedId && binding.model) {
        const list = map.get(binding.model) ?? [];
        list.push(ROLE_LABELS[roleKey as ProviderRole] ?? roleKey);
        map.set(binding.model, list);
      }
    }
    return map;
  }, [roles, selectedId]);

  const enabledModelCount = useMemo(
    () => form.models.filter((m) => m.enabled ?? true).length,
    [form.models],
  );
  const filteredModels = useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    if (!q) return form.models;
    return form.models.filter(
      (m) => asText(m.id).toLowerCase().includes(q) || asText(m.name).toLowerCase().includes(q),
    );
  }, [form.models, modelQuery]);

  return (
    <ConsoleShell>
      <ConsoleHeading
        kicker={i18nT('admin_providers.kickerProviders')}
        title={i18nT('nav.consoleProviders')}
        desc={i18nT('admin_providers.k_ff6231cd')}
      />

      {/* 顶部 tab：源类型 + 计数（保持 button role 与精确 aria-label） */}
      <div className="flex flex-wrap items-center gap-1 mb-4 border-b border-outline-variant/25">
        {TABS.map((t) => {
          const count = kindCounts[t.kind];
          return (
            <button
              key={t.kind}
              type="button"
              aria-label={t.label}
              aria-pressed={kind === t.kind}
              onClick={() => switchTab(t.kind)}
              className={cn(
                'inline-flex items-center gap-1.5 px-4 py-2 text-body-sm border-b-2 -mb-px transition-colors duration-short3 cursor-pointer',
                kind === t.kind
                  ? 'border-primary text-on-surface font-medium'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface',
              )}
            >
              <span>{t.label}</span>
              {count > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'rounded-cw-full px-1.5 py-0.2 text-[10px] font-mono',
                    kind === t.kind ? 'bg-primary/15 text-primary' : 'bg-surface-container-high text-on-surface-variant',
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
        <span className="ml-auto flex items-center gap-2 py-1">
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
        <aside className="bg-surface-container border border-outline-variant/30 rounded-cw-md overflow-hidden self-start">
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
              const lastTest = testResults[src.id];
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
                      <span className="flex items-center gap-1 shrink-0">
                        {lastTest && (
                          <span
                            data-testid={`source-test-pill-${src.id}`}
                            className={cn(
                              'inline-flex items-center gap-0.5 rounded-cw-full px-1.5 py-0.5 text-[10px] font-mono',
                              lastTest.ok ? 'bg-track-audio/15 text-track-audio' : 'bg-error/15 text-error',
                            )}
                          >
                            {lastTest.ok ? (
                              <>
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                {i18nT('admin_providers.testStatusOk', { v0: lastTest.latencyMs ?? '-' })}
                              </>
                            ) : (
                              <>
                                <XCircle className="w-2.5 h-2.5" />
                                {i18nT('admin_providers.testStatusFail')}
                              </>
                            )}
                          </span>
                        )}
                        {src.has_keys && <KeyRound className="w-3.5 h-3.5 text-track-audio shrink-0" />}
                      </span>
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
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-body-sm font-semibold text-on-surface">{i18nT('admin_providers.k_32720890')}</h3>
              {isDirty && (
                <span
                  data-testid="dirty-indicator"
                  className="inline-flex items-center gap-1 rounded-cw-full bg-warning/15 text-warning px-2 py-0.5 text-[11px] font-medium"
                >
                  {i18nT('admin_providers.unsavedChanges')}
                </span>
              )}
            </div>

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
                {providerOptions.length === 0 && (
                  <Link
                    to="/plugins"
                    className="mt-1 inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                  >
                    {i18nT('admin_providers.goToPlugins')}
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                )}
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
                <div className="md:col-span-2">
                  <Field label="API Base URL">
                    <input
                      value={form.baseUrl}
                      onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
                      placeholder="https://api.deepseek.com"
                      data-testid="f-base-url"
                      className={INPUT}
                    />
                  </Field>
                </div>
              )}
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

            {/* WP-2.1：可折叠高级配置（Timeout / Proxy / Headers / Source ID） */}
            <div className="mt-4 border-t border-outline-variant/20 pt-3">
              <button
                type="button"
                data-testid="toggle-advanced"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((v) => !v)}
                className="flex items-center gap-1.5 text-label-sm font-medium text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                {advancedOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                <span>{i18nT('admin_providers.advancedSection')}</span>
                {advancedOverrideCount > 0 && (
                  <span className="rounded-cw-full bg-primary/12 text-primary px-1.5 py-0.5 text-[10px] font-mono">
                    {i18nT('admin_providers.advancedOverrides', { v0: advancedOverrideCount })}
                  </span>
                )}
              </button>

              {advancedOpen && (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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

                  <div>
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
                </div>
              )}
            </div>

            {/* 粘性底部操作栏 */}
            <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-outline-variant/20">
              <Button size="sm" onClick={() => void save()} disabled={isBusy('save')}>
                {isBusy('save') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                {i18nT('common.save')}
              </Button>
              {isDirty && (
                <>
                  {selectedId && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void saveAndTest()}
                      disabled={isBusy('save') || isBusy('test')}
                      data-testid="save-and-test"
                    >
                      {(isBusy('save') || isBusy('test'))
                        ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        : <Activity className="w-3.5 h-3.5" />}
                      {i18nT('admin_providers.saveAndTest')}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={discardChanges} disabled={isBusy('save')}>
                    {i18nT('admin_providers.discardChanges')}
                  </Button>
                </>
              )}
              {selectedId && !isDirty && (
                <Button size="sm" variant="outline" onClick={() => void testSource()} disabled={isBusy('test')} data-testid="test-source">
                  {isBusy('test') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                  {i18nT('settings.testConnection')}
                </Button>
              )}
              {selectedId && (
                <Button
                  size="sm"
                  variant="destructive"
                  className="ml-auto"
                  onClick={() => setConfirmState({ kind: 'deleteSource' })}
                  disabled={isBusy('remove')}
                >
                  <Trash2 className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_56e36be8')}
                </Button>
              )}
            </div>
          </section>

          {/* 模型清单 */}
          <section className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <h3 className="text-body-sm font-semibold text-on-surface">{i18nT('admin_providers.k_c775700f')}</h3>
                {form.models.length > 0 && (
                  <span className="rounded-cw-full bg-surface-container-high px-2 py-0.5 font-mono text-[11px] text-on-surface-variant">
                    {i18nT('admin_providers.modelsEnabledSummary', { v0: enabledModelCount, v1: form.models.length })}
                  </span>
                )}
              </div>
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-caption text-on-surface-variant/70" data-testid="fetch-state" data-state={fetchState}>
                  {fetchState === 'loading' && i18nT('admin_providers.k_6f4d0cc7')}
                  {fetchState === 'ok' && i18nT('admin_providers.k_4a35775b')}
                  {fetchState === 'empty' && i18nT('admin_providers.k_cfd4b522')}
                  {fetchState === 'error' && i18nT('admin_providers.k_729ca90d')}
                </span>
                {selectedId && form.models.length > 1 && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => void batchToggleModels(true)} disabled={isBusy('batch-models')}>
                      {i18nT('admin_providers.enableAllModels')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void batchToggleModels(false)} disabled={isBusy('batch-models')}>
                      {i18nT('admin_providers.disableAllModels')}
                    </Button>
                  </>
                )}
                <Button size="sm" variant="outline" onClick={() => void fetchModels()} disabled={isBusy('fetch')}>
                  {isBusy('fetch') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  {i18nT('admin_providers.k_941d9a6e')}
                </Button>
              </span>
            </div>

            {!selectedId && (
              <div
                data-testid="unsaved-model-guide"
                className="mb-3 rounded-cw-xs border border-dashed border-outline-variant/40 bg-surface/60 px-3 py-2 text-caption text-on-surface-variant"
              >
                {i18nT('admin_providers.unsavedStepGuide')}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 mb-3">
              <input
                value={newModel}
                onChange={(e) => setNewModel(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void addCustomModel(); }}
                placeholder={i18nT('admin_providers.k_80eb488a')}
                aria-label={i18nT('admin_providers.k_80eb488a')}
                data-testid="new-model"
                className={cn(INPUT, 'flex-1 min-w-[180px]')}
              />
              <Button size="sm" variant="outline" onClick={() => void addCustomModel()} disabled={isBusy('model')}>
                <Plus className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_25be0fa2')}
              </Button>
              {form.models.length > 0 && (
                <div className="relative min-w-[160px] flex-1 sm:flex-none sm:w-48">
                  <Search className="w-3.5 h-3.5 text-on-surface-variant/60 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={modelQuery}
                    onChange={(e) => setModelQuery(e.target.value)}
                    placeholder={i18nT('admin_providers.searchModelsPlaceholder')}
                    aria-label={i18nT('admin_providers.searchModelsPlaceholder')}
                    data-testid="model-search"
                    className={cn(INPUT, 'pl-8')}
                  />
                </div>
              )}
            </div>

            <ul className="divide-y divide-outline-variant/15" data-testid="model-list">
              {filteredModels.length === 0 && (
                <li className="py-3 text-caption text-on-surface-variant/70">
                  {form.models.length === 0 ? i18nT('admin_providers.k_bc6d7cec') : i18nT('common.noResults')}
                </li>
              )}
              {filteredModels.map((m) => {
                const enabled = m.enabled ?? true;
                const boundRoles = modelRoleBadges.get(m.id) ?? [];
                const hasGen = Boolean(
                  m.generation
                  && (m.generation.temperature != null || m.generation.top_p != null || m.generation.max_tokens != null),
                );
                return (
                  <li key={m.id} className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-label={i18nT('admin_providers.k_295b13b9', { v0: asText(m.id) })}
                        aria-checked={enabled}
                        disabled={isBusy(`toggle-${m.id}`)}
                        onClick={() => void toggleModel(m)}
                        className={cn(
                          'relative w-8 h-4.5 rounded-cw-full transition-colors cursor-pointer shrink-0 disabled:opacity-40',
                          enabled ? 'bg-track-audio' : 'bg-outline-variant/50',
                        )}
                      >
                        <span className={cn(
                          'absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white shadow transition-all',
                          enabled ? 'left-[16px]' : 'left-0.5',
                        )} />
                      </button>

                      {editingModel === m.id ? (
                        <>
                          <input
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            className={cn(INPUT, 'flex-1 min-w-[140px]')}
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
                          <span className={cn('font-mono text-caption flex-1 min-w-[120px] truncate', enabled ? 'text-on-surface' : 'text-on-surface-variant/50 line-through')}>
                            {asText(m.id)}{m.name && m.name !== m.id ? ` (${asText(m.name)})` : ''}
                          </span>
                          {boundRoles.map((roleLabel) => (
                            <span key={roleLabel} className="rounded-cw-xs bg-primary/12 text-primary px-1.5 py-0.5 text-[10px] font-mono shrink-0">
                              {roleLabel}
                            </span>
                          ))}
                          {hasGen && (
                            <span className="rounded-cw-xs bg-surface-container-high text-on-surface-variant px-1.5 py-0.5 text-[10px] font-mono shrink-0">
                              {i18nT('admin_providers.genConfiguredBadge')}
                            </span>
                          )}
                          {supportsGenerationParams && (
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
                          )}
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
                            onClick={() => setConfirmState({ kind: 'deleteModel', modelId: m.id })}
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
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
                );
              })}
            </ul>
          </section>

          {/* 角色分配 */}
          <section className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <h3 className="text-body-sm font-semibold text-on-surface">{i18nT('admin_providers.k_77afe1b0')}</h3>
              <Link
                to="/settings/backend-config"
                className="inline-flex items-center gap-1 text-caption text-primary hover:underline"
              >
                {i18nT('admin_providers.openBackendConfig')}
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
            <p className="text-caption text-on-surface-variant mb-3">
              {i18nT('admin_providers.k_1c1c7cdf')}
              <span className="text-on-surface-variant/70"> {i18nT('admin_providers.k_5a1fcb02')}</span>
            </p>
            <div className="space-y-2.5" data-testid="role-bindings">
              {kindRoles.map((role) => {
                const boundSourceId = roles[role]?.source_id ?? '';
                const boundModel = roles[role]?.model ?? '';
                const boundSource = sources.find((s) => s.id === boundSourceId);
                const modelOptions = (boundSource?.models ?? []).filter((m) => m.enabled ?? true);
                // B14：当前角色绑定的模型已被停用或删除时，显式在下拉框与行内告警
                const isOrphanModel = Boolean(
                  boundSourceId && boundModel && !modelOptions.some((m) => m.id === boundModel),
                );
                return (
                  <div key={role} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="w-[110px] shrink-0 font-mono text-label-sm text-on-surface">
                        {ROLE_LABELS[role]}
                      </span>
                      <select
                        value={boundSourceId}
                        data-testid={`role-${role}`}
                        aria-label={ROLE_LABELS[role]}
                        onChange={(e) => void bindRole(role, e.target.value, undefined)}
                        disabled={isBusy(`role-${role}`)}
                        className={cn(INPUT, 'max-w-[240px]')}
                      >
                        <option value="">
                          {(role === 'animation_planner' || role === 'animation_codegen')
                            ? i18nT('closeoutR3.roleFallbackMain')
                            : i18nT('persona.k_4141a513')}
                        </option>
                        {kindSources.map((s) => (
                          <option key={s.id} value={s.id}>{asText(s.name)}</option>
                        ))}
                      </select>
                      <select
                        value={boundModel}
                        data-testid={`role-model-${role}`}
                        disabled={!boundSourceId || isBusy(`role-${role}`)}
                        onChange={(e) => void bindRole(role, boundSourceId, e.target.value)}
                        className={cn(INPUT, 'max-w-[240px]', isOrphanModel && 'border-warning/60')}
                        title={i18nT('admin_providers.k_02fb8a9e')}
                      >
                        <option value="">{i18nT('admin_providers.k_db0b7da9')}</option>
                        {isOrphanModel && (
                          <option value={boundModel}>
                            {i18nT('admin_providers.orphanModelOption', { v0: asText(boundModel) })}
                          </option>
                        )}
                        {modelOptions.map((m) => (
                          <option key={m.id} value={m.id}>{asText(m.id)}</option>
                        ))}
                      </select>
                      {boundSource && modelOptions.length === 0 && (
                        <span className="text-caption text-error shrink-0">{i18nT('admin_providers.k_2bad4aac')}</span>
                      )}
                    </div>
                    {isOrphanModel && (
                      <p
                        data-testid={`role-orphan-${role}`}
                        className="ml-0 sm:ml-[122px] inline-flex items-center gap-1 text-caption text-warning"
                      >
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        {i18nT('admin_providers.orphanModelWarning', { v0: asText(boundModel) })}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* 统一确认弹窗：脏态离开 / 删除源 / 删除模型 */}
      <ConfirmDialog
        open={confirmState !== null}
        title={
          confirmState?.kind === 'dirty'
            ? i18nT('admin_providers.dirtyConfirmTitle')
            : confirmState?.kind === 'deleteSource'
              ? i18nT('admin_providers.deleteSourceTitle')
              : i18nT('admin_providers.deleteModelTitle')
        }
        description={
          confirmState?.kind === 'dirty'
            ? i18nT('admin_providers.dirtyConfirmDesc')
            : confirmState?.kind === 'deleteSource'
              ? i18nT('admin_providers.k_5f88589c', { v0: form.name || selectedId })
              : confirmState?.kind === 'deleteModel'
                ? i18nT('admin_providers.k_efb69b39', { v0: confirmState.modelId })
                : undefined
        }
        confirmLabel={
          confirmState?.kind === 'dirty'
            ? i18nT('admin_providers.dirtyConfirmAction')
            : i18nT('common.delete')
        }
        variant="danger"
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          const cur = confirmState;
          setConfirmState(null);
          if (!cur) return;
          if (cur.kind === 'dirty') {
            cur.onProceed();
          } else if (cur.kind === 'deleteSource') {
            void performRemoveSource();
          } else if (cur.kind === 'deleteModel') {
            void performRemoveModel(cur.modelId);
          }
        }}
      />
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
