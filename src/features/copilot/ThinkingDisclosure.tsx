/**
 * 「正在思考」折叠条（PRD §19.4 / 需求 10 / WP-1.2）
 *
 * WP-1.2 修复：
 * - `taskStore` 已对连续 `thinking` 增量采用稳定锚点 `seq` 原地聚合，本组件直接按
 *   稳定思考块线性拼装文本，彻底消除旧实现因 `seq` 递增触发的二次方文本重复。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react';
import type { TaskEvent } from '@/types/task';
import { parseTaskEvent } from '@/features/task/eventSchema';
import { MAX_THINKING_CHARS } from '@/features/task/thinkingLimit';

/** S17：与 taskStore 共享同一截断阈值，确保截断说明与实际保留字数一致 */
const MAX_CHARS = MAX_THINKING_CHARS;

interface Acc {
  count: number;
  text: string;
  truncated: boolean;
}

function _deltaOf(e: TaskEvent): string {
  const raw = (e.detail ?? {}) as Record<string, unknown>;
  const direct = raw.delta ?? raw.text;
  if (typeof direct === 'string' && direct) return direct;
  const parsed = parseTaskEvent(e);
  if (parsed.kind === 'thinking') return String(parsed.turn.text || '') || String(e.message || '');
  return String(e.message || '');
}

function _accumulate(events: TaskEvent[]): Acc {
  const thoughts = events.filter((e) => e.type === 'thinking');
  if (!thoughts.length) return { count: 0, text: '', truncated: false };

  let text = '';
  let truncated = false;
  let prevRound: string | undefined;
  for (let i = 0; i < thoughts.length; i += 1) {
    const e = thoughts[i];
    const raw = (e.detail ?? {}) as Record<string, unknown>;
    if (raw._truncated) truncated = true;
    const d = _deltaOf(e);
    if (!d) continue;
    const isDelta = typeof raw.delta === 'string';
    const curRound = raw.round !== undefined ? String(raw.round) : undefined;
    // S17：不同 round 的思考块之间显式换行分隔，避免多轮思考粘连
    const roundChanged = Boolean(curRound !== undefined && prevRound !== undefined && curRound !== prevRound);
    const sep = text && i > 0 && (!isDelta || roundChanged) ? '\n' : '';
    prevRound = curRound ?? prevRound;
    if (text.length + sep.length + d.length > MAX_CHARS) {
      truncated = true;
      const room = MAX_CHARS - text.length - sep.length;
      if (room > 0) text += sep + d.slice(0, room);
      break;
    }
    text += sep + d;
  }
  return { count: thoughts.length, text, truncated };
}

export function ThinkingDisclosure({ events }: { events: TaskEvent[] }) {
  useTranslation();
  const [open, setOpen] = React.useState(false);
  const acc = React.useMemo(() => _accumulate(events), [events]);

  return (
    <div className="border-b border-outline-variant/20 px-3 py-1.5" data-testid="thinking-disclosure">
      <button
        type="button"
        className="flex w-full items-center gap-1 text-caption text-on-surface-variant hover:text-on-surface"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        <Sparkles className="h-3 w-3" />
        <span>
          {acc.count
            ? i18nT('residual.thinkingSummary', { v0: acc.count, v1: acc.text.length.toLocaleString(), v2: open ? i18nT('persona.k_5d581564') : i18nT('feat_copilot.k_b0e24833') })
            : i18nT('feat_copilot.k_36c463bd')}
        </span>
      </button>
      {open && acc.text && (
        <pre
          className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap rounded-cw-sm bg-surface-container p-2 text-caption text-on-surface-variant"
          data-testid="thinking-body"
        >
          {acc.text}
          {acc.truncated && (
            <span className="block pt-1 text-on-surface-variant/60">
              {i18nT('feat_copilot.k_abf3084d')} {MAX_CHARS.toLocaleString()} {i18nT('feat_copilot.k_08debd1f')} </span>
          )}
        </pre>
      )}
    </div>
  );
}
