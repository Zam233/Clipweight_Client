/**
 * TextStyleSection — 文字内容与字幕/文字样式（含样式包与资产包，WP-3.3）。
 */
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Captions, Type } from 'lucide-react';
import { useTimelineStore } from '@/stores/timelineStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import { NumericField } from '../controls/NumericField';
import { Slot } from '@/features/plugins/Slot';
import type { AssetPackSummary } from '@/services/api/textMotion';
import type { Clip } from '@/types/timeline';

export type TextStylePack = { id: string; name: string; style: Record<string, unknown> };

const FONT_FAMILIES = [
  'Inter', 'Noto Sans SC', 'JetBrains Mono', 'system-ui', 'Arial',
  'Helvetica', 'Georgia', 'Times New Roman', 'Courier New', 'Impact', 'Verdana',
];

export function TextStyleSection({
  clip,
  trackKind,
  textStylePacks,
  assetPacks,
  assetPackError,
  pushHistory,
  set,
  applyStyle,
}: {
  clip: Clip;
  trackKind: string;
  textStylePacks: TextStylePack[];
  assetPacks: AssetPackSummary[];
  assetPackError: string;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
  applyStyle: (u: Partial<Clip>) => void;
}) {
  useTranslation();

  return (
    <>
      <CollapsibleSection title={i18nT('export.k_f4d3dab8')} icon={<Type className="w-3 h-3" />} sectionKey="textContent">
        <Row label={i18nT('feat_properties.k_163aec91')}>
          <textarea
            value={clip.text ?? ''}
            onChange={(e) => { pushHistory(); set({ text: e.target.value }); }}
            rows={2}
            className="w-full bg-surface-container rounded-cw-xs px-2 py-1.5 text-body-sm text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary resize-none"
          />
        </Row>
      </CollapsibleSection>

      <CollapsibleSection title={i18nT('feat_properties.k_41085f11')} icon={<Type className="w-3 h-3" />} sectionKey="captionStyle">
        {trackKind === 'text' && textStylePacks.length > 0 && (
          <Row label={i18nT('feat_properties.k_98d13730')}>
            <select
              value={String((clip.metadata as Record<string, unknown> | undefined)?.style_pack_id ?? '')}
              onChange={(e) => {
                const pack = textStylePacks.find((p) => p.id === e.target.value);
                if (!pack) return;
                const st = pack.style;
                const updates: Partial<Clip> = {};
                if (typeof st.font_size === 'number') updates.font_size = st.font_size;
                if (typeof st.fill === 'string') updates.font_color = st.fill;
                if (typeof st.stroke_width === 'number') updates.stroke_width = st.stroke_width;
                if (typeof st.stroke_color === 'string') updates.stroke_color = st.stroke_color;
                if (typeof st.shadow_blur === 'number') updates.shadow_blur = st.shadow_blur;
                if (typeof st.shadow_y === 'number') updates.shadow_y = st.shadow_y;
                applyStyle(updates);
                useTimelineStore.getState().updateClip(clip.id, {
                  metadata: { ...(clip.metadata ?? {}), style_pack_id: pack.id },
                });
              }}
              className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
            >
              <option value="">{i18nT('feat_properties.k_258f5e48')}</option>
              {textStylePacks.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </Row>
        )}

        {trackKind === 'text' && assetPackError && (
          <p className="mt-1 text-caption text-error">{assetPackError}</p>
        )}

        {trackKind === 'text' && assetPacks.length > 0 && (
          <Row label="Asset pack">
            <select
              value={String((clip.metadata as Record<string, unknown> | undefined)?.asset_pack_id ?? '')}
              onChange={(e) => {
                const next = e.target.value;
                pushHistory();
                useTimelineStore.getState().updateClip(clip.id, {
                  metadata: {
                    ...(clip.metadata ?? {}),
                    asset_pack_id: next,
                    asset_id: next ? String(assetPacks.find((p) => p.id === next)?.assets?.[0]?.id ?? '') : '',
                  },
                });
              }}
              className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
            >
              <option value="">{i18nT('feat_properties.k_b81ca318')}</option>
              {assetPacks.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </Row>
        )}

        <Row label={i18nT('feat_properties.k_df2cacb9')}>
          <select
            value={clip.font ?? 'Inter'}
            onChange={(e) => applyStyle({ font: e.target.value })}
            className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
          >
            {FONT_FAMILIES.map((f) => (
              <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>
            ))}
          </select>
        </Row>

        <Row label={i18nT('admin_fonts.k_576ccdb1')}>
          <NumericField value={clip.font_size ?? 48} min={8} step={2} decimals={0} onChange={(v) => applyStyle({ font_size: Math.max(8, v) })} />
        </Row>

        <Row label={i18nT('feat_properties.k_8ef48860')}>
          <input
            type="color"
            value={clip.font_color ?? '#FFFFFF'}
            onChange={(e) => applyStyle({ font_color: e.target.value })}
            className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
          />
        </Row>

        <Row label={i18nT('feat_properties.k_4c379eb0')}>
          <select
            value={clip.font_weight ?? 'normal'}
            onChange={(e) => applyStyle({ font_weight: e.target.value })}
            className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
          >
            <option value="normal">{i18nT('feat_properties.k_f1484fa7')}</option>
            <option value="bold">{i18nT('feat_properties.k_f670b2ad')}</option>
          </select>
        </Row>

        <Row label={i18nT('feat_properties.k_af5a2c8b')}>
          <select
            value={clip.font_italic ? 'italic' : 'normal'}
            onChange={(e) => applyStyle({ font_italic: e.target.value === 'italic' })}
            className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
          >
            <option value="normal">{i18nT('feat_properties.k_f1484fa7')}</option>
            <option value="italic">{i18nT('feat_properties.k_af5a2c8b')}</option>
          </select>
        </Row>

        <Row label={i18nT('feat_properties.k_6ff4e893')}>
          <select
            value={clip.text_align ?? (trackKind === 'caption' ? 'center' : 'left')}
            onChange={(e) => applyStyle({ text_align: e.target.value as 'left' | 'center' | 'right' })}
            className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
          >
            <option value="left">{i18nT('feat_properties.k_413f8db6')}</option>
            <option value="center">{i18nT('feat_properties.k_5be891c5')}</option>
            <option value="right">{i18nT('feat_properties.k_70fe40de')}</option>
          </select>
        </Row>

        <Row label={i18nT('feat_properties.k_c86f1b36')}>
          <NumericField value={clip.letter_spacing ?? 0} step={0.5} onChange={(v) => applyStyle({ letter_spacing: v })} />
          <span className="text-caption text-on-surface-variant" title={i18nT('feat_properties.k_b8218427')}>{i18nT('feat_properties.k_9be1c365')}</span>
        </Row>

        <Row label={i18nT('feat_properties.k_de4b5a59')}>
          <NumericField value={clip.stroke_width ?? 0} min={0} step={0.5} onChange={(v) => applyStyle({ stroke_width: Math.max(0, v) })} />
        </Row>

        <Row label={i18nT('feat_properties.k_eaa98f95')}>
          <input
            type="color"
            value={clip.stroke_color ?? '#000000'}
            onChange={(e) => applyStyle({ stroke_color: e.target.value })}
            className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
          />
        </Row>

        <Row label={i18nT('feat_properties.k_650f2d18')}>
          <NumericField value={clip.shadow_x ?? 0} step={1} onChange={(v) => applyStyle({ shadow_x: v })} />
        </Row>
        <Row label={i18nT('feat_properties.k_1f7af2a6')}>
          <NumericField value={clip.shadow_y ?? 0} step={1} onChange={(v) => applyStyle({ shadow_y: v })} />
        </Row>
        <Row label={i18nT('feat_properties.k_7f36b37b')}>
          <NumericField value={clip.shadow_blur ?? 0} min={0} step={1} onChange={(v) => applyStyle({ shadow_blur: Math.max(0, v) })} />
          <span className="text-caption text-on-surface-variant" title={i18nT('feat_properties.k_ab157c4f')}>{i18nT('feat_properties.k_9be1c365')}</span>
        </Row>
        <Row label={i18nT('feat_properties.k_2dafdabe')}>
          <input
            type="color"
            value={clip.shadow_color ?? '#000000'}
            onChange={(e) => applyStyle({ shadow_color: e.target.value })}
            className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
          />
        </Row>
        <Row label={i18nT('feat_properties.k_45a7b662')}>
          <NumericField value={clip.glow_width ?? 0} min={0} step={1} onChange={(v) => applyStyle({ glow_width: Math.max(0, v) })} />
        </Row>
        <Row label={i18nT('feat_properties.k_ef6c5bc1')}>
          <input
            type="color"
            value={clip.glow_color ?? '#FFFFFF'}
            onChange={(e) => applyStyle({ glow_color: e.target.value })}
            className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
          />
        </Row>
        {/* R3-FE-1（#1）：复用既有 props.section 槽位承接第三方字幕插件动作（双语翻译/花字模板等） */}
        <div className="mt-2 space-y-2">
          {trackKind === 'caption' && (
            <button
              type="button"
              onClick={() => useWorkspaceStore.getState().setActiveBottomTab('subtitles')}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-cw-xs border border-outline-variant/30 bg-surface-container px-2.5 py-1.5 text-caption text-on-surface hover:border-primary/50 hover:text-primary transition-colors cursor-pointer"
            >
              <Captions className="w-3.5 h-3.5" />
              {i18nT('subtitleProd.openStudio')}
            </button>
          )}
          <Slot
            name="props.section"
            context={{ hasSelection: true, clipKind: trackKind === 'caption' ? 'caption' : 'text', trackKind }}
          />
        </div>
      </CollapsibleSection>
    </>
  );
}
