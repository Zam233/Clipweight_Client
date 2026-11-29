/**
 * audioEngine — 完整音频预览引擎（WP-2.2 升级）。
 *
 * 能力：
 * 1. 视频轨原声预览：非静音/非隐藏视频轨随播放头同步出声，轨道静音/全局静音立即置零；
 * 2. 0–200% 增益 + `audio_fade_in_sec` / `audio_fade_out_sec` 实时线性包络（通过 WebAudio GainNode）；
 * 3. `el.playbackRate = clip.speed * globalPlaybackSpeed`（倒放/超范围倍速时安全静音避免 80ms 抖动）；
 * 4. 播放期 300ms 节流预热前方 5s 媒体片段。
 */
import type { Timeline } from '@/types/timeline';
import { activeAudioByAsset, type AudioClipState } from '../audioSync';
import { mediaManager } from '@/services/media/mediaManager';
import { clamp } from '@/lib/utils';

export interface ExtendedAudioClipState extends AudioClipState {
  fadeInSec: number;
  fadeOutSec: number;
  isVideoEmbedded: boolean;
}

/** 线性音频淡入淡出包络（0..1）。 */
export function computeAudioFadeGain(
  localSec: number,
  durationSec: number,
  fadeInSec = 0,
  fadeOutSec = 0,
): number {
  if (durationSec <= 0) return 1;
  let gain = 1;
  const fi = Math.max(0, fadeInSec);
  const fo = Math.max(0, fadeOutSec);
  if (fi > 0 && localSec < fi) {
    gain = Math.min(gain, clamp(localSec / fi, 0, 1));
  }
  const remain = durationSec - localSec;
  if (fo > 0 && remain < fo) {
    gain = Math.min(gain, clamp(remain / fo, 0, 1));
  }
  return clamp(gain, 0, 1);
}

/** 从时间线构建音频片段索引（含 audio/waveform 轨与非隐藏 video 轨原声）。 */
export function buildAudioClipStates(timeline: Timeline): ExtendedAudioClipState[] {
  const out: ExtendedAudioClipState[] = [];
  for (const track of timeline.tracks) {
    const isAudioTrack = track.kind === 'audio' || track.kind === 'waveform';
    const isVideoTrack = track.kind === 'video' && !track.hidden;
    if (!isAudioTrack && !isVideoTrack) continue;
    for (const clip of track.clips) {
      if (clip.enabled === false) continue;
      if (!clip.asset_id) continue;
      out.push({
        assetId: clip.asset_id,
        start: clip.start_sec,
        end: clip.start_sec + clip.duration_sec,
        speed: clip.speed,
        volume: clip.volume,
        trackMuted: !!track.muted,
        offset: clip.source_offset_sec,
        fadeInSec: clip.audio_fade_in_sec ?? 0,
        fadeOutSec: clip.audio_fade_out_sec ?? 0,
        isVideoEmbedded: isVideoTrack,
      });
    }
  }
  return out;
}

/**
 * 同步当前时刻的所有音频与视频原声元素（同一 assetId 只驱动一次）。
 */
export function syncAudioClips(
  clips: ExtendedAudioClipState[],
  t: number,
  playing: boolean,
  muted: boolean,
  master: number,
  globalSpeed = 1,
): void {
  const active = activeAudioByAsset(clips, t);
  const done = new Set<string>();
  for (const item of clips) {
    if (done.has(item.assetId)) continue;
    done.add(item.assetId);
    const entry = mediaManager.get(item.assetId);
    const el = item.isVideoEmbedded ? entry?.videoEl : (entry?.audioEl ?? entry?.videoEl);
    if (!el) continue;

    const current = active.get(item.assetId) as ExtendedAudioClipState | undefined;
    if (!current) {
      if (item.isVideoEmbedded) {
        // 视频元素的播放/暂停由解码池管理，非活跃时只需静音
        el.muted = true;
      } else if (!el.paused) {
        el.pause();
      }
      continue;
    }

    const dur = Math.max(0.001, current.end - current.start);
    const localSec = clamp(t - current.start, 0, dur);
    const localT = localSec * current.speed + current.offset;
    const effectiveRate = current.speed * globalSpeed;
    const unsafeRate = effectiveRate <= 0 || effectiveRate < 0.1 || effectiveRate > 16;

    const fade = computeAudioFadeGain(localSec, dur, current.fadeInSec, current.fadeOutSec);
    // 支持 0..200% 增益（clip.volume 0..2 × master 0..1 × fade 0..1）
    const totalGain = clamp(current.volume * master * fade, 0, 2);
    const shouldMute = muted || current.trackMuted || unsafeRate || !playing || totalGain <= 0.0001;

    el.muted = shouldMute;

    if (!shouldMute) {
      const attached = mediaManager.attachAnalyser(current.assetId);
      if (attached && mediaManager.setElementGain(current.assetId, totalGain)) {
        // GainNode 接管 0–200% 增益，元素自身 volume 置 1
        el.volume = 1;
      } else {
        el.volume = clamp(totalGain, 0, 1);
      }
    } else {
      mediaManager.setElementGain(current.assetId, 0);
    }

    if (item.isVideoEmbedded) {
      // 视频元素的 play/pause/seek 由解码池和合成器协调，此处仅同步音频增益/静音
      continue;
    }

    if (!unsafeRate && Math.abs(el.playbackRate - effectiveRate) > 0.01) {
      try { el.playbackRate = effectiveRate; } catch { /* not supported */ }
    }
    if (!playing) {
      if (!el.paused) el.pause();
      continue;
    }
    if (!unsafeRate && Math.abs(el.currentTime - localT) > 0.08) {
      try { el.currentTime = localT; } catch { /* seek not available */ }
    }
    if (el.paused && !unsafeRate) {
      el.play().catch(() => {});
    }
  }
}

/** 预缓冲播放头前方 lookaheadSec 秒内的视频/图片片段，消除跨片段闪白。 */
export function prebufferUpcomingMedia(timeline: Timeline, t: number, lookaheadSec = 5): void {
  const upcoming = new Set<string>();
  for (const track of timeline.tracks) {
    if (track.kind !== 'video' && track.kind !== 'image') continue;
    for (const clip of track.clips) {
      if (clip.enabled === false) continue;
      const end = clip.start_sec + clip.duration_sec;
      if (end > t && clip.start_sec < t + lookaheadSec) upcoming.add(clip.asset_id);
    }
  }
  if (upcoming.size > 0) mediaManager.prebuffer([...upcoming]);
}
