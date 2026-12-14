/**
 * BatchEditSection — WP-3.3 清晰多选编辑视图（支持 Mixed 混合值占位 + 负号平移输入）。
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Captions, ClipboardCopy, ClipboardPaste, Layers, RotateCcw } from 'lucide-react';
import { Button, Slider } from '@/components/ui';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import { NumericField } from '../controls/NumericField';
import { round2 } from '../historyBridge';
import {
  extractCopyableAttributes,
  filterFieldsForKind,
  splitPastedAttributes,
  useClipAttributeClipboard,
} from '../clipAttributeClipboard';
import { computeMixedCaptionStyle } from '@/features/subtitles/batchOps';
import { useTimelineStore } from '@/stores/timelineStore';
import { toast } from '@/stores/toastStore';
import type { Clip, TextAlign } from '@/types/timeline';

const BATCH_FONT_OPTIONS = [
  'Noto Sans SC',
  'PingFang SC',
  'Microsoft YaHei',
  'Inter',
  'JetBrains Mono',
  'Arial',
  'Impact',
];

function commonNumber(clips: Clip[], pick: (c: Clip) => number): number | null {
  if (clips.length === 0) return null;
  const first = round2(pick(clips[0]));
  for (let i = 1; i < clips.length; i += 1) {
    if (Math.abs(round2(pick(clips[i])) - first) > 0.001) return null;
  }
  return first;
}

export function BatchEditSection({
  clips,
  set,
  pushHistory,
  onShift,
}: {
  clips: Clip[];
  set: (u: Partial<Clip>) => void;
  pushHistory: () => void;
  onShift: (deltaSec: number) => void;
}) {
  useTranslation();
  const [shift, setShift] = useState(0);

  const speedVal = useMemo(() => commonNumber(clips, (c) => c.speed), [clips]);
  const volumeVal = useMemo(() => commonNumber(clips, (c) => c.volume), [clips]);
  const opacityVal = useMemo(() => commonNumber(clips, (c) => c.opacity), [clips]);
  const captionOrTextClips = useMemo(
    () => clips.filter((c) => c.kind === 'caption' || c.kind === 'text'),
    [clips],
  );
  const allCaptionOrText = captionOrTextClips.length > 0 && captionOrTextClips.length === clips.length;
  const mixedStyle = useMemo(
    () => computeMixedCaptionStyle(captionOrTextClips),
    [captionOrTextClips],
  );

  const clipboardFields = useClipAttributeClipboard((s) => s.fields);
  const setClipboard = useClipAttributeClipboard((s) => s.set);

  const copyCaptionStyle = () => {
    const first = captionOrTextClips[0];
    if (!first) return;
    const fields = extractCopyableAttributes(first);
    setClipboard(fields, first.kind);
    toast(i18nT('subtitleProd.styleCopied'), 'success');
  };

  const pasteCaptionStyle = () => {
    if (!clipboardFields || captionOrTextClips.length === 0) return;
    pushHistory();
    const updatesById: Record<string, Partial<Clip>> = {};
    for (const c of captionOrTextClips) {
      const filtered = filterFieldsForKind(clipboardFields, c.kind);
      if (Object.keys(filtered).length > 0) {
        updatesById[c.id] = splitPastedAttributes(filtered, c);
      }
    }
    if (Object.keys(updatesById).length > 0) {
      useTimelineStore.getState().batchUpdateClips(updatesById);
      toast(i18nT('subtitleProd.stylePasted', { count: Object.keys(updatesById).length }), 'success');
    }
  };

  const applyToEntireCaptionTrack = () => {
    const first = captionOrTextClips[0];
    if (!first) return;
    pushHistory();
    useTimelineStore.getState().updateTrackClips(first.track_id, {
      ...(first.font !== undefined ? { font: first.font } : {}),
      ...(first.font_weight !== undefined ? { font_weight: first.font_weight } : {}),
      ...(first.font_size !== undefined ? { font_size: first.font_size } : {}),
      ...(first.font_color !== undefined ? { font_color: first.font_color } : {}),
      ...(first.stroke_color !== undefined ? { stroke_color: first.stroke_color } : {}),
      ...(first.stroke_width !== undefined ? { stroke_width: first.stroke_width } : {}),
    });
  };

  const resetToGlobalSubtitleStyle = () => {
    pushHistory();
    set({
      font: null,
      font_weight: null,
      font_size: null,
      font_color: null,
      stroke_color: null,
      stroke_width: null,
    });
  };

  return (
    <CollapsibleSection
      title={i18nT('feat_properties.k_8fa6ba2e', { v0: clips.length })}
      icon={<Layers className="w-3 h-3" />}
      sectionKey="batchEdit"
      badge={<span className="text-[10px] font-mono text-primary">{clips.length}×</span>}
    >
      <p className="text-caption text-on-surface-variant/80">
        {i18nT('feat_properties.batchHint')}
      </p>

      <Row label={i18nT('feat_properties.k_2b494533')}>
        <NumericField
          value={speedVal}
          placeholder="Mixed"
          min={0.25}
          max={4}
          step={0.25}
          suffix="×"
          onChange={(v) => { pushHistory(); set({ speed: v }); }}
        />
      </Row>
      <Slider
        label={speedVal === null ? `${i18nT('feat_properties.k_2b494533')} (Mixed)` : i18nT('feat_properties.k_2b494533')}
        min={0.25}
        max={4}
        step={0.25}
        value={speedVal ?? 1}
        onChange={(v) => { pushHistory(); set({ speed: v }); }}
      />

      <Row label={i18nT('feat_properties.k_d0cf9bd6')}>
        <NumericField
          value={volumeVal}
          placeholder="Mixed"
          min={0}
          max={2}
          step={0.05}
          onChange={(v) => { pushHistory(); set({ volume: v }); }}
        />
      </Row>
      <Slider
        label={volumeVal === null ? `${i18nT('feat_properties.k_d0cf9bd6')} (Mixed)` : i18nT('feat_properties.k_d0cf9bd6')}
        min={0}
        max={1}
        step={0.05}
        value={volumeVal ?? 1}
        onChange={(v) => { pushHistory(); set({ volume: v }); }}
      />

      <Row label={i18nT('feat_properties.k_133df510')}>
        <NumericField
          value={opacityVal}
          placeholder="Mixed"
          min={0}
          max={1}
          step={0.05}
          onChange={(v) => { pushHistory(); set({ opacity: v }); }}
        />
      </Row>
      <Slider
        label={opacityVal === null ? `${i18nT('feat_properties.k_133df510')} (Mixed)` : i18nT('feat_properties.k_133df510')}
        min={0}
        max={1}
        step={0.05}
        value={opacityVal ?? 1}
        onChange={(v) => { pushHistory(); set({ opacity: v }); }}
      />

      {allCaptionOrText && (
        <div
          data-testid="batch-caption-style-section"
          className="space-y-2 pt-2.5 mt-2 border-t border-outline-variant/25"
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-label font-semibold text-on-surface">
              <Captions className="w-3.5 h-3.5 text-primary" />
              {i18nT('subtitleProd.batchStyleTitle')}
            </span>
          </div>
          <Row label={i18nT('subtitleProd.fontFamily')}>
            <select
              data-testid="batch-caption-font"
              value={mixedStyle.font === 'MIXED' ? '__mixed__' : (mixedStyle.font ?? '')}
              onChange={(e) => {
                if (e.target.value === '__mixed__' || !e.target.value) return;
                pushHistory();
                set({ font: e.target.value });
              }}
              className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-caption text-on-surface border border-outline-variant/30"
            >
              {mixedStyle.font === 'MIXED' && <option value="__mixed__">Mixed</option>}
              <option value="">{i18nT('subtitleProd.followGlobal')}</option>
              {BATCH_FONT_OPTIONS.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          </Row>
          <Row label={i18nT('subtitleProd.fontWeight')}>
            <select
              data-testid="batch-caption-weight"
              value={mixedStyle.font_weight === 'MIXED' ? '__mixed__' : (mixedStyle.font_weight ?? '')}
              onChange={(e) => {
                if (e.target.value === '__mixed__' || !e.target.value) return;
                pushHistory();
                set({ font_weight: e.target.value });
              }}
              className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-caption text-on-surface border border-outline-variant/30"
            >
              {mixedStyle.font_weight === 'MIXED' && <option value="__mixed__">Mixed</option>}
              <option value="">{i18nT('subtitleProd.followGlobal')}</option>
              <option value="400">400 (Regular)</option>
              <option value="500">500 (Medium)</option>
              <option value="700">700 (Bold)</option>
              <option value="800">800 (ExtraBold)</option>
            </select>
          </Row>
          <Row label={i18nT('subtitleProd.fontSize')}>
            <NumericField
              value={typeof mixedStyle.font_size === 'number' ? mixedStyle.font_size : null}
              placeholder={mixedStyle.font_size === 'MIXED' ? 'Mixed' : 'Global'}
              min={16}
              max={140}
              step={2}
              suffix="px"
              onChange={(v) => { pushHistory(); set({ font_size: v }); }}
            />
          </Row>
          <Row label={i18nT('subtitleProd.textColor')}>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                data-testid="batch-caption-color"
                value={typeof mixedStyle.font_color === 'string' && mixedStyle.font_color.startsWith('#') ? mixedStyle.font_color.slice(0, 7) : '#FFFFFF'}
                onChange={(e) => { pushHistory(); set({ font_color: e.target.value }); }}
                className="h-5 w-7 rounded border border-outline-variant/40 bg-transparent cursor-pointer"
              />
              <span className="font-mono text-[10px] text-on-surface-variant">
                {mixedStyle.font_color === 'MIXED' ? 'Mixed' : (mixedStyle.font_color ?? i18nT('subtitleProd.followGlobal'))}
              </span>
            </div>
          </Row>
          <Row label={i18nT('subtitleProd.strokeColor')}>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                data-testid="batch-caption-stroke-color"
                value={typeof mixedStyle.stroke_color === 'string' && mixedStyle.stroke_color.startsWith('#') ? mixedStyle.stroke_color.slice(0, 7) : '#000000'}
                onChange={(e) => { pushHistory(); set({ stroke_color: e.target.value }); }}
                className="h-5 w-7 rounded border border-outline-variant/40 bg-transparent cursor-pointer"
              />
              <NumericField
                value={typeof mixedStyle.stroke_width === 'number' ? mixedStyle.stroke_width : null}
                placeholder={mixedStyle.stroke_width === 'MIXED' ? 'Mixed' : 'px'}
                min={0}
                max={10}
                step={0.5}
                compact
                onChange={(v) => { pushHistory(); set({ stroke_width: v }); }}
              />
            </div>
          </Row>
          <Row label={i18nT('subtitleProd.textAlign')}>
            <select
              data-testid="batch-caption-align"
              value={mixedStyle.text_align === 'MIXED' ? '__mixed__' : (mixedStyle.text_align ?? '')}
              onChange={(e) => {
                if (e.target.value === '__mixed__' || !e.target.value) return;
                pushHistory();
                set({ text_align: e.target.value as TextAlign });
              }}
              className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-caption text-on-surface border border-outline-variant/30"
            >
              {mixedStyle.text_align === 'MIXED' && <option value="__mixed__">Mixed</option>}
              <option value="">{i18nT('subtitleProd.followGlobal')}</option>
              <option value="left">{i18nT('subtitleProd.alignLeft')}</option>
              <option value="center">{i18nT('subtitleProd.alignCenter')}</option>
              <option value="right">{i18nT('subtitleProd.alignRight')}</option>
            </select>
          </Row>
          <Row label={i18nT('subtitleProd.shadowStyle')}>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                data-testid="batch-caption-shadow-color"
                value={typeof mixedStyle.shadow_color === 'string' && mixedStyle.shadow_color.startsWith('#') ? mixedStyle.shadow_color.slice(0, 7) : '#000000'}
                onChange={(e) => { pushHistory(); set({ shadow_color: e.target.value }); }}
                className="h-5 w-7 rounded border border-outline-variant/40 bg-transparent cursor-pointer"
              />
              <NumericField
                value={typeof mixedStyle.shadow_blur === 'number' ? mixedStyle.shadow_blur : null}
                placeholder={mixedStyle.shadow_blur === 'MIXED' ? 'Mixed' : 'px'}
                min={0}
                max={24}
                step={1}
                compact
                onChange={(v) => { pushHistory(); set({ shadow_blur: Math.max(0, v) }); }}
              />
            </div>
          </Row>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <Button size="sm" variant="outline" data-testid="batch-caption-copy-style" onClick={copyCaptionStyle}>
              <ClipboardCopy className="w-3 h-3" />
              {i18nT('subtitleProd.copyStyle')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              data-testid="batch-caption-paste-style"
              disabled={!clipboardFields}
              onClick={pasteCaptionStyle}
            >
              <ClipboardPaste className="w-3 h-3" />
              {i18nT('subtitleProd.pasteStyle')}
            </Button>
            <Button size="sm" variant="outline" onClick={applyToEntireCaptionTrack}>
              {i18nT('subtitleProd.applyToTrack')}
            </Button>
            <Button size="sm" variant="ghost" onClick={resetToGlobalSubtitleStyle}>
              <RotateCcw className="w-3 h-3" />
              {i18nT('subtitleProd.resetGlobal')}
            </Button>
          </div>
        </div>
      )}

      {/* 轮75：多选整体平移（NumericField 原生支持负号输入） */}
      <div className="flex items-center gap-1.5 pt-2 border-t border-outline-variant/20">
        <span className="text-label-sm text-on-surface-variant shrink-0">{i18nT('feat_properties.k_63ff533c')}</span>
        <NumericField
          value={shift}
          step={0.1}
          compact
          suffix={i18nT('feat_properties.k_eb6aaba1')}
          title={i18nT('feat_properties.k_b00ca25e')}
          onChange={setShift}
        />
        <Button size="sm" variant="outline" disabled={shift === 0} onClick={() => onShift(shift)}>
          {i18nT('feat_properties.k_4562024d')}
        </Button>
      </div>
    </CollapsibleSection>
  );
}
