import { usePreviewPerfStore } from './perf';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { usePlaybackStatsStore } from './playbackStats';
import { useSettingsStore } from '@/stores/settingsStore';

function ms(value: number): string {
  return `${value.toFixed(2)} ms`;
}

function bytes(value: number): string {
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
}

function Row({ label, value, hint }: { label: string; value: string; hint?: string }) {
  useTranslation();
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-caption text-on-surface-variant/70">{label}</span>
      <span className="text-caption font-mono text-on-surface">
        {value}
        {hint && <span className="text-on-surface-variant/50"> {hint}</span>}
      </span>
    </div>
  );
}

/**
 * 预览性能诊断面板（O6）。
 *
 * 读数来自 `previewPerf`（每帧采样 + 250ms 节流推送），全部本地计算、不上报。
 * 拖动播放头时应重点看：`总耗时` 越低越好、`缓存命中率` 越高越好，
 * 以及 `绘制帧率` 是否接近显示器刷新率。
 */
export function PreviewPerfOverlay() {
  useTranslation();
  const enabled = useSettingsStore((s) => s.showPerfPanel);
  const snapshot = usePreviewPerfStore((s) => s.snapshot);
  const playback = usePlaybackStatsStore((s) => s.stats);
  if (!enabled) return null;

  const { cache } = snapshot;
  const resolveShare = snapshot.avgTotalMs > 0
    ? Math.round((snapshot.avgResolveMs / snapshot.avgTotalMs) * 100)
    : 0;
  const dropShare = playback.presentedFrames + playback.droppedFrames > 0
    ? Math.round((playback.droppedFrames / (playback.presentedFrames + playback.droppedFrames)) * 100)
    : 0;

  return (
    <div
      data-testid="preview-perf-overlay"
      className="absolute left-2 top-2 z-30 w-[228px] rounded-cw-md border border-outline-variant/40
        bg-surface-dim/85 backdrop-blur px-2.5 py-2 space-y-0.5 pointer-events-none"
    >
      <div className="flex items-center justify-between pb-0.5">
        <span className="text-caption font-medium text-on-surface uppercase tracking-wide">{i18nT('feat_preview.k_d5228ef6')}</span>
        <span className="text-caption font-mono text-on-surface-variant/60">
          {snapshot.frames} {i18nT('feat_preview.k_f10c9605')} </span>
      </div>
      <Row label={i18nT('feat_preview.k_2db420d1')} value={ms(snapshot.avgTotalMs)} hint={`p95 ${snapshot.p95TotalMs.toFixed(1)}`} />
      <Row label={i18nT('feat_preview.k_ce574a83')} value={ms(snapshot.avgResolveMs)} hint={`${resolveShare}%`} />
      <Row label={i18nT('feat_preview.k_fc34fe17')} value={ms(snapshot.avgCompositeMs)} />
      <Row label={i18nT('feat_preview.k_51ebe37b')} value={`${snapshot.fps.toFixed(0)} fps`} hint={i18nT('feat_preview.k_9d13d532', { v0: snapshot.avgLayers.toFixed(1) })} />
      <div className="pt-1 mt-1 border-t border-outline-variant/30 space-y-0.5">
        <Row label={i18nT('feat_preview.k_c684222f')} value={`${(cache.hitRate * 100).toFixed(0)}%`}
             hint={`${cache.hits}/${cache.hits + cache.misses}`} />
        <Row label={i18nT('feat_preview.k_a3a7d5b0')} value={`${cache.entries}`} hint={i18nT('feat_preview.k_956b162d', { v0: cache.evictions, v1: bytes(cache.approxBytes) })} />
      </div>
      {/* devplan T1.1：播放链路指标——解码路数、已呈现/丢帧、播放头漂移 */}
      <div className="pt-1 mt-1 border-t border-outline-variant/30 space-y-0.5">
        <Row label={i18nT('feat_preview.k_bad38056')} value={`${playback.activeDecodes}/2`}
             hint={playback.frozenCount > 0 ? i18nT('feat_preview.k_e5d1c488', { v0: playback.frozenCount }) : undefined} />
        <Row label={i18nT('feat_preview.k_67212465')} value={i18nT('residual.presentedFramesValue', { v0: playback.presentedFrames })}
             hint={playback.clockRunning ? i18nT('feat_preview.k_5f7e5d57') : i18nT('feat_preview.k_6d97e334')} />
        <Row label={i18nT('feat_preview.k_391bbb79')} value={`${playback.droppedFrames}`} hint={`${dropShare}%`} />
        <Row label={i18nT('feat_preview.k_39ca29b1')} value={`${playback.driftMs > 0 ? '+' : ''}${playback.driftMs} ms`} />
      </div>
    </div>
  );
}
