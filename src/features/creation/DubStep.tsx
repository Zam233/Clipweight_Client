import type { RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AudioLines, Loader2, Puzzle, Scissors, X } from 'lucide-react';
import { Slot } from '@/features/plugins/Slot';
import type { VoiceRecord } from '@/types/voice';
import type { DubAudioDraft } from '@/stores/creationDraftStore';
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
  // 保持历史 props 签名兼容（不破坏 CreatePage 调用点）
  void voices;
  void voicePick;
  void autoDubPref;
  void audioInputRef;
  void onVoicePickChange;
  void onAutoDubChange;
  void onPickAudioFile;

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

      {/* 控制条：踩点剪辑 + 字幕切分（配音控件已按不变量 #25 全面移交 create.dub 插件槽） */}
      <div className="flex flex-wrap items-center gap-2.5">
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

      {/* 不变量 #25 最终态：create.dub 由插件完全承载；无插件贡献时展示清晰引导卡而非过渡期硬编码表单 */}
      {hasDubPluginSlot ? (
        <Slot
          name="create.dub"
          context={{ mode, hasTimeline: false }}
          optionSources={dubOptionSources}
          onValuesChange={onPluginDubChange}
        />
      ) : (
        <div
          data-testid="dub-plugin-missing-card"
          className="flex flex-wrap items-center justify-between gap-2 rounded-cw-sm border border-dashed border-warning/45 bg-warning/8 px-3 py-2.5 text-caption"
        >
          <div className="flex items-center gap-2 text-on-surface-variant">
            <Puzzle className="w-4 h-4 text-warning shrink-0" />
            <span>{t('closeoutR3.dubPluginMissingDesc')}</span>
          </div>
          <Link
            to="/settings"
            data-testid="dub-plugin-manage-link"
            className="rounded-cw-xs border border-warning/50 px-2 py-1 text-caption font-medium text-warning hover:bg-warning/15"
          >
            {t('closeoutR3.goToPluginManager')}
          </Link>
        </div>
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
