import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Check, HelpCircle, Sparkles, X } from 'lucide-react';
import { asText } from '@/lib/render';

/**
 * 意图确认卡（R6）——**先让用户看清"将发生什么"，再让他确认**。
 *
 * 为什么要有这张卡：自然语言指令最容易出的问题不是"听不懂"，而是"听懂了但理解得跟你不一样"。
 * 与其等执行完再回滚，不如把"解析出的意图 + 受影响片段 + 需要拍板的问题"摆在执行之前。
 * 卡上的三个区块分别对应后端 `POST /api/requirements/{sid}/intent` 的三部分：
 * `intent`（人话总结）、`resolution.preview`（将改动什么）、`resolution.questions`（要用户选）。
 *
 * 交互原则：**有未答问题时不提供"确认执行"**（只给"取消"与选项），避免用户在信息不全时按下确认。
 */

export interface IntentQuestion {
  code: string;
  text: string;
  options: { value: string; label: string }[];
  op_index?: number;
}

export interface IntentPreview {
  intent: string;
  preview: string[];
  affected_clip_ids: string[];
  questions: IntentQuestion[];
  problems: string[];
  blocked?: boolean;
  hardProblems?: { level: string; where: string; message: string }[];
}

interface Props {
  data: IntentPreview;
  /** 确认执行（后端 apply 通路；R7 接入）。 */
  onConfirm?: (answers: Record<string, string>) => void;
  /** 取消：不执行任何改动。 */
  onCancel?: () => void;
}

export function IntentCard({ data, onConfirm, onCancel }: Props) {
  useTranslation();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const questions = data.questions ?? [];
  const unanswered = questions.filter((q) => !answers[q.code]);
  const hardErrors = (data.hardProblems ?? []).filter((p) => p.level === 'error');
  const warnings = (data.hardProblems ?? []).filter((p) => p.level === 'warning');
  const blocked = Boolean(data.blocked) || hardErrors.length > 0;
  const canConfirm = !blocked && unanswered.length === 0 && Boolean(onConfirm);

  return (
    <div
      className="mt-2 rounded-lg border border-outline-variant bg-surface-container p-3 text-body-sm"
      data-testid="intent-card"
    >
      <div className="flex items-center gap-2 mb-2">
        <Sparkles className="w-4 h-4 text-primary" aria-hidden />
        <span className="font-medium text-on-surface">{i18nT('feat_agent.k_eb712ac9')}</span>
        {blocked && (
          <span className="ml-auto inline-flex items-center gap-1 text-error">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden /> {i18nT('feat_agent.k_63d33732')} </span>
        )}
      </div>

      <pre className="whitespace-pre-wrap break-words text-on-surface-variant mb-2" data-testid="intent-summary">
        {data.intent || i18nT('feat_agent.k_06b8671f')}
      </pre>

      {data.preview?.length > 0 && (
        <div className="mb-2" data-testid="intent-preview">
          <div className="text-on-surface-variant mb-1">{i18nT('feat_agent.k_69c1737f')}</div>
          <ul className="list-disc pl-5 space-y-0.5">
            {data.preview.map((line, i) => (
              <li key={i} className="text-on-surface">{line}</li>
            ))}
          </ul>
        </div>
      )}

      {blocked && (
        <div className="mb-2 rounded border border-error/40 bg-error/10 p-2" data-testid="intent-blocked">
          <div className="text-error font-medium mb-1">{i18nT('feat_agent.k_98c0eb04')}</div>
          <ul className="list-disc pl-5 space-y-0.5 text-on-surface">
            {[...hardErrors, ...data.problems.map((m) => ({ message: m }))].slice(0, 4).map((p, i) => (
              <li key={i}>{asText(p.message)}</li>
            ))}
          </ul>
          <div className="text-on-surface-variant mt-1">{i18nT('feat_agent.k_47144b93')}</div>
        </div>
      )}

      {warnings.length > 0 && (
        <ul className="mb-2 text-on-surface-variant" data-testid="intent-warnings">
          {warnings.slice(0, 3).map((w, i) => (
            <li key={i}>· {asText(w.message)}</li>
          ))}
        </ul>
      )}

      {questions.map((q) => (
        <div key={q.code} className="mb-2 rounded border border-outline-variant p-2" data-testid="intent-question">
          <div className="flex items-start gap-1 mb-1">
            <HelpCircle className="w-3.5 h-3.5 mt-0.5 text-warning shrink-0" aria-hidden />
            <span className="text-on-surface">{asText(q.text)}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {q.options.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setAnswers((prev) => ({ ...prev, [q.code]: opt.value }))}
                className={
                  'px-2 py-0.5 rounded border text-label-sm transition-colors ' +
                  (answers[q.code] === opt.value
                    ? 'border-primary bg-primary/15 text-on-surface'
                    : 'border-outline-variant hover:border-primary text-on-surface-variant')
                }
                data-testid={`intent-option-${q.code}-${opt.value}`}
              >
                {asText(opt.label)}
              </button>
            ))}
          </div>
        </div>
      ))}

      <div className="flex items-center gap-2 mt-2">
        <button
          type="button"
          disabled={!canConfirm}
          onClick={() => onConfirm?.(answers)}
          className={
            'inline-flex items-center gap-1 px-2.5 py-1 rounded text-label-sm ' +
            (canConfirm
              ? 'bg-primary text-on-primary hover:opacity-90'
              : 'bg-surface-container-high text-on-surface-variant cursor-not-allowed')
          }
          title={unanswered.length > 0 ? i18nT('feat_agent.k_09747839') : undefined}
          data-testid="intent-confirm"
        >
          <Check className="w-3.5 h-3.5" aria-hidden /> {i18nT('feat_agent.k_ae1109f3')} </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-outline-variant text-label-sm text-on-surface-variant hover:border-error"
          data-testid="intent-cancel"
        >
          <X className="w-3.5 h-3.5" aria-hidden /> {i18nT('common.cancel')} </button>
        {unanswered.length > 0 && (
          <span className="text-on-surface-variant text-label-sm" data-testid="intent-hint">
            {i18nT('feat_assets.k_1cb39e38')} {unanswered.length} {i18nT('feat_agent.k_9adba094')} </span>
        )}
        {data.affected_clip_ids?.length > 0 && (
          <span className="ml-auto text-on-surface-variant text-label-sm" data-testid="intent-affected">
            {i18nT('feat_agent.k_5be321f3')} {data.affected_clip_ids.length} {i18nT('feat_agent.k_32145468')} </span>
        )}
      </div>
    </div>
  );
}
