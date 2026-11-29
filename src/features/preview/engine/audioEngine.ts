/**
 * audioEngine — 音频同步与媒体预缓冲引擎（WP-2.1 拆出，WP-2.2 继续增强）。
 */
import type { Timeline } from '@/types/timeline';
import { activeAudioByAsset, type AudioClipState } from '../audioSync';
import { applyMasterVolume } from '../volume';
import { mediaManager } from '@/services/media/mediaManager';

/** 从时间线构建音频片段索引（含淡入淡出字段供 WP-2.2 包络引擎消费）。 */
export interface ExtendedAudioClipState extends AudioClipState {
  fadeInSec?: number;
  fadeOutSec?: number;
  isVideoEmbedded?: boolean;
}

export function buildAudioClipStates(timeline: Timeline): ExtendedAudioClipState[] {
  const out: ExtendedAudioClipState[] = [];
  for (const track of timeline.tracks) {
    if (track.kind !== 'audio' && track.kind !== 'waveform') continue;
    for (const clip of track.clips) {
      if (clip.enabled === false) continue;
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
      });
    }
  }
  return out;
}

/**
 * 同步当前时刻的音频元素状态（同一 assetId 多个片段只驱动一次，避免后片段 pause 前片段）。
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
    const el = entry?.audioEl ?? entry?.videoEl;
    if (!el) continue;
    const current = active.get(item.assetId) as ExtendedAudioClipState | undefined;
    if (!current) {
      if (!el.paused) el.pause();
      continue;
    }
    const localT = (t - current.start) * current.speed + current.offset;
    const effectiveRate = current.speed * globalSpeed;
    const unsafeRate = effectiveRate <= 0 || effectiveRate < 0.1 || effectiveRate > 16;
    el.volume = applyMasterVolume(current.volume, master);
    el.muted = muted || current.trackMuted || unsafeRate;
    if (!unsafeRate && Math.abs(el.playbackRate - effectiveRate) > 0.01) {
      try { el.playbackRate = effectiveRate; } catch { /* not supported */ }
    }
    if (!playing) {
      if (!el.paused) el.pause();
      continue;
    }
    if (Math.abs(el.currentTime - localT) > 0.08) {
      try { el.currentTime = localT; } catch { /* seek not available */ }
    }
    if (el.paused) {
      mediaManager.attachAnalyser(current.assetId);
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
