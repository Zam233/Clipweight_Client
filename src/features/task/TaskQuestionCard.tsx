/**
 * 问题卡：主 agent 主动提问 → 用户回答（PRD §15.7）。
 *
 * 为什么需要它：`ask_user` 让任务进入 `waiting_user`，此时**唯一出路**是回答或取消。
 * 没有这张卡，用户只会看到「等待你的回答」和一条 `question` 事件，无从下手。
 *
 * 纪律：
 * - 问题来源两处：历史 `question` 事件（刷新后可重建）+ `GET /questions?status=pending`（校准）；
 * - 已回答的从待答列表里剔除（`answer` 事件为准），不重复显示；
 * - `deadline_at` 只做**展示**倒计时，超时裁定在后端；到点后禁用输入并提示已失效；
 * - 错误按码分流（409 已回答 / 410 失效 / 400 选项非法），重试沿用同一 `question_id`。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { HelpCircle } from 'lucide-react';

import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import { taskApi } from '@/services/api';
import type { TaskEvent, TaskQuestionItem } from '@/types/task';

import { parseTaskEvent } from './eventSchema';
import { describeApiError } from './taskApiError';

interface Props {
  /** 任务侧：直接调 `/api/task/{id}/answer` */
  taskId?: string;
  /** 需求会话侧：由调用方提供提交实现（M5c 接入；M3-FE-1 扩展 optionIds & answers 批量作答） */
  onSubmit?: (ans: {
    questionId: string;
    optionId?: string | null;
    optionIds?: string[];
    answers?: Record<string, unknown>;
    text?: string | null;
  }) => Promise<void>;
  /** 事件流；用于从历史重建问题与已答状态 */
  events?: TaskEvent[];
  /** 直接给待答问题（例如从 /questions 拉回来的），与 events 合并去重 */
  questions?: TaskQuestionItem[];
  /** 标题里"谁在问"：任务侧=主 agent，需求会话=需求 agent（M5c） */
  askerLabel?: string;
  className?: string;
}

function _fmtLeft(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** 从事件流重建：所有 question，并返回已被 answer 事件解决的问题 id 集合。 */
function fromEvents(events: TaskEvent[]): { pending: TaskQuestionItem[]; answeredIds: Set<string> } {
  const out: TaskQuestionItem[] = [];
  const answeredIds = new Set<string>();
  for (const e of events) {
    const p = parseTaskEvent(e);
    if (p.kind === 'answer') {
      const qid = String((p.answer?.question_id) || '');
      if (qid) answeredIds.add(qid);
      continue;
    }
    if (p.kind !== 'question') continue;
    const q = p.question || {};
    const qid = String(q.question_id || '');
    if (!qid) continue;
    out.push({
      question_id: qid,
      question: String(q.question || e.message || ''),
      options: q.options,
      allow_free_text: q.allow_free_text,
      default_option_id: q.default_option_id ?? null,
      timeout_sec: q.timeout_sec,
      deadline_at: q.deadline_at,
      context_refs: q.context_refs,
      status: q.status || 'pending',
    });
  }
  return { pending: out.filter((q) => !answeredIds.has(q.question_id)), answeredIds };
}

export function TaskQuestionCard({ taskId, onSubmit, events = [], questions = [], askerLabel = i18nT('feat_copilot.k_bbc3017f'), className }: Props) {
  useTranslation();
  const [remote, setRemote] = useState<TaskQuestionItem[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  /** M3-FE-1：多选选项集合（question_id -> selected option ids）与批量多题答案（question_id -> { subId: string[] }） */
  const [multiPicked, setMultiPicked] = useState<Record<string, string[]>>({});
  const [groupPicked, setGroupPicked] = useState<Record<string, Record<string, string[]>>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<Record<string, string>>({});
  const [answered, setAnswered] = useState<Record<string, string>>({});
  const [now, setNow] = useState(() => Date.now());

  // 刷新后校准：任务侧拉一次 pending（需求会话由 onSubmit 方自己处理）
  const loadRemote = useCallback(async () => {
    if (!taskId) return;
    try {
      const res = await taskApi.questions(taskId, 'pending');
      setRemote(res.items ?? []);
    } catch {
      /* 拉不到就只用事件重建，不打扰 */
    }
  }, [taskId]);

  useEffect(() => { void loadRemote(); }, [loadRemote]);

  const { pending: eventPending, answeredIds } = useMemo(() => fromEvents(events), [events]);

  const shown = useMemo(() => {
    const byId = new Map<string, TaskQuestionItem>();
    for (const q of eventPending) byId.set(q.question_id, q);
    for (const q of [...questions, ...remote]) {
      // SSE answer 事件优先覆盖初始 remote/questions 列表（已答问题不再复活）
      if (answeredIds.has(q.question_id) && !answered[q.question_id]) continue;
      byId.set(q.question_id, { ...byId.get(q.question_id), ...q });
    }
    return [...byId.values()];
  }, [eventPending, answeredIds, questions, remote, answered]);

  // 倒计时：仅存在未过期且未作答的 deadline_at 问题时才走 1Hz 心跳
  const hasActiveDeadline = shown.some(
    (q) => Boolean(q.deadline_at) && !answered[q.question_id] && (q.deadline_at as number) * 1000 > now,
  );
  useEffect(() => {
    if (!hasActiveDeadline) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasActiveDeadline]);

  const submit = async (
    q: TaskQuestionItem,
    optionId?: string | null,
    text?: string | null,
    extra?: { optionIds?: string[]; answers?: Record<string, unknown> },
  ) => {
    const qid = q.question_id;
    const body = {
      questionId: qid,
      optionId: optionId ?? null,
      ...(extra?.optionIds?.length ? { optionIds: extra.optionIds } : {}),
      ...(extra?.answers ? { answers: extra.answers } : {}),
      text: (text ?? '').trim() || null,
    };
    if (!body.optionId && !body.optionIds?.length && !body.answers && !body.text) {
      setError((e) => ({ ...e, [qid]: i18nT('feat_task.k_8ceb5be2') }));
      return;
    }
    setBusy(qid);
    setError((e) => { const n = { ...e }; delete n[qid]; return n; });
    try {
      if (onSubmit) {
        await onSubmit(body);
      } else if (taskId) {
        await taskApi.answer(taskId, body);
      }
      const summary = body.answers
        ? i18nT('questionGroup.submittedBatch', { v0: Object.keys(body.answers).length })
        : (body.optionIds?.join(', ') || body.optionId || body.text || i18nT('feat_sessionTimeline.k_61215789'));
      setAnswered((a) => ({ ...a, [qid]: summary }));
      setDraft((d) => ({ ...d, [qid]: '' }));
    } catch (e) {
      const f = describeApiError(e);
      if (f.reason === 'already_answered') {
        setAnswered((a) => ({ ...a, [qid]: i18nT('feat_task.k_0d6d4e10') }));
      } else if (f.reason === 'question_expired' || f.status === 410) {
        setError((x) => ({ ...x, [qid]: i18nT('feat_task.k_d7d36a60') }));
      } else {
        setError((x) => ({ ...x, [qid]: f.message }));
      }
    } finally {
      setBusy('');
    }
  };

  if (!shown.length) return null;

  return (
    <section
      className={cn('border-b border-outline-variant/20 px-3 py-2', className)}
      data-testid="task-question-card"
      aria-label={i18nT('feat_task.k_0e77fcd2')}
    >
      <p className="mb-1 flex items-center gap-1 text-label-sm text-warning">
        <HelpCircle className="w-3.5 h-3.5" /> {askerLabel} {i18nT('feat_task.k_391e4e21')}{shown.length}）
      </p>
      <ul className="space-y-1.5">
        {shown.map((q) => {
          const qid = q.question_id;
          const leftMs = q.deadline_at ? q.deadline_at * 1000 - now : 0;
          const expired = Boolean(q.deadline_at) && leftMs <= 0;
          const done = Boolean(answered[qid]);
          const b = busy === qid;
          const locked = b || expired || done;
          return (
            <li
              key={qid}
              className="rounded-cw-sm bg-surface-container px-2 py-1.5"
              role="group"
              aria-labelledby={`q-${qid}`}
              data-question-id={qid}
              data-question-status={done ? 'answered' : expired ? 'expired' : 'pending'}
              onKeyDown={(e) => {
                if (
                  e.target instanceof HTMLElement
                  && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)
                ) {
                  return;
                }
                const idx = Number(e.key) - 1;
                const opt = q.options?.[idx];
                if (opt && !locked) {
                  e.preventDefault();
                  void submit(q, opt.id, null);
                }
              }}
            >
              <p id={`q-${qid}`} className="text-caption text-on-surface"
                data-testid="task-question-prompt">
                {asText(q.question)}
              </p>

              {/* M3-FE-1：支持批量多题 QuestionGroup（1-4 题）与 multi_select 复选框 */}
              {q.questions && q.questions.length > 0 ? (
                <div className="mt-1.5 space-y-2" data-testid="question-group-form">
                  {q.questions.map((sub) => {
                    const picked = groupPicked[qid]?.[sub.id] ?? [];
                    const toggleSub = (oid: string) => {
                      setGroupPicked((prev) => {
                        const cur = prev[qid]?.[sub.id] ?? [];
                        const next = sub.multi_select
                          ? (cur.includes(oid) ? cur.filter((x) => x !== oid) : [...cur, oid])
                          : [oid];
                        return { ...prev, [qid]: { ...(prev[qid] || {}), [sub.id]: next } };
                      });
                    };
                    return (
                      <div key={sub.id} className="rounded-cw-xs border border-outline-variant/25 bg-surface px-2 py-1.5 space-y-1">
                        <p className="text-[11px] font-medium text-on-surface">{asText(sub.question)}</p>
                        <div className="flex flex-wrap gap-1">
                          {(sub.options ?? []).map((o) => {
                            const active = picked.includes(o.id);
                            return (
                              <button
                                key={o.id}
                                type="button"
                                disabled={locked}
                                aria-pressed={active}
                                onClick={() => toggleSub(o.id)}
                                className={cn(
                                  'rounded-cw-xs border px-1.5 py-0.5 text-[11px] cursor-pointer disabled:opacity-40',
                                  active
                                    ? 'border-primary bg-primary/15 text-primary font-medium'
                                    : 'border-outline-variant/40 text-on-surface-variant hover:border-primary',
                                )}
                              >
                                {sub.multi_select ? (active ? '☑ ' : '☐ ') : ''}{asText(o.label)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    data-testid="question-group-submit"
                    disabled={locked}
                    onClick={() => void submit(q, null, draft[qid] ?? '', { answers: groupPicked[qid] || {} })}
                    className="rounded-cw-xs bg-primary px-2.5 py-1 text-caption font-medium text-on-primary hover:opacity-90 disabled:opacity-40 cursor-pointer"
                  >
                    {i18nT('questionGroup.submitAll')}
                  </button>
                </div>
              ) : q.multi_select ? (
                <div className="mt-1 space-y-1.5" data-testid="question-multi-select">
                  <div className="flex flex-wrap items-center gap-1">
                    {(q.options ?? []).map((o) => {
                      const picked = multiPicked[qid] ?? [];
                      const active = picked.includes(o.id);
                      return (
                        <button
                          key={o.id}
                          type="button"
                          data-question-option={o.id}
                          disabled={locked}
                          aria-pressed={active}
                          onClick={() => {
                            setMultiPicked((prev) => {
                              const cur = prev[qid] ?? [];
                              const next = cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id];
                              return { ...prev, [qid]: next };
                            });
                          }}
                          className={cn(
                            'rounded-cw-xs border px-1.5 py-0.5 text-caption cursor-pointer disabled:opacity-40',
                            active
                              ? 'border-primary bg-primary/15 text-primary font-medium'
                              : 'border-outline-variant/40 text-on-surface-variant hover:border-primary',
                          )}
                        >
                          {active ? '☑ ' : '☐ '}{asText(o.label)}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    data-testid="question-multi-submit"
                    disabled={locked || (multiPicked[qid]?.length ?? 0) === 0}
                    onClick={() => void submit(q, null, null, { optionIds: multiPicked[qid] ?? [] })}
                    className="rounded-cw-xs bg-primary px-2 py-0.5 text-caption text-on-primary disabled:opacity-40 cursor-pointer"
                  >
                    {i18nT('questionGroup.submitMulti')}
                  </button>
                </div>
              ) : (
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {(q.options ?? []).map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      data-question-option={o.id}
                      disabled={locked}
                      title={o.detail || ''}
                      className="rounded-cw-xs border border-outline-variant/40 px-1.5 py-0.5 text-caption text-primary hover:border-primary disabled:opacity-40"
                      onClick={() => void submit(q, o.id, null)}
                    >
                      {asText(o.label)}
                      {q.default_option_id === o.id && (
                        <span className="ml-1 text-on-surface-variant/60">{i18nT('feat_task.k_87ec3379')}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {q.allow_free_text && (
                <div className="mt-1 flex items-center gap-1">
                  <input
                    value={draft[qid] ?? ''}
                    onChange={(e) => setDraft((d) => ({ ...d, [qid]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && !locked) {
                        e.preventDefault();
                        void submit(q, null, draft[qid] ?? '');
                      }
                    }}
                    placeholder={i18nT('feat_task.k_363fd0d5')}
                    data-question-free-text={qid}
                    disabled={locked}
                    className="w-full rounded-cw-xs bg-surface-container-high px-1.5 py-0.5 text-caption text-on-surface"
                  />
                  <button
                    type="button"
                    data-question-submit={qid}
                    disabled={locked}
                    className="shrink-0 rounded-cw-xs border border-outline-variant/40 px-1.5 py-0.5 text-caption text-on-surface-variant hover:border-primary disabled:opacity-40"
                    onClick={() => void submit(q, null, draft[qid] ?? '')}
                  >
                    {i18nT('feat_sessionTimeline.k_09cbc97a')} </button>
                </div>
              )}

              <p className="mt-1 flex flex-wrap gap-2 text-caption text-on-surface-variant/60">
                {q.deadline_at ? (
                  <span data-question-countdown={qid} aria-live="polite">
                    {expired ? i18nT('feat_task.k_45fd4550') : i18nT('feat_task.k_b56d4690', { v0: _fmtLeft(leftMs) })}
                  </span>
                ) : null}
                {q.context_refs && q.context_refs.length > 0 ? (
                  <span title={q.context_refs.join('\n')}>
                    {i18nT('feat_task.k_d984d98f')} {q.context_refs.length} {i18nT('settingsPanels.k_64728a77')} </span>
                ) : null}
              </p>

              {error[qid] && (
                <p className="mt-1 text-caption text-error" role="alert"
                  data-testid="task-question-error" data-question-error={qid}>
                  {error[qid]}
                </p>
              )}
              {answered[qid] && (
                <p className="mt-1 text-caption text-primary" aria-live="polite"
                  data-testid="task-question-receipt" data-question-receipt={qid}>
                  {i18nT('feat_task.k_34d0b7bd')}{answered[qid]}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
