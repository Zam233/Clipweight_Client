/**
 * TransformFxSection — 画面变换、图片适配/裁切、蒙版（WP-3.3 同步开放 video 与 image）、
 * 色彩滤镜、形状与波形参数。
 */
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Move, RotateCcw, Sliders, Shapes, BarChart3, Image as ImageIcon, Scissors } from 'lucide-react';
import { Slider } from '@/components/ui';
import { useTimelineStore } from '@/stores/timelineStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import { NumericField } from '../controls/NumericField';
import { KeyframeToggleBtn } from '../controls/KeyframeToggleBtn';
import { clampNum, round2 } from '../historyBridge';
import type { SectionId } from '../sectionsForKind';
import type { Clip } from '@/types/timeline';

export function TransformFxSection({
  clip,
  sections,
  pushHistory,
  set,
}: {
  clip: Clip;
  sections: SectionId[];
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
}) {
  useTranslation();
  const hasTransform = sections.includes('transform');
  const hasFx = sections.includes('fx');
  const hasImage = sections.includes('image');
  const hasShape = sections.includes('shape');
  const hasWaveform = sections.includes('waveform');
  // WP-3.3：开放 video 与 image 的蒙版编辑
  const hasMask = clip.kind === 'video' || clip.kind === 'image';

  return (
    <>
      {hasTransform && <TransformCard clip={clip} pushHistory={pushHistory} set={set} />}
      {hasImage && <ImageCropCard clip={clip} pushHistory={pushHistory} set={set} />}
      {hasMask && <MaskCard clip={clip} pushHistory={pushHistory} set={set} />}
      {hasFx && (
        <CollapsibleSection title={i18nT('feat_properties.k_151ddd4f')} icon={<Sliders className="w-3 h-3" />} sectionKey="fx">
          <Slider label={i18nT('feat_properties.k_5d419889')} min={0} max={2} step={0.05} value={round2(clip.fx_brightness ?? 1)}
            onChange={(v) => { pushHistory(); set({ fx_brightness: v }); }} />
          <Slider label={i18nT('feat_properties.k_9212a1ec')} min={0} max={2} step={0.05} value={round2(clip.fx_contrast ?? 1)}
            onChange={(v) => { pushHistory(); set({ fx_contrast: v }); }} />
          <Slider label={i18nT('feat_properties.k_1e9ac879')} min={0} max={2} step={0.05} value={round2(clip.fx_saturation ?? 1)}
            onChange={(v) => { pushHistory(); set({ fx_saturation: v }); }} />
          <Slider label={i18nT('feat_properties.k_86545979')} min={0} max={10} step={0.5} value={round2(clip.fx_blur ?? 0)}
            onChange={(v) => { pushHistory(); set({ fx_blur: v }); }} />
          <Slider label={i18nT('feat_properties.k_a50b1056')} min={0} max={360} step={5} value={round2(clip.fx_hue ?? 0)}
            onChange={(v) => { pushHistory(); set({ fx_hue: v }); }} />
        </CollapsibleSection>
      )}
      {hasShape && (
        <CollapsibleSection title={i18nT('feat_properties.k_2899ac97')} icon={<Shapes className="w-3 h-3" />} sectionKey="shape">
          <Row label={i18nT('feat_properties.k_2899ac97')}>
            <select
              value={clip.shape ?? 'rect'}
              onChange={(e) => { pushHistory(); set({ shape: e.target.value }); }}
              className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
            >
              <option value="rect">{i18nT('feat_properties.k_b5d5ad39')}</option>
              <option value="ellipse">{i18nT('feat_properties.k_229298d2')}</option>
              <option value="circle">{i18nT('feat_properties.shapeCircle')}</option>
              <option value="triangle">{i18nT('feat_properties.shapeTriangle')}</option>
              <option value="star">{i18nT('feat_properties.shapeStar')}</option>
              <option value="line">{i18nT('feat_properties.shapeLine')}</option>
              <option value="arrow">{i18nT('feat_properties.shapeArrow')}</option>
            </select>
          </Row>
          <Row label={i18nT('feat_properties.k_3c48d6f6')}>
            <input
              type="color"
              value={clip.fill ?? '#FFFFFF'}
              onChange={(e) => { pushHistory(); set({ fill: e.target.value }); }}
              className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
            />
          </Row>
        </CollapsibleSection>
      )}
      {hasWaveform && (
        <CollapsibleSection title={i18nT('feat_properties.k_2e7645b2')} icon={<BarChart3 className="w-3 h-3" />} sectionKey="waveform">
          <Row label={i18nT('feat_properties.k_57119ce0')}>
            <NumericField
              value={clip.bar_count ?? 32}
              min={8}
              max={256}
              step={2}
              decimals={0}
              onChange={(v) => { pushHistory(); set({ bar_count: Math.round(clampNum(v, 8, 256)) }); }}
            />
          </Row>
          <Row label={i18nT('feat_properties.k_b77428f2')}>
            <NumericField
              value={clip.bar_width ?? 0.5}
              min={0.1}
              max={1}
              step={0.05}
              onChange={(v) => { pushHistory(); set({ bar_width: clampNum(v, 0.1, 1) }); }}
            />
          </Row>
        </CollapsibleSection>
      )}
    </>
  );
}

function TransformCard({
  clip,
  pushHistory,
  set,
}: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
}) {
  const t = (clip.metadata?.transform ?? {}) as { x?: number; y?: number; scale?: number; rotation?: number };
  const x = t.x ?? 0;
  const y = t.y ?? 0;
  const scale = t.scale ?? 1;
  const rotation = t.rotation ?? 0;

  const setTransform = (patch: Partial<{ x: number; y: number; scale: number; rotation: number }>) => {
    pushHistory();
    const store = useTimelineStore.getState();
    const apply = (c: Clip) => {
      const prev = (c.metadata?.transform ?? {}) as { x?: number; y?: number; scale?: number; rotation?: number };
      store.updateClip(c.id, {
        metadata: {
          ...c.metadata,
          transform: {
            x: prev.x ?? 0,
            y: prev.y ?? 0,
            scale: prev.scale ?? 1,
            rotation: prev.rotation ?? 0,
            ...patch,
          },
        },
      });
    };
    const sel = useSelectionStore.getState().selectedClipIds;
    if (sel.length > 1) {
      sel.forEach((id) => {
        const c = store.getClip(id);
        if (c) apply(c);
      });
    } else {
      apply(clip);
    }
  };

  const reset = () => {
    pushHistory();
    const store = useTimelineStore.getState();
    const sel = useSelectionStore.getState().selectedClipIds;
    if (sel.length > 1) {
      sel.forEach((id) => {
        const c = store.getClip(id);
        if (c) store.updateClip(c.id, { metadata: { ...c.metadata, transform: { x: 0, y: 0, scale: 1, rotation: 0 } } });
      });
    } else {
      set({ metadata: { ...clip.metadata, transform: { x: 0, y: 0, scale: 1, rotation: 0 } } });
    }
  };

  return (
    <CollapsibleSection title={i18nT('feat_properties.k_95fca933')} icon={<Move className="w-3 h-3" />} sectionKey="transform">
      <div className="flex items-center gap-1 min-w-0">
        <div className="flex-1 min-w-0">
          <Slider label={i18nT('feat_properties.k_2d5b76ab')} min={-1} max={1} step={0.01} value={round2(x)}
            onChange={(v) => setTransform({ x: v })} />
        </div>
        <KeyframeToggleBtn clip={clip} prop="position_x" value={round2(x)} />
      </div>
      <div className="flex items-center gap-1 min-w-0">
        <div className="flex-1 min-w-0">
          <Slider label={i18nT('feat_properties.k_36a65867')} min={-1} max={1} step={0.01} value={round2(y)}
            onChange={(v) => setTransform({ y: v })} />
        </div>
        <KeyframeToggleBtn clip={clip} prop="position_y" value={round2(y)} />
      </div>
      <div className="flex items-center gap-1 min-w-0">
        <div className="flex-1 min-w-0">
          <Slider label={i18nT('feat_properties.k_12e2ed4d')} min={0.1} max={3} step={0.05} value={round2(scale)}
            onChange={(v) => setTransform({ scale: v })} />
        </div>
        <KeyframeToggleBtn clip={clip} prop="scale" value={round2(scale)} />
      </div>
      <div className="flex items-center gap-1 min-w-0">
        <div className="flex-1 min-w-0">
          <Slider label={i18nT('feat_properties.k_cbd21045')} min={-180} max={180} step={1} value={rotation}
            onChange={(v) => setTransform({ rotation: v })} />
        </div>
        <KeyframeToggleBtn clip={clip} prop="rotation" value={rotation} />
      </div>
      <button
        type="button"
        onClick={reset}
        className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-cw-xs
          bg-surface-container-high text-on-surface-variant text-label-sm hover:text-on-surface
          hover:bg-surface-container transition-colors cursor-pointer"
      >
        <RotateCcw className="w-3 h-3" /> {i18nT('feat_properties.k_9d39f009')}
      </button>
    </CollapsibleSection>
  );
}

function ImageCropCard({
  clip,
  pushHistory,
  set,
}: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
}) {
  const imgRect = clip.image_rect ?? { x: 0, y: 0, w: 1, h: 1 };
  return (
    <CollapsibleSection title={i18nT('feat_properties.k_b72c8bf4')} icon={<ImageIcon className="w-3 h-3" />} sectionKey="image">
      <Row label={i18nT('feat_properties.k_050b09d3')}>
        <select
          value={clip.image_fit ?? 'cover'}
          onChange={(e) => { pushHistory(); set({ image_fit: e.target.value as Clip['image_fit'] }); }}
          className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
            outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
        >
          <option value="cover">{i18nT('feat_properties.k_1f3efafe')}</option>
          <option value="contain">{i18nT('feat_properties.k_a9659fe2')}</option>
          <option value="free">{i18nT('feat_properties.k_48f1fede')}</option>
        </select>
      </Row>
      <button
        type="button"
        onClick={() => { pushHistory(); set({ image_rect: null }); }}
        disabled={!clip.image_rect}
        className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-cw-xs
          bg-surface-container-high text-on-surface-variant text-label-sm hover:text-on-surface
          hover:bg-surface-container transition-colors disabled:opacity-30 disabled:cursor-default cursor-pointer"
      >
        <RotateCcw className="w-3 h-3" /> {i18nT('feat_properties.k_dbdb76f3')}
      </button>
      <Row label={i18nT('feat_properties.k_02943180')}>
        <NumericField value={clip.image_rect?.x ?? 0} min={0} max={1} step={0.05}
          onChange={(v) => { pushHistory(); set({ image_rect: { ...imgRect, x: clampNum(v, 0, 1) } }); }} />
      </Row>
      <Row label={i18nT('feat_properties.k_b0d68881')}>
        <NumericField value={clip.image_rect?.y ?? 0} min={0} max={1} step={0.05}
          onChange={(v) => { pushHistory(); set({ image_rect: { ...imgRect, y: clampNum(v, 0, 1) } }); }} />
      </Row>
      <Row label={i18nT('feat_properties.k_f3c6837f')}>
        <NumericField value={clip.image_rect?.w ?? 1} min={0.01} max={1} step={0.05}
          onChange={(v) => { pushHistory(); set({ image_rect: { ...imgRect, w: clampNum(v, 0.01, 1) } }); }} />
      </Row>
      <Row label={i18nT('feat_properties.k_0b866109')}>
        <NumericField value={clip.image_rect?.h ?? 1} min={0.01} max={1} step={0.05}
          onChange={(v) => { pushHistory(); set({ image_rect: { ...imgRect, h: clampNum(v, 0.01, 1) } }); }} />
      </Row>
    </CollapsibleSection>
  );
}

function MaskCard({
  clip,
  pushHistory,
  set,
}: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
}) {
  const r = clip.mask_rect ?? { x: 0, y: 0, w: 1, h: 1 };
  const patchRect = (p: Partial<{ x: number; y: number; w: number; h: number }>) => {
    pushHistory();
    set({ mask_rect: { ...r, ...p } });
  };

  return (
    <CollapsibleSection title={i18nT('feat_properties.k_baa2fe61')} icon={<Scissors className="w-3 h-3" />} sectionKey="mask" defaultOpen={Boolean(clip.mask_type && clip.mask_type !== 'none')}>
      <Row label={i18nT('admin_typeMaker.k_e4e46c72')}>
        <select
          value={clip.mask_type ?? 'none'}
          onChange={(e) => { pushHistory(); set({ mask_type: (e.target.value || 'none') as Clip['mask_type'] }); }}
          className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
            outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
        >
          <option value="none">{i18nT('feat_properties.k_72077749')}</option>
          <option value="rect">{i18nT('feat_properties.k_b5d5ad39')}</option>
          <option value="ellipse">{i18nT('feat_properties.k_229298d2')}</option>
        </select>
      </Row>
      {clip.mask_type && clip.mask_type !== 'none' && (
        <>
          <Slider label="X" min={0} max={1} step={0.01} value={round2(r.x)}
            onChange={(v) => patchRect({ x: Math.min(v, 1 - r.w) })} />
          <Slider label="Y" min={0} max={1} step={0.01} value={round2(r.y)}
            onChange={(v) => patchRect({ y: Math.min(v, 1 - r.h) })} />
          <Slider label={i18nT('feat_properties.k_6395f44b')} min={0.05} max={1} step={0.01} value={round2(r.w)}
            onChange={(v) => patchRect({ w: Math.min(v, 1 - r.x) })} />
          <Slider label={i18nT('persona.k_b096b3f5')} min={0.05} max={1} step={0.01} value={round2(r.h)}
            onChange={(v) => patchRect({ h: Math.min(v, 1 - r.y) })} />
          <Slider label={i18nT('feat_properties.k_1a79e874')} min={0} max={100} step={1} value={clip.mask_feather ?? 0}
            onChange={(v) => { pushHistory(); set({ mask_feather: v }); }} />
          <Row label={i18nT('feat_properties.k_a69e51e5')}>
            <NumericField value={clip.mask_rotation ?? 0} step={1} suffix="°"
              onChange={(v) => { pushHistory(); set({ mask_rotation: v }); }} />
          </Row>
          <Row label={i18nT('feat_properties.k_627a0c31')}>
            <input
              type="checkbox"
              checked={!!clip.mask_inverted}
              onChange={(e) => { pushHistory(); set({ mask_inverted: e.target.checked }); }}
              className="h-3.5 w-3.5 accent-primary cursor-pointer"
              data-testid="mask-inverted"
            />
          </Row>
          {clip.mask_points != null && (
            <p className="text-caption text-on-surface-variant/70" data-testid="mask-points-note">
              {i18nT('feat_properties.k_0896f0e7')} {clip.mask_points} {i18nT('feat_properties.k_361a566a')}
            </p>
          )}
        </>
      )}
    </CollapsibleSection>
  );
}
