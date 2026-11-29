/**
 * TimingSection — 时间区间（起点/时长/素材偏移）、备注与转场（WP-3.3）。
 */
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Clock, FileText, ArrowRightLeft } from 'lucide-react';
import { Slider } from '@/components/ui';
import { useTimelineStore } from '@/stores/timelineStore';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import { NumericField } from '../controls/NumericField';
import { round2 } from '../historyBridge';
import type { Clip } from '@/types/timeline';

const TRANSITIONS = ['', 'hard_cut', 'fade', 'dissolve', 'glitch', 'pixel_dissolve', 'slide', 'wipe'];

const TRANSITION_LABELS: Record<string, string> = {
  get ''() { return i18nT('feat_properties.k_72077749'); },
  get hard_cut() { return i18nT('admin_typeMaker.k_96180841'); },
  get fade() { return i18nT('feat_properties.k_31f825ff'); },
  get dissolve() { return i18nT('feat_properties.k_854e15b9'); },
  get glitch() { return i18nT('feat_properties.k_5e3fe540'); },
  get pixel_dissolve() { return i18nT('feat_properties.k_46386cd3'); },
  get slide() { return i18nT('feat_properties.k_3723aab5'); },
  get wipe() { return i18nT('feat_properties.k_c6e6ccc1'); },
};

function TransitionSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-28 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
        outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
    >
      {TRANSITIONS.map((tr) => (
        <option key={tr} value={tr}>{TRANSITION_LABELS[tr] ?? tr}</option>
      ))}
    </select>
  );
}

export function TimingSection({
  clip,
  pushHistory,
  set,
  reportLearn,
}: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
  reportLearn: (action: string, params: Record<string, unknown>) => void;
}) {
  useTranslation();

  return (
    <>
      <CollapsibleSection title={i18nT('feat_properties.k_89b4aa63')} icon={<Clock className="w-3 h-3" />} sectionKey="timing">
        <Row label={i18nT('feat_properties.k_a8505d2d')}>
          <NumericField
            value={round2(clip.start_sec)}
            min={0}
            suffix="s"
            onChange={(v) => {
              pushHistory();
              const right = clip.start_sec + clip.duration_sec;
              useTimelineStore.getState().trimClipStart(clip.id, Math.max(0, v));
              const clamped = useTimelineStore.getState().getClip(clip.id);
              const newStart = clamped?.start_sec ?? Math.max(0, v);
              if (newStart !== clip.start_sec) {
                useTimelineStore.getState().updateClip(clip.id, {
                  duration_sec: Math.max(0.1, right - newStart),
                });
              }
            }}
          />
        </Row>
        <Row label={i18nT('feat_properties.k_21b8e3cd')}>
          <NumericField
            value={round2(clip.duration_sec)}
            min={0.1}
            suffix="s"
            onChange={(v) => {
              pushHistory();
              useTimelineStore.getState().trimClipEnd(clip.id, clip.start_sec + Math.max(0.1, v));
            }}
          />
        </Row>
        <Row label={i18nT('feat_properties.k_df58d9a2')}>
          <NumericField
            value={round2(clip.source_offset_sec)}
            min={0}
            suffix="s"
            onChange={(v) => { pushHistory(); set({ source_offset_sec: Math.max(0, v) }); }}
          />
        </Row>
      </CollapsibleSection>

      <CollapsibleSection title={i18nT('admin_typeMaker.k_82b64f99')} icon={<ArrowRightLeft className="w-3 h-3" />} sectionKey="transitions" defaultOpen={false}>
        <Row label={i18nT('feat_properties.k_044f9d31')}>
          <TransitionSelect
            value={clip.transition_in ?? ''}
            onChange={(v) => {
              pushHistory();
              reportLearn('apply_transition', { transition_type: v || 'hard_cut' });
              set({ transition_in: v || null });
            }}
          />
        </Row>
        <Row label={i18nT('feat_properties.k_2125eddd')}>
          <TransitionSelect
            value={clip.transition_out ?? ''}
            onChange={(v) => {
              pushHistory();
              reportLearn('apply_transition', { transition_type: v || 'hard_cut' });
              set({ transition_out: v || null });
            }}
          />
        </Row>
        {(clip.transition_in || clip.transition_out) && (
          <Slider
            label={i18nT('admin_typeDetail.k_37307d8c')}
            min={0.1}
            max={2}
            step={0.1}
            value={round2(clip.transition_duration_sec ?? 0.5)}
            onChange={(v) => { pushHistory(); set({ transition_duration_sec: v }); }}
          />
        )}
      </CollapsibleSection>

      <CollapsibleSection title={i18nT('feat_properties.k_e0361480')} icon={<FileText className="w-3 h-3" />} sectionKey="notes" defaultOpen={false}>
        <textarea
          value={clip.notes ?? ''}
          onChange={(e) => { pushHistory(); set({ notes: e.target.value || null }); }}
          rows={3}
          placeholder={i18nT('feat_properties.k_e9b14809')}
          className="w-full bg-surface-container rounded-cw-xs px-2 py-1.5 text-body-sm text-on-surface
            outline-none border border-outline-variant/30 focus:border-primary resize-none
            placeholder:text-on-surface-variant/40"
        />
      </CollapsibleSection>
    </>
  );
}
