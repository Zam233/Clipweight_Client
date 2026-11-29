/**
 * KeyframeToggleBtn — 属性行旁的秒表打帧按钮（WP-3.3）。
 *
 * 在当前播放头位于片段范围内时，一键为指定属性在播放头位置打关键帧（或更新该时刻的值）。
 */
import { Timer } from 'lucide-react';
import { t as i18nT } from '@/i18n';
import { useTimelineStore } from '@/stores/timelineStore';
import { usePreviewStore } from '@/stores/previewStore';
import { pushHistoryCoalesced, safeKeyframes } from '../historyBridge';
import type { Clip } from '@/types/timeline';

export function KeyframeToggleBtn({
  clip,
  prop,
  value,
}: {
  clip: Clip;
  prop: string;
  value: number;
}) {
  const kfs = safeKeyframes(clip);
  const hasAny = kfs.some((k) => k.properties[prop] !== undefined);

  const toggle = () => {
    const t = usePreviewStore.getState().currentTimeSec;
    const dur = clip.duration_sec > 0 ? clip.duration_sec : 1;
    const rawLocal = (t - clip.start_sec) / dur;
    const localT = Math.round(Math.min(1, Math.max(0, rawLocal)) * 1000) / 1000;
    pushHistoryCoalesced(clip.id, 'keyframe');
    useTimelineStore.getState().addKeyframe(clip.id, localT, { [prop]: value });
  };

  return (
    <button
      type="button"
      onClick={toggle}
      title={i18nT('feat_properties.stopwatchKeyframe', { v0: prop })}
      aria-label={i18nT('feat_properties.stopwatchKeyframe', { v0: prop })}
      data-testid={`kf-stopwatch-${prop}`}
      className={`p-1 rounded-cw-xs transition-colors cursor-pointer shrink-0 ${
        hasAny
          ? 'text-keyframe-dot bg-keyframe-dot/15 hover:bg-keyframe-dot/25'
          : 'text-on-surface-variant/60 hover:text-primary hover:bg-surface-container'
      }`}
    >
      <Timer className="w-3 h-3" />
    </button>
  );
}
