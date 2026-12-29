/**
 * TimingSection — 时间区间（起点/时长/素材偏移）、备注与转场（WP-3.3）。
 */
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Clock, FileText, ArrowRightLeft, Lock, ShieldCheck } from 'lucide-react';
import { Slider } from '@/components/ui';
import { asText } from '@/lib/render';
import { useTimelineStore } from '@/stores/timelineStore';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import { NumericField } from '../controls/NumericField';
import { round2 } from '../historyBridge';
import type { Clip, ClipLocks, CandidateAlternative } from '@/types/timeline';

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

  const meta = (clip.metadata && typeof clip.metadata === 'object'
    ? clip.metadata
    : {}) as Record<string, unknown>;
  const locksRaw = (meta.locks && typeof meta.locks === 'object'
    ? meta.locks
    : {}) as ClipLocks;
  const trackLocked = useTimelineStore((s) =>
    Boolean(s.timeline.tracks.find((t) => t.id === clip.track_id)?.locked),
  );

  const toggleLock = (key: keyof ClipLocks) => {
    pushHistory();
    const nextLocks: ClipLocks = { ...locksRaw, [key]: !locksRaw[key] };
    set({ metadata: { ...meta, locks: nextLocks } });
  };

  const decisionId = asText(meta.decision_id);
  const actualWindowId = asText(meta.actual_window_id);
  const actualShotRef = asText(meta.actual_shot_ref);
  const verification = asText(meta.verification);
  const overrideReason = asText(meta.override_reason);
  const mediaMode = asText(meta.media_mode);
  const alternatives = Array.isArray(meta.alternatives)
    ? (meta.alternatives as CandidateAlternative[]).slice(0, 2)
    : [];
  const hasProvenance = Boolean(
    decisionId || actualWindowId || actualShotRef || clip.source_start_sec != null || clip.source_end_sec != null,
  );
  const verificationLabel =
    verification === 'verified'
      ? '已核实'
      : verification === 'rejected'
        ? '状态不符'
        : verification === 'unavailable'
          ? '素材不可用'
          : verification
            ? '状态未核实'
            : '无历史依据';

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

      <CollapsibleSection title="剪辑锁定保护" icon={<Lock className="w-3 h-3" />} sectionKey="clip_locks" defaultOpen={false}>
        {trackLocked && (
          <div className="text-body-xs text-amber-400 mb-1.5">
            当前轨道已锁定（轨道锁优先于片段锁）
          </div>
        )}
        <div className="space-y-1 text-body-xs text-on-surface">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>锁定素材（不换原片）</span>
            <input
              type="checkbox"
              checked={Boolean(locksRaw.lock_asset)}
              disabled={trackLocked}
              onChange={() => toggleLock('lock_asset')}
            />
          </label>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>锁定源区间（不改入出点）</span>
            <input
              type="checkbox"
              checked={Boolean(locksRaw.lock_source_window)}
              disabled={trackLocked}
              onChange={() => toggleLock('lock_source_window')}
            />
          </label>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>锁定成片位置与时长</span>
            <input
              type="checkbox"
              checked={Boolean(locksRaw.lock_timeline_slot)}
              disabled={trackLocked}
              onChange={() => toggleLock('lock_timeline_slot')}
            />
          </label>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="采用依据与备选" icon={<ShieldCheck className="w-3 h-3" />} sectionKey="provenance" defaultOpen={false}>
        {!hasProvenance ? (
          <div className="text-body-xs text-on-surface-variant">无历史依据</div>
        ) : (
          <div className="space-y-1.5 text-body-xs text-on-surface">
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant">核验状态</span>
              <span>{verificationLabel}</span>
            </div>
            {(clip.source_start_sec != null || clip.source_end_sec != null) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">原片区间</span>
                <span className="font-mono">
                  {round2(clip.source_start_sec ?? 0)}s – {round2(clip.source_end_sec ?? clip.duration_sec)}s
                </span>
              </div>
            )}
            {mediaMode && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">取用方式</span>
                <span>{mediaMode === 'pretrimmed' ? '预裁片段' : '直读原片'}</span>
              </div>
            )}
            {(actualShotRef || actualWindowId) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">窗口引用</span>
                <span className="font-mono truncate max-w-[140px]" title={actualShotRef || actualWindowId}>
                  {actualShotRef || actualWindowId}
                </span>
              </div>
            )}
            {overrideReason && (
              <div className="text-on-surface-variant break-words">
                改选理由：{overrideReason}
              </div>
            )}
            {alternatives.length > 0 && (
              <div className="pt-1 border-t border-outline-variant/20 space-y-1">
                <div className="text-on-surface-variant">首屏备选（{alternatives.length}）</div>
                {alternatives.map((alt, idx) => (
                  <div key={asText(alt.window_id || alt.asset_id) || idx} className="flex items-center justify-between gap-2 text-body-xs">
                    <span className="truncate max-w-[135px]">{asText(alt.title || alt.asset_id || `备选 ${idx + 1}`)}</span>
                    <span className="text-on-surface-variant font-mono">
                      {alt.source_in_sec != null && alt.source_out_sec != null
                        ? `${round2(alt.source_in_sec)}-${round2(alt.source_out_sec)}s`
                        : asText(alt.verification || '未核实')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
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
