/**
 * AudioSection — 播放速率、音频增益/淡入淡出、不透明度与混合模式（WP-3.3）。
 *
 * 严格落实 D4：保持音频 EQ 预设（禁用态下拉与提示文案）现状不变。
 */
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Volume2 } from 'lucide-react';
import { Slider } from '@/components/ui';
import { asText } from '@/lib/render';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import { KeyframeToggleBtn } from '../controls/KeyframeToggleBtn';
import { fadeMaxSec, round2 } from '../historyBridge';
import type { Clip } from '@/types/timeline';

const BLEND_MODES = ['normal', 'screen', 'multiply', 'overlay'];

const BLEND_LABELS: Record<string, string> = {
  get normal() { return i18nT('feat_properties.k_f78d037a'); },
  get multiply() { return i18nT('feat_properties.k_e13a9c43'); },
  get screen() { return i18nT('feat_properties.k_6e2bfead'); },
  get overlay() { return i18nT('export.k_072afa8c'); },
};

const EQ_PRESETS = [
  { value: 'none', get label() { return i18nT('feat_properties.k_72077749'); } },
  { value: 'bass-boost', get label() { return i18nT('feat_properties.k_55267380'); } },
  { value: 'vocal-boost', get label() { return i18nT('feat_properties.k_75ffa283'); } },
  { value: 'treble-boost', get label() { return i18nT('feat_properties.k_61330599'); } },
  { value: 'bass-reduce', get label() { return i18nT('feat_properties.k_542522ae'); } },
  { value: 'loudness', get label() { return i18nT('feat_properties.k_bf13b023'); } },
  { value: 'podcast', get label() { return i18nT('feat_properties.k_10479ed5'); } },
  { value: 'voice', get label() { return i18nT('feat_properties.k_a8dbd8e5'); } },
];

export function AudioSection({
  clip,
  trackKind,
  pushHistory,
  set,
  reportLearn,
}: {
  clip: Clip;
  trackKind: string;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
  reportLearn: (action: string, params: Record<string, unknown>) => void;
}) {
  useTranslation();
  const isAudioLike = trackKind === 'audio' || trackKind === 'waveform';

  return (
    <CollapsibleSection title={i18nT('admin_mgPreview.k_21925350')} icon={<Volume2 className="w-3 h-3" />} sectionKey="playback">
      <div className="flex items-center gap-1 min-w-0">
        <div className="flex-1 min-w-0">
          <Slider
            label={i18nT('feat_properties.k_f2fdffbb')}
            min={0.25}
            max={4}
            step={0.25}
            value={clip.speed}
            onChange={(v) => {
              pushHistory();
              reportLearn('change_video_speed', { speed: v });
              set({ speed: v });
            }}
          />
        </div>
        <KeyframeToggleBtn clip={clip} prop="speed" value={clip.speed} />
      </div>

      {/* M6: 音频增益 — 音量 0-200%（增益可 >100%） */}
      <Slider
        label={isAudioLike ? i18nT('feat_properties.k_66630cef', { v0: Math.round(clip.volume * 100) }) : i18nT('feat_preview.k_1aa999a5')}
        min={0}
        max={isAudioLike ? 2 : 1}
        step={0.05}
        value={round2(clip.volume)}
        onChange={(v) => { pushHistory(); set({ volume: v }); }}
      />

      {/* M6: 音频淡入淡出 */}
      {isAudioLike && (
        <>
          <Slider
            label={i18nT('feat_properties.k_a765fa6e')}
            min={0}
            max={fadeMaxSec(clip.duration_sec)}
            step={0.1}
            value={round2(clip.audio_fade_in_sec ?? 0)}
            onChange={(v) => { pushHistory(); set({ audio_fade_in_sec: v > 0 ? v : null }); }}
          />
          <Slider
            label={i18nT('feat_properties.k_0a48c74b')}
            min={0}
            max={fadeMaxSec(clip.duration_sec)}
            step={0.1}
            value={round2(clip.audio_fade_out_sec ?? 0)}
            onChange={(v) => { pushHistory(); set({ audio_fade_out_sec: v > 0 ? v : null }); }}
          />
        </>
      )}

      {/* D4 锁定保留：后端混音端无 EQ 滤镜（预留未实现），保持禁用下拉现状不动 */}
      {trackKind === 'audio' && (
        <Row label={i18nT('feat_properties.k_9a0158b4')}>
          <select
            disabled
            title={i18nT('feat_properties.k_e752f285')}
            value={clip.eq_preset ?? 'none'}
            onChange={(e) => { pushHistory(); set({ eq_preset: e.target.value || null }); }}
            className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
              outline-none border border-outline-variant/30 opacity-50 cursor-not-allowed"
          >
            {EQ_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </Row>
      )}

      <div className="flex items-center gap-1 min-w-0">
        <div className="flex-1 min-w-0">
          <Slider
            label={i18nT('feat_properties.k_b4efb6cd')}
            min={0}
            max={1}
            step={0.05}
            value={round2(clip.opacity)}
            onChange={(v) => { pushHistory(); set({ opacity: v }); }}
          />
        </div>
        <KeyframeToggleBtn clip={clip} prop="opacity" value={round2(clip.opacity)} />
      </div>

      {(trackKind === 'video' || trackKind === 'image') && (
        <Row label={i18nT('feat_properties.k_ed6d0c53')}>
          <div className="flex-1 flex flex-col items-end">
            <select
              value={clip.blend_mode ?? 'normal'}
              onChange={(e) => { pushHistory(); set({ blend_mode: e.target.value || null }); }}
              className="w-full bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                outline-none border border-outline-variant/30 focus:border-primary"
            >
              {BLEND_MODES.map((m) => (
                <option key={m} value={m}>{BLEND_LABELS[m] ?? m}</option>
              ))}
            </select>
            {clip.blend_mode && !BLEND_MODES.includes(clip.blend_mode) && (
              <p className="mt-0.5 text-caption text-warning" data-testid="blend-mode-legacy">
                {i18nT('feat_properties.k_ed85628a')}{asText(clip.blend_mode)}{i18nT('feat_properties.k_b181e925')}
                <button
                  type="button"
                  onClick={() => { pushHistory(); set({ blend_mode: null }); }}
                  className="ml-1 underline hover:text-primary"
                >
                  {i18nT('feat_properties.k_1d8e3a63')}
                </button>
              </p>
            )}
          </div>
        </Row>
      )}
    </CollapsibleSection>
  );
}
