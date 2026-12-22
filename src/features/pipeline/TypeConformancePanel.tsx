import { useMemo } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { asText, textList } from '@/lib/render';

/** trace 里的 `prompt_resolution` 或新版 `creative_blueprint` 事件。 */
export interface PromptResolutionEvent {
  type?: string;
  agent?: string;
  message?: string;
  detail?: {
    category_id?: string;
    type_id?: string;
    persona_id?: string;
    visual_theme_id?: string;
    skills?: string[];
    stage?: string;
    params?: Record<string, { value?: unknown; source_layer?: string; overridden_by?: string }>;
    conflicts?: Array<{ code: string; key?: string; message?: string; enforce?: string }>;
    slots?: Array<{ key: string; priority?: number; chars?: number; truncated?: boolean; source?: string }>;
    dropped_slots?: string[];
    traits?: Array<{ name: string; mode?: string; threshold?: number; feasible?: boolean | null }>;
    deformation?: { code?: string; reasons?: string[]; note?: string } | null;
  } | null;
  [key: string]: unknown;
}

const LAYER_LABELS: Record<string, string> = {
  get L0_platform() { return i18nT('feat_pipeline.k_e34656cf'); },
  get L1_user() { return i18nT('feat_pipeline.k_a10aaeea'); },
  get L2_prompt() { return i18nT('feat_pipeline.k_630aa59a'); },
  get L3_category() { return i18nT('feat_pipeline.k_cf19a864'); },
  L4_persona: 'Persona',
  get L5_default() { return i18nT('feat_pipeline.k_d93919c3'); },
};

function isResolution(event: unknown): event is PromptResolutionEvent {
  if (!event || typeof event !== 'object') return false;
  const tp = (event as { type?: string }).type;
  return tp === 'prompt_resolution' || tp === 'creative_blueprint';
}

interface Props {
  events: unknown[] | null | undefined;
}

/**
 * 类型符合度（PRD F3 / V3 的前端一半）。
 *
 * 把 trace 里的 `prompt_resolution` 事件翻成人能读的：
 * **每个参数最终值是谁定的**、哪些冲突、哪些槽位被丢弃、有没有类型变形。
 * 没有该类事件时明确说"本次运行没有类型规范裁决"，不显示空表格。
 */
export function TypeConformancePanel({ events }: Props) {
  useTranslation();
  const resolutions = useMemo(
    () => (events ?? []).filter(isResolution).reverse(),
    [events],
  );

  // V3「前端黄条」：strict 冲突（类型规范把用户值改回去了）与类型变形必须一眼可见，
  // 不能埋在下方的参数表里等人去读。
  const strictConflicts = useMemo(
    () =>
      resolutions.flatMap((event) =>
        (event.detail?.conflicts ?? []).filter((conflict) => conflict.enforce === 'strict'),
      ),
    [resolutions],
  );
  const deformations = useMemo(
    () => resolutions.filter((event) => Boolean(event.detail?.deformation)),
    [resolutions],
  );

  if (resolutions.length === 0) {
    return (
      <div className="mt-3 pt-2.5 border-t border-outline-variant/15" data-testid="type-conformance">
        <p className="text-label text-on-surface-variant mb-1">{i18nT('feat_pipeline.k_aba5dd05')}</p>
        <p className="font-mono text-caption text-on-surface-variant">
          {i18nT('feat_pipeline.k_967498a6')} </p>
      </div>
    );
  }

  return (
    <div className="mt-3 pt-2.5 border-t border-outline-variant/15" data-testid="type-conformance">
      <p className="text-label text-on-surface-variant mb-2">{i18nT('feat_pipeline.k_aba5dd05')}</p>

      {strictConflicts.length > 0 && (
        <div
          className="mb-2 bg-warning/15 border border-warning/40 rounded-cw-xs px-2.5 py-1.5"
          data-testid="type-conflict-banner"
        >
          <p className="font-mono text-caption text-warning">
            {i18nT('feat_pipeline.k_b5ae5831')} {strictConflicts.length} {i18nT('feat_pipeline.k_fe6e7aa4')} {strictConflicts.map((conflict) => conflict.key ?? conflict.code).join('、')}
          </p>
        </div>
      )}

      {deformations.length > 0 && (
        <div
          className="mb-2 bg-error/10 border border-error/30 rounded-cw-xs px-2.5 py-1.5"
          data-testid="type-deformation-banner"
        >
          <p className="font-mono text-caption text-error">
            {deformations.length} {i18nT('feat_pipeline.k_fac33d64')} </p>
        </div>
      )}
      <div className="space-y-2">
        {resolutions.map((event, index) => {
          const detail = event.detail ?? {};
          const params = Object.entries(detail.params ?? {});
          const conflicts = detail.conflicts ?? [];
          const slots = detail.slots ?? [];
          const deformation = detail.deformation ?? null;
          return (
            <div key={`${event.agent ?? 'agent'}-${index}`} className="bg-surface rounded-cw-sm border border-outline-variant/30 p-2.5">
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="font-mono text-caption text-primary">
                  {asText(detail.category_id || detail.type_id) || i18nT('feat_pipeline.k_02329eb0')}
                </span>
                {detail.persona_id && (
                  <span className="font-mono text-caption text-on-surface-variant">
                    + Persona: {asText(detail.persona_id)}
                  </span>
                )}
                {detail.visual_theme_id && (
                  <span className="font-mono text-caption text-on-surface-variant">
                    主题: {asText(detail.visual_theme_id)}
                  </span>
                )}
                {detail.stage && (
                  <span className="font-mono text-caption text-on-surface-variant">
                    {i18nT('feat_copilot.k_4ca39faa')} {asText(detail.stage)}
                  </span>
                )}
                <span className="font-mono text-caption text-on-surface-variant">
                  {params.length} {i18nT('feat_pipeline.k_67b55132')} {conflicts.length} {i18nT('feat_pipeline.k_8edb1f1f')} {slots.length} {i18nT('feat_pipeline.k_966deef9')}
                </span>
              </div>
              {detail.skills && detail.skills.length > 0 && (
                <p className="font-mono text-caption text-on-surface-variant mb-1">
                  Skills: {textList(detail.skills).join(', ')}
                </p>
              )}

              {params.length > 0 && (
                <table className="w-full font-mono text-caption">
                  <tbody>
                    {params.map(([key, entry]) => (
                      <tr key={key}>
                        <td className="text-on-surface-variant pr-2 whitespace-nowrap">{key}</td>
                        <td className="text-on-surface pr-2">{String(entry?.value)}</td>
                        <td className="text-on-surface-variant">
                          {LAYER_LABELS[String(entry?.source_layer)] ?? entry?.source_layer ?? '—'}
                          {entry?.overridden_by ? i18nT('feat_pipeline.k_597763e8', { v0: entry.overridden_by }) : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {conflicts.length > 0 && (
                <div className="mt-1.5 space-y-0.5">
                  {conflicts.map((conflict, i) => (
                    <p key={`${conflict.code}-${i}`} className="font-mono text-caption text-warning">
                      [{conflict.code}] {conflict.message || conflict.key}
                    </p>
                  ))}
                </div>
              )}

              {(detail.dropped_slots?.length ?? 0) > 0 && (
                <p className="font-mono text-caption text-on-surface-variant mt-1">
                  {i18nT('settingsPanels.k_cf87a847')}{detail.dropped_slots?.join(', ')}
                </p>
              )}

              {deformation && (
                <div className="mt-1.5 bg-error/10 border border-error/30 rounded-cw-xs px-2 py-1.5">
                  <p className="font-mono text-caption text-error">
                    {i18nT('feat_pipeline.k_4cd3dcda')}{deformation.code}）：{(deformation.reasons ?? []).join('；')}
                  </p>
                  <p className="font-mono text-caption text-on-surface-variant">
                    {deformation.note || i18nT('feat_pipeline.k_e89fcbc3')}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default TypeConformancePanel;
