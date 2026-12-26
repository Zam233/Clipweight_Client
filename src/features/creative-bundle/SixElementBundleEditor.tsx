import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Database,
  FileText,
  Film,
  Palette,
  Plug,
  Plus,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { asText, textList } from '@/lib/render';
import {
  creativeAssetsApi,
  type MaterialSourceItem,
  type SemanticCapabilityItem,
} from '@/services/api/creativeAssets';
import {
  getPromptSlotText,
  normalizeCreativeBundle,
  setPromptSlotText,
  type CreativeBundle,
  type CreativeSkillSummary,
  type PluginRequirementReason,
  type RequiredPluginEntry,
  type StageOrchestrationHint,
  type VisualStyleTheme,
} from '@/types/creativeBundle';
import { SkillPickerDrawer } from './SkillPickerDrawer';
import { VisualThemePicker } from './VisualThemePicker';

const ANIMATION_GENRES = [
  { id: 'editorial_clean', label: '杂志克制图解' },
  { id: 'vibe_wire', label: 'Vibe 骨白细线' },
  { id: 'handdrawn', label: '手绘白板推演' },
  { id: 'kinetic_bold', label: '高冲击动能大字' },
  { id: 'cinematic_card', label: '电影银幕章节卡' },
  { id: 'tech_spec', label: '极客规格对比卡' },
];

const METAPHOR_SUGGESTIONS = [
  '因果链条图',
  '时间轴演进',
  '数据对比柱状图',
  '前景大字击穿',
  '双栏优缺点对比',
  '几何结构框',
  '手绘分步白板',
  '银幕章节标题卡',
];

const FORBIDDEN_FX_SUGGESTIONS = [
  '廉价霓虹发光',
  '无逻辑故障闪烁',
  '高频晃动弹跳',
  '遮挡人脸花字',
  '满屏高饱和贴纸',
];

const CAPABILITY_CATEGORY_LABELS: Record<string, string> = {
  material: '检索与素材',
  edit: '剪辑与时间线',
  animation: '动画与排版',
  audio: '配音与音乐',
  subtitle: '口播与字幕',
  quality: '质检与审片',
  general: '通用能力',
};

const CORE_PROMPT_SLOTS = [
  {
    key: 'genre',
    label: '核心定位与工艺总纲',
    placeholder: '描述这类视频或创作者的灵魂、叙事视角、节奏原则与最看重的表达质感...',
  },
  {
    key: 'structure',
    label: '叙事结构与节奏骨架',
    placeholder: '例如：前 15 秒反常识钩子 → 3 层因果拆解 → 实证案例 → 反转金句收尾...',
  },
  {
    key: 'anti_patterns',
    label: '反模式与明确禁区',
    placeholder: '明确列出绝对禁止的翻车写法，例如：禁止说教腔、禁止字面机械配图、禁止平均秒数催眠剪辑...',
  },
  {
    key: 'lexicon',
    label: '高频词汇、口吻与表达特征',
    placeholder: '例如：偏好短句反问、善用生活类比、关键数据必给参照物...',
  },
];

const EXTRA_PROMPT_SLOTS = [
  { key: 'edit', label: '剪辑阶段补充指导' },
  { key: 'animation', label: '视觉与动画补充要求（含原 vision_prompt）' },
  { key: 'material', label: '素材选片补充指导' },
  { key: 'audio', label: '音乐音效与原声策略' },
  { key: 'quality', label: '终审质检关注点' },
];

export interface SixElementBundleEditorProps {
  mode: 'type' | 'persona';
  value: CreativeBundle;
  onChange: (next: CreativeBundle) => void;
  readOnly?: boolean;
  /** 可选由父组件预注入的资产目录，避免多实例重复请求，也便于单测 mock */
  skillsCatalog?: CreativeSkillSummary[];
  themesCatalog?: VisualStyleTheme[];
  capabilitiesCatalog?: SemanticCapabilityItem[];
  materialSourcesCatalog?: MaterialSourceItem[];
}

/**
 * 统一六元组合蓝图编辑器（供类型手动/详情/AI工坊 与 Persona 手动/详情/AI工坊 6 大场景复用）。
 *
 * 硬约束：零量化滑块（无 <input type="range">）、零裸 JSON、全部后端字段走 asText()/textList()。
 */
export function SixElementBundleEditor({
  mode,
  value,
  onChange,
  readOnly = false,
  skillsCatalog,
  themesCatalog,
  capabilitiesCatalog,
  materialSourcesCatalog,
}: SixElementBundleEditorProps) {
  const bundle = useMemo(() => normalizeCreativeBundle(value), [value]);

  const [skills, setSkills] = useState<CreativeSkillSummary[]>(skillsCatalog ?? []);
  const [themes, setThemes] = useState<VisualStyleTheme[]>(themesCatalog ?? []);
  const [capabilities, setCapabilities] = useState<SemanticCapabilityItem[]>(
    capabilitiesCatalog ?? [],
  );
  const [materialSources, setMaterialSources] = useState<MaterialSourceItem[]>(
    materialSourcesCatalog ?? [],
  );

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inspectSkillId, setInspectSkillId] = useState<string | null>(null);
  const [showExtraPrompts, setShowExtraPrompts] = useState(false);
  const [showPluginJson, setShowPluginJson] = useState(false);
  const [showStageOrchestration, setShowStageOrchestration] = useState(true);
  const [newStageName, setNewStageName] = useState('');
  const [customMetaphor, setCustomMetaphor] = useState('');
  const [customForbidden, setCustomForbidden] = useState('');
  const [customCapName, setCustomCapName] = useState('');

  useEffect(() => {
    if (skillsCatalog) setSkills(skillsCatalog);
  }, [skillsCatalog]);
  useEffect(() => {
    if (themesCatalog) setThemes(themesCatalog);
  }, [themesCatalog]);
  useEffect(() => {
    if (capabilitiesCatalog) setCapabilities(capabilitiesCatalog);
  }, [capabilitiesCatalog]);
  useEffect(() => {
    if (materialSourcesCatalog) setMaterialSources(materialSourcesCatalog);
  }, [materialSourcesCatalog]);

  useEffect(() => {
    let alive = true;
    if (!skillsCatalog) {
      creativeAssetsApi.listSkills().then((d) => alive && setSkills(d)).catch(() => {});
    }
    if (!themesCatalog) {
      creativeAssetsApi.listVisualThemes().then((d) => alive && setThemes(d)).catch(() => {});
    }
    if (!capabilitiesCatalog) {
      creativeAssetsApi
        .listSemanticCapabilities()
        .then((d) => alive && setCapabilities(d))
        .catch(() => {});
    }
    if (!materialSourcesCatalog) {
      creativeAssetsApi
        .listMaterialSources()
        .then((d) => alive && setMaterialSources(d))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [skillsCatalog, themesCatalog, capabilitiesCatalog, materialSourcesCatalog]);

  // 合并远端能力清单与当前 bundle 里已引用的能力，防止离线/未装插件能力丢失
  const mergedCapabilities = useMemo(() => {
    const map = new Map<string, SemanticCapabilityItem>();
    for (const c of capabilities) {
      map.set(c.name, c);
    }
    const referenced = [
      ...bundle.capabilities.preferred,
      ...bundle.capabilities.required,
      ...bundle.capabilities.disabled,
    ];
    for (const name of referenced) {
      if (!map.has(name)) {
        map.set(name, { name, providers: [], available: false, category: 'general' });
      }
    }
    return Array.from(map.values());
  }, [capabilities, bundle.capabilities]);

  const groupedCapabilities = useMemo(() => {
    const groups: Record<string, SemanticCapabilityItem[]> = {};
    for (const cap of mergedCapabilities) {
      const cat = cap.category || 'general';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(cap);
    }
    return Object.entries(groups);
  }, [mergedCapabilities]);

  // 实时推导当前六元绑定触发的必需插件清单（与后端 <type_id>.plugins.json 同源逻辑）
  const derivedRequiredPlugins = useMemo<RequiredPluginEntry[]>(() => {
    const capMap = new Map<string, SemanticCapabilityItem>();
    for (const c of capabilities) capMap.set(c.name, c);
    const skillMap = new Map<string, CreativeSkillSummary>();
    for (const s of skills) skillMap.set(s.id, s);
    const sourceMap = new Map<string, MaterialSourceItem>();
    for (const m of materialSources) sourceMap.set(m.id, m);

    const byPlugin = new Map<string, { name: string; reasons: PluginRequirementReason[] }>();
    const seenReason = new Set<string>();
    const addReason = (pluginId: string | undefined, pluginName: string | undefined, reason: PluginRequirementReason) => {
      const pid = String(pluginId || '').trim();
      if (!pid) return;
      const key = `${pid}|${reason.kind}|${reason.id}|${reason.binding ?? ''}`;
      if (seenReason.has(key)) return;
      seenReason.add(key);
      const bucket = byPlugin.get(pid) ?? { name: pluginName || pid, reasons: [] };
      if (pluginName && bucket.name === pid) bucket.name = pluginName;
      bucket.reasons.push(reason);
      byPlugin.set(pid, bucket);
    };

    for (const [binding, list] of [
      ['required', bundle.capabilities.required],
      ['preferred', bundle.capabilities.preferred],
    ] as const) {
      for (const capName of list) {
        const meta = capMap.get(capName);
        if (meta?.plugin_id) {
          addReason(meta.plugin_id, meta.plugin_name, {
            kind: 'capability',
            id: capName,
            provider_name: meta.providers[0] ?? capName,
            binding,
          });
        }
      }
    }

    for (const sid of bundle.skills) {
      const sk = skillMap.get(sid);
      if (!sk) continue;
      if (sk.source === 'plugin' && sk.plugin_id) {
        addReason(sk.plugin_id, sk.plugin_id, {
          kind: 'creative_skill',
          id: sid,
          provider_name: sk.name || sid,
          binding: 'skill',
        });
      }
      for (const reqCap of sk.required_capabilities ?? []) {
        const meta = capMap.get(reqCap);
        if (meta?.plugin_id) {
          addReason(meta.plugin_id, meta.plugin_name, {
            kind: 'skill_capability',
            id: reqCap,
            provider_name: meta.providers[0] ?? reqCap,
            binding: `skill:${sid}`,
          });
        }
      }
    }

    for (const mid of bundle.media_sources) {
      const src = sourceMap.get(mid);
      if (src?.plugin_id) {
        addReason(src.plugin_id, src.plugin_name, {
          kind: 'material_source',
          id: mid,
          provider_name: src.name || mid,
          binding: 'media_source',
        });
      }
    }

    return Array.from(byPlugin.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([plugin_id, info]) => ({
        plugin_id,
        plugin_name: info.name,
        install_required: true,
        enable_required: true,
        reasons: info.reasons,
      }));
  }, [bundle.capabilities, bundle.skills, bundle.media_sources, capabilities, skills, materialSources]);

  const emit = (next: CreativeBundle) => {
    if (!readOnly) onChange(next);
  };

  // 子 Agent 软性编排建议（StageOrchestrationHint）派生视图与编辑操作
  const stageHint = bundle.stage_orchestration;
  const stageRecommendedOrder = stageHint?.recommended_order ?? [];
  const stageOptionalStages = stageHint?.optional_stages ?? [];
  const stageNotes = stageHint?.stage_notes ?? {};
  const stageRationale = stageHint?.rationale ?? '';
  const stageOrderList = textList(stageRecommendedOrder);
  const stageOptionalList = textList(stageOptionalStages);
  const extraOptionalStages = stageOptionalList.filter(
    (stage) => !stageOrderList.includes(stage),
  );
  const stageNoteEntries = Array.from(
    new Set([...stageOrderList, ...stageOptionalList, ...Object.keys(stageNotes)]),
  );
  const hasStageHint = Boolean(
    stageOrderList.length > 0 ||
      stageOptionalList.length > 0 ||
      Object.keys(stageNotes).length > 0 ||
      stageRationale,
  );

  const baseStageHint = (): StageOrchestrationHint =>
    bundle.stage_orchestration ?? {
      recommended_order: [],
      optional_stages: [],
      stage_notes: {},
      rationale: '',
    };

  const updateStageOrchestration = (
    updater: (current: StageOrchestrationHint) => StageOrchestrationHint,
  ) => {
    if (readOnly) return;
    emit({
      ...bundle,
      stage_orchestration: updater(baseStageHint()),
    });
  };

  const moveRecommendedStage = (stage: string, direction: -1 | 1) => {
    updateStageOrchestration((current) => {
      const idx = current.recommended_order.indexOf(stage);
      const target = idx + direction;
      if (idx < 0 || target < 0 || target >= current.recommended_order.length) {
        return current;
      }
      const nextOrder = [...current.recommended_order];
      [nextOrder[idx], nextOrder[target]] = [nextOrder[target], nextOrder[idx]];
      return { ...current, recommended_order: nextOrder };
    });
  };

  const toggleOptionalStage = (stage: string, checked: boolean) => {
    const cleaned = stage.trim();
    if (!cleaned) return;
    updateStageOrchestration((current) => {
      const has = current.optional_stages.includes(cleaned);
      if (checked) {
        if (has) return current;
        return { ...current, optional_stages: [...current.optional_stages, cleaned] };
      }
      if (!has) return current;
      return {
        ...current,
        optional_stages: current.optional_stages.filter((s) => s !== cleaned),
      };
    });
  };

  const updateStageNote = (stage: string, text: string) => {
    const cleaned = stage.trim();
    if (!cleaned) return;
    updateStageOrchestration((current) => {
      const nextNotes = { ...current.stage_notes };
      if (text.trim()) {
        nextNotes[cleaned] = text;
      } else {
        delete nextNotes[cleaned];
      }
      return { ...current, stage_notes: nextNotes };
    });
  };

  const updateStageRationale = (text: string) => {
    updateStageOrchestration((current) => ({ ...current, rationale: text }));
  };

  const addRecommendedStage = () => {
    const cleaned = newStageName.trim();
    if (!cleaned || readOnly) return;
    updateStageOrchestration((current) => {
      if (current.recommended_order.includes(cleaned)) return current;
      return {
        ...current,
        recommended_order: [...current.recommended_order, cleaned],
      };
    });
    setNewStageName('');
  };

  /** 点击能力芯片：默认 → 优先 → 禁用 → 默认 */
  const cycleCapability = (capName: string) => {
    if (readOnly) return;
    const isPref = bundle.capabilities.preferred.includes(capName);
    const isDis = bundle.capabilities.disabled.includes(capName);
    const nextPreferred = bundle.capabilities.preferred.filter((x) => x !== capName);
    const nextDisabled = bundle.capabilities.disabled.filter((x) => x !== capName);
    const nextRequired = bundle.capabilities.required.filter((x) => x !== capName);

    if (!isPref && !isDis) {
      nextPreferred.push(capName);
    } else if (isPref) {
      nextDisabled.push(capName);
    }
    emit({
      ...bundle,
      capabilities: {
        preferred: nextPreferred,
        required: nextRequired,
        disabled: nextDisabled,
      },
    });
  };

  const addCustomCapability = () => {
    const name = customCapName.trim();
    if (!name || readOnly) return;
    if (!bundle.capabilities.preferred.includes(name)) {
      emit({
        ...bundle,
        capabilities: {
          ...bundle.capabilities,
          preferred: [...bundle.capabilities.preferred, name],
          disabled: bundle.capabilities.disabled.filter((x) => x !== name),
        },
      });
    }
    setCustomCapName('');
  };

  const toggleSkill = (skillId: string) => {
    if (readOnly) return;
    const exists = bundle.skills.includes(skillId);
    emit({
      ...bundle,
      skills: exists ? bundle.skills.filter((s) => s !== skillId) : [...bundle.skills, skillId],
    });
  };

  const toggleMediaSource = (sourceId: string) => {
    if (readOnly) return;
    const exists = bundle.media_sources.includes(sourceId);
    emit({
      ...bundle,
      media_sources: exists
        ? bundle.media_sources.filter((s) => s !== sourceId)
        : [...bundle.media_sources, sourceId],
    });
  };

  const toggleListTag = (field: 'visual_metaphors' | 'forbidden_effects', tag: string) => {
    if (readOnly) return;
    const cleaned = tag.trim();
    if (!cleaned) return;
    const curr = bundle.animation_style[field];
    const next = curr.includes(cleaned) ? curr.filter((x) => x !== cleaned) : [...curr, cleaned];
    emit({
      ...bundle,
      animation_style: { ...bundle.animation_style, [field]: next },
    });
  };

  const overlayHint =
    mode === 'persona'
      ? '留空则自动沿用所选视频类型的工艺基线；填写或勾选即作为个人风格叠加/覆写。'
      : '定义该视频类型的完整默认六元工艺基线；与任意 Persona 叠加时按确定性规则合并。';

  return (
    <div className="space-y-4" data-testid="six-element-bundle-editor" data-mode={mode}>
      {/* 模式说明条 */}
      <div className="flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-2.5 text-xs text-on-surface-variant">
        <Sparkles className="h-4 w-4 shrink-0 text-primary" />
        <span>{overlayHint}</span>
      </div>

      {/* 1. 语义能力与工具 */}
      <section className="rounded-2xl border border-outline-variant/70 bg-surface-container-low p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold text-on-surface">1. 语义能力与工具偏好</h3>
          </div>
          <span className="text-[11px] text-on-surface-variant">
            点击切换：默认 → 优先选用 → 明确禁用
          </span>
        </div>

        <div className="mt-3 space-y-3">
          {groupedCapabilities.length > 0 ? (
            groupedCapabilities.map(([cat, list]) => (
              <div key={cat} className="space-y-1.5">
                <div className="text-[11px] font-medium text-on-surface-variant">
                  {CAPABILITY_CATEGORY_LABELS[cat] ?? cat}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((cap) => {
                    const isPref = bundle.capabilities.preferred.includes(cap.name);
                    const isReq = bundle.capabilities.required.includes(cap.name);
                    const isDis = bundle.capabilities.disabled.includes(cap.name);
                    return (
                      <button
                        key={cap.name}
                        type="button"
                        disabled={readOnly}
                        data-testid={`cap-chip-${cap.name}`}
                        onClick={() => cycleCapability(cap.name)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition ${
                          isDis
                            ? 'border-error/50 bg-error/10 text-error line-through'
                            : isPref || isReq
                              ? 'border-primary bg-primary/15 font-medium text-primary'
                              : 'border-outline-variant/70 bg-surface text-on-surface-variant hover:border-outline'
                        } ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
                        title={
                          cap.available
                            ? cap.plugin_id
                              ? `来自插件 ${cap.plugin_name || cap.plugin_id}（${cap.providers.join(', ')}）`
                              : `已提供：${cap.providers.join(', ')}`
                            : '当前未安装对应插件，可前往 /plugins 启用'
                        }
                      >
                        <span>{asText(cap.name)}</span>
                        {cap.plugin_id && (
                          <span className="rounded bg-primary/10 px-1 text-[9px] text-primary">
                            插件:{asText(cap.plugin_id)}
                          </span>
                        )}
                        {isPref && <span className="text-[10px]">优先</span>}
                        {isDis && <span className="text-[10px] no-underline">禁用</span>}
                        {!cap.available && (
                          <span className="rounded bg-surface-container-high px-1 text-[9px] text-on-surface-variant">
                            未装插件
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          ) : (
            <p className="text-xs text-on-surface-variant">暂未检测到已注册语义能力，可手动添加语义能力名。</p>
          )}

          {!readOnly && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={customCapName}
                onChange={(e) => setCustomCapName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addCustomCapability())}
                placeholder="手动添加语义能力名（如 web_search / generate_mg_batch）"
                className="flex-1 rounded-lg border border-outline-variant bg-surface px-3 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={addCustomCapability}
                className="inline-flex items-center gap-1 rounded-lg border border-outline-variant bg-surface px-3 py-1.5 text-xs text-on-surface hover:border-primary"
              >
                <Plus className="h-3.5 w-3.5" />
                添加
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 2. 声明式方法论 Skill */}
      <section className="rounded-2xl border border-outline-variant/70 bg-surface-container-low p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold text-on-surface">
              2. 声明式创作方法论（SKILL.md）
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setInspectSkillId(bundle.skills[0] ?? skills[0]?.id ?? null);
              setDrawerOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20"
          >
            <BookOpen className="h-3.5 w-3.5" />
            {readOnly ? '查看 Skill 正文' : '浏览 / 新建 Skill'}
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {skills.map((skill) => {
            const selected = bundle.skills.includes(skill.id);
            return (
              <div
                key={skill.id}
                data-testid={`skill-card-${skill.id}`}
                onClick={() => !readOnly && toggleSkill(skill.id)}
                className={`flex flex-col justify-between rounded-xl border p-3 transition ${
                  selected
                    ? 'border-primary bg-primary/10'
                    : 'border-outline-variant/60 bg-surface hover:border-outline'
                } ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-on-surface">
                      {asText(skill.name)}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-on-surface-variant">
                      {asText(skill.summary)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      selected
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-container-high text-on-surface-variant'
                    }`}
                  >
                    {selected ? '已挂载' : '未选'}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1">
                    {skill.source === 'plugin' && skill.plugin_id && (
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        插件:{asText(skill.plugin_id)}
                      </span>
                    )}
                    {textList(skill.scope)
                      .slice(0, 3)
                      .map((sc) => (
                        <span
                          key={`${skill.id}-${sc}`}
                          className="rounded bg-surface-container px-1.5 py-0.5 text-[10px] text-on-surface-variant"
                        >
                          {sc}
                        </span>
                      ))}
                  </div>
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setInspectSkillId(skill.id);
                      setDrawerOpen(true);
                    }}
                    className="text-[11px] text-primary hover:underline"
                  >
                    阅读正文
                  </button>
                </div>
              </div>
            );
          })}
          {skills.length === 0 && (
            <div className="col-span-full py-4 text-center text-xs text-on-surface-variant">
              正在加载内置与自定义 Creative Skills...
            </div>
          )}
        </div>
      </section>

      {/* 3. 绑定素材库 */}
      <section className="rounded-2xl border border-outline-variant/70 bg-surface-container-low p-4">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold text-on-surface">3. 专属素材库绑定</h3>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {materialSources.map((src) => {
            const idx = bundle.media_sources.indexOf(src.id);
            const active = idx >= 0;
            return (
              <button
                key={src.id}
                type="button"
                disabled={readOnly}
                onClick={() => toggleMediaSource(src.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs transition ${
                  active
                    ? 'border-primary bg-primary/15 font-medium text-primary'
                    : 'border-outline-variant/70 bg-surface text-on-surface-variant hover:border-outline'
                } ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
              >
                {active && (
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[10px] text-on-primary">
                    {idx + 1}
                  </span>
                )}
                <span>{asText(src.name || src.id)}</span>
                {src.plugin_id && (
                  <span className="rounded bg-surface-container-high px-1 text-[9px] text-on-surface-variant">
                    插件:{asText(src.plugin_id)}
                  </span>
                )}
              </button>
            );
          })}
          {materialSources.length === 0 && (
            <span className="text-xs text-on-surface-variant">
              暂无已注册外部素材库（已选：{textList(bundle.media_sources).join('、') || '无'}）
            </span>
          )}
        </div>
      </section>

      {/* 4. CSS 视频视觉风格 */}
      <section className="rounded-2xl border border-outline-variant/70 bg-surface-container-low p-4">
        <div className="mb-3 flex items-center gap-2">
          <Palette className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold text-on-surface">4. 视频视觉主题（CSS 风格包）</h3>
        </div>
        <VisualThemePicker
          themes={themes}
          value={bundle.visual_theme_id}
          allowInherit={mode === 'persona'}
          readOnly={readOnly}
          onChange={(visual_theme_id) => emit({ ...bundle, visual_theme_id })}
        />
      </section>

      {/* 5. 动画风格与动效语言 */}
      <section className="rounded-2xl border border-outline-variant/70 bg-surface-container-low p-4 space-y-3.5">
        <div className="flex items-center gap-2">
          <Film className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold text-on-surface">5. 动画风格与动效语言</h3>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-on-surface-variant">动效流派</div>
          <div className="flex flex-wrap gap-1.5">
            {mode === 'persona' && (
              <button
                type="button"
                disabled={readOnly}
                onClick={() =>
                  emit({
                    ...bundle,
                    animation_style: { ...bundle.animation_style, genre: '' },
                  })
                }
                className={`rounded-full border px-3 py-1 text-xs ${
                  !bundle.animation_style.genre
                    ? 'border-primary bg-primary/15 font-medium text-primary'
                    : 'border-outline-variant/70 bg-surface text-on-surface-variant'
                }`}
              >
                沿用视频类型
              </button>
            )}
            {ANIMATION_GENRES.map((g) => {
              const active = bundle.animation_style.genre === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    emit({
                      ...bundle,
                      animation_style: { ...bundle.animation_style, genre: g.id },
                    })
                  }
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    active
                      ? 'border-primary bg-primary/15 font-medium text-primary'
                      : 'border-outline-variant/70 bg-surface text-on-surface-variant hover:border-outline'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-on-surface-variant">自然语言动效气质描述</span>
          <input
            type="text"
            disabled={readOnly}
            value={bundle.animation_style.motion_temperament}
            onChange={(e) =>
              emit({
                ...bundle,
                animation_style: {
                  ...bundle.animation_style,
                  motion_temperament: e.target.value,
                },
              })
            }
            placeholder="例如：克制稳重、入场干脆利落、稳态零晃动，留足阅读时间"
            className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface outline-none focus:border-primary disabled:opacity-75"
          />
        </label>

        {/* 视觉隐喻标签 */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-on-surface-variant">偏好视觉隐喻</div>
          <div className="flex flex-wrap gap-1.5">
            {Array.from(
              new Set([...METAPHOR_SUGGESTIONS, ...bundle.animation_style.visual_metaphors]),
            ).map((tag) => {
              const on = bundle.animation_style.visual_metaphors.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  disabled={readOnly}
                  onClick={() => toggleListTag('visual_metaphors', tag)}
                  className={`rounded-lg border px-2.5 py-1 text-xs ${
                    on
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-outline-variant/70 bg-surface text-on-surface-variant'
                  }`}
                >
                  {asText(tag)}
                </button>
              );
            })}
          </div>
          {!readOnly && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={customMetaphor}
                onChange={(e) => setCustomMetaphor(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    toggleListTag('visual_metaphors', customMetaphor);
                    setCustomMetaphor('');
                  }
                }}
                placeholder="自定义视觉隐喻（回车添加）"
                className="flex-1 rounded-lg border border-outline-variant bg-surface px-3 py-1 text-xs text-on-surface outline-none focus:border-primary"
              />
            </div>
          )}
        </div>

        {/* 禁用特效 */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-on-surface-variant">明确禁用的特效</div>
          <div className="flex flex-wrap gap-1.5">
            {Array.from(
              new Set([...FORBIDDEN_FX_SUGGESTIONS, ...bundle.animation_style.forbidden_effects]),
            ).map((tag) => {
              const on = bundle.animation_style.forbidden_effects.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  disabled={readOnly}
                  onClick={() => toggleListTag('forbidden_effects', tag)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs ${
                    on
                      ? 'border-error/50 bg-error/10 text-error'
                      : 'border-outline-variant/70 bg-surface text-on-surface-variant'
                  }`}
                >
                  <span>{asText(tag)}</span>
                  {on && <X className="h-3 w-3" />}
                </button>
              );
            })}
          </div>
          {!readOnly && (
            <input
              type="text"
              value={customForbidden}
              onChange={(e) => setCustomForbidden(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  toggleListTag('forbidden_effects', customForbidden);
                  setCustomForbidden('');
                }
              }}
              placeholder="添加其它禁用特效（回车添加）"
              className="w-full rounded-lg border border-outline-variant bg-surface px-3 py-1 text-xs text-on-surface outline-none focus:border-primary"
            />
          )}
        </div>
      </section>

      {/* 6. 导演提示词与反模式红线 */}
      <section className="rounded-2xl border border-outline-variant/70 bg-surface-container-low p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold text-on-surface">6. 导演提示词与创作红线</h3>
          </div>
          <button
            type="button"
            onClick={() => setShowExtraPrompts((v) => !v)}
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            {showExtraPrompts ? '收起分阶段提示词' : '展开分阶段补充提示词'}
            {showExtraPrompts ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {CORE_PROMPT_SLOTS.map((slot) => (
            <label key={slot.key} className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">{slot.label}</span>
              <textarea
                rows={3}
                disabled={readOnly}
                data-testid={`prompt-slot-${slot.key}`}
                value={getPromptSlotText(bundle, slot.key)}
                onChange={(e) => emit(setPromptSlotText(bundle, slot.key, e.target.value))}
                placeholder={slot.placeholder}
                className="w-full rounded-xl border border-outline-variant bg-surface p-2.5 text-xs leading-relaxed text-on-surface outline-none focus:border-primary disabled:opacity-75"
              />
            </label>
          ))}
        </div>

        {showExtraPrompts && (
          <div className="grid grid-cols-1 gap-3 border-t border-outline-variant/60 pt-3 lg:grid-cols-2">
            {EXTRA_PROMPT_SLOTS.map((slot) => (
              <label key={slot.key} className="block space-y-1">
                <span className="text-xs font-medium text-on-surface-variant">{slot.label}</span>
                <textarea
                  rows={2}
                  disabled={readOnly}
                  data-testid={`prompt-slot-${slot.key}`}
                  value={getPromptSlotText(bundle, slot.key)}
                  onChange={(e) => emit(setPromptSlotText(bundle, slot.key, e.target.value))}
                  className="w-full rounded-xl border border-outline-variant bg-surface p-2.5 text-xs leading-relaxed text-on-surface outline-none focus:border-primary disabled:opacity-75"
                />
              </label>
            ))}
          </div>
        )}
      </section>

      {/* 7. 子 Agent 软性编排建议（供主 Agent 自主参考，非固定串行管线） */}
      <section
        data-testid="stage-orchestration-section"
        className="rounded-2xl border border-outline-variant/70 bg-surface-container-low p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold text-on-surface">
              7. <span>子 Agent 软性编排建议（供主 Agent 自主参考）</span>
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-surface-container-high px-2 py-0.5 text-[10px] text-on-surface-variant">
              {hasStageHint ? '已配置软建议' : '未配置（由主 Agent 自主编排）'}
            </span>
            <button
              type="button"
              data-testid="toggle-stage-orchestration"
              aria-expanded={showStageOrchestration}
              onClick={() => setShowStageOrchestration((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              {showStageOrchestration ? '收起' : '展开'}
              {showStageOrchestration ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <p className="text-[11px] text-on-surface-variant">
          仅作为主 Agent 自主编排的参考建议，不是固定串行管线；未知阶段名会原样保存并交由后端校验。
        </p>

        {showStageOrchestration && (
          <div className="space-y-3">
            {/* 只读/编辑均可读的回显摘要（所有文本经 asText / textList 安全渲染） */}
            <div
              data-testid="stage-orchestration-summary"
              className="rounded-xl border border-outline-variant/50 bg-surface px-3 py-2.5 space-y-1.5 text-xs text-on-surface-variant"
            >
              <div>
                <span className="font-medium text-on-surface">推荐顺序：</span>
                {stageOrderList.length > 0 ? (
                  <span>
                    {stageOrderList.map((stage, idx) => (
                      <span key={`${stage}-${idx}`}>
                        {idx > 0 ? ' → ' : ''}
                        <span className="font-mono text-on-surface">{asText(stage)}</span>
                        {stageOptionalList.includes(stage) && (
                          <span className="ml-1 text-[10px] text-primary">（可选跳过）</span>
                        )}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span>未指定（由主 Agent 按任务自主决定）</span>
                )}
              </div>
              {extraOptionalStages.length > 0 && (
                <div>
                  <span className="font-medium text-on-surface">其它可选跳过阶段：</span>
                  <span>{extraOptionalStages.map((stage) => asText(stage)).join('、')}</span>
                </div>
              )}
              {Object.keys(stageNotes).length > 0 && (
                <div>
                  <span className="font-medium text-on-surface">阶段说明：</span>
                  <span>
                    {Object.entries(stageNotes).map(([stage, note], idx) => (
                      <span key={stage}>
                        {idx > 0 ? '；' : ''}
                        <span className="font-mono">{asText(stage)}</span>：{asText(note)}
                      </span>
                    ))}
                  </span>
                </div>
              )}
              {stageRationale && (
                <div>
                  <span className="font-medium text-on-surface">编排依据：</span>
                  <span>{asText(stageRationale)}</span>
                </div>
              )}
            </div>

            {/* 推荐顺序上下调序 + 可选跳过阶段勾选 */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-on-surface-variant">
                推荐子 Agent 顺序（上下调序；勾选表示允许主 Agent 跳过）
              </div>
              {stageOrderList.length === 0 ? (
                <p className="text-[11px] text-on-surface-variant">
                  尚未设置推荐顺序，可在下方添加阶段名（不限制枚举，后端会校验未知阶段）。
                </p>
              ) : (
                <div className="space-y-1.5" data-testid="stage-orch-order-list">
                  {stageOrderList.map((stage, idx) => {
                    const optional = stageOptionalList.includes(stage);
                    return (
                      <div
                        key={stage}
                        data-testid={`stage-orch-row-${stage}`}
                        className="flex flex-wrap items-center gap-2 rounded-xl border border-outline-variant/60 bg-surface px-3 py-2"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-medium text-primary">
                          {idx + 1}
                        </span>
                        <span className="min-w-[96px] font-mono text-xs font-medium text-on-surface">
                          {asText(stage)}
                        </span>
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-on-surface-variant">
                          <input
                            type="checkbox"
                            data-testid={`stage-orch-optional-${stage}`}
                            aria-label={`可选跳过阶段 ${stage}`}
                            checked={optional}
                            disabled={readOnly}
                            onChange={(e) => toggleOptionalStage(stage, e.target.checked)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          可选跳过
                        </label>
                        <div className="ml-auto flex items-center gap-1">
                          <button
                            type="button"
                            data-testid={`stage-orch-up-${stage}`}
                            aria-label={`上移阶段 ${stage}`}
                            disabled={readOnly || idx === 0}
                            onClick={() => moveRecommendedStage(stage, -1)}
                            className="inline-flex items-center gap-0.5 rounded-lg border border-outline-variant/70 bg-surface px-1.5 py-1 text-[11px] text-on-surface-variant hover:border-primary disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                            上移
                          </button>
                          <button
                            type="button"
                            data-testid={`stage-orch-down-${stage}`}
                            aria-label={`下移阶段 ${stage}`}
                            disabled={readOnly || idx === stageOrderList.length - 1}
                            onClick={() => moveRecommendedStage(stage, 1)}
                            className="inline-flex items-center gap-0.5 rounded-lg border border-outline-variant/70 bg-surface px-1.5 py-1 text-[11px] text-on-surface-variant hover:border-primary disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                            下移
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {extraOptionalStages.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-outline-variant/50 bg-surface px-3 py-2">
                  <span className="text-[11px] text-on-surface-variant">其它可选跳过阶段：</span>
                  {extraOptionalStages.map((stage) => (
                    <label
                      key={stage}
                      className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant/60 px-2 py-0.5 text-[11px] text-on-surface-variant"
                    >
                      <input
                        type="checkbox"
                        data-testid={`stage-orch-optional-${stage}`}
                        aria-label={`可选跳过阶段 ${stage}`}
                        checked
                        disabled={readOnly}
                        onChange={(e) => toggleOptionalStage(stage, e.target.checked)}
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      <span className="font-mono">{asText(stage)}</span>
                    </label>
                  ))}
                </div>
              )}

              {!readOnly && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    data-testid="stage-orch-add-input"
                    aria-label="添加推荐阶段"
                    value={newStageName}
                    onChange={(e) => setNewStageName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addRecommendedStage();
                      }
                    }}
                    placeholder="添加阶段名（如 audio / edit / animation，不限制枚举）"
                    className="flex-1 rounded-lg border border-outline-variant bg-surface px-3 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    data-testid="stage-orch-add-btn"
                    onClick={addRecommendedStage}
                    className="inline-flex items-center gap-1 rounded-lg border border-outline-variant bg-surface px-3 py-1.5 text-xs text-on-surface hover:border-primary"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    添加阶段
                  </button>
                </div>
              )}
            </div>

            {/* 阶段说明 stage_notes */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-on-surface-variant">
                阶段说明（stage_notes，软性提示，不作为硬前置条件）
              </div>
              {stageNoteEntries.length === 0 ? (
                <p className="text-[11px] text-on-surface-variant">
                  暂无阶段说明条目，可先添加推荐阶段或已有可选阶段后填写说明。
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {stageNoteEntries.map((stage) => (
                    <label key={stage} className="block space-y-1">
                      <span className="font-mono text-[11px] text-on-surface-variant">
                        {asText(stage)}
                      </span>
                      <input
                        type="text"
                        data-testid={`stage-orch-note-${stage}`}
                        aria-label={`阶段说明 ${stage}`}
                        disabled={readOnly}
                        value={asText(stageNotes[stage] ?? '')}
                        onChange={(e) => updateStageNote(stage, e.target.value)}
                        placeholder="该阶段的软性说明（供主 Agent 参考）"
                        className="w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface outline-none focus:border-primary disabled:opacity-75"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* 编排依据 rationale */}
            <label className="block space-y-1">
              <span className="text-xs font-medium text-on-surface-variant">
                编排依据（rationale）
              </span>
              <textarea
                rows={2}
                data-testid="stage-orch-rationale"
                aria-label="编排依据"
                disabled={readOnly}
                value={asText(stageRationale)}
                onChange={(e) => updateStageRationale(e.target.value)}
                placeholder="说明为何推荐这种软性编排顺序（仅供主 Agent 参考，非强制约束）"
                className="w-full rounded-xl border border-outline-variant bg-surface p-2.5 text-xs leading-relaxed text-on-surface outline-none focus:border-primary disabled:opacity-75"
              />
            </label>
          </div>
        )}
      </section>

      {/* 插件依赖声明预览（仅类型模式：自动推导保存时将落盘的 <type_id>.plugins.json） */}
      {mode === 'type' && (
        <section
          data-testid="type-plugin-requirements-panel"
          className="rounded-2xl border border-outline-variant/70 bg-surface-container-low p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Plug className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-on-surface">
                必需插件依赖声明（.plugins.json）
              </h3>
              <span className="rounded-full bg-surface-container-high px-2 py-0.5 font-mono text-[10px] text-on-surface-variant">
                {derivedRequiredPlugins.length} 个必需插件
              </span>
            </div>
            <button
              type="button"
              data-testid="toggle-plugin-json-preview"
              onClick={() => setShowPluginJson((v) => !v)}
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
            >
              {showPluginJson ? '收起 JSON 声明' : '查看 .plugins.json 预览'}
              {showPluginJson ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          {derivedRequiredPlugins.length > 0 ? (
            <div className="space-y-2">
              <p className="text-[11px] text-on-surface-variant">
                当前类型绑定了由插件注册的能力、Skill 或素材源，保存时将自动生成{' '}
                <code className="font-mono text-on-surface">&lt;type_id&gt;.plugins.json</code>，
                要求使用此类型前必须安装并启用以下插件：
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {derivedRequiredPlugins.map((req) => (
                  <div
                    key={req.plugin_id}
                    data-testid={`required-plugin-card-${req.plugin_id}`}
                    className="rounded-xl border border-primary/25 bg-primary/5 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-on-surface">
                          {asText(req.plugin_name || req.plugin_id)}
                        </div>
                        <div className="font-mono text-[10px] text-on-surface-variant">
                          {asText(req.plugin_id)}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
                        必须安装并启用
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {req.reasons.map((r, idx) => (
                        <span
                          key={`${req.plugin_id}-${r.kind}-${r.id}-${idx}`}
                          className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-on-surface-variant border border-outline-variant/50"
                        >
                          {asText(r.kind)}:{asText(r.id)}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-on-surface-variant">
              当前仅绑定引擎内置能力与方法论，无额外强制插件依赖（保存时仍会写入空的{' '}
              <code className="font-mono">.plugins.json</code> 清单）。
            </p>
          )}

          {showPluginJson && (
            <pre
              data-testid="plugin-requirements-json-preview"
              className="max-h-60 overflow-auto rounded-xl border border-outline-variant/60 bg-surface p-3 font-mono text-[11px] text-on-surface-variant"
            >
              {JSON.stringify(
                {
                  schema_version: 1,
                  required_plugins: derivedRequiredPlugins,
                },
                null,
                2,
              )}
            </pre>
          )}
        </section>
      )}

      <SkillPickerDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        skills={skills}
        selectedIds={bundle.skills}
        onToggleSkill={toggleSkill}
        initialInspectId={inspectSkillId}
        readOnly={readOnly}
        onSkillCreated={(created) =>
          setSkills((prev) => [created, ...prev.filter((x) => x.id !== created.id)])
        }
      />
    </div>
  );
}
