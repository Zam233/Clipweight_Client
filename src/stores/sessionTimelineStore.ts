/**
 * 会话时间线 store（session-timeline PRD §6 / WP-1.2）。
 *
 * 只有一件事必须做对：**位置 = 服务端 `seq`**。
 *
 * WP-1.2 升级：
 * - 维护 `orderedSeqs` 索引，`chunk` 增量更新仅原地替换单条引用，无需对全量 seq 重排（O(1)）；
 * - `capBucket` 淘汰超限旧项时同步置位 `hasMore[sessionId] = true`，允许用户翻页取回；
 * - `snapshot` 走 `upsert` 且保留已有的 `archivedUntil`；
 * - `SessionLinkState` 支持 `'stalled'` 静默心跳态。
 */

import { create } from 'zustand';

import {
  MAX_ITEMS_PER_SESSION,
  type SessionTimelineFrame,
  type SessionTimelineItem,
} from '@/features/sessionTimeline/types';
export { MAX_ITEMS_PER_SESSION };

export type SessionLinkState = 'idle' | 'loading' | 'live' | 'retry' | 'stalled' | 'down';

/** WP-0.3 (S1/D4)：统一时间线模式下的本地瞬态客户端条目（报错 / 停止 / 编辑或上传回执）。 */
export interface LocalTimelineNotice {
  id: string;
  kind: 'error' | 'stopped' | 'info' | 'reply';
  text: string;
  ts: string;
  /** 仅失败/中止时携带，支持一键重发原消息 */
  retryMessage?: string;
}

export type SessionBucket = Record<number, SessionTimelineItem>;

interface SessionTimelineState {
  /** sessionId → (seq → item) */
  bySession: Record<string, SessionBucket>;
  /** sessionId → 升序 seq 索引（chunk 更新不重建，避免 O(N log N)） */
  orderedSeqs: Record<string, number[]>;
  /** sessionId → 已收到的最新 seq（重连用它补齐） */
  latestSeq: Record<string, number>;
  /** sessionId → 服务端还有更早的（has_more） */
  hasMore: Record<string, boolean>;
  /** sessionId → 归档边界（早于它的条目在服务端 archive/ 里） */
  archivedUntil: Record<string, number>;
  /** sessionId → 连接状态（"重连中"/"静默"要如实显示，不假装一切正常） */
  link: Record<string, SessionLinkState>;
  /** sessionId → 上次失败原因（空态要能说出"为什么没有内容"） */
  lastError: Record<string, string>;
  /** sessionId → 本次首屏拉取回填了几条（存量会话迁移，T1） */
  backfilled: Record<string, number>;
  /** sessionId → 重试计数（+1 触发订阅 hook 重跑：关旧流、重新拉、重连） */
  retryTick: Record<string, number>;
  /** sessionId → 自动重连尝试次数（供 LiveStreamBanner 展示） */
  retryCount: Record<string, number>;
  /** sessionId → 客户端本地瞬态提示（报错/中止/编辑与上传回执，切会话清） */
  localNotices: Record<string, LocalTimelineNotice[]>;

  hydrate: (
    sessionId: string,
    items: SessionTimelineItem[],
    opts?: { latestSeq?: number; hasMore?: boolean; archivedUntil?: number; backfilled?: number },
  ) => void;
  applyFrame: (sessionId: string, frame: SessionTimelineFrame) => void;
  setLink: (sessionId: string, link: SessionLinkState, error?: string, retryCount?: number) => void;
  pushLocalNotice: (sessionId: string, notice: Omit<LocalTimelineNotice, 'id' | 'ts'> & { id?: string; ts?: string }) => void;
  dismissLocalNotice: (sessionId: string, id: string) => void;
  clearLocalNotices: (sessionId: string) => void;
  retry: (sessionId: string) => void;
  reset: (sessionId?: string) => void;
}

export const EMPTY_BUCKET: SessionBucket = {};
const EMPTY_ITEMS: SessionTimelineItem[] = [];

function upsert(bucket: SessionBucket, item: SessionTimelineItem): SessionBucket {
  const prev = bucket[item.seq];
  if (!prev) return { ...bucket, [item.seq]: item };
  // 同一 seq 只更新：`seq` / `time` / `type` 是身份字段，永不改写。
  // `content` 允许变短——服务端收尾时用的是权威全文，不是"拼得越长越对"。
  return {
    ...bucket,
    [item.seq]: {
      ...prev,
      ...item,
      seq: prev.seq,
      time: prev.time,
      type: prev.type,
      content: item.content === undefined ? prev.content : item.content,
    },
  };
}

/** 超过上限时丢最老的若干条（服务端仍在，翻页可取回）。返回是否发生淘汰及有序 seqs。 */
function capBucket(bucket: SessionBucket): { bucket: SessionBucket; seqs: number[]; evicted: boolean } {
  const seqs = Object.keys(bucket).map(Number);
  seqs.sort((a, b) => a - b);
  if (seqs.length <= MAX_ITEMS_PER_SESSION) {
    return { bucket, seqs, evicted: false };
  }
  const drop = seqs.length - MAX_ITEMS_PER_SESSION;
  const next: SessionBucket = { ...bucket };
  for (let i = 0; i < drop; i += 1) delete next[seqs[i]];
  return { bucket: next, seqs: seqs.slice(drop), evicted: true };
}

function insertSeqSorted(seqs: number[] | undefined, seq: number): number[] {
  if (!seqs || seqs.length === 0) return [seq];
  // 常见路径：新 seq 追加在尾部，O(1)
  if (seq > seqs[seqs.length - 1]) return [...seqs, seq];
  // 二分查找，若已存在则原样返回（不新分配）
  let lo = 0;
  let hi = seqs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (seqs[mid] === seq) return seqs;
    if (seqs[mid] < seq) lo = mid + 1;
    else hi = mid - 1;
  }
  const next = seqs.slice();
  next.splice(lo, 0, seq);
  return next;
}

function sortBucket(bucket: SessionBucket): SessionTimelineItem[] {
  return Object.keys(bucket)
    .map(Number)
    .sort((a, b) => a - b)
    .map((seq) => bucket[seq]);
}

/** 摊平并按 seq 升序返回；提供 orderedSeqs 时跳过重复排序（O(N)）。 */
export function itemsOf(
  bucket: SessionBucket | undefined,
  orderedSeqs?: number[],
): SessionTimelineItem[] {
  if (!bucket) return EMPTY_ITEMS;
  if (orderedSeqs && orderedSeqs.length > 0) {
    const out: SessionTimelineItem[] = [];
    for (let i = 0; i < orderedSeqs.length; i += 1) {
      const it = bucket[orderedSeqs[i]];
      if (it) out.push(it);
    }
    if (out.length === orderedSeqs.length) return out;
  }
  return sortBucket(bucket);
}

export function maxSeqOf(bucket: SessionBucket | undefined): number {
  if (!bucket) return 0;
  const seqs = Object.keys(bucket).map(Number);
  return seqs.length ? Math.max(...seqs) : 0;
}

export const useSessionTimelineStore = create<SessionTimelineState>((set) => ({
  bySession: {},
  orderedSeqs: {},
  latestSeq: {},
  hasMore: {},
  archivedUntil: {},
  link: {},
  lastError: {},
  backfilled: {},
  retryTick: {},
  retryCount: {},
  localNotices: {},

  hydrate: (sessionId, items, opts = {}) => set((s) => {
    const bucket: SessionBucket = { ...(s.bySession[sessionId] ?? {}) };
    for (const item of items) {
      if (!item || typeof item.seq !== 'number') continue;
      const prev = bucket[item.seq];
      if (!prev) {
        bucket[item.seq] = { ...item, seq: item.seq };
        continue;
      }
      // S4：REST 补拉不得把已有终态 'done' 降级回 'streaming'，也不得截短正在流式增长的正文
      const keepDone = prev.state === 'done' && item.state === 'streaming';
      const nextState = keepDone ? prev.state : (item.state ?? prev.state);
      let nextContent = item.content === undefined ? prev.content : item.content;
      if (
        (keepDone || (prev.state === 'streaming' && item.state === 'streaming'))
        && typeof prev.content === 'string'
        && typeof nextContent === 'string'
        && prev.content.length > nextContent.length
      ) {
        nextContent = prev.content;
      }
      bucket[item.seq] = {
        ...prev,
        ...item,
        seq: prev.seq,
        time: prev.time,
        type: prev.type,
        state: nextState,
        content: nextContent,
      };
    }
    const capped = capBucket(bucket);
    const maxInBucket = capped.seqs.length ? capped.seqs[capped.seqs.length - 1] : 0;
    const latest = Math.max(s.latestSeq[sessionId] ?? 0, opts.latestSeq ?? 0, maxInBucket);
    const nextHasMore = capped.evicted
      ? true
      : (opts.hasMore ?? s.hasMore[sessionId] ?? false);
    return {
      bySession: { ...s.bySession, [sessionId]: capped.bucket },
      orderedSeqs: { ...s.orderedSeqs, [sessionId]: capped.seqs },
      latestSeq: { ...s.latestSeq, [sessionId]: latest },
      hasMore: { ...s.hasMore, [sessionId]: nextHasMore },
      archivedUntil: {
        ...s.archivedUntil,
        [sessionId]: opts.archivedUntil ?? s.archivedUntil[sessionId] ?? 0,
      },
      backfilled: {
        ...s.backfilled,
        [sessionId]: opts.backfilled ?? s.backfilled[sessionId] ?? 0,
      },
      lastError: { ...s.lastError, [sessionId]: '' },
    };
  }),

  applyFrame: (sessionId, frame) => set((s) => {
    const prevBucket = s.bySession[sessionId] ?? {};
    const prevLatest = s.latestSeq[sessionId] ?? 0;

    switch (frame.op) {
      case 'snapshot': {
        let bucket: SessionBucket = { ...prevBucket };
        for (const item of frame.items ?? []) {
          if (!item || typeof item.seq !== 'number') continue;
          bucket = upsert(bucket, item);
        }
        const capped = capBucket(bucket);
        const maxInBucket = capped.seqs.length ? capped.seqs[capped.seqs.length - 1] : 0;
        const latest = Math.max(prevLatest, frame.latest_seq ?? 0, maxInBucket);
        return {
          bySession: { ...s.bySession, [sessionId]: capped.bucket },
          orderedSeqs: { ...s.orderedSeqs, [sessionId]: capped.seqs },
          latestSeq: { ...s.latestSeq, [sessionId]: latest },
          hasMore: {
            ...s.hasMore,
            // 增量 snapshot 的 has_more 只代表“snapshot 内没有更多”，
            // 不能覆盖首屏 REST 已经拿到的更早分页标记；若发生淘汰也必须标 true。
            [sessionId]: Boolean(
              capped.evicted || s.hasMore[sessionId] || frame.has_more_before || frame.has_more,
            ),
          },
          archivedUntil: {
            ...s.archivedUntil,
            [sessionId]: frame.archived_until_seq ?? s.archivedUntil[sessionId] ?? 0,
          },
        };
      }
      case 'append':
      case 'patch':
      case 'finish': {
        const item = frame.item;
        if (!item || typeof item.seq !== 'number') return s;
        const existed = Boolean(prevBucket[item.seq]);
        const nextBucket = upsert(prevBucket, item);
        const prevSeqs = s.orderedSeqs[sessionId];
        let nextSeqs = existed && prevSeqs ? prevSeqs : insertSeqSorted(prevSeqs, item.seq);
        let finalBucket = nextBucket;
        let evicted = false;
        if (nextSeqs.length > MAX_ITEMS_PER_SESSION) {
          const capped = capBucket(nextBucket);
          finalBucket = capped.bucket;
          nextSeqs = capped.seqs;
          evicted = capped.evicted;
        }
        return {
          bySession: { ...s.bySession, [sessionId]: finalBucket },
          orderedSeqs: { ...s.orderedSeqs, [sessionId]: nextSeqs },
          latestSeq: { ...s.latestSeq, [sessionId]: Math.max(prevLatest, item.seq) },
          ...(evicted ? { hasMore: { ...s.hasMore, [sessionId]: true } } : {}),
        };
      }
      case 'chunk': {
        const prev = prevBucket[frame.seq];
        // 没占位就来的增量直接丢弃：它会随 snapshot 一起补齐，不能凭空造条目
        if (!prev) return s;
        const text = typeof prev.content === 'string' ? prev.content : '';
        // O(1) 仅更新目标 seq 引用，orderedSeqs 保持不变
        const nextBucket: SessionBucket = {
          ...prevBucket,
          [frame.seq]: { ...prev, content: text + (frame.delta ?? '') },
        };
        return { bySession: { ...s.bySession, [sessionId]: nextBucket } };
      }
      default:
        return s;
    }
  }),

  setLink: (sessionId, link, error, retryCount) => set((s) => ({
    link: { ...s.link, [sessionId]: link },
    lastError: { ...s.lastError, [sessionId]: error ?? (link === 'live' ? '' : s.lastError[sessionId] ?? '') },
    retryCount: {
      ...s.retryCount,
      [sessionId]: typeof retryCount === 'number'
        ? retryCount
        : (link === 'live' ? 0 : s.retryCount[sessionId] ?? 0),
    },
  })),

  pushLocalNotice: (sessionId, notice) => set((s) => {
    if (!sessionId || !notice.text) return s;
    const prev = s.localNotices[sessionId] ?? [];
    const entry: LocalTimelineNotice = {
      id: notice.id ?? `ln_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      kind: notice.kind,
      text: notice.text,
      ts: notice.ts ?? new Date().toISOString(),
      ...(notice.retryMessage ? { retryMessage: notice.retryMessage } : {}),
    };
    const next = [...prev, entry].slice(-20);
    return { localNotices: { ...s.localNotices, [sessionId]: next } };
  }),

  dismissLocalNotice: (sessionId, id) => set((s) => {
    const prev = s.localNotices[sessionId];
    if (!prev) return s;
    return { localNotices: { ...s.localNotices, [sessionId]: prev.filter((n) => n.id !== id) } };
  }),

  clearLocalNotices: (sessionId) => set((s) => {
    if (!s.localNotices[sessionId]) return s;
    const { [sessionId]: _, ...rest } = s.localNotices;
    return { localNotices: rest };
  }),

  retry: (sessionId) => set((s) => ({
    retryTick: { ...s.retryTick, [sessionId]: (s.retryTick[sessionId] ?? 0) + 1 },
    retryCount: { ...s.retryCount, [sessionId]: 0 },
    lastError: { ...s.lastError, [sessionId]: '' },
    link: { ...s.link, [sessionId]: 'loading' },
  })),

  reset: (sessionId) => set((s) => {
    if (!sessionId) {
      return {
        bySession: {}, orderedSeqs: {}, latestSeq: {}, hasMore: {}, archivedUntil: {},
        link: {}, lastError: {}, backfilled: {}, retryTick: {}, retryCount: {}, localNotices: {},
      };
    }
    const { [sessionId]: _d, ...rest } = s.bySession;
    const { [sessionId]: _o, ...ordered } = s.orderedSeqs;
    const { [sessionId]: _l, ...latest } = s.latestSeq;
    const { [sessionId]: _h, ...hasMore } = s.hasMore;
    const { [sessionId]: _a, ...arch } = s.archivedUntil;
    const { [sessionId]: _k, ...link } = s.link;
    const { [sessionId]: _e, ...lastError } = s.lastError;
    const { [sessionId]: _b, ...backfilled } = s.backfilled;
    const { [sessionId]: _t, ...retryTick } = s.retryTick;
    const { [sessionId]: _rc, ...retryCount } = s.retryCount;
    const { [sessionId]: _n, ...localNotices } = s.localNotices;
    return {
      bySession: rest, orderedSeqs: ordered, latestSeq: latest, hasMore, archivedUntil: arch,
      link, lastError, backfilled, retryTick, retryCount, localNotices,
    };
  }),
}));
