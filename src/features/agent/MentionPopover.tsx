/**
 * Copilot 输入栏 `@` 显式上下文引用弹层（R4-FE-1 · #5）。
 *
 * 性能红线守卫：
 * - 绝不在外层订阅整条 timeline；仅在 `@` 弹层打开时通过 `useTimelineStore.getState().timeline`
 *   按需懒计算候选列表（`@幕` / `@片段` / `@轨道`），保持 `useEditorAiBadge.perf.test.tsx` 0 额外重绘。
 */
import type { RefObject } from 'react';
import { t as i18nT } from '@/i18n';
import { AnchoredPortal } from '@/components/ui/AnchoredPortal';
import { useTimelineStore } from '@/stores/timelineStore';
import { asText } from '@/lib/render';
import type { ContextRefItem } from '@/services/api/requirements';

export type MentionCandidate = ContextRefItem & { meta?: string };

/** 从当前时间线快照懒聚合 `@幕` / `@片段` / `@轨道` 候选实体。 */
export function collectTimelineMentionCandidates(query: string): MentionCandidate[] {
  const tl = useTimelineStore.getState().timeline;
  if (!tl) return [];
  const q = query.trim().toLowerCase();
  const list: MentionCandidate[] = [];

  for (const sc of tl.scenes ?? []) {
    const sid = asText(sc.scene_id);
    if (!sid) continue;
    const label = sc.title ? `${sid} ${asText(sc.title)}` : sid;
    list.push({
      kind: 'scene',
      id: sid,
      label,
      meta: `${Number(sc.start_sec ?? 0).toFixed(1)}–${Number(sc.end_sec ?? 0).toFixed(1)}s`,
    });
  }

  for (const tr of tl.tracks ?? []) {
    const tid = asText(tr.id);
    if (!tid) continue;
    const trLabel = asText(tr.name) || tid;
    list.push({
      kind: 'track',
      id: tid,
      label: trLabel,
      meta: `${asText(tr.kind)} · ${(tr.clips ?? []).length}`,
    });
    for (const c of (tr.clips ?? []).slice(0, 12)) {
      const cid = asText(c.id);
      if (!cid) continue;
      const clipLabel = asText(c.text) || asText(c.asset_id) || cid;
      list.push({
        kind: 'clip',
        id: cid,
        label: clipLabel.slice(0, 32),
        meta: `${asText(tr.kind)} @${Number(c.start_sec ?? 0).toFixed(1)}s`,
      });
    }
  }

  if (!q) return list.slice(0, 12);
  return list
    .filter((item) =>
      item.id.toLowerCase().includes(q)
      || item.label.toLowerCase().includes(q)
      || item.kind.includes(q),
    )
    .slice(0, 12);
}

/** 识别输入文本末尾是否正在输入 `@query` 触发词。 */
export function extractActiveMentionQuery(text: string): { query: string; startIndex: number } | null {
  const m = /(?:^|\s)@([^\s@]{0,24})$/.exec(text);
  if (!m) return null;
  const full = m[0];
  const atOffset = full.lastIndexOf('@');
  const startIndex = m.index + atOffset;
  return { query: m[1] ?? '', startIndex };
}

export function MentionPopover({
  open,
  anchorRef,
  candidates,
  activeIndex,
  onSelect,
  onClose,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  candidates: MentionCandidate[];
  activeIndex: number;
  onSelect: (item: MentionCandidate) => void;
  onClose: () => void;
}) {
  if (!open) return null;

  const kindTag = (kind: ContextRefItem['kind']) => {
    if (kind === 'scene') return i18nT('closeoutR4.mentionScene');
    if (kind === 'clip') return i18nT('closeoutR4.mentionClip');
    return i18nT('closeoutR4.mentionTrack');
  };

  return (
    <AnchoredPortal
      open={open}
      onClose={onClose}
      anchorRef={anchorRef}
      align="left"
      width={280}
      estimatedHeight={220}
      testId="composer-mention-popover"
      ariaLabel={i18nT('closeoutR4.mentionAriaLabel')}
    >
      <div className="p-1.5 space-y-0.5 max-h-56 overflow-y-auto text-caption">
        {candidates.length === 0 ? (
          <p className="px-2 py-2 text-on-surface-variant/70">{i18nT('closeoutR4.mentionEmpty')}</p>
        ) : (
          candidates.map((item, idx) => (
            <button
              key={`${item.kind}:${item.id}`}
              type="button"
              data-testid={`mention-option-${item.kind}-${item.id}`}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(item);
              }}
              className={`flex w-full items-center gap-2 rounded-cw-xs px-2 py-1.5 text-left transition-colors cursor-pointer ${
                idx === activeIndex
                  ? 'bg-primary/15 text-primary'
                  : 'text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <span className="shrink-0 rounded bg-surface-container-high px-1 py-0.5 font-mono text-[10px] text-on-surface-variant">
                {kindTag(item.kind)}
              </span>
              <span className="flex-1 truncate">{asText(item.label)}</span>
              {item.meta && (
                <span className="shrink-0 font-mono text-[10px] text-on-surface-variant/70">
                  {asText(item.meta)}
                </span>
              )}
            </button>
          ))
        )}
      </div>
    </AnchoredPortal>
  );
}
