/**
 * 规划书审阅面板（**当前无挂载点**，计划 T6.1）。
 *
 * 全仓只有 `src/layouts/EditorLayout.tsx` import 了本文件的 `PlanView` **类型**；
 * 组件本体没有任何渲染点。规划书确认的现役入口是 `AgentPanel` 的 `PlanCard`
 * （→ `confirmPlan` → `requirementsService`）。
 *
 * 所以：**不要**把 GenUI 接进来——本组件自带 `onConfirm(plan)` 与"自定义维度缺 reason
 * 禁止确认"等独立确认语义，接入即产生**第二个确认入口**，违反"确认唯一权威"。
 * 若要复活本组件，必须先回答：确认入口是否唯一、GenUI 是否也要挂进来。
 */
import { useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { asText } from '@/lib/render';

export interface SceneStyleOverride {
  motion_intensity?: string;
  animation_style?: string;
  color_palette?: {
    accent?: string;
    caption_text?: string;
    primary?: string;
  };
}

export interface PlanSectionView {
  id: string;
  name?: string;
  t0: number;
  t1: number;
  purpose?: string;
  screen_kinds?: string[];
  /** R2-FE-1（#10）：单幕局部视觉风格覆盖 */
  style_override?: SceneStyleOverride;
}

export interface PlanCustomSectionView {
  name: string;
  reason?: string;
  content?: unknown;
}

export interface PlanView {
  type?: string;
  target_duration_sec?: number;
  sections?: PlanSectionView[];
  screen_kinds?: string[];
  beats?: { bpm?: number; beat_zero_sec?: number; policy?: string } | null;
  material_strategy?: { sources?: string[]; grounding?: string; gaps?: string[]; license_policy?: string } | null;
  risks?: Array<{ risk: string; mitigation?: string }>;
  acceptance?: Array<{ metric: string; target?: unknown }>;
  custom_sections?: PlanCustomSectionView[];
  legacy?: boolean;
}

export interface BriefView {
  title?: string;
  overview?: string;
  target_audience?: string;
  core_message?: string;
  style_direction?: string;
  key_elements?: string[];
  special_requirements?: string[];
}

interface Props {
  plan: PlanView;
  brief?: BriefView;
  onConfirm?: (plan: PlanView) => void;
  /** M3-FE-1：段落时间或内容变更时回调给外层 ReviewPanel，以便通过 PATCH /plan 持久化 */
  onChange?: (plan: PlanView) => void;
  onBack?: () => void;
  /** 只读模式（例如 legacy 规划或已确认后的回看） */
  readOnly?: boolean;
  /** 嵌入在已带确认按钮的外层容器（如 ReviewPanel）时隐藏重复确认按钮 */
  hideConfirm?: boolean;
}

/**
 * 规划确认页（PRD §II.13 / F-06）。
 *
 * 双栏：左边「创意简报」（为什么做），右边「整体规划」（怎么做）。
 * 三条硬约束：
 * 1. legacy 规划必须显式标注（不是 plan-first 产物，人要知道）；
 * 2. 自定义维度缺 `reason` → **禁止确认**（PRD §II.13.5）；
 * 3. 段落时间可编辑，但确认时把编辑后的 plan 交回去（不在组件里偷偷改源数据）。
 */
export function PlanReviewPanel({ plan, brief, onConfirm, onChange, onBack, readOnly, hideConfirm }: Props) {
  useTranslation();
  const [draft, setDraft] = useState<PlanView>(() => ({
    ...plan,
    sections: (plan.sections ?? []).map((section) => ({ ...section })),
  }));
  const [error, setError] = useState('');
  const [openStyleIdx, setOpenStyleIdx] = useState<number | null>(null);

  const sections = draft.sections ?? [];
  const totalSec = useMemo(
    () => sections.reduce((sum, section) => sum + Math.max(0, (section.t1 ?? 0) - (section.t0 ?? 0)), 0),
    [sections],
  );
  const target = draft.target_duration_sec ?? 0;
  const drift = target > 0 ? Math.abs(totalSec - target) / target : 0;

  const missingReason = (draft.custom_sections ?? []).filter(
    (section) => !String(section.reason ?? '').trim(),
  );

  const updateSection = (index: number, patch: Partial<PlanSectionView>) => {
    setDraft((current) => {
      const next: PlanView = {
        ...current,
        sections: (current.sections ?? []).map((section, i) =>
          i === index ? { ...section, ...patch } : section,
        ),
      };
      onChange?.(next);
      return next;
    });
  };

  const confirm = () => {
    if (missingReason.length > 0) {
      setError(i18nT('feat_plan.k_13427949', { v0: missingReason.map((s) => s.name).join('、') }));
      return;
    }
    if (drift > 0.25) {
      setError(i18nT('feat_plan.k_73ba206e', { v0: (drift * 100).toFixed(0) }));
      return;
    }
    setError('');
    onConfirm?.(draft);
  };

  return (
    <div className="space-y-4" data-testid="plan-review">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-title-sm font-semibold text-on-surface">{i18nT('feat_plan.k_5fd352f7')}</h2>
          <p className="text-caption text-on-surface-variant">
            {i18nT('feat_plan.k_632f1904')} </p>
        </div>
        <div className="flex gap-2">
          {onBack && (
            <Button variant="outline" size="sm" onClick={onBack}>{i18nT('feat_plan.k_9a233f23')}</Button>
          )}
          {!hideConfirm && (
            <Button size="sm" onClick={confirm} disabled={readOnly}>
              {readOnly ? i18nT('feat_plan.k_ffc1d065') : i18nT('feat_plan.k_24a68aea')}
            </Button>
          )}
        </div>
      </div>

      {draft.legacy && (
        <div className="bg-warning/10 border border-warning/40 rounded-cw-sm px-3 py-2">
          <span className="font-mono text-caption text-warning">
            {i18nT('feat_plan.k_4c45ea8c')} </span>
        </div>
      )}

      {error && (
        <div className="bg-error/10 border border-error/30 rounded-cw-sm px-3 py-2">
          <span className="font-mono text-caption text-error">{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 左：创意简报 */}
        <section className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4">
          <p className="font-mono text-caption text-on-surface-variant mb-2">{i18nT('feat_agent.k_64d2e094')}</p>
          <h3 className="text-body-sm font-semibold text-on-surface mb-2">{brief?.title || i18nT('feat_plan.k_3670405e')}</h3>
          <dl className="space-y-1.5 text-label-sm">
            {[
              [i18nT('feat_copilot.k_153042ed'), brief?.overview],
              [i18nT('feat_plan.k_206873ac'), brief?.target_audience],
              [i18nT('feat_plan.k_ae910e93'), brief?.core_message],
              [i18nT('feat_plan.k_9f1b5325'), brief?.style_direction],
            ].map(([label, value]) => (
              <div key={label as string} className="flex gap-2">
                <dt className="w-20 shrink-0 text-on-surface-variant">{label}</dt>
                <dd className="text-on-surface">{value || '—'}</dd>
              </div>
            ))}
          </dl>
          {(brief?.key_elements?.length ?? 0) > 0 && (
            <p className="font-mono text-caption text-on-surface-variant mt-2">
              {i18nT('feat_agent.k_a8c98cd7')}{brief?.key_elements?.join('、')}
            </p>
          )}
          {(brief?.special_requirements?.length ?? 0) > 0 && (
            <p className="font-mono text-caption text-warning mt-1">
              {i18nT('feat_agent.k_9f3fd16f')}{brief?.special_requirements?.join('；')}
            </p>
          )}
        </section>

        {/* 右：整体规划 */}
        <section className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4">
          <div className="flex items-center justify-between mb-2">
            <p className="font-mono text-caption text-on-surface-variant">{i18nT('feat_plan.k_3a92d4e1')}</p>
            <span className={`font-mono text-caption ${drift > 0.25 ? 'text-error' : 'text-on-surface-variant'}`}>
              {totalSec.toFixed(1)}{i18nT('feat_plan.k_896d2eba')} {target.toFixed(1)}s
            </span>
          </div>

          {sections.length === 0 ? (
            <p className="font-mono text-caption text-on-surface-variant">{i18nT('feat_plan.k_38fd27dc')}</p>
          ) : (
            <div className="space-y-2">
              {sections.map((section, index) => {
                const hasOverride = Boolean(
                  section.style_override && (
                    section.style_override.motion_intensity
                    || section.style_override.color_palette?.accent
                    || section.style_override.color_palette?.caption_text
                  ),
                );
                const isStyleOpen = openStyleIdx === index;
                return (
                <div key={section.id} className="border border-outline-variant/30 rounded-cw-xs p-2">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="font-mono text-caption text-primary">{asText(section.id)}</span>
                    <span className="text-label-sm text-on-surface">{asText(section.name) || '—'}</span>
                    <span className="font-mono text-caption text-on-surface-variant">
                      {(section.t0 ?? 0).toFixed(2)}–{(section.t1 ?? 0).toFixed(2)}s
                    </span>
                    {hasOverride && (
                      <span
                        className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary"
                        data-testid={`scene-override-badge-${section.id}`}
                      >
                        {i18nT('closeoutR2.sceneOverrideBadge')}
                      </span>
                    )}
                    {!readOnly && (
                      <button
                        type="button"
                        data-testid={`scene-override-toggle-${section.id}`}
                        onClick={() => setOpenStyleIdx((cur) => (cur === index ? null : index))}
                        className="ml-auto text-[11px] text-on-surface-variant underline decoration-dotted hover:text-primary"
                      >
                        {isStyleOpen ? i18nT('closeoutR2.hideSceneOverride') : i18nT('closeoutR2.editSceneOverride')}
                      </button>
                    )}
                  </div>
                  {isStyleOpen && !readOnly && (
                    <div
                      className="mb-1.5 flex flex-wrap items-center gap-2 rounded-cw-xs bg-surface-container-high/60 px-2 py-1.5 text-caption"
                      data-testid={`scene-override-editor-${section.id}`}
                    >
                      <label className="inline-flex items-center gap-1">
                        <span className="text-on-surface-variant">{i18nT('closeoutR2.overrideAccent')}</span>
                        <input
                          type="color"
                          value={section.style_override?.color_palette?.accent || '#F59E0B'}
                          onChange={(e) => {
                            const accent = e.target.value;
                            updateSection(index, {
                              style_override: {
                                ...(section.style_override || {}),
                                color_palette: {
                                  ...(section.style_override?.color_palette || {}),
                                  accent,
                                },
                              },
                            });
                          }}
                          className="h-5 w-6 cursor-pointer rounded border border-outline-variant/40 bg-transparent"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <span className="text-on-surface-variant">{i18nT('planReview.motionIntensity')}</span>
                        <select
                          value={section.style_override?.motion_intensity || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateSection(index, {
                              style_override: {
                                ...(section.style_override || {}),
                                motion_intensity: val || undefined,
                              },
                            });
                          }}
                          className="rounded-cw-xs border border-outline-variant/40 bg-surface px-1.5 py-0.5 text-caption text-on-surface"
                        >
                          <option value="">{i18nT('closeoutR2.inheritGlobal')}</option>
                          <option value="subtle">subtle</option>
                          <option value="moderate">moderate</option>
                          <option value="high">high</option>
                        </select>
                      </label>
                      {hasOverride && (
                        <button
                          type="button"
                          onClick={() => updateSection(index, { style_override: undefined })}
                          className="ml-auto text-[11px] text-error hover:underline"
                        >
                          {i18nT('closeoutR2.clearOverride')}
                        </button>
                      )}
                    </div>
                  )}
                  <textarea
                    aria-label={`purpose-${index}`}
                    value={section.purpose ?? ''}
                    rows={2}
                    readOnly={readOnly}
                    onChange={(event) => updateSection(index, { purpose: event.target.value })}
                    className="w-full bg-surface rounded-cw-xs px-2 py-1.5 text-caption text-on-surface"
                  />
                  {(section.screen_kinds?.length ?? 0) > 0 && (
                    <p className="font-mono text-caption text-on-surface-variant mt-1">
                      {i18nT('feat_plan.k_c0d9154b')}{section.screen_kinds?.join('、')}
                    </p>
                  )}
                </div>
                );
              })}
            </div>
          )}

          {draft.beats && (draft.beats.bpm ?? 0) > 0 && (
            <p className="font-mono text-caption text-on-surface-variant mt-2">
              {i18nT('feat_plan.k_174a8747')} {draft.beats.bpm}{i18nT('feat_plan.k_7b8ed91a')} {draft.beats.beat_zero_sec ?? 0}s
              {draft.beats.policy ? `；${draft.beats.policy}` : ''}
            </p>
          )}

          {(draft.material_strategy?.gaps?.length ?? 0) > 0 && (
            <div className="mt-2">
              <p className="font-mono text-caption text-warning">{i18nT('feat_plan.k_20d0d89d')}</p>
              <ul className="list-disc pl-4">
                {draft.material_strategy?.gaps?.map((gap) => (
                  <li key={gap} className="font-mono text-caption text-on-surface-variant">{gap}</li>
                ))}
              </ul>
            </div>
          )}

          {(draft.custom_sections?.length ?? 0) > 0 && (
            <div className="mt-2 space-y-1">
              <p className="font-mono text-caption text-on-surface-variant">{i18nT('feat_plan.k_432d22ee')}</p>
              {draft.custom_sections?.map((section, si) => (
                <p key={asText(section.name) || si} className="font-mono text-caption text-on-surface-variant">
                  · {asText(section.name)}：{asText(section.reason)
                    ? asText(section.reason)
                    : <span className="text-error">{i18nT('feat_plan.k_7836432e')}</span>}
                </p>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default PlanReviewPanel;
