/**
 * 调用流（路线 C / C4，替代 AgentPanel 的管线日志）。
 *
 * 与管线日志的差别：这里**没有"Agent 开始/结束"**，只有能力调用与结果。
 * 每行必须能回答"它在干什么、结果如何、花了多少"，而不是刷一屏英文事件名。
 *
 * B12（2026-10-28 PRD）：
 * - N7：这里不再二次截断。store 已经按 `MAX_TASK_EVENTS` 有界（400），再切 120 会让
 *   用户以为"前面什么都没发生"；超出 store 上限时**明说**被丢弃了多少。
 * - N8：`doc_write` / `report` / `context_loaded` / `degradation` 有结构化 detail，
 *   行内可展开看详情；`doc_write` / `report` 直接给出产物路径（可复制）。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight } from 'lucide-react';

import { cn } from '@/lib/utils';
import { asText } from '@/lib/render';
import { handleArtifactClick } from '@/features/copilot/artifactOpen';
import type { TaskEvent } from '@/types/task';
import { MAX_TASK_EVENTS } from '@/stores/taskStore';

import { eventLabel, NARRATION_KIND_CN, RECEIPT_MODE_CN } from './labels';

interface Props {
  events: TaskEvent[];
  className?: string;
  /** 服务端还有更早的事件（M3）：给"加载更早"入口 */
  hasEarlierEvents?: boolean;
  onLoadEarlier?: () => void;
  /** 事件序号缺口（服务端这段读不到）——必须显式说，不假装完整 */
  seqGap?: { from: number; to: number } | null;
  /** 选中某条事件（轨迹面板右侧详情）；不传则行不可点 */
  onSelect?: (event: TaskEvent) => void;
  /** 当前选中的事件 seq */
  selectedSeq?: number | null;
}

/**
 * PRD B5（2026-10-29 / G9）：`checkpoint` **不再整行丢弃**。
 *
 * 之前它被放进噪声集合直接过滤，于是"这个任务从哪个检查点恢复过"这件事在 UI 上完全消失。
 * 现在改为**默认折叠**（行还在、内容要点开），既不刷屏也不丢事实。
 */
const _DEFAULT_COLLAPSED = new Set(['checkpoint']);
/** 这些事件的 detail 值得展开（结构化 info 而不是噪声） */
const _EXPANDABLE = new Set([
  'doc_write', 'report', 'context_loaded', 'degradation', 'inject', 'plan', 'replan',
  'checkpoint',
  // 2026-10-30：这些事件也有结构化 detail（去重/来源/剩余回合/收据/问答/进度），
  // 不给展开入口就只能看到一行中文，等于把事实藏起来。
  'tool_result', 'narration', 'thinking', 'agent_run_start', 'agent_run_update',
  'agent_run_end', 'subagent_tool', 'subagent_progress', 'subagent_round', 'step_end',
  'question', 'answer', 'progress', 'gate_hit',
]);
/** 这些事件带产物路径，要能直接看到/复制 */
const _PATH_KEYS = ['path', 'report_path', 'artifact_path', 'script_path', 'tool_calls_path'];

/**
 * 事件语义后缀（PRD §6.2 文案表）。
 *
 * 为什么需要：`tool_result → ok` 这一行本身信息量为零。真正要看见的是
 * 「这次结果是复用的（去重）」「由内核触发」「剩余回合 3」「技能调用」「收据模式」。
 * 这些都只存在于 detail 里，必须在行内说出来，而不是让人去展开 JSON。
 */
function _semanticTags(detail: Record<string, unknown>): string[] {
  const tags: string[] = [];
  if (detail.deduped === true) tags.push(i18nT('feat_task.k_f7e64ec3'));
  const source = String(detail.source ?? '');
  if (source === 'kernel') tags.push(i18nT('feat_task.k_b061ad83'));
  else if (source === 'internal') tags.push(i18nT('feat_task.k_ef77032f'));
  if (typeof detail.remaining_turns === 'number') {
    tags.push(i18nT('feat_task.k_72897ddf', { v0: detail.remaining_turns }));
  }
  if (String(detail.kind ?? '') === 'skill') tags.push(i18nT('feat_copilot.k_53da139b'));
  const kind = String(detail.kind ?? '');
  if (kind && kind !== 'skill' && kind !== 'preamble' && NARRATION_KIND_CN[kind]) {
    tags.push(NARRATION_KIND_CN[kind]);
  }
  const mode = String(detail.mode ?? '');
  if (mode && RECEIPT_MODE_CN[mode]) tags.push(RECEIPT_MODE_CN[mode]);
  if (typeof detail.resolved === 'number' && detail.resolved > 0) {
    tags.push(i18nT('feat_task.k_21e63671', { v0: detail.resolved }));
  }
  const trigger = String(detail.trigger ?? '');
  if (trigger) tags.push(trigger);
  if (typeof detail.percent === 'number') tags.push(`${detail.percent}%`);
  return tags;
}

function _pathOf(detail: Record<string, unknown>): string {
  for (const key of _PATH_KEYS) {
    const value = detail[key];
    if (typeof value === 'string' && value) return value;
  }
  const files = detail.files;
  if (Array.isArray(files) && typeof files[0] === 'string') return files[0];
  return '';
}

function EventRow({ event, selected, onSelect }: {
  event: TaskEvent;
  selected?: boolean;
  onSelect?: (event: TaskEvent) => void;
}) {
  useTranslation();
  const [open, setOpen] = useState(false);
  const detail = (event.detail || {}) as Record<string, unknown>;
  // checkpoint 即使 detail 为空也要能展开（否则默认折叠后内容永远看不到）
  const expandable = (_EXPANDABLE.has(event.type) && Object.keys(detail).length > 0)
    || _DEFAULT_COLLAPSED.has(event.type);
  const path = _pathOf(detail);

  return (
    <li
      className={cn(
        'flex items-start gap-2 text-caption px-2 py-1 rounded-cw-sm',
        event.type === 'tool_result' || event.type === 'step_end' ? 'bg-surface-container' : '',
        // 选中态：右侧详情跟着它走（轨迹面板）
        selected ? 'ring-1 ring-primary/50 bg-primary/10' : '',
        onSelect ? 'cursor-pointer hover:bg-surface-container-high' : '',
      )}
      data-event-type={event.type}
      data-event-seq={event.seq}
      onClick={onSelect ? () => onSelect(event) : undefined}
    >
      <span className="font-mono text-on-surface-variant shrink-0 w-8 text-right">
        {event.seq}
      </span>
      <span
        className={cn(
          'shrink-0 px-1.5 rounded-cw-xs',
          event.type === 'gate_hit'
            ? 'bg-warning/15 text-warning'
            : event.type === 'degradation' || event.type === 'task_end'
              ? 'bg-error/15 text-error'
              : 'bg-surface-container-high text-on-surface-variant',
        )}
      >
        {eventLabel(event.type)}
      </span>
      <span className="min-w-0 flex-1 text-on-surface break-words">
        {/* checkpoint 默认折叠：行不丢，内容点开才看 */}
        {(!_DEFAULT_COLLAPSED.has(event.type) || open) && asText(event.message)}
        {_semanticTags(detail).map((tag) => (
          <span
            key={tag}
            data-event-tag={tag}
            className="ml-1 rounded-cw-xs bg-surface-container-high px-1 text-caption text-on-surface-variant/80"
          >
            {tag}
          </span>
        ))}
        {path && (
          <button
            type="button"
            title={i18nT('feat_task.k_01fd7141')}
            data-event-path={path}
            className="ml-1 font-mono text-caption text-on-surface-variant/70 underline decoration-dotted hover:text-on-surface"
            onClick={(e) => { void handleArtifactClick(e, path); }}
          >
            {path.split(/[\\/]/).slice(-2).join('/')}
          </button>
        )}
        {expandable && (
          <>
            <button
              type="button"
              className="ml-1 inline-flex items-center gap-0.5 text-caption text-on-surface-variant/70 hover:text-on-surface"
              aria-expanded={open}
              data-event-detail-toggle={event.seq}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              {i18nT('admin_preprocess.k_4f55ee1e')} </button>
            {open && (
              <pre
                data-event-detail={event.seq}
                className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-cw-sm bg-surface-container p-2 text-caption text-on-surface-variant"
              >
                {JSON.stringify(detail, null, 2)}
              </pre>
            )}
          </>
        )}
      </span>
    </li>
  );
}

function _isFailedEvent(ev: TaskEvent): boolean {
  if (ev.type === 'degradation' || ev.type === 'gate_hit') return true;
  const d = (ev.detail || {}) as Record<string, unknown>;
  const st = String(d.status ?? '').toLowerCase();
  if (st === 'error' || st === 'failed' || Boolean(d.error)) return true;
  if (ev.type === 'task_end' && String(d.reason ?? '').startsWith('gate:')) return true;
  return false;
}

/** WP-3.1：本地渲染窗口（默认 250 条，既满足 200 条单页不截断契约，又避免 4000 条 DOM 卡顿） */
const DEFAULT_EVENT_WINDOW = 250;

export function EventFeed({ events, className, hasEarlierEvents, onLoadEarlier, seqGap, onSelect, selectedSeq }: Props) {
  useTranslation();
  const [query, setQuery] = useState('');
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [renderLimit, setRenderLimit] = useState(DEFAULT_EVENT_WINDOW);
  const [showJumpLatest, setShowJumpLatest] = useState(false);
  const feedRootRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const stickBottomRef = useRef(true);

  useEffect(() => {
    setRenderLimit(DEFAULT_EVENT_WINDOW);
  }, [query, onlyFailed]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((ev) => {
      if (onlyFailed && !_isFailedEvent(ev)) return false;
      if (!q) return true;
      const msg = asText(ev.message).toLowerCase();
      const tool = asText((ev.detail as Record<string, unknown> | undefined)?.tool).toLowerCase();
      return ev.type.toLowerCase().includes(q) || msg.includes(q) || tool.includes(q) || String(ev.seq).includes(q);
    });
  }, [events, query, onlyFailed]);

  const rendered = useMemo(
    () => (visible.length > renderLimit ? visible.slice(visible.length - renderLimit) : visible),
    [visible, renderLimit],
  );
  const hiddenLocalCount = visible.length - rendered.length;

  const findScrollParent = (): HTMLElement | null => {
    let cur: HTMLElement | null = feedRootRef.current?.parentElement ?? null;
    while (cur) {
      const style = typeof window !== 'undefined' ? window.getComputedStyle(cur) : null;
      const oy = style?.overflowY ?? '';
      if (oy === 'auto' || oy === 'scroll' || cur.scrollHeight > cur.clientHeight + 4) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  useEffect(() => {
    const parent = findScrollParent();
    if (!parent) return undefined;
    const onScroll = () => {
      const dist = parent.scrollHeight - parent.scrollTop - parent.clientHeight;
      const atBottom = dist <= 48;
      stickBottomRef.current = atBottom;
      setShowJumpLatest(!atBottom && parent.scrollHeight > parent.clientHeight + 80);
    };
    parent.addEventListener('scroll', onScroll, { passive: true });
    return () => parent.removeEventListener('scroll', onScroll);
  }, [events.length > 0]);

  const lastSeq = visible.length ? visible[visible.length - 1].seq : 0;
  useEffect(() => {
    if (!stickBottomRef.current || visible.length === 0) return;
    const parent = findScrollParent();
    if (parent) {
      parent.scrollTop = parent.scrollHeight;
    }
  }, [visible.length, lastSeq]);

  const jumpToLatest = () => {
    stickBottomRef.current = true;
    setShowJumpLatest(false);
    const parent = findScrollParent();
    if (parent) parent.scrollTop = parent.scrollHeight;
    endRef.current?.scrollIntoView?.({ block: 'end' });
  };

  if (events.length === 0) {
    return (
      <p className="text-caption text-on-surface-variant py-3">
        {i18nT('feat_task.k_94f14044')} </p>
    );
  }
  const capped = events.length >= MAX_TASK_EVENTS;
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(events, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `task_events_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div ref={feedRootRef} className="relative">
      <div className="mb-1 flex flex-wrap items-center gap-1.5 px-2" data-testid="event-feed-controls">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={i18nT('feat_task.searchEventsPlaceholder')}
          data-testid="event-feed-search"
          className="min-w-[120px] flex-1 rounded-cw-xs border border-outline-variant/30 bg-surface-container px-2 py-0.5 text-caption text-on-surface outline-none focus:border-primary"
        />
        <button
          type="button"
          data-testid="event-feed-only-failed"
          aria-pressed={onlyFailed}
          onClick={() => setOnlyFailed((v) => !v)}
          className={cn(
            'rounded-cw-xs border px-1.5 py-0.5 text-caption cursor-pointer',
            onlyFailed
              ? 'border-error/60 bg-error/10 text-error'
              : 'border-outline-variant/40 text-on-surface-variant hover:text-on-surface',
          )}
        >
          {i18nT('feat_task.filterOnlyFailed')}
        </button>
        <button
          type="button"
          data-testid="event-feed-export"
          onClick={exportJson}
          className="rounded-cw-xs border border-outline-variant/40 px-1.5 py-0.5 text-caption text-on-surface-variant hover:text-on-surface cursor-pointer"
        >
          {i18nT('feat_task.exportEventsJson')}
        </button>
      </div>
      {capped && (
        <p className="px-2 pb-1 text-caption text-on-surface-variant/60" data-testid="event-feed-cap">
          {i18nT('feat_task.k_e7a8384b')} {MAX_TASK_EVENTS} {i18nT('feat_task.k_7760f8c6')} </p>
      )}
      {seqGap && (
        <p
          className="px-2 pb-1 text-caption text-warning"
          data-testid="event-feed-gap"
          role="status"
        >
          {i18nT('feat_task.k_d580bee3')} {seqGap.from}–{seqGap.to} {i18nT('feat_task.k_65acc312')} </p>
      )}
      {hasEarlierEvents && onLoadEarlier && (
        <button
          type="button"
          data-testid="event-feed-earlier"
          className="mb-1 ml-2 rounded-cw-xs border border-outline-variant/40 px-2 py-0.5 text-caption text-primary hover:border-primary"
          onClick={onLoadEarlier}
        >
          {i18nT('feat_task.k_30a73b8d')} </button>
      )}
      {hiddenLocalCount > 0 && (
        <button
          type="button"
          data-testid="event-feed-show-more"
          className="mb-1 ml-2 rounded-cw-xs border border-outline-variant/40 px-2 py-0.5 text-caption text-primary hover:border-primary cursor-pointer"
          onClick={() => setRenderLimit((v) => v + DEFAULT_EVENT_WINDOW)}
        >
          {i18nT('feat_task.showEarlierLocalEvents', {
            v0: Math.min(hiddenLocalCount, DEFAULT_EVENT_WINDOW),
            v1: hiddenLocalCount,
          })}
        </button>
      )}
      <ol className={cn('space-y-1', className)} aria-label={i18nT('feat_task.k_16e7d128')}>
        {rendered.map((event) => (
          <EventRow
            key={event.seq}
            event={event}
            selected={selectedSeq === event.seq}
            onSelect={onSelect}
          />
        ))}
      </ol>
      <div ref={endRef} />
      {showJumpLatest && (
        <div className="sticky bottom-2 flex justify-end pr-2 pointer-events-none">
          <button
            type="button"
            data-testid="event-feed-jump-latest"
            onClick={jumpToLatest}
            className="pointer-events-auto rounded-full border border-primary/40 bg-surface-container-high/95 px-2.5 py-1 text-caption text-primary shadow-md hover:bg-primary hover:text-on-primary cursor-pointer"
          >
            {i18nT('feat_task.jumpToLatest')}
          </button>
        </div>
      )}
    </div>
  );
}

