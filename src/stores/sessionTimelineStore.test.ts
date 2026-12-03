import { describe, it, expect, beforeEach } from 'vitest';

import { useSessionTimelineStore } from './sessionTimelineStore';
import type { SessionTimelineFrame, SessionTimelineItem } from '@/features/sessionTimeline/types';

function item(seq: number): SessionTimelineItem {
  return {
    seq,
    type: 'content',
    time: '2026-11-22T12:00:00+08:00',
    state: 'done',
    source: 'requirements',
    ref: null,
    content_ref: null,
    content_inline: `#${seq}`,
    meta: { role: 'assistant' },
  } as SessionTimelineItem;
}

describe('sessionTimelineStore snapshot has_more', () => {
  const sid = 'req_test';
  beforeEach(() => {
    useSessionTimelineStore.getState().reset();
  });

  it('增量 snapshot 不得把首屏的 hasMore 覆盖成 false', () => {
    const store = useSessionTimelineStore.getState();
    store.hydrate(sid, [item(1), item(2)], { hasMore: true, latestSeq: 2 });
    expect(useSessionTimelineStore.getState().hasMore[sid]).toBe(true);

    useSessionTimelineStore.getState().applyFrame(sid, {
      op: 'snapshot',
      items: [],
      has_more: false,
      has_more_before: false,
      latest_seq: 2,
      archived_until_seq: 0,
    } as SessionTimelineFrame);

    expect(useSessionTimelineStore.getState().hasMore[sid]).toBe(true);
  });

  it('has_more_before=true 时保留可向前翻页', () => {
    const store = useSessionTimelineStore.getState();
    store.hydrate(sid, [item(1)], { hasMore: false, latestSeq: 1 });
    useSessionTimelineStore.getState().applyFrame(sid, {
      op: 'snapshot',
      items: [],
      has_more: false,
      has_more_before: true,
      latest_seq: 1,
      archived_until_seq: 0,
    } as SessionTimelineFrame);
    expect(useSessionTimelineStore.getState().hasMore[sid]).toBe(true);
  });

  it('WP-1.2：chunk 增量更新保持 orderedSeqs 引用不变（O(1) 不重排）', () => {
    const store = useSessionTimelineStore.getState();
    store.hydrate(sid, [item(1), item(2)], { hasMore: false, latestSeq: 2 });
    const seqsBefore = useSessionTimelineStore.getState().orderedSeqs[sid];

    useSessionTimelineStore.getState().applyFrame(sid, {
      op: 'chunk',
      seq: 2,
      delta: '追加内容',
    } as SessionTimelineFrame);

    const st = useSessionTimelineStore.getState();
    expect(st.orderedSeqs[sid]).toBe(seqsBefore);
    expect(st.bySession[sid][2].content).toBe('追加内容');
  });

  it('WP-1.2：snapshot 省略 archived_until_seq 时保留已有 archivedUntil', () => {
    const store = useSessionTimelineStore.getState();
    store.hydrate(sid, [item(10)], { latestSeq: 10, archivedUntil: 9 });
    useSessionTimelineStore.getState().applyFrame(sid, {
      op: 'snapshot',
      items: [item(11)],
      latest_seq: 11,
    } as SessionTimelineFrame);
    expect(useSessionTimelineStore.getState().archivedUntil[sid]).toBe(9);
  });
});
