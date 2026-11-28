import { useTranslation } from 'react-i18next';
import { Check, Wand2, X } from 'lucide-react';
import { asText } from '@/lib/render';
import { fmtDur } from '@/lib/utils';

export interface ScriptPrediction {
  video_type?: string;
  estimated_duration_sec?: number;
  recommended_persona_tone?: string;
  summary?: string;
}

export function StepCard({
  no,
  title,
  en,
  done,
  stat,
  optional,
  children,
}: {
  no: string;
  title: string;
  en: string;
  done?: boolean;
  stat?: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section className="rounded-cw-lg border border-outline-variant/25 bg-surface-container/80 p-5 space-y-3.5">
      <div className="flex items-center gap-2.5">
        <span
          className={`w-6 h-6 rounded-cw-xs flex items-center justify-center font-mono text-caption border transition-colors ${
            done
              ? 'bg-track-audio/15 border-track-audio/55 text-track-audio'
              : 'bg-surface-container-high border-outline-variant/40 text-on-surface-variant'
          }`}
        >
          {done ? <Check className="w-3.5 h-3.5" /> : no}
        </span>
        <h2 className="text-title-sm font-semibold text-on-surface tracking-tight">{title}</h2>
        <span className="font-mono text-[10px] tracking-[0.18em] text-on-surface-variant/50 uppercase">
          {en}
        </span>
        {optional && (
          <span className="text-[10px] px-1.5 py-0.5 rounded-cw-xs bg-surface-container-high text-on-surface-variant/75">
            {t('common.optional')}
          </span>
        )}
        {stat && (
          <span className="ml-auto font-mono tabular-nums text-caption text-primary/90 bg-primary/10 border border-primary/20 rounded-cw-full px-2.5 py-0.5">
            {stat}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

export function ScriptStep({
  topic,
  script,
  estDuration,
  done,
  suggesting,
  topicIdeas,
  topicSuggestErr,
  prediction,
  onTopicChange,
  onScriptChange,
  onSuggestTopics,
  onPickTopicIdea,
  onApplyPrediction,
}: {
  topic: string;
  script: string;
  estDuration: number;
  done: boolean;
  suggesting: boolean;
  topicIdeas: Array<{ title: string; reason: string }>;
  topicSuggestErr: string | null;
  prediction: ScriptPrediction | null;
  onTopicChange: (v: string) => void;
  onScriptChange: (v: string) => void;
  onSuggestTopics: () => void;
  onPickTopicIdea: (title: string) => void;
  onApplyPrediction: () => void;
}) {
  const { t } = useTranslation();

  return (
    <StepCard
      no="01"
      title={t('create.step1Title')}
      en={t('create.step1En')}
      done={done}
      stat={script.trim()
        ? t('create.step1Stat', { chars: script.trim().length, duration: fmtDur(estDuration) })
        : undefined}
    >
      <div className="flex items-center gap-2 bg-surface rounded-cw-sm border border-outline-variant/35 focus-within:border-primary transition-colors px-3">
        <span className="font-mono text-primary text-body select-none">&gt;</span>
        <input
          value={topic}
          onChange={(e) => onTopicChange(e.target.value)}
          placeholder={t('create.topicPlaceholder')}
          className="flex-1 bg-transparent outline-none py-2.5 text-body-sm text-on-surface placeholder:text-on-surface-variant/45 font-mono"
        />
        {topic && (
          <button
            type="button"
            onClick={() => onTopicChange('')}
            aria-label={t('common.clear')}
            className="p-1 text-on-surface-variant/50 hover:text-on-surface cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          data-testid="topic-suggest"
          disabled={suggesting}
          onClick={onSuggestTopics}
          className="shrink-0 px-2.5 py-1 rounded-cw-xs text-caption font-medium text-primary hover:bg-primary/10 disabled:opacity-50 cursor-pointer"
        >
          {suggesting ? t('create.topicSuggestLoading') : t('create.topicSuggest')}
        </button>
      </div>

      {topicIdeas.length > 0 && (
        <div
          className="rounded-cw-sm border border-outline-variant/35 bg-surface px-3 py-2.5"
          data-testid="topic-ideas"
        >
          <p className="mb-1.5 text-caption text-on-surface-variant/75">{t('create.topicIdeasHint')}</p>
          <ul className="space-y-1">
            {topicIdeas.map((item) => (
              <li key={asText(item.title)}>
                <button
                  type="button"
                  onClick={() => onPickTopicIdea(asText(item.title))}
                  className="w-full text-left text-body-sm text-on-surface hover:text-primary cursor-pointer py-0.5"
                >
                  {asText(item.title)}
                  {item.reason && (
                    <span className="ml-1.5 text-caption text-on-surface-variant/65">
                      — {asText(item.reason)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {topicSuggestErr && (
        <p className="text-caption text-error" data-testid="topic-suggest-err">
          {topicSuggestErr}
        </p>
      )}

      <textarea
        value={script}
        onChange={(e) => onScriptChange(e.target.value)}
        rows={5}
        placeholder={t('create.scriptPlaceholder')}
        className="w-full bg-surface rounded-cw-sm border border-outline-variant/35 focus:border-primary transition-colors
          px-3 py-2.5 text-body-sm text-on-surface leading-relaxed outline-none resize-y placeholder:text-on-surface-variant/45"
      />

      {prediction && (
        <div className="bg-primary/6 border border-primary/30 rounded-cw-md p-3.5 space-y-1">
          <div className="flex items-center gap-1.5 mb-1">
            <Wand2 className="w-3.5 h-3.5 text-primary" />
            <span className="text-label font-semibold text-on-surface">{t('create.predictionTitle')}</span>
            <span className="ml-auto text-caption text-on-surface-variant/65">{t('create.predictionSub')}</span>
          </div>
          {prediction.video_type && (
            <p className="text-label-sm text-on-surface">
              <span className="text-on-surface-variant">{t('create.predictionType')}</span>
              {asText(prediction.video_type)}
            </p>
          )}
          {prediction.estimated_duration_sec && (
            <p className="text-label-sm text-on-surface">
              <span className="text-on-surface-variant">{t('create.predictionDuration')}</span>
              {t('create.predictionDurationVal', { sec: asText(prediction.estimated_duration_sec) })}
            </p>
          )}
          {prediction.recommended_persona_tone && (
            <p className="text-label-sm text-on-surface">
              <span className="text-on-surface-variant">{t('create.predictionTone')}</span>
              {asText(prediction.recommended_persona_tone)}
            </p>
          )}
          {prediction.summary && (
            <p className="text-caption text-on-surface-variant pt-0.5">{asText(prediction.summary)}</p>
          )}
          <div className="pt-1.5">
            <button
              type="button"
              onClick={onApplyPrediction}
              className="px-3 py-1 rounded-cw-xs bg-primary text-on-primary text-label-sm font-medium hover:bg-primary/90 transition-colors cursor-pointer"
            >
              {t('create.predictionApply')}
            </button>
          </div>
        </div>
      )}
    </StepCard>
  );
}
