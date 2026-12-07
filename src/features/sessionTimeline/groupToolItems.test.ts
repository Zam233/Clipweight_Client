import { describe, expect, it } from 'vitest';
import { groupConsecutiveToolItems } from './groupToolItems';
import type { SessionTimelineItem } from './types';

function mk(seq: number, type: SessionTimelineItem['type'], state: SessionTimelineItem['state'] = 'done', meta: Record<string, unknown> = {}): SessionTimelineItem {
  return {
    seq,
    type,
    state,
    content: `${type}_${seq}`,
    source: 'task',
    meta,
  } as SessionTimelineItem;
}

describe('groupConsecutiveToolItems (M2-FE-2)', () => {
  it('folds consecutive normal tool/skill/subagent calls into a single collapsible group', () => {
    const items = [
      mk(1, 'content'),
      mk(2, 'tool'),
      mk(3, 'subagent'),
      mk(4, 'skill'),
      mk(5, 'content'),
    ];
    const grouped = groupConsecutiveToolItems(items, 2);
    expect(grouped).toHaveLength(3);
    expect(grouped[0].kind).toBe('item');
    expect(grouped[1].kind).toBe('tool-group');
    if (grouped[1].kind === 'tool-group') {
      expect(grouped[1].items).toHaveLength(3);
      expect(grouped[1].toolCount).toBe(1);
      expect(grouped[1].subagentCount).toBe(1);
      expect(grouped[1].skillCount).toBe(1);
      expect(grouped[1].hasRunning).toBe(false);
    }
    expect(grouped[2].kind).toBe('item');
  });

  it('breaks folding immediately on failed items or error metadata so failures are never hidden', () => {
    const items = [
      mk(1, 'tool'),
      mk(2, 'tool'),
      mk(3, 'tool', 'failed', { error: 'timeout' }),
      mk(4, 'tool', 'streaming'),
      mk(5, 'tool', 'done'),
    ];
    const grouped = groupConsecutiveToolItems(items, 2);
    expect(grouped.map((g) => g.kind)).toEqual(['tool-group', 'item', 'tool-group']);
    if (grouped[2].kind === 'tool-group') {
      expect(grouped[2].hasRunning).toBe(true);
    }
  });
});
