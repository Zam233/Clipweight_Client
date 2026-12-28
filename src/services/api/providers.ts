import { getApiClient } from './client';
import { t as i18nT } from '@/i18n';

/** 源类型（对应「模型提供商」页顶部 tab） */
export type ProviderKind = 'llm' | 'embedding' | 'rerank' | 'tts' | 'image' | 'subject_detector';

/** 角色（工程文件按角色分配：主/Flash/视觉/动画规划/动画代码 LLM、嵌入、重排序、语音、图像、主体检测） */
export type ProviderRole =
  | 'main'
  | 'flash'
  | 'vision'
  | 'animation_planner'
  | 'animation_codegen'
  | 'embed'
  | 'rerank'
  | 'tts'
  | 'image'
  | 'subject_detector';

/**
 * 逐模型生成参数（2026-10-28 PRD B4）。
 *
 * 语义：缺席 = 沿用调用方/默认值；显式数值 = 真实下发给该模型的每次请求
 * （含工具循环每一轮）。
 */
export interface ModelGeneration {
  temperature?: number;
  top_p?: number;
  max_tokens?: number;
}

/** 各参数的合法区间（与后端 `provider_sources.GENERATION_LIMITS` 一致）。 */
export const GENERATION_LIMITS: Record<keyof ModelGeneration, { min: number; max: number; int: boolean; label: string }> = {
  temperature: { min: 0, max: 2, int: false, label: 'temperature' },
  top_p: { min: 0, max: 1, int: false, label: 'top_p' },
  max_tokens: { min: 1, max: 200000, int: true, label: 'max_tokens' },
};

export interface GenerationValidation {
  /** 只含合法值（空串/未填 = 不提交该键） */
  value: ModelGeneration;
  /** 字段 → 可读错误（页面 inline 显示，不静默吞掉） */
  errors: Partial<Record<keyof ModelGeneration, string>>;
}

/** 校验用户在模型行填的生成参数；非法值不进 payload。 */
export function validateGeneration(raw: Partial<Record<keyof ModelGeneration, string | number | null | undefined>>): GenerationValidation {
  const value: ModelGeneration = {};
  const errors: GenerationValidation['errors'] = {};
  (Object.keys(GENERATION_LIMITS) as Array<keyof ModelGeneration>).forEach((key) => {
    const limits = GENERATION_LIMITS[key];
    const rawInput = raw[key];
    const input = typeof rawInput === 'string' ? rawInput.trim() : rawInput;
    if (input === undefined || input === null || input === '') return;
    const num = typeof input === 'number' ? input : Number(input);
    if (!Number.isFinite(num)) {
      errors[key] = i18nT('runtime.k_8dd2518f', { v0: limits.label });
      return;
    }
    if (limits.int && !Number.isInteger(num)) {
      errors[key] = i18nT('runtime.mustBeInteger', { v0: limits.label });
      return;
    }
    if (num < limits.min || num > limits.max) {
      errors[key] = i18nT('runtime.k_cb5c0a23', { v0: limits.label, v1: limits.min, v2: limits.max });
      return;
    }
    value[key] = num;
  });
  return { value, errors };
}

/** 模型列表探测的状态与错误码（与后端 `providers/model_listing.py` 一致） */
export type ModelListingStatus = 'ok' | 'empty' | 'unsupported' | 'error';
export const LISTING_STATUSES: ModelListingStatus[] = ['ok', 'empty', 'unsupported', 'error'];
export type ModelListingErrorCode =
  | 'provider_unsupported'
  | 'http_error'
  | 'invalid_response'
  | 'credential_error'
  | 'timeout';
export const LISTING_ERROR_CODES: ModelListingErrorCode[] = [
  'provider_unsupported', 'http_error', 'invalid_response', 'credential_error', 'timeout',
];

export interface ProviderModel {
  id: string;
  name?: string;
  enabled?: boolean;
  generation?: ModelGeneration;
}

/** 源（脱敏形态：明文密钥绝不回传，只有掩码） */
export interface ProviderSource {
  id: string;
  name: string;
  kind: ProviderKind;
  provider: string;
  base_url?: string;
  timeout_sec?: number | null;
  proxy?: string;
  headers?: Record<string, string>;
  models?: ProviderModel[];
  /** 插件声明的 config（secret 字段读回是掩码；回传掩码 = 保留旧值） */
  config?: Record<string, unknown>;
  /**
   * 这条源的**实现提供方**（H-036）。空串 = 内置实现；否则是插件 id。
   * 后端按当前注册表实时推导（不落盘），插件装卸后立刻准确。
   */
  plugin_id?: string;
  /** 每条密钥的掩码（顺序与后端一致，编辑时回传掩码=保留旧值） */
  api_keys_masked?: string[];
  key_count?: number;
  has_keys?: boolean;
  created_at?: number;
  updated_at?: number;
}

export interface RoleBinding {
  source_id: string;
  model: string;
}

export type RoleBindings = Partial<Record<ProviderRole, RoleBinding>>;

export interface ProviderDisplayMeta {
  /** 显示名（插件声明；前端不得按厂商硬编码补 label） */
  name?: string;
  /** 参考音频是否需要宿主上传为公网 URL */
  needs_uploader?: boolean;
  /** 是否支持本项目的音色克隆协议 */
  clone_supported?: boolean;
  local?: boolean;
  env_key?: string;
}

export interface AvailableProviders {
  llm_provider: string[];
  tts_provider: string[];
  embedding_provider: string[];
  rerank_provider: string[];
  /** AI 生图 provider（第 20 类贡献，2026-11-14 image-provider-plugin PRD） */
  image_provider?: string[];
  /** 主体检测 provider（M4 自主构图，插件贡献，按 schemas/provider_meta 驱动） */
  subject_detector_provider?: string[];
  role_kinds: Partial<Record<ProviderRole, ProviderKind>>;
  tts_aliases: Record<string, string>;
  /** kind -> provider id -> 展示元数据（B7/B8 后 provider 归插件，label 由能力方声明） */
  provider_meta?: Record<string, Record<string, ProviderDisplayMeta>>;
}

/** provider 的能力协商结果（后端按实现真实返回，不是按名字猜）。 */
export interface ProviderCapabilities {
  provider: string;
  kind: ProviderKind;
  /** 空串 = 内置实现 */
  plugin_id: string;
  model: string;
  capabilities: {
    streaming?: boolean;
    tool_calls?: boolean;
    json_mode?: boolean;
    vision?: boolean;
    max_context_tokens?: number;
    max_concurrency?: number;
    arbitrary_models?: boolean;
    reasoning_effort?: boolean;
    reasoning_content?: boolean;
    reasoning_streaming?: boolean;
    generation_params?: string[];
  } | null;
  error?: string;
}
export interface ProviderSourceInput {
  name: string;
  kind?: ProviderKind;
  provider?: string;
  base_url?: string;
  timeout_sec?: number | null;
  proxy?: string;
  headers?: Record<string, string>;
  api_keys?: string[];
  models?: ProviderModel[];
  /** 插件声明的 config（B1-T4：secret 字段服务端加密、回显掩码） */
  config?: Record<string, string>;
}

/** 插件在 manifest 里声明的一个配置字段（`config_schema` 的一项）。 */
export interface ProviderConfigField {
  type?: string;
  label?: string;
  default?: string | number | boolean;
  required?: boolean;
  options?: Array<string | { value: string; label?: string }>;
  /** true = 密钥：服务端加密落盘，读回只给掩码 */
  secret?: boolean;
  placeholder?: string;
}

/** 插件声明的 provider 配置 schema（后端 `/api/providers/schemas` 下发）。 */
export interface ProviderDeclaredSchema {
  id: string;
  plugin_id: string;
  config_schema: Record<string, ProviderConfigField>;
  capabilities: Record<string, unknown>;
  unknown_capability_keys: string[];
}

/** 取某个 (kind, provider) 的插件声明；没有声明 → null（走内置字段）。 */
export function schemaFor(
  schemas: Record<string, ProviderDeclaredSchema[]> | null,
  kind: ProviderKind,
  provider: string,
): ProviderDeclaredSchema | null {
  if (!schemas || !provider) return null;
  const list = schemas[`${kind}_provider`] ?? [];
  return list.find((s) => s.id === provider) ?? null;
}

/** 源类型 → 门面 provider 列表键（下拉选项的唯一来源） */
export const KIND_PROVIDER_KEY: Record<ProviderKind, keyof AvailableProviders> = {
  llm: 'llm_provider',
  embedding: 'embedding_provider',
  rerank: 'rerank_provider',
  tts: 'tts_provider',
  image: 'image_provider',
  subject_detector: 'subject_detector_provider',
};

/** 源类型 → 该 tab 下可分配的角色（兜底表；运行时优先以 available.role_kinds 合并） */
export const KIND_ROLES: Record<ProviderKind, ProviderRole[]> = {
  llm: ['main', 'flash', 'vision', 'animation_planner', 'animation_codegen'],
  embedding: ['embed'],
  rerank: ['rerank'],
  tts: ['tts'],
  image: ['image'],
  subject_detector: ['subject_detector'],
};

/** 从后端下发的 `available.role_kinds` 推导某 kind 下的全部角色（遵循不变量 #24）。 */
export function rolesForKind(
  available: AvailableProviders | null,
  kind: ProviderKind,
): ProviderRole[] {
  const base = KIND_ROLES[kind] ?? [];
  const rk = available?.role_kinds;
  if (!rk) return base;
  const fromServer = (Object.entries(rk) as Array<[ProviderRole, ProviderKind]>)
    .filter(([, k]) => k === kind)
    .map(([r]) => r);
  return Array.from(new Set([...base, ...fromServer]));
}

export const ROLE_LABELS: Record<ProviderRole, string> = {
  get main() { return i18nT('runtime.k_06df4212'); },
  get flash() { return i18nT('runtime.flashLlm'); },
  get vision() { return i18nT('runtime.k_2bee30fa'); },
  get animation_planner() { return i18nT('closeoutR3.roleAnimationPlanner'); },
  get animation_codegen() { return i18nT('closeoutR3.roleAnimationCodegen'); },
  get embed() { return i18nT('runtime.k_501dda39'); },
  get rerank() { return i18nT('runtime.k_4e814056'); },
  get tts() { return i18nT('admin_providers.k_38340c27'); },
  get image() { return i18nT('runtime.k_86f96a17'); },
  subject_detector: '主体检测',
};


/** 从 available.provider_meta 取某 provider 的展示元数据（不变量 #24）。 */
export function providerDisplayMeta(
  available: AvailableProviders | null,
  kind: ProviderKind,
  providerId: string,
): ProviderDisplayMeta | null {
  if (!available?.provider_meta || !providerId) return null;
  const bucket = available.provider_meta[`${kind}_provider`] ?? available.provider_meta[kind];
  return bucket?.[providerId] ?? null;
}

/** 人类可读 provider 展示名（回落为原始 id，不猜厂商）。 */
export function providerDisplayName(
  available: AvailableProviders | null,
  kind: ProviderKind,
  providerId: string,
): string {
  const meta = providerDisplayMeta(available, kind, providerId);
  return (typeof meta?.name === 'string' && meta.name.trim()) ? meta.name.trim() : providerId;
}

/** 按 schema 默认值生成初始 config 映射。 */
export function defaultConfigFromSchema(schema: ProviderDeclaredSchema | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!schema?.config_schema) return out;
  for (const [k, spec] of Object.entries(schema.config_schema)) {
    if (spec?.default !== undefined && spec.default !== null) {
      out[k] = String(spec.default);
    }
  }
  return out;
}

/** 提交前校验表单（超时正数、重复 Header、Schema 必填项）。返回首个可读错误或 null。 */
export function validateSourceForm(
  input: {
    name: string;
    provider: string;
    timeoutSec: string;
    headers: { key: string; value: string }[];
    config?: Record<string, string>;
  },
  declared: ProviderDeclaredSchema | null,
): string | null {
  const trimmedTimeout = input.timeoutSec.trim();
  if (trimmedTimeout) {
    const t = Number(trimmedTimeout);
    if (!Number.isFinite(t) || t <= 0) {
      return i18nT('admin_providers.invalidTimeout');
    }
  }
  const seenHeaders = new Set<string>();
  for (const h of input.headers) {
    const k = h.key.trim().toLowerCase();
    if (!k) continue;
    if (seenHeaders.has(k)) {
      return i18nT('admin_providers.duplicateHeader', { v0: h.key.trim() });
    }
    seenHeaders.add(k);
  }
  if (declared?.config_schema) {
    for (const [fieldKey, spec] of Object.entries(declared.config_schema)) {
      if (spec?.required && !(input.config?.[fieldKey] ?? '').trim()) {
        const lbl = (typeof spec.label === 'string' && spec.label) ? spec.label : fieldKey;
        return i18nT('admin_providers.requiredFieldMissing', { v0: lbl });
      }
    }
  }
  return null;
}

export function providersForKind(
  available: AvailableProviders | null,
  kind: ProviderKind,
): string[] {
  if (!available) return [];
  const key = KIND_PROVIDER_KEY[kind];
  const list = available[key];
  return Array.isArray(list) ? list : [];
}

export const providersApi = {
  /** 源列表（可按类型过滤）+ 角色绑定总览 */
  async list(kind?: ProviderKind): Promise<{ sources: ProviderSource[]; roles: RoleBindings }> {
    const { data } = await getApiClient().get('/api/providers', {
      params: kind ? { kind } : undefined,
    });
    return {
      sources: Array.isArray(data?.sources) ? data.sources : [],
      roles: (data?.roles ?? {}) as RoleBindings,
    };
  },

  /** 各类型可选 provider 名（门面驱动，含插件贡献） */
  async available(): Promise<AvailableProviders> {
    const { data } = await getApiClient().get('/api/providers/available');
    return {
      llm_provider: data?.llm_provider ?? [],
      tts_provider: data?.tts_provider ?? [],
      embedding_provider: data?.embedding_provider ?? [],
      rerank_provider: data?.rerank_provider ?? [],
      image_provider: data?.image_provider ?? [],
      subject_detector_provider: data?.subject_detector_provider ?? [],
      role_kinds: data?.role_kinds ?? ({} as Record<ProviderRole, ProviderKind>),
      tts_aliases: data?.tts_aliases ?? {},
      provider_meta: data?.provider_meta ?? {},
    };
  },

  /**
   * 某个 provider 的能力协商结果（H-066）。前端据此显示「支持 reasoning 强度 / 会回吐
   * 思考内容」等徽标，避免按 provider 名字猜能力给出假按钮。
   */
  async capabilities(kind: ProviderKind, provider: string, model = ''): Promise<ProviderCapabilities> {
    const { data } = await getApiClient().get('/api/providers/capabilities', {
      params: { kind, provider, ...(model ? { model } : {}) },
    });
    return data as ProviderCapabilities;
  },
  /** 插件声明的 provider 配置 schema（schema 驱动表单的唯一数据源） */
  async schemas(kind?: ProviderKind): Promise<Record<string, ProviderDeclaredSchema[]>> {
    const { data } = await getApiClient().get('/api/providers/schemas', {
      params: kind ? { kind: `${kind}_provider` } : undefined,
    });
    const raw = data?.schemas;
    return raw && typeof raw === 'object' ? (raw as Record<string, ProviderDeclaredSchema[]>) : {};
  },

  async create(payload: ProviderSourceInput): Promise<ProviderSource> {
    const { data } = await getApiClient().post('/api/providers', payload);
    return data;
  },

  async update(id: string, payload: Partial<ProviderSourceInput>): Promise<ProviderSource> {
    const { data } = await getApiClient().put(`/api/providers/${id}`, payload);
    return data;
  },

  async remove(id: string): Promise<void> {
    await getApiClient().delete(`/api/providers/${id}`);
  },

  /** 绑定/解绑角色（source_id 为空串 = 解绑） */
  async setRole(role: ProviderRole, sourceId: string, model = ''): Promise<unknown> {
    const { data } = await getApiClient().put('/api/providers/roles', {
      role, source_id: sourceId, model,
    });
    return data;
  },

  async setModels(id: string, models: ProviderModel[]): Promise<ProviderSource> {
    const { data } = await getApiClient().post(`/api/providers/${id}/models`, { models });
    return data;
  },

  async upsertModel(id: string, model: ProviderModel): Promise<ProviderSource> {
    const { data } = await getApiClient().post(`/api/providers/${id}/models/upsert`, model);
    return data;
  },

  async deleteModel(id: string, modelId: string): Promise<ProviderSource> {
    const { data } = await getApiClient().delete(
      `/api/providers/${id}/models/${encodeURIComponent(modelId)}`,
    );
    return data;
  },

  /**
   * 「获取模型列表」（2026-10-28 PRD B6）：返回状态机而不是一个裸数组。
   *
   * - `status='ok'` 时才覆盖已有模型；
   * - `empty`/`unsupported`/`error` 都带可读 `note`，前端保留旧清单并继续允许手动添加；
   * - `errorCode` 区分 `provider_unsupported / http_error / invalid_response /
   *   credential_error / timeout`（旧后端没有这些字段时回落为 `empty`/`error`）。
   */
  async fetchModels(id: string): Promise<{
    status: ModelListingStatus;
    models: ProviderModel[];
    note: string;
    errorCode?: ModelListingErrorCode;
  }> {
    const { data } = await getApiClient().post(`/api/providers/${id}/models/fetch`);
    const models = Array.isArray(data?.models) ? (data.models as ProviderModel[]) : [];
    const raw = typeof data?.status === 'string' ? data.status : '';
    const status: ModelListingStatus = LISTING_STATUSES.includes(raw as ModelListingStatus)
      ? (raw as ModelListingStatus)
      : (models.length ? 'ok' : 'empty');
    const code = typeof data?.error_code === 'string' ? data.error_code : '';
    return {
      status,
      models,
      note: typeof data?.note === 'string' ? data.note : '',
      errorCode: LISTING_ERROR_CODES.includes(code as ModelListingErrorCode)
        ? (code as ModelListingErrorCode)
        : undefined,
    };
  },

  /** B3：探测某个源（不改动角色绑定）。失败也返回 200，按 ok 展示。 */
  async testSource(id: string): Promise<{ ok: boolean; latencyMs?: number; detail: string }> {
    const { data } = await getApiClient().post(`/api/providers/${id}/test`);
    return {
      ok: Boolean(data?.ok),
      latencyMs: typeof data?.latency_ms === 'number' ? data.latency_ms : undefined,
      detail: typeof data?.detail === 'string' ? data.detail : '',
    };
  },
};

/** 表单 → 请求体：掩码条目原样回传（后端按「含 **** = 保留旧值」处理） */
export function buildSourcePayload(input: {
  name: string;
  kind: ProviderKind;
  provider: string;
  baseUrl: string;
  timeoutSec: string;
  proxy: string;
  headers: { key: string; value: string }[];
  keys: string[];
  config?: Record<string, string>;
  clearEmptyTimeout?: boolean;
}): ProviderSourceInput {
  const headers: Record<string, string> = {};
  for (const h of input.headers) {
    const key = h.key.trim();
    if (key) headers[key] = h.value;
  }
  const payload: ProviderSourceInput = {
    name: input.name.trim(),
    kind: input.kind,
    provider: input.provider,
    base_url: input.baseUrl.trim(),
    proxy: input.proxy.trim(),
    headers,
    api_keys: input.keys.map((k) => k.trim()).filter(Boolean),
  };
  const configEntries = Object.entries(input.config ?? {})
    .map(([k, v]) => [k, String(v ?? '')] as const);
  if (configEntries.length) payload.config = Object.fromEntries(configEntries);
  const trimmedTimeout = input.timeoutSec.trim();
  const t = Number(trimmedTimeout);
  if (trimmedTimeout && Number.isFinite(t) && t > 0) payload.timeout_sec = t;
  else if (!trimmedTimeout && input.clearEmptyTimeout) payload.timeout_sec = null;
  return payload;
}


