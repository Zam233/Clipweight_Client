import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { AudioLines, Loader2, Scissors, Upload, X } from 'lucide-react';
import { Slot } from '@/features/plugins/Slot';
import type { VoiceRecord } from '@/types/voice';
import type { DubAudioDraft } from '@/stores/creationDraftStore';
import { asText } from '@/lib/render';
import { fmtDur } from '@/lib/utils';
import { StepCard } from './ScriptStep';

export function DubStep({
  mode,
  done,
  audio,
  uploading,
  uploadErr,
  uploadNote,
  voices,
  voicePick,
  autoDubPref,
  cutOnBeat,
  beatBpm,
  splitMode,
  captions,
  captionTimes,
  hasDubPluginSlot,
  dubOptionSources,
  audioInputRef,
  onPluginDubChange,
  onVoicePickChange,
  onAutoDubChange,
  onCutOnBeatChange,
  onBeatBpmChange,
  onSplitModeChange,
  onPickAudioFile,
  onClearAudio,
}: {
  mode: 'voiceover' | 'visual';
  done: boolean;
  audio: DubAudioDraft | null;
  uploading: boolean;
  uploadErr: string | null;
  uploadNote: string | null;
  voices: VoiceRecord[];
  voicePick: string;
  autoDubPref: boolean;
  cutOnBeat: boolean;
  beatBpm: number | null;
  splitMode: 'period' | 'punctuation';
  captions: string[];
  captionTimes: Array<{ start: number; end: number }>;
  hasDubPluginSlot: boolean;
  dubOptionSources: Record<string, Array<{ value: string; label: string }>>;
  audioInputRef: RefObject<HTMLInputElement | null>;
  onPluginDubChange: (vals: Record<string, unknown>) => void;
  onVoicePickChange: (vid: string) => void;
  onAutoDubChange: (checked: boolean) => void;
  onCutOnBeatChange: (checked: boolean) => void;
  onBeatBpmChange: (bpm: number | null) => void;
  onSplitModeChange: (m: 'period' | 'punctuation') => void;
  onPickAudioFile: (file: File) => void;
  onClearAudio: () => void;
}) {
  const { t } = useTranslation();

  return (
    <StepCard
      no="03"
      title={t('create.step3Title')}
      en={t('create.step3En')}
      done={done}
      stat={audio ? `${audio.name} · ${fmtDur(audio.duration)}` : undefined}
    >
      <p className="text-caption text-on-surface-variant leading-relaxed">
        {t('create.dubHint')}
      </p>

      {/* 控制条：音色 + 自动配音 + 踩点剪辑 + 字幕切分 */}
      <div className="flex flex-wrap items-center gap-2.5">
        {!hasDubPluginSlot && voices.length > 0 && (
          <select
            value={voicePick}
            onChange={(e) => onVoicePickChange(e.target.value)}
            className="px-2.5 py-1.5 rounded-cw-xs bg-surface border border-outline-variant/35 text-label-sm text-on-surface cursor-pointer"
            title={t('create.voiceSelectTitle')}
          >
            <option value="">{t('create.voiceNone')}</option>
            {voices.map((v) => (
              <option key={v.id} value={v.voice_id}>
                {asText(v.voice_name)}（{asText(v.provider)}）
              </option>
            ))}
          </select>
        )}

        {!hasDubPluginSlot && (
          <label
            className="flex items-center gap-1.5 px-1 text-label-sm text-on-surface-variant cursor-pointer select-none"
            title={t('create.autoDubTitle')}
          >
            <input
              type="checkbox"
              checked={autoDubPref}
              onChange={(e) => onAutoDubChange(e.target.checked)}
              className="accent-primary cursor-pointer"
            />
            {t('create.autoDub')}
          </label>
        )}

        <label
          className="flex items-center gap-1.5 px-1 text-label-sm text-on-surface-variant cursor-pointer select-none"
          title={t('create.cutOnBeatTitle')}
        >
          <input
            type="checkbox"
            checked={cutOnBeat}
            onChange={(e) => onCutOnBeatChange(e.target.checked)}
            className="accent-primary cursor-pointer"
          />
          {t('create.cutOnBeat')}
        </label>

        {cutOnBeat && (
          <input
            type="number"
            min={40}
            max={300}
            step={1}
            value={beatBpm ?? ''}
            placeholder="BPM"
            onChange={(e) => {
              const n = Number(e.target.value);
              onBeatBpmChange(Number.isFinite(n) && n > 0 ? n : null);
            }}
            className="w-16 px-2 py-1 rounded-cw-xs bg-surface border border-outline-variant/35 text-label-sm text-on-surface font-mono"
          />
        )}

        <div className="ml-auto flex bg-surface rounded-cw-sm border border-outline-variant/35 p-0.5">
          <button
            type="button"
            onClick={() => onSplitModeChange('period')}
            className={`px-2.5 py-1 rounded-cw-xs text-label-sm transition-colors cursor-pointer ${
              splitMode === 'period'
                ? 'bg-secondary-container text-on-surface font-medium'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {t('create.splitPeriod')}
          </button>
          <button
            type="button"
            onClick={() => onSplitModeChange('punctuation')}
            className={`px-2.5 py-1 rounded-cw-xs text-label-sm transition-colors cursor-pointer ${
              splitMode === 'punctuation'
                ? 'bg-secondary-container text-on-surface font-medium'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {t('create.splitPunctuation')}
          </button>
        </div>
      </div>

      {/* 裁定 C：插件通过 create.dub 贡献配音入口时，内置控件整块让位 */}
      {hasDubPluginSlot && (
        <Slot
          name="create.dub"
          context={{ mode, hasTimeline: false }}
          optionSources={dubOptionSources}
          onValuesChange={onPluginDubChange}
        />
      )}

      {/* 内置上传入口：仅在无插件贡献时渲染 */}
      {!hasDubPluginSlot && (
        <>
          <input
            ref={audioInputRef}
            type="file"
            accept=".wav,.mp3,.m4a,.mp4"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onPickAudioFile(f);
              e.target.value = '';
            }}
          />
          {!audio && (
            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              disabled={uploading}
              className="w-full flex items-center justify-center gap-2 border border-dashed border-outline-variant/45 hover:border-track-audio/60
                rounded-cw-sm py-3 text-label-sm text-on-surface-variant hover:text-track-audio transition-colors cursor-pointer disabled:opacity-60"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {uploading ? t('create.uploading') : t('create.uploadAudioBtn')}
            </button>
          )}
        </>
      )}

      {/* 宿主统一上传回执 */}
      {uploading && hasDubPluginSlot && (
        <p className="flex items-center gap-1.5 text-caption text-on-surface-variant">
          <Loader2 className="w-3 h-3 animate-spin" />
          {t('create.uploading')}
        </p>
      )}
      {audio && (
        <div className="flex items-center gap-3 bg-track-audio/8 border border-track-audio/35 rounded-cw-sm px-3 py-2.5">
          <AudioLines className="w-4 h-4 text-track-audio shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-body-sm text-on-surface truncate">{audio.name}</p>
            <div className="flex items-end gap-0.5 h-3 mt-1">
              {Array.from({ length: 32 }).map((_, i) => (
                <i
                  key={i}
                  className="flex-1 rounded-t-[1px] bg-track-audio/70"
                  style={{ height: `${20 + 70 * Math.abs(Math.sin(i * 1.7))}%` }}
                />
              ))}
            </div>
          </div>
          <span className="font-mono tabular-nums text-caption text-track-audio shrink-0">
            {fmtDur(audio.duration)}
          </span>
          <button
            type="button"
            onClick={onClearAudio}
            aria-label={t('common.clear')}
            className="p-1 rounded-cw-xs text-on-surface-variant hover:text-error cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {uploadErr && <p className="text-caption text-error">{uploadErr}</p>}
      {uploadNote && (
        <p className="text-caption text-track-audio" data-testid="audio-upload-note">
          {uploadNote}
        </p>
      )}

      {autoDubPref && !voicePick && !audio && (
        <p className="text-caption text-on-surface-variant/75">
          {t('create.autoDubNeedVoice')}
        </p>
      )}

      {captions.length > 0 && (
        <div className="pt-1">
          <p className="flex items-center gap-1.5 text-caption text-on-surface-variant mb-1.5">
            <Scissors className="w-3 h-3 text-track-caption" />
            {t('create.captionPreview', { count: captions.length })}
            {audio ? t('create.captionPreviewAudioNote') : ''}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {captions.slice(0, 6).map((c, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-cw-xs bg-surface border border-outline-variant/30 text-caption text-on-surface-variant"
              >
                <b className="font-mono text-track-caption">{String(i + 1).padStart(2, '0')}</b>
                <span className="max-w-[180px] truncate">{c}</span>
                {audio && (
                  <span className="font-mono tabular-nums text-caption text-on-surface-variant/60 shrink-0">
                    {fmtDur(captionTimes[i]?.start ?? 0)}
                  </span>
                )}
              </span>
            ))}
            {captions.length > 6 && (
              <span className="px-2 py-1 rounded-cw-xs text-caption text-on-surface-variant/65 font-mono">
                {t('create.captionMore', { count: captions.length - 6 })}
              </span>
            )}
          </div>
        </div>
      )}

      {mode === 'visual' && (
        <p className="text-caption text-on-surface-variant/70 leading-relaxed">
          {t('create.visualModeHint')}
        </p>
      )}
    </StepCard>
  );
}
