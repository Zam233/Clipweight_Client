/**
 * 统一六元组合蓝图（CreativeBundle）与 CreativeSkill / VisualStyleTheme 前端类型契约。
 *
 * 与后端 `clipwright/schema/{creative_skill,visual_theme,creative_bundle}.py` 1:1 对齐，
 * 彻底零量化数值滑块。
 */

import { asText, textList } from '@/lib/render';

export type SkillScope =
  | 'master'
  | 'structure'
  | 'material'
  | 'edit'
  | 'animation'
  | 'audio'
  | 'subtitle'
  | 'quality';

export type SkillSource = 'builtin' | 'plugin' | 'user_forged';

export interface CreativeSkillSummary {
  id: string;
  name: string;
  summary: string;
  tags: string[];
  scope: SkillScope[];
  trigger_when: string;
  required_capabilities: string[];
  source: SkillSource;
  /** 若由插件注册，记录所属插件 ID */
  plugin_id?: string;
}

export type PluginRequirementKind =
  | 'capability'
  | 'tool'
  | 'creative_skill'
  | 'skill'
  | 'skill_capability'
  | 'material_source';

export interface PluginRequirementReason {
  kind: PluginRequirementKind;
  id: string;
  provider_name?: string;
  binding?: string;
}

export interface RequiredPluginEntry {
  plugin_id: string;
  plugin_name?: string;
  min_version?: string;
  install_required: boolean;
  enable_required: boolean;
  reasons: PluginRequirementReason[];
}

export interface TypePluginRequirementsManifest {
  schema_version: number;
  type_id: string;
  type_name: string;
  updated_at?: string;
  required_plugins: RequiredPluginEntry[];
}

export interface PluginRequirementStatus extends RequiredPluginEntry {
  status: 'satisfied' | 'disabled' | 'missing';
  installed: boolean;
  enabled: boolean;
  action: 'none' | 'enable' | 'install';
}

export interface TypePluginCheckResult {
  ok: boolean;
  type_id: string;
  manifest_file?: string;
  required_plugins: PluginRequirementStatus[];
  missing_plugins: string[];
  disabled_plugins: string[];
  message: string;
}

export interface CreativeSkillDetail extends CreativeSkillSummary {
  playbook_md: string;
  anti_patterns: string[];
  examples: string[];
  references: Record<string, string>;
}

export interface CreativeSkillCreateInput {
  id: string;
  name: string;
  summary?: string;
  tags?: string[];
  scope?: SkillScope[];
  trigger_when?: string;
  required_capabilities?: string[];
  playbook_md?: string;
  anti_patterns?: string[];
  examples?: string[];
  references?: Record<string, string>;
}

export interface ForgedSkillDraft extends CreativeSkillCreateInput {
  /** 用户在双工坊右侧是否勾选随类型/人格一并保存 */
  selected?: boolean;
}

export interface VisualStyleTheme {
  id: string;
  name: string;
  description: string;
  aspect_defaults: string[];
  tokens: Record<string, string>;
  css_scoped: string;
  preview_swatches: string[];
  source: 'builtin' | 'plugin' | 'user';
}

export interface CapabilityPrefs {
  preferred: string[];
  required: string[];
  disabled: string[];
}

export interface AnimationStyleGuide {
  genre: string;
  visual_metaphors: string[];
  motion_temperament: string;
  forbidden_effects: string[];
}

export interface PromptSlotValue {
  text: string;
  priority?: number;
  max_chars?: number | null;
}

export interface PromptBundleValue {
  slots: Record<string, PromptSlotValue>;
  version?: number;
}

/**
 * 子 Agent 软性编排建议（供主 Agent 自主参考，不是固定串行管线）。
 *
 * 与后端 `StageOrchestrationHint` 对齐：未知 stage 名由后端校验，前端只负责呈现与序列化。
 */
export interface StageOrchestrationHint {
  recommended_order: string[];
  optional_stages: string[];
  stage_notes: Record<string, string>;
  rationale: string;
}

export interface CreativeBundle {
  capabilities: CapabilityPrefs;
  skills: string[];
  media_sources: string[];
  visual_theme_id: string;
  animation_style: AnimationStyleGuide;
  prompts: PromptBundleValue;
  /** 视频类型给主 Agent 的软性编排建议（可选，兼容旧 bundle 缺省）。 */
  stage_orchestration?: StageOrchestrationHint;
}

export type ProvenanceSource = 'default' | 'type' | 'persona' | 'override' | 'merged';

export interface BlueprintProvenance {
  capabilities: Record<string, ProvenanceSource>;
  skills: Record<string, ProvenanceSource>;
  media_sources: Record<string, ProvenanceSource>;
  visual_theme: ProvenanceSource;
  animation_style_genre: ProvenanceSource;
  animation_style_temperament: ProvenanceSource;
  prompts: Record<string, ProvenanceSource>;
  voice_id: ProvenanceSource;
}

export interface EffectiveCreativeBlueprint {
  type_id: string;
  type_name: string;
  persona_id: string;
  persona_name: string;
  capabilities: CapabilityPrefs;
  skills: CreativeSkillSummary[];
  media_sources: string[];
  visual_theme_id: string;
  visual_theme: VisualStyleTheme | null;
  animation_style: AnimationStyleGuide;
  prompts: PromptBundleValue;
  voice_id: string;
  positioning: string;
  audience: string;
  knowledge_domains: string[];
  brand_assets: Record<string, string>;
  exemplars: Array<Record<string, unknown>>;
  knowledge_count: number;
  provenance: BlueprintProvenance;
}

export const EMPTY_CREATIVE_BUNDLE: CreativeBundle = {
  capabilities: { preferred: [], required: [], disabled: [] },
  skills: [],
  media_sources: [],
  visual_theme_id: '',
  animation_style: {
    genre: '',
    visual_metaphors: [],
    motion_temperament: '',
    forbidden_effects: [],
  },
  prompts: { slots: {}, version: 1 },
};

function dedupeStrings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const s = typeof item === 'string' ? item.trim() : '';
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

function normalizePromptSlots(raw: unknown): Record<string, PromptSlotValue> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const source =
    obj.slots && typeof obj.slots === 'object' && !Array.isArray(obj.slots)
      ? (obj.slots as Record<string, unknown>)
      : obj;
  const out: Record<string, PromptSlotValue> = {};
  for (const [key, val] of Object.entries(source)) {
    if (key === 'version') continue;
    const realKey = key === 'global' ? 'genre' : key;
    if (typeof val === 'string') {
      if (val.trim()) out[realKey] = { text: val };
    } else if (val && typeof val === 'object') {
      const rec = val as Record<string, unknown>;
      const text = typeof rec.text === 'string' ? rec.text : '';
      if (text.trim()) {
        out[realKey] = {
          text,
          priority: typeof rec.priority === 'number' ? rec.priority : 50,
          max_chars: typeof rec.max_chars === 'number' ? rec.max_chars : null,
        };
      }
    }
  }
  return out;
}

function normalizeTextList(raw: unknown): string[] {
  return dedupeStrings(textList(raw));
}

function normalizeStageNotes(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const stage = key.trim();
    if (!stage) continue;
    const text = asText(val).trim();
    if (text) out[stage] = text;
  }
  return out;
}

function normalizeStageOrchestrationHint(raw: unknown): StageOrchestrationHint | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  return {
    recommended_order: normalizeTextList(rec.recommended_order),
    optional_stages: normalizeTextList(rec.optional_stages),
    stage_notes: normalizeStageNotes(rec.stage_notes),
    rationale: asText(rec.rationale).trim(),
  };
}

/** 宽容归一后端/草稿返回的不完整 bundle，确保组件永不崩溃。 */
export function normalizeCreativeBundle(raw: unknown): CreativeBundle {
  if (!raw || typeof raw !== 'object') {
    return {
      ...EMPTY_CREATIVE_BUNDLE,
      capabilities: { preferred: [], required: [], disabled: [] },
      skills: [],
      media_sources: [],
      animation_style: { ...EMPTY_CREATIVE_BUNDLE.animation_style, visual_metaphors: [], forbidden_effects: [] },
      prompts: { slots: {}, version: 1 },
    };
  }
  const rec = raw as Record<string, unknown>;
  const caps = (rec.capabilities && typeof rec.capabilities === 'object'
    ? rec.capabilities
    : {}) as Record<string, unknown>;
  const anim = (rec.animation_style && typeof rec.animation_style === 'object'
    ? rec.animation_style
    : {}) as Record<string, unknown>;

  const normalized: CreativeBundle = {
    capabilities: {
      preferred: dedupeStrings(caps.preferred),
      required: dedupeStrings(caps.required),
      disabled: dedupeStrings(caps.disabled),
    },
    skills: dedupeStrings(rec.skills),
    media_sources: dedupeStrings(rec.media_sources),
    visual_theme_id: typeof rec.visual_theme_id === 'string' ? rec.visual_theme_id.trim() : '',
    animation_style: {
      genre: typeof anim.genre === 'string' ? anim.genre.trim() : '',
      visual_metaphors: dedupeStrings(anim.visual_metaphors),
      motion_temperament:
        typeof anim.motion_temperament === 'string' ? anim.motion_temperament.trim() : '',
      forbidden_effects: dedupeStrings(anim.forbidden_effects),
    },
    prompts: {
      slots: normalizePromptSlots(rec.prompts),
      version: 1,
    },
  };
  const stage_orchestration = normalizeStageOrchestrationHint(rec.stage_orchestration);
  if (stage_orchestration) {
    normalized.stage_orchestration = stage_orchestration;
  }
  return normalized;
}

export function getPromptSlotText(bundle: CreativeBundle, slotKey: string): string {
  const realKey = slotKey === 'global' ? 'genre' : slotKey;
  return bundle.prompts?.slots?.[realKey]?.text ?? '';
}

export function setPromptSlotText(
  bundle: CreativeBundle,
  slotKey: string,
  text: string,
): CreativeBundle {
  const realKey = slotKey === 'global' ? 'genre' : slotKey;
  const nextSlots: Record<string, PromptSlotValue> = { ...(bundle.prompts?.slots ?? {}) };
  if (text.trim()) {
    nextSlots[realKey] = { ...(nextSlots[realKey] ?? {}), text };
  } else {
    delete nextSlots[realKey];
  }
  return {
    ...bundle,
    prompts: { slots: nextSlots, version: bundle.prompts?.version ?? 1 },
  };
}
