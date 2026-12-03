/**
 * TimecodeDisplay — 独立高频时间码叶子组件（WP-2.1）。
 *
 * 唯二订阅 `usePreviewStore(s => s.currentTimeSec)` 的 React 叶子之一，
 * 将 60Hz 播放头跳动完全隔离在此 span 内，根除 PreviewPanel / TimelinePanel /
 * EditorToolbar / EditorLayout(StatusBar) 的整树 60Hz 重绘风暴。
 */
import { useState } from 'react';
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { formatTimecode } from '@/lib/utils';
import { secondsToFrame } from '@/lib/mediaTime';

export interface TimecodeDisplayProps {
  /** 覆盖帧率（默认取 timeline.fps / previewStore.fps） */
  fps?: number;
  /** 是否同时显示 `/ 总时长` */
  showDuration?: boolean;
  /** 初始显示模式：timecode (`00:00:00:00`) 或 frames (`123f`) */
  mode?: 'timecode' | 'frames';
  /** 允许点击在时间码与帧号间切换 */
  toggleable?: boolean;
  /** 受控外部切换回调（例如与 StatusBar 的 frames 开关同步） */
  onToggleMode?: () => void;
  /** 外层容器样式 */
  className?: string;
  /** 当前时间码文字样式 */
  currentClassName?: string;
  /** 总时长文字样式 */
  durationClassName?: string;
  title?: string;
  'data-testid'?: string;
}

export function TimecodeDisplay({
  fps: fpsProp,
  showDuration = false,
  mode,
  toggleable = false,
  onToggleMode,
  className = 'font-mono tabular-nums',
  currentClassName,
  durationClassName = 'text-on-surface-variant',
  title,
  'data-testid': testId,
}: TimecodeDisplayProps) {
  const currentTimeSec = usePreviewStore((s) => s.currentTimeSec);
  const storeFps = usePreviewStore((s) => s.fps);
  const durationSec = useTimelineStore((s) => s.timeline.duration_sec);
  const timelineFps = useTimelineStore((s) => s.timeline.fps);
  const [localFrames, setLocalFrames] = useState(mode === 'frames');

  const fps = fpsProp ?? timelineFps ?? storeFps ?? 30;
  const isFrames = mode ? mode === 'frames' : localFrames;

  const curText = isFrames
    ? `${secondsToFrame(currentTimeSec, fps)}f`
    : formatTimecode(currentTimeSec, fps);
  const durText = isFrames
    ? `${secondsToFrame(durationSec, fps)}f`
    : formatTimecode(durationSec, fps);

  const content = (
    <>
      <span className={currentClassName}>{curText}</span>
      {showDuration && (
        <span className={durationClassName}> / {durText}</span>
      )}
    </>
  );

  if (toggleable || onToggleMode) {
    return (
      <button
        type="button"
        onClick={() => {
          if (onToggleMode) onToggleMode();
          else setLocalFrames((v) => !v);
        }}
        title={title}
        data-testid={testId}
        className={`${className} cursor-pointer`}
      >
        {content}
      </button>
    );
  }

  return (
    <span className={className} title={title} data-testid={testId}>
      {content}
    </span>
  );
}
