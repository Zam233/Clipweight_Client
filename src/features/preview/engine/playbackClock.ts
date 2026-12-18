/**
 * playbackClock — 绝对时间锚点播放时钟（WP-2.1 从 PreviewPanel.tsx 拆出）。
 *
 * 规则：
 * - 起播时打 `(墙钟, 时间线, 速度)` 锚点，每帧用绝对差算时间线位置（严禁逐帧累加或截断 dt）；
 * - 外部改时间（拖动/seek/step）或改速度时自动识别并重打锚点；
 * - 仅在 `isPlaying === true` 时运行 rAF，暂停立即停止并清零统计。
 */
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { mediaManager } from '@/services/media/mediaManager';
import { publishPlaybackStats } from '../playbackStats';

function speedOf(st: ReturnType<typeof usePreviewStore.getState>): number {
  return st.shuttleSpeed !== 0 ? st.shuttleSpeed * Math.abs(st.playbackSpeed) : st.playbackSpeed;
}

/** 启动播放时钟循环，返回清理函数。调用方仅在 isPlaying 为 true 时调用。 */
export function startPlaybackClock(): () => void {
  let raf = 0;
  let anchorWall = performance.now();
  let anchorTl = usePreviewStore.getState().currentTimeSec;
  let anchorSpeed = speedOf(usePreviewStore.getState());
  let written = anchorTl;
  const startedWall = anchorWall;
  mediaManager.resetFrameStats();
  let lastPublish = 0;

  const tick = (now: number) => {
    const st = usePreviewStore.getState();
    if (!st.isPlaying) return;
    const speed = speedOf(st);
    // 外部改动：时间被别处写过，或速度变了 → 重新打锚点
    if (Math.abs(st.currentTimeSec - written) > 1e-3 || speed !== anchorSpeed) {
      anchorWall = now;
      anchorTl = st.currentTimeSec;
      anchorSpeed = speed;
      written = st.currentTimeSec;
    }
    // 首次 rAF 的帧时间戳可能早于本帧内创建的 performance.now() 锚点。
    const elapsedSec = Math.max(0, now - anchorWall) / 1000;
    let next = anchorTl + elapsedSec * speed;
    let rewound = false;
    const dur = useTimelineStore.getState().timeline.duration_sec;
    const region = st.loopRegion;
    const looping = st.isLooping;

    if (looping) {
      const lo = Math.min(Math.max(region ? region.start : 0, 0), dur);
      const hi = Math.min(Math.max(region ? region.end : dur, lo + 0.01), dur);
      const span = hi - lo;
      if (span > 0) {
        if (next >= hi) {
          next = lo + ((next - hi) % span);
          rewound = true;
        } else if (next < lo) {
          next = hi - ((lo - next) % span);
          rewound = true;
        }
      }
    } else if (next >= dur) {
      next = dur;
      st.setPlaying(false);
      rewound = true;
    } else if (next < 0) {
      next = 0;
      st.setPlaying(false);
      rewound = true;
    }

    if (rewound) {
      anchorWall = now;
      anchorTl = next;
      anchorSpeed = speed;
    }
    st.setCurrentTime(next);
    written = next;

    // 诊断发布（节流 250ms）
    if (now - lastPublish >= 250) {
      lastPublish = now;
      const fps = usePreviewStore.getState().fps || 30;
      const expected = ((now - startedWall) / 1000) * fps;
      const presented = mediaManager.frameStats().presented;
      const wallTl = anchorTl + (Math.max(0, now - anchorWall) / 1000) * speed;
      publishPlaybackStats({
        clockRunning: true,
        activeDecodes: mediaManager.activeDecodeCount(),
        frozenCount: mediaManager.frozenAssets().length,
        presentedFrames: presented,
        droppedFrames: Math.max(0, Math.round(expected - presented)),
        driftMs: Math.round((next - wallTl) * 1000),
      });
    }

    if (usePreviewStore.getState().isPlaying) {
      raf = requestAnimationFrame(tick);
    }
  };

  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    publishPlaybackStats({ clockRunning: false, driftMs: 0 });
  };
}
