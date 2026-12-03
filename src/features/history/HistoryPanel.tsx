import { useMemo, type RefObject } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import {
  Crop, Diamond, Group, History, Import, Move, PenLine, Scissors, SlidersHorizontal,
  Sparkles, Trash2, Volume2, X,
} from 'lucide-react';
import type { Timeline } from '@/types/timeline';
import { useHistoryStore } from '@/stores/historyStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { formatTimeShort } from '@/lib/utils';
import { AnchoredPortal } from '@/components/ui/AnchoredPortal';
import { historyIconKey, historyLabel, relativeTime } from './labels';

interface HistoryPanelProps {
  open: boolean;
  onClose: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
}

const ICONS: Record<string, typeof History> = {
  import: Import,
  trash: Trash2,
  scissors: Scissors,
  trim: Crop,
  move: Move,
  group: Group,
  volume: Volume2,
  sliders: SlidersHorizontal,
  keyframe: Diamond,
  agent: Sparkles,
  edit: PenLine,
};

/** 时间线小结：轨道数 / 片段数 / 时长 */
function summarize(timeline: Timeline | null): { tracks: number; clips: number; duration: string } {
  const tracks = timeline?.tracks?.length ?? 0;
  let clips = 0;
  for (const track of timeline?.tracks ?? []) clips += track.clips.length;
  return { tracks, clips, duration: formatTimeShort(timeline?.duration_sec ?? 0) };
}

function Icon({ label }: { label: string }) {
  useTranslation();
  const Component = ICONS[historyIconKey(label)] ?? History;
  return <Component className="w-3.5 h-3.5 shrink-0 text-on-surface-variant/70" />;
}

/**
 * 历史面板（O3 + WP-0.2 Portal 防裁切）。
 */
export function HistoryPanel({ open, onClose, anchorRef }: HistoryPanelProps) {
  useTranslation();
  const undoStack = useHistoryStore((s) => s.undoStack);
  const redoStack = useHistoryStore((s) => s.redoStack);
  const timeline = useTimelineStore((s) => s.timeline);
  const clear = useHistoryStore((s) => s.clear);

  const current = useMemo(() => summarize(timeline), [timeline]);
  const undoRows = useMemo(
    () => undoStack.map((entry, i) => ({ entry, index: i })).reverse(),
    [undoStack],
  );

  const handleJump = (index: number) => {
    useHistoryStore.getState().jumpTo(index);
  };

  const handleRedoTo = (index: number) => {
    useHistoryStore.getState().redoTo(index);
  };

  return (
    <AnchoredPortal
      open={open}
      onClose={onClose}
      anchorRef={anchorRef}
      align="left"
      width={320}
      estimatedHeight={380}
      scrimTestId="history-scrim"
      ariaLabel={i18nT('feat_history.k_19e0e3f3')}
      testId="history-panel"
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-outline-variant/30">
        <span className="text-label font-medium text-on-surface-variant uppercase tracking-wide">
          {i18nT('feat_history.k_13561e2d')}{undoStack.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => clear()}
            disabled={undoStack.length === 0 && redoStack.length === 0}
            className="text-caption px-1.5 py-0.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface
              disabled:opacity-30 transition-colors cursor-pointer"
          >
            {i18nT('common.clear')} </button>
          <button
            onClick={onClose}
            aria-label={i18nT('feat_history.k_79789e82')}
            className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="max-h-[320px] overflow-y-auto p-1.5 space-y-0.5">
        {/* 当前状态 */}
        <div
          data-testid="history-current"
          className="flex items-center gap-2 px-2 py-1.5 rounded-cw-sm bg-primary/10 border border-primary/30"
        >
          <History className="w-3.5 h-3.5 shrink-0 text-primary" />
          <span className="text-label-sm text-on-surface flex-1">{i18nT('feat_history.k_045859e7')}</span>
          <span className="text-caption text-on-surface-variant/70 font-mono shrink-0">
            {current.tracks} {i18nT('export.k_4e83cae9')} {current.clips} {i18nT('feat_history.k_6b55f494')} {current.duration}
          </span>
        </div>

        {/* 可重做（跳到旧状态后仍能回来） */}
        {redoStack.length > 0 && (
          <div className="pt-1">
            <div className="px-2 pb-0.5 text-caption text-on-surface-variant/60 uppercase tracking-wide">
              {i18nT('feat_history.k_8a990924')}{redoStack.length})
            </div>
            {redoStack.map((entry, i) => ({ entry, index: i })).reverse().map(({ entry, index }) => {
              const info = summarize(entry.timeline);
              return (
                <button
                  key={`redo-${index}`}
                  onClick={() => handleRedoTo(index)}
                  data-testid={`history-redo-${index}`}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-cw-sm text-left
                    hover:bg-surface transition-colors cursor-pointer opacity-80"
                >
                  <Icon label={entry.label} />
                  <span className="text-label-sm text-on-surface truncate flex-1">
                    {historyLabel(entry.label)}
                  </span>
                  <span className="text-caption text-on-surface-variant/60 font-mono shrink-0">
                    {info.clips} {i18nT('feat_history.k_70a1195f')} </span>
                </button>
              );
            })}
          </div>
        )}

        {/* 撤销列表 */}
        <div className="pt-1">
          {undoRows.length === 0 && (
            <p className="text-caption text-on-surface-variant text-center py-3">{i18nT('feat_history.k_482a16ec')}</p>
          )}
          {undoRows.map(({ entry, index }) => {
            const info = summarize(entry.timeline);
            const selected = entry.selection?.clipIds?.length ?? 0;
            const isNext = index === undoStack.length - 1;
            return (
              <button
                key={`undo-${index}`}
                onClick={() => handleJump(index)}
                data-testid={`history-undo-${index}`}
                title={isNext ? i18nT('feat_history.k_57f4fd61') : i18nT('feat_history.k_6dd5a7d9')}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-cw-sm text-left transition-colors cursor-pointer
                  ${isNext ? 'bg-surface-container hover:bg-surface' : 'hover:bg-surface'}`}
              >
                <span className="font-mono text-caption text-on-surface-variant/50 w-6 shrink-0 text-right">
                  {undoStack.length - index}
                </span>
                <Icon label={entry.label} />
                <span className="text-label-sm text-on-surface truncate flex-1">
                  {historyLabel(entry.label)}
                </span>
                {selected > 0 && (
                  <span className="text-caption text-on-surface-variant/60 shrink-0">
                    {i18nT('admin_preprocess.k_a85b0e89')} {selected}
                  </span>
                )}
                <span className="text-caption text-on-surface-variant/60 font-mono shrink-0">
                  {info.clips} {i18nT('feat_history.k_70a1195f')} </span>
                <span className="text-caption text-on-surface-variant/50 font-mono shrink-0 w-14 text-right">
                  {relativeTime(entry.timestamp)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-3 py-1.5 border-t border-outline-variant/30 text-caption text-on-surface-variant/60">
        {i18nT('feat_history.k_71002171')} </div>
    </AnchoredPortal>
  );
}
