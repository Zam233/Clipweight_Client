import { useTranslation } from 'react-i18next';
import { Mic, MicOff, Music, Sparkles } from 'lucide-react';
import { asText, textList } from '@/lib/render';
import type { AudioStrategyDecision } from '@/types/harnessEntry';

export interface AudioStrategyCardProps {
  strategy: AudioStrategyDecision;
  busy?: boolean;
  onOverride?: (prompt: string) => void;
}

/**
 * 主 Agent 配音策略裁决卡（2026-12-16 真 Harness 重构）：
 * 消费 `audio_strategy_decided` 时间线事件，透明展示主 Agent 识别口播原声后的配音决策，
 * 并提供一键覆盖入口（作为明确指令交回主 Agent 更新策略）。
 */
export function AudioStrategyCard({ strategy, busy = false, onOverride }: AudioStrategyCardProps) {
  const { t } = useTranslation();
  const mode = asText(strategy.mode);
  const skipTts = Boolean(strategy.skip_tts);
  const reason = asText(strategy.reason);
  const voiceId = asText(strategy.voice_id);
  const speechAssets = textList(strategy.speech_asset_ids);

  const isOriginalSpeech = mode === 'use_original_speech' || (skipTts && speechAssets.length > 0);
  const isUploadedDub = mode === 'use_uploaded_dub';
  const isBgmOnly = mode === 'bgm_or_silent_only';

  const Icon = isOriginalSpeech ? MicOff : isBgmOnly ? Music : Mic;
  const badgeText = isOriginalSpeech
    ? t('harnessEntry.strategyOriginalSpeech')
    : isUploadedDub
      ? t('harnessEntry.strategyUploadedDub')
      : isBgmOnly
        ? t('harnessEntry.strategyBgmOnly')
        : t('harnessEntry.strategyGenerateTts');

  const accentClass = isOriginalSpeech
    ? 'border-emerald-500/35 bg-emerald-500/8'
    : 'border-primary/35 bg-primary/8';

  const badgeClass = isOriginalSpeech
    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
    : 'bg-primary/15 text-primary border-primary/30';

  return (
    <div
      data-testid="audio-strategy-card"
      className={`rounded-cw-md border px-3 py-2.5 space-y-2 ${accentClass}`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="text-[11px] font-semibold text-on-surface">
            {t('harnessEntry.strategyCardTitle')}
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badgeClass}`}
        >
          <Icon className="w-3 h-3 shrink-0" />
          <span>{badgeText}</span>
        </span>
      </div>

      {reason && (
        <p className="text-[12px] text-on-surface/90 leading-relaxed">{reason}</p>
      )}

      <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-on-surface-variant">
        <div className="flex items-center gap-2 flex-wrap">
          {voiceId && !skipTts && (
            <span className="px-1.5 py-0.5 rounded bg-surface border border-outline-variant/30 font-mono">
              voice: {voiceId}
            </span>
          )}
          {speechAssets.length > 0 && (
            <span>
              {t('harnessEntry.strategySpeechAssetsCount', { v0: speechAssets.length })}
            </span>
          )}
        </div>

        {onOverride && (
          <button
            type="button"
            data-testid="audio-strategy-override-btn"
            disabled={busy}
            onClick={() =>
              onOverride(
                isOriginalSpeech
                  ? t('harnessEntry.strategyOverrideToTtsPrompt')
                  : t('harnessEntry.strategyOverrideToOriginalPrompt'),
              )
            }
            className="text-[11px] font-medium text-primary hover:underline disabled:opacity-45 cursor-pointer"
          >
            {isOriginalSpeech
              ? t('harnessEntry.strategyOverrideToTts')
              : t('harnessEntry.strategyOverrideToOriginal')}
          </button>
        )}
      </div>
    </div>
  );
}
