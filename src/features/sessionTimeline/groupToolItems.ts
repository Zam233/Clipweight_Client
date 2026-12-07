import type { SessionTimelineItem } from './types';

export type GroupedTimelineEntry =
  | { kind: 'item'; item: SessionTimelineItem }
  | {
      kind: 'tool-group';
      id: string;
      items: SessionTimelineItem[];
      toolCount: number;
      subagentCount: number;
      skillCount: number;
      hasRunning: boolean;
      latestItem: SessionTimelineItem;
    };

const FOLDABLE_TYPES = new Set(['tool', 'skill', 'subagent']);

function isFoldable(item: SessionTimelineItem): boolean {
  if (!FOLDABLE_TYPES.has(item.type)) return false;
  // 失败/出错条目强制断组显露，绝不折叠隐藏异常
  if (item.state === 'failed') return false;
  if (item.meta && typeof item.meta.error === 'string' && item.meta.error.trim().length > 0) {
    return false;
  }
  return true;
}

/**
 * M2-FE-2：纯视图层连续同类工具/技能/子 Agent 调用折叠分组器。
 *
 * - 连续 >= 2 条正常 `tool / skill / subagent` 条目合并为一个可展开的 `tool-group`；
 * - 单条不折叠；遇到 `failed` / `degradation` / `question` / `approval` / `content` 强制断组；
 * - 不修改底层 `SessionTimelineItem[]`，零副作用，便于 `useMemo` 守住 60 tok/s 性能基线。
 */
export function groupConsecutiveToolItems(
  items: SessionTimelineItem[],
  minGroupSize = 2,
): GroupedTimelineEntry[] {
  const out: GroupedTimelineEntry[] = [];
  let buf: SessionTimelineItem[] = [];

  const flush = () => {
    if (buf.length === 0) return;
    if (buf.length < Math.max(2, minGroupSize)) {
      for (const it of buf) out.push({ kind: 'item', item: it });
    } else {
      let toolCount = 0;
      let subagentCount = 0;
      let skillCount = 0;
      let hasRunning = false;
      for (const it of buf) {
        if (it.type === 'subagent') subagentCount += 1;
        else if (it.type === 'skill' || it.meta?.kind === 'skill') skillCount += 1;
        else toolCount += 1;
        if (it.state === 'streaming') {
          hasRunning = true;
        }
      }
      out.push({
        kind: 'tool-group',
        id: `tg_${buf[0].seq}_${buf[buf.length - 1].seq}`,
        items: buf,
        toolCount,
        subagentCount,
        skillCount,
        hasRunning,
        latestItem: buf[buf.length - 1],
      });
    }
    buf = [];
  };

  for (const item of items) {
    if (isFoldable(item)) {
      buf.push(item);
    } else {
      flush();
      out.push({ kind: 'item', item });
    }
  }
  flush();
  return out;
}
