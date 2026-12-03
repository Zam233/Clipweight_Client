/**
 * 创意简报卡（WP-1.3 抽离共享，供 AgentPanel 对话与 ReviewPanel 共用）。
 *
 * 落地纪律（AGENTS.md #13）：所有模型产物字段一律过 `asText` / `textList`，绝不裸渲染对象。
 */
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { DisplaySpecsBlock } from '@/features/genui/DisplaySpecsBlock';
import type { GenUIActionEvent } from '@/features/genui/types';
import { asText, textList } from '@/lib/render';
import type { CreativeBrief } from '@/types/persona';
import { Check, FileText } from 'lucide-react';

export interface BriefCardProps {
  brief: CreativeBrief;
  onGenUIAction?: (event: GenUIActionEvent) => void;
  onConfirm?: () => void;
  busy?: boolean;
  onReview?: () => void;
  /** 审阅页只读展示时可隐藏操作按钮与 GenUI 动作 */
  readOnly?: boolean;
}

export function BriefCard({
  brief,
  onGenUIAction,
  onConfirm,
  busy = false,
  onReview,
  readOnly = false,
}: BriefCardProps) {
  useTranslation();
  return (
    <div
      className="bg-surface-container border border-primary/30 rounded-cw-md overflow-hidden text-left"
      data-testid="brief-card"
    >
      <div className="flex items-center gap-2 px-3 py-2 bg-primary/10 border-b border-primary/20">
        <FileText className="w-3.5 h-3.5 text-primary" />
        <span className="text-label font-medium text-primary">{i18nT('feat_agent.k_64d2e094')}</span>
      </div>
      <DisplaySpecsBlock
        obj={brief}
        surface="brief"
        testId="brief-genui"
        scope="brief"
        hideActions={readOnly}
        onAction={readOnly ? undefined : onGenUIAction}
      />
      <div className="p-3 space-y-1 text-label-sm">
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_5825a055')}</span>{asText(brief.title)}</span>
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_cece1634')}</span>{asText(brief.overview)}</span>
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_17e4867e')}</span>{asText(brief.target_audience)}</span>
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_04ebdac0')}</span>{asText(brief.core_message)}</span>
        {brief.style_direction && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_08207cbf')}</span>{asText(brief.style_direction)}</span>
        )}
        {brief.structure_suggestion && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_da442334')}</span>{asText(brief.structure_suggestion)}</span>
        )}
        <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_a3444a06')}</span>{asText(brief.duration_estimate)}</span>
        {textList(brief.key_elements).length > 0 && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_a8c98cd7')}</span>{textList(brief.key_elements).join('、')}</span>
        )}
        {textList(brief.special_requirements).length > 0 && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_9f3fd16f')}</span>{textList(brief.special_requirements).join('、')}</span>
        )}
        {brief.production_plan && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_e1e5d841')}</span>{asText(brief.production_plan)}</span>
        )}
        {brief.reference_style && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_e97de21e')}</span>{asText(brief.reference_style)}</span>
        )}
        {brief.bgm_requirement && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_691b9978')}</span>{asText(brief.bgm_requirement)}</span>
        )}
        {brief.era_background && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_196ffa54')}</span>{asText(brief.era_background)}</span>
        )}
        {brief.material_requirements && (
          <div className="mt-1 pt-1 border-t border-outline-variant/10">
            {asText(brief.material_requirements.type) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_2d1b1264')}</span>{asText(brief.material_requirements.type)}</span>
            )}
            {asText(brief.material_requirements.source) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_1a97dac2')}</span>{asText(brief.material_requirements.source)}</span>
            )}
            {asText(brief.material_requirements.preference) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_99a4180a')}</span>{asText(brief.material_requirements.preference)}</span>
            )}
          </div>
        )}
        {brief.animation_style && (
          <div className="mt-1 pt-1 border-t border-outline-variant/10">
            {asText(brief.animation_style.style) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('persona.k_e17b84b7')}</span>{asText(brief.animation_style.style)}</span>
            )}
            {asText(brief.animation_style.tone) && (
              <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_da4516ac')}</span>{asText(brief.animation_style.tone)}</span>
            )}
          </div>
        )}
        {brief.asset_ratio && (
          <span className="block"><span className="text-on-surface-variant">{i18nT('feat_agent.k_57167d83')}</span>{i18nT('feat_agent.k_ebdf5b66')} {asText(brief.asset_ratio.footage)} · MG {asText(brief.asset_ratio.mg)}</span>
        )}
      </div>
      {!readOnly && (onReview || onConfirm) && (
        <div className="flex gap-2 px-3 pb-3">
          {onReview && (
            <Button size="sm" variant="outline" onClick={onReview} className="flex-1">
              <FileText className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_843264eb')}
            </Button>
          )}
          {onConfirm && (
            <Button size="sm" onClick={onConfirm} disabled={busy} className="flex-1">
              <Check className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_4869bfb6')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
