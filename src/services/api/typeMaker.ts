import { getApiClient } from './client';
import { t as i18nT } from '@/i18n';
import type {
  CreativeBundle,
  TypePluginCheckResult,
  TypePluginRequirementsManifest,
} from '@/types/creativeBundle';

export interface ShotParams {
  min_shot_sec: number;
  max_shot_sec: number;
  transition_type: string;
  transition_duration_sec: number;
  cut_on_beat: boolean;
}

export interface PersonaMappingItem {
  source: string;
  transform: string;
  scale_factor: number;
}

/** 提示词槽位（键固定 10 个：身份层 3 + 阶段层 7）。 */
export interface PromptSlot {
  text: string;
  priority?: number;
  max_chars?: number;
}

/** 机器可读参数规则：strict 覆盖用户值，soft 只记录。 */
export interface ParamRule {
  key: string;
  mode: 'floor' | 'ceiling' | 'exact' | 'forbid' | 'require';
  value: number | string | boolean;
  reason: string;
  enforce: 'strict' | 'soft';
}

/** 同一性的可测代理指标。 */
export interface SignatureTrait {
  name: string;
  mode: 'require_ge' | 'require_le' | 'require_between';
  value: number;
  value_max?: number;
  enforce: 'strict' | 'soft';
  reason: string;
}

export interface PlanSchema {
  required: string[];
  optional: string[];
  custom_allowed: boolean;
}

export interface TypeDeclares {
  required_animation_markers?: string[];
  outro_animation?: boolean;
  opening_animation?: boolean;
  semantic_qa_default?: boolean;
  search_hint?: string;
  neighbors?: string[];
  requires?: string[];
  plan_schema?: PlanSchema;
}

export interface TypeDefinition {
  id: string;
  name: string;
  description: string;
  /** 六元组合蓝图（2026-12-21 P0 #11 一等契约） */
  bundle?: CreativeBundle;
  forked_from?: string;
  legacy_compat?: Record<string, unknown>;
  builtin?: boolean;
  /** 历史兼容字段（不再由新 UI 暴露） */
  shot_params?: ShotParams;
  persona_mapping?: Record<string, PersonaMappingItem>;
  post_process?: Record<string, unknown>;
  tags?: string[];
  cover_image?: string;
  cover_url?: string;
  sort_order?: number;
  /** 类型规范（PRD Part I F1/F3/F14） */
  prompts?: Record<string, PromptSlot>;
  param_rules?: ParamRule[];
  signature_traits?: SignatureTrait[];
  declares?: TypeDeclares;
  waivers?: string[];
  /** 由插件注册的工具/Skill 自动生成的插件依赖 JSON 清单与实时检查结果 */
  plugin_requirements?: TypePluginRequirementsManifest;
  plugin_check?: TypePluginCheckResult;
}

/** 槽位键（与后端 SLOT_KEYS 一致；`global` 是 `genre` 的别名）。 */
export const IDENTITY_SLOTS = ['genre', 'anti_patterns', 'lexicon'] as const;
export const STAGE_SLOTS = [
  'structure',
  'material',
  'edit',
  'animation',
  'audio',
  'subtitle',
  'quality',
] as const;
export const SLOT_LABELS: Record<string, string> = {
  get genre() { return i18nT('runtime.k_a88d0335'); },
  get anti_patterns() { return i18nT('runtime.k_1403a8f9'); },
  get lexicon() { return i18nT('runtime.k_2c82f7a0'); },
  get structure() { return i18nT('feat_agent.k_953c96d7'); },
  get material() { return i18nT('runtime.k_df481d6a'); },
  get edit() { return i18nT('feat_agent.k_801f1d23'); },
  get animation() { return i18nT('export.k_135f634f'); },
  get audio() { return i18nT('export.k_461189f1'); },
  get subtitle() { return i18nT('admin_typeMaker.k_aaa5f2e9'); },
  get quality() { return i18nT('feat_agent.k_ba360761'); },
};

export interface TypeListItem {
  id: string;
  name: string;
  description: string;
  builtin: boolean;
  tags: string[];
  cover_url?: string;
  sort_order?: number;
  visual_theme_id?: string;
  preview_swatches?: string[];
  skill_ids?: string[];
  capability_count?: number;
  forked_from?: string;
  required_plugins?: string[];
  plugins_ready?: boolean;
  missing_plugins?: string[];
  disabled_plugins?: string[];
}

export interface TypePluginRequirementsResponse {
  manifest: TypePluginRequirementsManifest;
  check: TypePluginCheckResult;
}

export interface TypeForkResult {
  status: string;
  id: string;
  forked_from: string;
  cover_url?: string;
  bundle?: CreativeBundle;
}

export interface TypePreviewResult {
  valid: boolean;
  errors: string[];
  shot_params: ShotParams;
  sample_translation: Record<string, unknown>;
}

export interface TypeMutationResult {
  status: string;
  id: string;
  file?: string;
  plugin_requirements_file?: string;
  plugin_requirements?: TypePluginRequirementsManifest;
}

export interface SpecIssue {
  code: string;
  message: string;
  where?: string;
}

export interface ValidateResult {
  ok: boolean;
  errors: SpecIssue[];
  warnings: SpecIssue[];
}

export interface ParamTrace {
  source_layer?: string;
  source_id?: string;
  overridden_by?: string;
  reason?: string;
  [key: string]: unknown;
}

export interface ParamConflict {
  code: string;
  key: string;
  message: string;
  winner_layer?: string;
  user_value?: unknown;
  rule_value?: unknown;
  enforce?: 'strict' | 'soft';
  reason?: string;
}

export interface TraitPreview {
  name: string;
  mode: string;
  threshold: number;
  feasible?: boolean | null;
  note?: string;
}

export interface Deformation {
  code: string;
  reasons: string[];
  suggested_type?: string | null;
  note?: string;
}

export interface ResolveResult {
  params: Record<string, unknown>;
  trace: Record<string, ParamTrace>;
  conflicts: ParamConflict[];
  traits: TraitPreview[];
  deformation: Deformation | null;
  prompts: Record<string, string>;
  dropped_slots: string[];
}

export interface TraitJudgement {
  name: string;
  mode: string;
  threshold: number;
  value: number;
  passed: boolean;
  enforce: string;
  reason?: string;
}

export interface GenreCheckResult {
  type_id: string;
  traits_declared: number;
  measured: Record<string, number>;
  ok: boolean;
  judge: string;
  judge_detail: Record<string, unknown>;
  summary: string;
  traits: TraitJudgement[];
  mismatches: string[];
  warnings: string[];
}

export const typeMakerApi = {
  async list(): Promise<TypeListItem[]> {
    const { data } = await getApiClient().get<TypeListItem[]>('/api/type-maker/list');
    return data;
  },

  async uploadCover(typeId: string, file: File): Promise<{ cover_url: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const { data } = await getApiClient().post<{ cover_url: string }>(
      `/api/type-maker/${encodeURIComponent(typeId)}/cover`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return data;
  },

  async get(id: string): Promise<TypeDefinition> {
    const { data } = await getApiClient().get(`/api/type-maker/${id}`);
    return data as TypeDefinition;
  },

  async create(definition: Partial<TypeDefinition> & { name: string }): Promise<TypeMutationResult> {
    const { data } = await getApiClient().post<TypeMutationResult>('/api/type-maker/create', definition);
    return data;
  },

  async update(id: string, definition: Partial<TypeDefinition>): Promise<TypeMutationResult> {
    const { data } = await getApiClient().put<TypeMutationResult>(`/api/type-maker/${id}`, definition);
    return data;
  },

  async remove(id: string): Promise<void> {
    await getApiClient().delete(`/api/type-maker/${id}`);
  },

  /** 一键克隆（Fork）任意内置或自定义类型为可编辑的用户六元类型。 */
  async fork(
    typeId: string,
    payload: { new_id: string; new_name?: string },
  ): Promise<TypeForkResult> {
    const { data } = await getApiClient().post<TypeForkResult>(
      `/api/type-maker/${encodeURIComponent(typeId)}/fork`,
      payload,
    );
    return data;
  },

  async preview(definition: TypeDefinition): Promise<TypePreviewResult> {
    const { data } = await getApiClient().post<TypePreviewResult>('/api/type-maker/preview', definition);
    return data;
  },

  /** 干跑规范校验（悬空数字 / 规则自洽 / 指标矛盾 / 槽位合法）。 */
  async validate(definition: Partial<TypeDefinition>): Promise<ValidateResult> {
    const { data } = await getApiClient().post<ValidateResult>('/api/type-maker/validate', definition);
    return data;
  },

  /** 干跑裁决：最终参数 + 冲突 + 变形判定（保存前预览用）。 */
  async resolve(definition: Partial<TypeDefinition> & { user_params?: Record<string, unknown> }): Promise<ResolveResult> {
    const { data } = await getApiClient().post<ResolveResult>('/api/type-maker/resolve', definition);
    return data;
  },

  /** 类型同一性校验：给时间线，返回指标与逐条判定。 */
  async genreCheck(
    typeId: string,
    payload: { timeline: unknown; bpm?: number; beat_zero_sec?: number; enable_genre_judge?: boolean },
  ): Promise<GenreCheckResult> {
    const { data } = await getApiClient().post<GenreCheckResult>(
      `/api/type-maker/${typeId}/genre-check`,
      payload,
    );
    return data;
  },

  /** 获取指定类型的 `.plugins.json` 插件依赖声明与实时就绪检查。 */
  async pluginRequirements(typeId: string): Promise<TypePluginRequirementsResponse> {
    const { data } = await getApiClient().get<TypePluginRequirementsResponse>(
      `/api/type-maker/${encodeURIComponent(typeId)}/plugin-requirements`,
    );
    return data;
  },

  /** 干跑计算六元蓝图将写入 `.plugins.json` 的必需插件声明（保存前预览用）。 */
  async resolvePluginRequirements(payload: {
    id?: string;
    name?: string;
    bundle: CreativeBundle;
  }): Promise<TypePluginRequirementsResponse> {
    const { data } = await getApiClient().post<TypePluginRequirementsResponse>(
      '/api/type-maker/resolve-plugin-requirements',
      payload,
    );
    return data;
  },
};
