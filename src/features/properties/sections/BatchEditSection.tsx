/**
 * BatchEditSection — WP-3.3 清晰多选编辑视图（支持 Mixed 混合值占位 + 负号平移输入）。
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Layers } from 'lucide-react';
import { Button, Slider } from '@/components/ui';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import { NumericField } from '../controls/NumericField';
import { round2 } from '../historyBridge';
import type { Clip } from '@/types/timeline';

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
