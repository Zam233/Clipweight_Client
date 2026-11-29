/**
 * PreviewControls — 监视器底部唯一传输与监控控制条（D1 · WP-3.1）。
 *
 * 彻底收敛原顶栏（EditorToolbar）与预览区重复的播放/逐帧/首尾/时间码控件：
 * - 左侧：分辨率 · 帧率 · 立体声电平表
 * - 中央：首帧 / 退一帧 / 播放·暂停 / 进一帧 / 末帧 + 主 `<TimecodeDisplay showDuration toggleable />`
 * - 右侧：倍速 / 循环 / 音量+静音 / 安全框 / 连续解码 / 性能诊断 / 截图 / 全屏
 */
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import {
  Camera, Gauge, Maximize, Pause, Play, Repeat, Shield,
  SkipBack, SkipForward, StepBack, StepForward, Volume2, VolumeX,
} from 'lucide-react';
import { Slider, Tooltip } from '@/components/ui';
import { usePreviewStore } from '@/stores/previewStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { TimecodeDisplay } from './TimecodeDisplay';
import { AudioLevelMeter, nextPlaybackSpeed } from '../PreviewPanel';

export interface PreviewControlsProps {
  onFullscreen: () => void;
  onSnapshot: () => void;
}

export function PreviewControls({ onFullscreen, onSnapshot }: PreviewControlsProps) {
  useTranslation();
  const width = useTimelineStore((s) => s.timeline.width);
  const height = useTimelineStore((s) => s.timeline.height);
  const fps = useTimelineStore((s) => s.timeline.fps);

  const isPlaying = usePreviewStore((s) => s.isPlaying);
  const togglePlay = usePreviewStore((s) => s.togglePlay);
  const stepBackward = usePreviewStore((s) => s.stepBackward);
  const stepForward = usePreviewStore((s) => s.stepForward);
  const seekToStart = usePreviewStore((s) => s.seekToStart);
  const seekToEnd = usePreviewStore((s) => s.seekToEnd);
  const playbackSpeed = usePreviewStore((s) => s.playbackSpeed);
  const setPlaybackSpeed = usePreviewStore((s) => s.setPlaybackSpeed);
  const isLooping = usePreviewStore((s) => s.isLooping);
  const toggleLoop = usePreviewStore((s) => s.toggleLoop);
  const volume = usePreviewStore((s) => s.volume);
  const setVolume = usePreviewStore((s) => s.setVolume);
  const isMuted = usePreviewStore((s) => s.isMuted);
  const toggleMute = usePreviewStore((s) => s.toggleMute);
  const showSafeArea = usePreviewStore((s) => s.showSafeArea);
  const toggleSafeArea = usePreviewStore((s) => s.toggleSafeArea);

  const showPerfPanel = useSettingsStore((s) => s.showPerfPanel);
  const continuousPlayback = useSettingsStore((s) => s.previewContinuousPlayback);

  return (
    <div
      data-testid="preview-controls"
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-t border-outline-variant/30 bg-surface-dim shrink-0"
    >
      {/* Left: Canvas info + Stereo meter */}
      <div className="flex items-center gap-2 text-caption text-on-surface-variant font-mono">
        <span className="hidden sm:inline">{width}×{height} · {fps}fps</span>
        <AudioLevelMeter />
      </div>

      {/* Center: Single authoritative Transport + Timecode (D1) */}
      <div className="flex items-center gap-1">
        <Tooltip content={i18nT('feat_timeline.k_77aca0a6')}>
          <button
            type="button"
            onClick={seekToStart}
            aria-label={i18nT('shortcuts.seekStart')}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_80c36b8f')}>
          <button
            type="button"
            onClick={stepBackward}
            aria-label={i18nT('shortcuts.stepBack')}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <StepBack className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? i18nT('admin_mgPreview.k_130448bc') : i18nT('admin_mgPreview.k_21925350')}
          data-testid="preview-play-toggle"
          className="w-8 h-8 rounded-cw-full bg-primary text-on-primary flex items-center justify-center
            hover:scale-105 active:scale-95 transition-transform duration-short3 shadow-md shadow-primary/25 cursor-pointer"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>
        <Tooltip content={i18nT('feat_timeline.k_3495d1cf')}>
          <button
            type="button"
            onClick={stepForward}
            aria-label={i18nT('shortcuts.stepForward')}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <StepForward className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_timeline.k_147d1a97')}>
          <button
            type="button"
            onClick={seekToEnd}
            aria-label={i18nT('shortcuts.seekEnd')}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </Tooltip>

        <TimecodeDisplay
          fps={fps}
          showDuration
          toggleable
          data-testid="preview-timecode"
          title={i18nT('editor.k_574f3367')}
          className="ml-2 font-mono text-caption text-on-surface bg-surface-container px-2.5 py-1 rounded-cw-xs border border-outline-variant/30 tabular-nums"
          currentClassName="text-primary"
          durationClassName="text-on-surface-variant"
        />
      </div>

      {/* Right: Speed / Loop / Volume / Diagnostics / Snapshot / Fullscreen */}
      <div className="flex items-center gap-1">
        <Tooltip content={i18nT('feat_preview.k_f8ef7f2a')}>
          <button
            type="button"
            onClick={() => setPlaybackSpeed(nextPlaybackSpeed(playbackSpeed, [0.5, 1, 1.5, 2]))}
            className="px-1.5 py-0.5 rounded-cw-xs font-mono text-caption text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer min-w-[36px] text-center"
          >
            {playbackSpeed}×
          </button>
        </Tooltip>
        <Tooltip content={isLooping ? i18nT('feat_preview.k_51f1de4d') : i18nT('feat_preview.k_e2e71769')}>
          <button
            type="button"
            onClick={toggleLoop}
            className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${isLooping ? 'text-track-video bg-track-video/10' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <div className="hidden md:flex items-center gap-1">
          <Slider label={i18nT('feat_preview.k_1aa999a5')} min={0} max={1} step={0.05} value={volume} onChange={setVolume} className="min-w-[72px] shrink-0" />
        </div>
        <Tooltip content={isMuted ? i18nT('feat_preview.k_59bc75ca') : i18nT('feat_preview.k_afdbd1dd')}>
          <button
            type="button"
            onClick={toggleMute}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_preview.k_488aa39e')}>
          <button
            type="button"
            onClick={toggleSafeArea}
            className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${showSafeArea ? 'text-snap-guide bg-snap-guide/10' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            <Shield className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={continuousPlayback ? i18nT('feat_preview.k_7614a2cd') : i18nT('feat_preview.k_7655db81')}>
          <button
            type="button"
            onClick={() => useSettingsStore.getState().setPreviewContinuousPlayback(!continuousPlayback)}
            aria-pressed={continuousPlayback}
            aria-label={i18nT('feat_preview.k_77648917')}
            data-testid="preview-continuous-playback"
            className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${continuousPlayback ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            <Play className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_preview.k_24362f7c')}>
          <button
            type="button"
            onClick={() => useSettingsStore.getState().setShowPerfPanel(!showPerfPanel)}
            aria-pressed={showPerfPanel}
            aria-label={i18nT('feat_preview.k_24362f7c')}
            className={`p-1.5 rounded-cw-xs transition-colors cursor-pointer ${showPerfPanel ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface'}`}
          >
            <Gauge className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_preview.k_5b77d456')}>
          <button
            type="button"
            onClick={onSnapshot}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
        <Tooltip content={i18nT('feat_preview.k_93c44f6b')}>
          <button
            type="button"
            onClick={onFullscreen}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
          >
            <Maximize className="w-3.5 h-3.5" />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
