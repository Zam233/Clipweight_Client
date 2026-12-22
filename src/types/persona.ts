/**
 * Persona types — matching backend Persona 4-layer system
 */

export interface PersonaIdentity {
  persona_id: string;
  persona_name: string;
  version: string;
  tone: string;
  positioning?: string;
  knowledge_domains: string[];
}

export interface PersonaLanguage {
  max_sentence_length?: number;
  sentence_variance_target?: number;
  academic_density?: number;
  slang_ratio?: number;
  forbidden_patterns?: string[];
}

export interface PersonaRhythm {
  cut_density_tier?: 'low' | 'medium' | 'high' | 'extreme';
  base_shot_duration_sec?: number;
  pause_frequency?: number;
}

export interface PersonaVisual {
  color_palette?: {
    primary?: string;
    accent?: string;
    background?: string;
  };
  animation_style?: string;
  transition_weights?: Record<string, number>;
}

export interface PersonaAudio {
  voice_clone_model_id?: string | null;
  bgm_slots?: string[];
  loudness_target_lufs?: number;
}

export interface PersonaConstraints {
  max_duration_sec?: number;
  source_citation_required?: boolean;
}

/** Parameter Layer — human-readable YAML/JSON style constraints */
export interface ParameterLayer {
  persona_id?: string;
  identity: PersonaIdentity;
  language: PersonaLanguage;
  rhythm: PersonaRhythm;
  visual: PersonaVisual;
  audio: PersonaAudio;
  constraints: PersonaConstraints;
}

import { normalizeCreativeBundle, type CreativeBundle } from './creativeBundle';

export interface PersonaExemplar {
  id: string;
  title: string;
  kind: 'script' | 'clip' | 'hook' | 'ending';
  content_text: string;
  media_ref?: string;
  takeaway?: string;
}

export interface PersonaSummary {
  persona_id: string;
  persona_name: string;
  bio: string;
  positioning: string;
  audience?: string;
  voice_id: string;
  knowledge_domains: string[];
  knowledge_count: number;
  exemplar_count: number;
  visual_theme_id: string;
  preview_swatches: string[];
  skill_ids: string[];
  media_sources: string[];
  capability_count: number;
}

/** Complete Persona (v2 six-element overlay + legacy 4-layer compat) */
export interface Persona {
  schema_version?: number;
  persona_id: string;
  persona_name: string;
  version: string;
  description?: string;
  bio?: string;
  positioning?: string;
  audience?: string;
  knowledge_domains?: string[];
  voice_id?: string;
  brand_assets?: Record<string, string>;
  bundle?: CreativeBundle;
  exemplars?: PersonaExemplar[];
  parameter: ParameterLayer;
  prompt?: string;
  vision_prompt?: string;
  parent_id?: string | null;
  created_at?: string;
  updated_at?: string;
}

/**
 * P0-5: 后端 schema（规范字段名）→ 前端 UI 模型映射。
 * 消除「保存时字段名错位导致参数静默重置」的 B1 缺陷：
 * 加载时把 max_sentence_len→max_sentence_length、base_shot_duration_ms→sec、
 * palette/primary_color→color_palette、inherits→parent_id 等反向映射回来。
 */
export function personaFromBackend(raw: Record<string, unknown>): Persona {
  const p = (raw.parameter ?? {}) as Record<string, any>;
  const identity = (p.identity ?? {}) as Record<string, any>;
  const language = (p.language ?? {}) as Record<string, any>;
  const rhythm = (p.rhythm ?? {}) as Record<string, any>;
  const visual = (p.visual ?? {}) as Record<string, any>;
  const audio = (p.audio ?? {}) as Record<string, any>;
  const constraints = (p.constraints ?? {}) as Record<string, any>;

  const rawExemplars = Array.isArray(raw.exemplars) ? raw.exemplars : [];
  const exemplars: PersonaExemplar[] = rawExemplars
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((x, idx) => ({
      id: typeof x.id === 'string' && x.id ? x.id : `ex_${idx + 1}`,
      title: typeof x.title === 'string' ? x.title : '',
      kind: (['script', 'clip', 'hook', 'ending'].includes(String(x.kind))
        ? String(x.kind)
        : 'script') as PersonaExemplar['kind'],
      content_text: typeof x.content_text === 'string' ? x.content_text : '',
      media_ref: typeof x.media_ref === 'string' ? x.media_ref : '',
      takeaway: typeof x.takeaway === 'string' ? x.takeaway : '',
    }));

  return {
    schema_version: typeof raw.schema_version === 'number' ? raw.schema_version : 2,
    persona_id: String(raw.persona_id ?? ''),
    persona_name: String(raw.persona_name ?? raw.persona_id ?? ''),
    version: String(raw.version ?? '2.0.0'),
    description: typeof raw.description === 'string' ? raw.description : '',
    bio: typeof raw.bio === 'string' ? raw.bio : (typeof raw.description === 'string' ? raw.description : ''),
    positioning:
      typeof raw.positioning === 'string' && raw.positioning
        ? raw.positioning
        : (identity.positioning != null ? String(identity.positioning) : ''),
    audience: typeof raw.audience === 'string' ? raw.audience : '',
    knowledge_domains: Array.isArray(raw.knowledge_domains) && raw.knowledge_domains.length > 0
      ? raw.knowledge_domains.map(String)
      : (Array.isArray(identity.knowledge_domains) ? identity.knowledge_domains.map(String) : []),
    voice_id:
      typeof raw.voice_id === 'string' && raw.voice_id
        ? raw.voice_id
        : (audio.voice_model != null ? String(audio.voice_model) : ''),
    brand_assets:
      raw.brand_assets && typeof raw.brand_assets === 'object'
        ? (raw.brand_assets as Record<string, string>)
        : {},
    bundle: raw.bundle ? normalizeCreativeBundle(raw.bundle) : normalizeCreativeBundle(undefined),
    exemplars,
    parameter: {
      persona_id: p.persona_id != null ? String(p.persona_id) : undefined,
      identity: {
        persona_id: identity.persona_id != null ? String(identity.persona_id) : '',
        persona_name: identity.persona_name != null ? String(identity.persona_name) : '',
        version: identity.version != null ? String(identity.version) : '1.0.0',
        tone: identity.tone != null ? String(identity.tone) : 'neutral',
        positioning: identity.positioning != null ? String(identity.positioning) : '',
        knowledge_domains: Array.isArray(identity.knowledge_domains)
          ? identity.knowledge_domains.map(String)
          : [],
      },
      language: {
        max_sentence_length: typeof language.max_sentence_len === 'number' ? language.max_sentence_len : undefined,
        sentence_variance_target: typeof language.variance_target === 'number' ? language.variance_target : undefined,
        academic_density: typeof language.academic_density === 'number' ? language.academic_density : undefined,
        slang_ratio: typeof language.slang_ratio === 'number' ? language.slang_ratio : undefined,
        forbidden_patterns: Array.isArray(language.forbidden_patterns)
          ? language.forbidden_patterns.map(String)
          : undefined,
      },
      rhythm: {
        cut_density_tier:
          rhythm.cut_density_tier != null
            ? (String(rhythm.cut_density_tier) as PersonaRhythm['cut_density_tier'])
            : undefined,
        base_shot_duration_sec:
          typeof rhythm.base_shot_duration_ms === 'number' ? rhythm.base_shot_duration_ms / 1000 : undefined,
        pause_frequency: typeof rhythm.pause_frequency === 'number' ? rhythm.pause_frequency : undefined,
      },
      visual: {
        color_palette: {
          primary: typeof visual.primary_color === 'string' ? visual.primary_color : undefined,
          accent: typeof visual.accent_color === 'string' ? visual.accent_color : undefined,
          background: typeof visual.background_color === 'string' ? visual.background_color : undefined,
        },
        animation_style: visual.animation_style != null ? String(visual.animation_style) : undefined,
        transition_weights:
          visual.transition_weights && typeof visual.transition_weights === 'object'
            ? (visual.transition_weights as Record<string, number>)
            : undefined,
      },
      audio: {
        voice_clone_model_id: audio.voice_model != null ? String(audio.voice_model) : null,
        bgm_slots:
          audio.bgm_slots && typeof audio.bgm_slots === 'object'
            ? Object.values(audio.bgm_slots as Record<string, unknown>).flat().map(String)
            : undefined,
        loudness_target_lufs: typeof audio.target_loudness_lufs === 'number' ? audio.target_loudness_lufs : undefined,
      },
      constraints: {
        max_duration_sec: typeof constraints.max_duration_sec === 'number' ? constraints.max_duration_sec : undefined,
        source_citation_required:
          typeof constraints.require_source_citation === 'boolean' ? constraints.require_source_citation : undefined,
      },
    },
    prompt: typeof raw.prompt === 'string' ? raw.prompt : undefined,
    vision_prompt: typeof raw.vision_prompt === 'string' ? raw.vision_prompt : undefined,
    parent_id: raw.inherits != null ? String(raw.inherits) : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : undefined,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  };
}

/**
 * P0-05：构造「保留后端专有字段」的保存负载。
 * PUT /api/persona/{id} 是全量替换语义，而 personaFromBackend 是单向子集映射——
 * 直接把 UI 模型回传会把前端不认识的字段（identity.class_perspective、
 * language.allowed_patterns、rhythm.cut_profile、visual.animation_styles、
 * audio.subtitle_enabled、constraints.forbidden_topics/min_duration_sec、
 * 多槽位 bgm_slots 等）静默重置为 schema 默认值。
 * 以 GET 的原始 manifest 为基底，仅覆盖 UI 实际可编辑的映射字段；
 * UI 值为 undefined 的键不写（JSON 序列化丢弃 → raw 原值保留）。
 */
export function buildUpdatePayload(
  ui: Persona,
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const p = (raw.parameter ?? {}) as Record<string, any>;
  const identity = (p.identity ?? {}) as Record<string, any>;
  const language = (p.language ?? {}) as Record<string, any>;
  const rhythm = (p.rhythm ?? {}) as Record<string, any>;
  const visual = (p.visual ?? {}) as Record<string, any>;
  const audio = (p.audio ?? {}) as Record<string, any>;
  const constraints = (p.constraints ?? {}) as Record<string, any>;
  const uiP = ui.parameter;

  const nextIdentity: Record<string, unknown> = { ...identity };
  nextIdentity.persona_name = ui.persona_name;
  nextIdentity.tone = uiP.identity.tone;
  nextIdentity.positioning = uiP.identity.positioning;
  nextIdentity.knowledge_domains = uiP.identity.knowledge_domains;

  const nextLanguage: Record<string, unknown> = { ...language };
  if (uiP.language.max_sentence_length !== undefined)
    nextLanguage.max_sentence_len = uiP.language.max_sentence_length;
  if (uiP.language.academic_density !== undefined)
    nextLanguage.academic_density = uiP.language.academic_density;
  if (uiP.language.slang_ratio !== undefined)
    nextLanguage.slang_ratio = uiP.language.slang_ratio;
  if (uiP.language.forbidden_patterns !== undefined)
    nextLanguage.forbidden_patterns = uiP.language.forbidden_patterns;

  const nextRhythm: Record<string, unknown> = { ...rhythm };
  if (uiP.rhythm.cut_density_tier !== undefined)
    nextRhythm.cut_density_tier = uiP.rhythm.cut_density_tier;
  if (uiP.rhythm.base_shot_duration_sec !== undefined)
    nextRhythm.base_shot_duration_ms = Math.round(uiP.rhythm.base_shot_duration_sec * 1000);
  if (uiP.rhythm.pause_frequency !== undefined)
    nextRhythm.pause_frequency = uiP.rhythm.pause_frequency;

  const nextVisual: Record<string, unknown> = { ...visual };
  const pal = uiP.visual.color_palette;
  if (pal?.primary !== undefined) nextVisual.primary_color = pal.primary;
  if (pal?.accent !== undefined) nextVisual.accent_color = pal.accent;
  if (pal?.background !== undefined) nextVisual.background_color = pal.background;
  if (uiP.visual.animation_style !== undefined)
    nextVisual.animation_style = uiP.visual.animation_style;
  if (uiP.visual.transition_weights !== undefined)
    nextVisual.transition_weights = uiP.visual.transition_weights;

  const nextAudio: Record<string, unknown> = { ...audio };
  if (uiP.audio.voice_clone_model_id !== undefined)
    nextAudio.voice_model = uiP.audio.voice_clone_model_id;
  if (uiP.audio.loudness_target_lufs !== undefined)
    nextAudio.target_loudness_lufs = uiP.audio.loudness_target_lufs;
  // bgm_slots 前端被拍平为一维数组，多槽位结构无法无损还原——不回写，保留 raw 原值

  const nextConstraints: Record<string, unknown> = { ...constraints };
  if (uiP.constraints.max_duration_sec !== undefined)
    nextConstraints.max_duration_sec = uiP.constraints.max_duration_sec;
  if (uiP.constraints.source_citation_required !== undefined)
    nextConstraints.require_source_citation = uiP.constraints.source_citation_required;

  return {
    ...raw,
    schema_version: 2,
    persona_id: ui.persona_id,
    persona_name: ui.persona_name,
    bio: ui.bio ?? raw.bio ?? '',
    description: ui.bio ?? ui.description ?? raw.description ?? '',
    positioning: ui.positioning ?? raw.positioning ?? '',
    audience: ui.audience ?? raw.audience ?? '',
    knowledge_domains: ui.knowledge_domains ?? raw.knowledge_domains ?? [],
    voice_id: ui.voice_id ?? raw.voice_id ?? '',
    brand_assets: ui.brand_assets ?? raw.brand_assets ?? {},
    bundle: ui.bundle ? normalizeCreativeBundle(ui.bundle) : raw.bundle,
    exemplars: ui.exemplars ?? raw.exemplars ?? [],
    prompt: ui.prompt,
    vision_prompt: ui.vision_prompt ?? raw.vision_prompt,
    parameter: {
      ...p,
      persona_id: ui.persona_id,
      identity: nextIdentity,
      language: nextLanguage,
      rhythm: nextRhythm,
      visual: nextVisual,
      audio: nextAudio,
      constraints: nextConstraints,
    },
  };
}

/** Chat Forge state */
export interface ChatForgeState {
  sessionId: string | null;
  messages: ChatForgeMessage[];
  personaDraft: Partial<ParameterLayer> | null;
  progress: {
    identity: number;
    language: number;
    rhythm: number;
    visual: number;
    audio: number;
    constraints: number;
  };
  knowledgeFiles: { name: string; chapters: number }[];
}

export interface ChatForgeMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

/** Requirements Agent types */
export type RequirementsStatus =
  | 'idle'
  | 'gathering'
  | 'brief_ready'
  | 'brief_confirmed'
  | 'planning'
  | 'plan_ready'
  | 'plan_confirmed'
  | 'pipeline_running'
  | 'pipeline_done'
  | 'completed'
  | 'error';

export interface CreativeBrief {
  title: string;
  overview: string;
  target_audience: string;
  core_message: string;
  style_direction: string;
  structure_suggestion: string;
  duration_estimate: string;
  key_elements: string[];
  special_requirements: string[];
  production_plan?: string;
  reference_style?: string;
  bgm_requirement?: string;
  era_background?: string;
  material_requirements?: {
    type?: string;
    source?: string;
    preference?: string;
  };
  animation_style?: {
    style?: string;
    tone?: string;
  };
  asset_ratio?: {
    footage: string;
    mg: string;
  };
  /**
   * 展示 spec 容器（`spec_id -> spec`）：只用于展示，权威数据仍是上面这些字段。
   * 形状与清洗规则见 `src/features/genui/`（`unknown` 是有意的——运行时一定要过校验器）。
   */
  display_specs?: unknown;
  /** @deprecated 2026-11-03~07 的老数据键，读时归一到 `display_specs` */
  genui?: unknown;
}

export interface ProductionPlan {
  markdown?: string;
  markdown_content?: string;
  scenes?: unknown[];
  toc?: { level: number; title: string; anchor: string }[];
  /** F-06：结构化规划（plan-first 产物；legacy 规划也放这里，带 legacy 标记） */
  plan?: Record<string, unknown>;
  /** A-18：由现有场景反向生成的规划 */
  legacy?: boolean;
  /** 展示 spec 容器（只读展示；确认与执行仍以 markdown / plan 为准） */
  display_specs?: unknown;
  /** @deprecated 2026-11-03~07 的老数据键，读时归一到 `display_specs` */
  genui?: unknown;
}

export interface RequirementMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  creative_brief?: CreativeBrief | null;
  production_plan?: ProductionPlan | null;
  /** 轮69：SSE delta 正在追加中（渲染打字光标）；result 到达后置 false */
  streaming?: boolean;
}
