/**
 * 会话时间线订阅（session-timeline PRD §5.2 / §6.4；WP-1.2）。
 *
 * WP-1.2 升级：
 * - `_subs` 采用 `{ refs, handle, closed, retryTick }` 共享引用计数，首订阅者卸载不断流，
 *   只有最后一个订阅者卸载才关闭底层 SSE；
 * - 透传动态 `url: () => requirementsApi.timelineStreamUrl(sessionId, latestSeq)`，断线重连永不重放全量历史；
 * - `onRetry` 内 REST 补拉失败不覆盖 `'retry'` 为 `'down'`；接入 `onOpen` / `onStall` / `onAuthError`。
 */

import { useCallback, useEffect } from 'react';
import { t as i18nT } from '@/i18n';

import { connectSseStream, type SseStreamHandle } from '@/services/api/sseStream';
import { useTaskStore } from '@/stores/taskStore';
import { requirementsApi } from '@/services/api/requirements';
import { useSessionTimelineStore } from '@/stores/sessionTimelineStore';
import type { SessionTimelineFrame } from '@/features/sessionTimeline/types';

interface SessionSub {
  refs: number;
  handle: SseStreamHandle | null;
  closed: boolean;
  retryTick: number;
  /** S10：补拉代际号——SSE 恢复 live 后递增，慢 pull 失败不得踩回 retry */
  pullGen: number;
}

/** 同会话只允许一条共享流，引用计数与连接句柄在同一记录里维护。 */
const _subs = new Map<string, SessionSub>();

function asFrame(raw: unknown): SessionTimelineFrame | null {
  if (!raw || typeof raw !== 'object') return null;
  const op = (raw as { op?: unknown }).op;
  if (typeof op !== 'string') return null;
  return raw as SessionTimelineFrame;
}

function errorText(err: unknown): string {
  const e = err as { response?: { status?: number }; message?: string } | undefined;
  const status = e?.response?.status;
  if (status) return `HTTP ${status}`;
  return e?.message || i18nT('feat_sessionTimeline.k_dc31a642');
}

export interface UseSessionTimelineOptions {
  enabled?: boolean;
  /** 首屏拉取条数（默认 500：翻页靠 before_seq） */
  limit?: number;
}

export function useSessionTimeline(
  sessionId: string | null | undefined,
  opts: UseSessionTimelineOptions = {},
): void {
  const enabled = opts.enabled ?? true;
  const limit = opts.limit ?? 500;
  const hydrate = useSessionTimelineStore((s) => s.hydrate);
  const applyFrame = useSessionTimelineStore((s) => s.applyFrame);
  const setLink = useSessionTimelineStore((s) => s.setLink);
  // 重试靠计数触发 effect 重跑：关旧流 → 重新拉首屏 → 重连
  const retryTick = useSessionTimelineStore((s) => s.retryTick[sessionId ?? ''] ?? 0);

  useEffect(() => {
    if (!sessionId || !enabled) return;

    let entry = _subs.get(sessionId);
    const isManualRetry = Boolean(entry && entry.retryTick !== retryTick);
    if (!entry) {
      entry = { refs: 0, handle: null, closed: false, retryTick, pullGen: 0 };
      _subs.set(sessionId, entry);
    }
    entry.refs += 1;
    const sub = entry;

    const closeStream = () => {
      sub.closed = true;
      sub.handle?.close();
      sub.handle = null;
    };

    const pull = async (
      sinceSeq: number,
      isFirst: boolean,
      preserveRetryLink = false,
    ): Promise<boolean> => {
      const gen = ++sub.pullGen;
      try {
        const page = await requirementsApi.timeline(sessionId, { sinceSeq, limit });
        if (sub.closed || sub.refs <= 0) return true;
        hydrate(sessionId, page.items ?? [], {
          latestSeq: page.latest_seq ?? 0,
          hasMore: page.has_more ?? false,
          archivedUntil: page.archived_until_seq ?? 0,
          backfilled: isFirst ? (page.backfilled ?? 0) : 0,
        });
        const bound = page.task_ids ?? [];
        if (bound.length > 0 && !useTaskStore.getState().task?.id) {
          void useTaskStore.getState().load(bound[bound.length - 1]);
        }
        return true;
      } catch (err) {
        if (sub.closed || sub.refs <= 0) return false;
        // S10：若 SSE 在补拉期间已恢复 live（pullGen 已前进），慢 pull 失败不得踩回 retry
        if (preserveRetryLink && gen !== sub.pullGen) return false;
        if (preserveRetryLink) {
          setLink(sessionId, 'retry', errorText(err));
        } else {
          setLink(sessionId, 'down', errorText(err));
        }
        return false;
      }
    };

    const start = async () => {
      sub.closed = false;
      sub.retryTick = retryTick;
      sub.handle?.close();
      sub.handle = null;
      setLink(sessionId, 'loading');

      const ok = await pull(0, true, false);
      if (sub.closed || sub.refs <= 0) return;
      // S10：不再在建连前乐观置 'live'——保持 'loading' 直到 onOpen/首帧确认；
      // 若初始拉取失败（ok=false），保留 pull 写入的错误态等待 SSE onOpen 恢复。
      if (ok) {
        setLink(sessionId, 'loading');
      }
      sub.handle = connectSseStream({
        url: () => requirementsApi.timelineStreamUrl(
          sessionId,
          useSessionTimelineStore.getState().latestSeq[sessionId] ?? 0,
        ),
        onOpen: () => {
          if (sub.closed || sub.refs <= 0) return;
          sub.pullGen += 1;
          setLink(sessionId, 'live');
        },
        onMessage: (raw) => {
          if (sub.closed || sub.refs <= 0) return;
          const frame = asFrame(raw);
          if (!frame || frame.op === 'ping') return;
          applyFrame(sessionId, frame);
          if (frame.op === 'error') {
            setLink(sessionId, 'retry', frame.detail || i18nT('feat_sessionTimeline.k_319402e8'));
          } else if (useSessionTimelineStore.getState().link[sessionId] !== 'live') {
            sub.pullGen += 1;
            setLink(sessionId, 'live');
          }
        },
        onRetry: (attempt) => {
          if (sub.closed || sub.refs <= 0) return;
          setLink(sessionId, 'retry', undefined, attempt);
          const last = useSessionTimelineStore.getState().latestSeq[sessionId] ?? 0;
          void pull(last, false, true);
        },
        onStall: () => {
          if (!sub.closed && sub.refs > 0) setLink(sessionId, 'stalled');
        },
        onAuthError: () => {
          if (!sub.closed && sub.refs > 0) setLink(sessionId, 'down', 'HTTP 401');
        },
        onGiveUp: () => {
          if (!sub.closed && sub.refs > 0) setLink(sessionId, 'down', i18nT('feat_sessionTimeline.k_ee1dcc0d'));
        },
      });
    };

    if (sub.refs === 1 || isManualRetry) {
      void start();
    }

    return () => {
      sub.refs -= 1;
      if (sub.refs <= 0) {
        closeStream();
        if (_subs.get(sessionId) === sub) _subs.delete(sessionId);
      }
    };
  }, [sessionId, enabled, limit, hydrate, applyFrame, setLink, retryTick]);
}

/** 向前翻一页（"加载更早"）：`before_seq` 之前最后 limit 条。 */
export async function loadEarlier(sessionId: string, limit = 200): Promise<boolean> {
  const store = useSessionTimelineStore.getState();
  const seqs = store.orderedSeqs[sessionId];
  const oldest = seqs && seqs.length > 0
    ? seqs[0]
    : (() => {
      const bucket = store.bySession[sessionId];
      const ks = bucket ? Object.keys(bucket).map(Number) : [];
      return ks.length ? Math.min(...ks) : 0;
    })();
  if (!oldest) return false;
  const page = await requirementsApi.timeline(sessionId, { beforeSeq: oldest, limit });
  store.hydrate(sessionId, page.items ?? [], { hasMore: page.has_more ?? false });
  return (page.items ?? []).length > 0;
}

/** 手动重试（空态/横幅的「重试」按钮）：重跑订阅（拉首屏 + 重连实时流）。 */
export function useRetrySessionTimeline(sessionId: string | null | undefined): () => void {
  const retry = useSessionTimelineStore((s) => s.retry);
  return useCallback(() => {
    if (sessionId) retry(sessionId);
  }, [sessionId, retry]);
}
