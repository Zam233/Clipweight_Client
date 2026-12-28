/**
 * MgSpecSection — MG 动画的结构化信息（PRD W2.2 只读；WP-3.3 集成统一内联保真度徽标）。
 *
 * 绝不渲染 `metadata.mg_html`（AGENTS #22）；全部字符串过 `asText`（AGENTS #13）。
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Sparkles, AlertTriangle } from 'lucide-react';
import { asText } from '@/lib/render';
import { mgSpecOf } from '@/features/preview/mgRenderer';
import { useMgFidelityStore } from '@/features/preview/mgFidelity';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import type { Clip } from '@/types/timeline';

export function MgSpecSection({ clip }: { clip: Clip }) {
  useTranslation();
  const spec = useMemo(() => mgSpecOf(clip.metadata), [clip.metadata]);
  const [expanded, setExpanded] = useState(false);
  const clipFidelityLabels = useMgFidelityStore(
    (s) => s.labelsByAsset[clip.id] ?? (clip.asset_id ? s.labelsByAsset[clip.asset_id] : undefined),
  );

  if (!spec) {
    return (
      <CollapsibleSection title={i18nT('feat_properties.k_9243ec76')} icon={<Sparkles className="w-3 h-3" />} sectionKey="mgSpec">
        <p className="text-caption text-on-surface-variant/80" data-testid="mg-spec-missing">
          {i18nT('feat_properties.k_eaed9062')}
        </p>
      </CollapsibleSection>
    );
  }

  const elements = Array.isArray(spec.elements) ? spec.elements : [];
  const duration = typeof spec.duration_sec === 'number' ? spec.duration_sec : clip.duration_sec;
  const width = typeof spec.width === 'number' ? spec.width : 0;
  const height = typeof spec.height === 'number' ? spec.height : 0;
  const animId = typeof spec.animation_id === 'string' ? spec.animation_id : '';

  const fidelityBadge = clipFidelityLabels && clipFidelityLabels.length > 0 ? (
    <span
      className="inline-flex items-center gap-0.5 rounded-cw-xs bg-warning/15 px-1.5 py-0.5 text-[10px] text-warning"
      title={clipFidelityLabels.join(' · ')}
    >
      <AlertTriangle className="w-2.5 h-2.5" />
      {clipFidelityLabels.length}
    </span>
  ) : undefined;

  return (
    <CollapsibleSection
      title={i18nT('feat_properties.k_9243ec76')}
      icon={<Sparkles className="w-3 h-3" />}
      sectionKey="mgSpec"
      badge={fidelityBadge}
    >
      <Row label={i18nT('feat_properties.k_060eef3e')}>
        <span className="text-body-sm font-mono text-on-surface truncate" title={animId}>
          {animId ? asText(animId) : '—'}
        </span>
      </Row>
      <Row label={i18nT('feat_properties.k_51560e35')}>
        <span className="text-body-sm text-on-surface">
          {duration.toFixed(2)}s{width > 0 && height > 0 ? ` · ${width}×${height}` : ''}
        </span>
      </Row>
      <Row label={i18nT('feat_properties.k_9439681a')}>
        <span className="text-body-sm text-on-surface" data-testid="mg-spec-element-count">
          {elements.length}
        </span>
      </Row>

      {clipFidelityLabels && clipFidelityLabels.length > 0 && (
        <div className="rounded-cw-xs border border-warning/30 bg-warning/10 px-2 py-1 text-caption text-warning">
          {clipFidelityLabels.join(' · ')}
        </div>
      )}

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="mt-1 w-full rounded-cw-xs border border-outline-variant/40 px-2 py-1 text-caption
          text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
        data-testid="mg-spec-toggle"
      >
        {expanded ? i18nT('feat_properties.k_4fb0eb1e') : i18nT('feat_properties.k_513cb76f', { v0: elements.length })}
      </button>

      {expanded && (
        <ul className="mt-1 space-y-1" data-testid="mg-spec-elements">
          {elements.slice(0, 30).map((el, i) => {
            const kfs = Array.isArray(el.keyframes) ? el.keyframes : [];
            const types = new Set<string>();
            for (const kf of kfs) {
              const props = (kf?.properties && typeof kf.properties === 'object')
                ? kf.properties as Record<string, unknown>
                : {};
              for (const [k, v] of Object.entries(props)) {
                if (k === 'easing' && typeof v === 'string') types.add(`easing:${v}`);
              }
            }
            const first = kfs[0]?.time;
            const last = kfs[kfs.length - 1]?.time;
            const span = (typeof first === 'number' && typeof last === 'number')
              ? `${first.toFixed(2)}s → ${last.toFixed(2)}s`
              : '—';
            const text = typeof el.content === 'string' ? el.content : '';
            return (
              <li key={`${el.type}-${i}`} className="rounded-cw-xs bg-surface-container px-2 py-1 text-caption text-on-surface">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-primary">{asText(String(el.type || '?'))}</span>
                  <span className="text-on-surface-variant/70">{kfs.length} {i18nT('feat_properties.k_63917a8d')}</span>
                  <span className="ml-auto text-on-surface-variant/70">{span}</span>
                </div>
                {text && (
                  <p className="mt-0.5 truncate text-on-surface-variant" title={text}>
                    「{asText(text.length > 60 ? `${text.slice(0, 60)}…` : text)}」
                  </p>
                )}
                {[...types].length > 0 && (
                  <p className="mt-0.5 truncate text-on-surface-variant/60" title={[...types].join(' ')}>
                    {asText([...types].slice(0, 4).join(' · '))}
                  </p>
                )}
              </li>
            );
          })}
          {elements.length > 30 && (
            <li className="text-caption text-on-surface-variant/60">
              {i18nT('feat_assets.k_1cb39e38')} {elements.length - 30} {i18nT('feat_properties.k_06905e40')}
            </li>
          )}
        </ul>
      )}

      <p className="mt-1 text-caption text-on-surface-variant/50">
        {i18nT('feat_properties.k_146eef46')}
      </p>
    </CollapsibleSection>
  );
}
