/**
 * AnimationKeyframeSection — WP-3.3 合并 AnimationSection 与 KeyframeEditor：
 * - 模块级缓存后端动画预设（不再每次选片重拉 3 个接口）；
 * - 统一迷你关键帧时间条（独立 ClipPlayheadNeedle 零 60Hz 重绘）；
 * - 支持直接编辑关键帧秒时间戳（自动换算归一化 [0,1]）；
 * - 移除重复的 speed 徽标控件（speed 作为统一属性项，带单独清除按钮）；
 * - BezierCurveEditor 接入 onCommit（pointerup 推送撤销点）。
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Diamond, Plus, Trash2, ChevronLeft, ChevronRight, Wand2, Gauge, X } from 'lucide-react';
import { useTimelineStore } from '@/stores/timelineStore';
import { usePreviewStore } from '@/stores/previewStore';
import { EASING_NAMES, interpolateProperties } from '@/features/timeline/engine/easing';
import { animationApi } from '@/services/api';
import { BezierCurveEditor } from '../BezierCurveEditor';
import {
  ANIMATION_PRESETS, presetKeyframes, backendPresetsToPresets, animationCategoryLabel,
  type AnimationCategory, type AnimationPreset, type BackendAnimationDef,
} from '../animationPresets';
import { CollapsibleSection } from '../controls/CollapsibleSection';
import { NumericField } from '../controls/NumericField';
import {
  KEYFRAME_PROP_RANGES, pushHistoryCoalesced, safeKeyframes, shortPropLabel,
} from '../historyBridge';
import type { Clip } from '@/types/timeline';

/** 模块级后端预设缓存：整个会话只请求一次，避免每次切片段重发 3 个请求。 */
let cachedPresets: AnimationPreset[] | null = null;
let presetLoadPromise: Promise<AnimationPreset[] | null> | null = null;

function loadBackendPresetsOnce(): Promise<AnimationPreset[] | null> {
  if (cachedPresets) return Promise.resolve(cachedPresets);
  if (presetLoadPromise) return presetLoadPromise;
  presetLoadPromise = (async () => {
    try {
      if (
        typeof animationApi?.list !== 'function'
        || typeof animationApi?.onscreen !== 'function'
        || typeof animationApi?.transitions !== 'function'
      ) {
        return null;
      }
      const [list, onscreen, transitions] = await Promise.all([
        animationApi.list(),
        animationApi.onscreen(),
        animationApi.transitions(),
      ]);
      const mapped = backendPresetsToPresets(
        [...(list ?? []), ...(onscreen ?? []), ...(transitions ?? [])] as unknown as BackendAnimationDef[],
      );
      if (mapped.length > 0) {
        cachedPresets = mapped;
        return mapped;
      }
      return null;
    } catch {
      return null;
    } finally {
      presetLoadPromise = null;
    }
  })();
  return presetLoadPromise;
}

/** 仅测试重置用 */
export function resetAnimationPresetCache(): void {
  cachedPresets = null;
  presetLoadPromise = null;
}

/** WP-2.1 独立高频播放头指针叶子，避免父级 60Hz 重绘。 */
function ClipPlayheadNeedle({ startSec, durationSec }: { startSec: number; durationSec: number }) {
  const pausedTimeSec = usePreviewStore((s) => (s.isPlaying ? -1 : s.currentTimeSec));
  const currentTimeSec = pausedTimeSec < 0 ? usePreviewStore.getState().currentTimeSec : pausedTimeSec;
  if (currentTimeSec < startSec || currentTimeSec > startSec + durationSec) return null;
  const localT = durationSec > 0 ? Math.min(1, Math.max(0, (currentTimeSec - startSec) / durationSec)) : 0;
  return <span className="absolute top-0 bottom-0 w-px bg-playhead z-10" style={{ left: `${localT * 100}%` }} />;
}

export function AnimationKeyframeSection({ clip }: { clip: Clip }) {
  useTranslation();
  const updateClip = useTimelineStore((s) => s.updateClip);
  const addKeyframe = useTimelineStore((s) => s.addKeyframe);
  const removeKeyframe = useTimelineStore((s) => s.removeKeyframe);
  const updateKeyframe = useTimelineStore((s) => s.updateKeyframe);
  const setCurrentTime = usePreviewStore((s) => s.setCurrentTime);
  // 播放中冻结，避免 60Hz 重绘整个关键帧面板；暂停/拖动时精确响应
  const pausedTimeSec = usePreviewStore((s) => (s.isPlaying ? -1 : s.currentTimeSec));
  const currentTimeSec = pausedTimeSec < 0 ? usePreviewStore.getState().currentTimeSec : pausedTimeSec;

  const [activeCat, setActiveCat] = useState<AnimationCategory>('入场');
  const [presets, setPresets] = useState<AnimationPreset[]>(() => cachedPresets ?? ANIMATION_PRESETS);
  const [presetSource, setPresetSource] = useState<'backend' | 'static'>(() => (cachedPresets ? 'backend' : 'static'));

  useEffect(() => {
    if (cachedPresets) {
      setPresets(cachedPresets);
      setPresetSource('backend');
      return;
    }
    let alive = true;
    void loadBackendPresetsOnce().then((mapped) => {
      if (alive && mapped) {
        setPresets(mapped);
        setPresetSource('backend');
      }
    });
    return () => { alive = false; };
  }, []);

  const kfs = safeKeyframes(clip);
  const dur = clip.duration_sec > 0 ? clip.duration_sec : 1;
  const localT = Math.min(1, Math.max(0, (currentTimeSec - clip.start_sec) / dur));
  const inClip = currentTimeSec >= clip.start_sec && currentTimeSec <= clip.start_sec + clip.duration_sec;

  const pushAnimHistory = () => pushHistoryCoalesced(clip.id, 'animation');
  const pushKfHistory = () => pushHistoryCoalesced(clip.id, 'keyframe');

  const applyPreset = (presetId: string) => {
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    pushAnimHistory();
    const presetKfs = presetKeyframes(preset);
    const presetTimes = new Set(presetKfs.map((k) => k.time));
    const kept = kfs.filter((k) => !presetTimes.has(k.time));
    updateClip(clip.id, { keyframes: [...kept, ...presetKfs].sort((a, b) => a.time - b.time) });
  };

  const liveProps = interpolateProperties(kfs, localT);
  const snapshotProps: Record<string, number> = Object.keys(liveProps).length > 0
    ? liveProps
    : { opacity: clip.opacity };

  const addAtPlayhead = () => {
    if (!inClip) return;
    pushKfHistory();
    addKeyframe(clip.id, Math.round(localT * 1000) / 1000, snapshotProps);
  };

  const addSpeedAtPlayhead = () => {
    if (!inClip) return;
    pushKfHistory();
    const cur = interpolateProperties(kfs, localT);
    const speedVal = cur.speed ?? clip.speed;
    addKeyframe(clip.id, Math.round(localT * 1000) / 1000, { speed: speedVal });
  };

  const removePropAt = (time: number, prop: string) => {
    pushKfHistory();
    const next = kfs
      .map((k) => {
        if (Math.abs(k.time - time) >= 0.001) return k;
        const copy = { ...k.properties };
        delete copy[prop];
        return { ...k, properties: copy };
      })
      .filter((k) => Object.keys(k.properties).length > 0);
    updateClip(clip.id, { keyframes: next });
  };

  const moveKeyframeTimeSec = (oldNormTime: number, nextSec: number) => {
    const clampedSec = Math.min(dur, Math.max(0, nextSec));
    const nextNorm = Math.round((clampedSec / dur) * 1000) / 1000;
    if (Math.abs(nextNorm - oldNormTime) < 0.0005) return;
    pushKfHistory();
    const next = kfs
      .map((k) => (Math.abs(k.time - oldNormTime) < 0.001 ? { ...k, time: nextNorm } : k))
      .sort((a, b) => a.time - b.time);
    updateClip(clip.id, { keyframes: next });
  };

  const setEasing = (time: number, easing: string) => {
    pushKfHistory();
    const next = kfs.map((k) => (Math.abs(k.time - time) < 0.001
      ? { ...k, easing, bezier: undefined }
      : k));
    updateClip(clip.id, { keyframes: next });
  };

  const setBezier = (time: number, handles: { x1: number; y1: number; x2: number; y2: number }, commit: boolean) => {
    if (commit) pushKfHistory();
    const next = kfs.map((k) => (Math.abs(k.time - time) < 0.001 ? { ...k, bezier: handles } : k));
    updateClip(clip.id, { keyframes: next });
  };

  const setProperty = (time: number, prop: string, value: number) => {
    const range = KEYFRAME_PROP_RANGES[prop];
    const v = range ? Math.min(range[1], Math.max(range[0], value)) : value;
    pushKfHistory();
    updateKeyframe(clip.id, time, { [prop]: v });
  };

  const curveTarget = useMemo(() => {
    if (kfs.length < 2) return null;
    const sorted = [...kfs].sort((a, b) => a.time - b.time);
    let target = sorted[sorted.length - 1];
    for (let i = 1; i < sorted.length; i += 1) {
      if (localT <= sorted[i].time + 1e-6) { target = sorted[i]; break; }
    }
    const idx = sorted.indexOf(target);
    const prev = sorted[Math.max(0, idx - 1)];
    return {
      time: target.time,
      bezier: target.bezier,
      label: `${(clip.start_sec + prev.time * dur).toFixed(2)}s → ${(clip.start_sec + target.time * dur).toFixed(2)}s`,
    };
  }, [kfs, localT, clip.start_sec, dur]);

  const jumpTo = (dir: 1 | -1) => {
    const times = kfs.map((k) => k.time).sort((a, b) => a - b);
    if (times.length === 0) return;
    const target = dir === 1
      ? times.find((t) => t > localT + 0.001)
      : [...times].reverse().find((t) => t < localT - 0.001);
    if (target !== undefined) setCurrentTime(clip.start_sec + target * dur);
  };

  const seekStrip = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setCurrentTime(clip.start_sec + frac * dur);
  };

  const categories: AnimationCategory[] = ['入场', '出场', '强调', '循环'];
  const visible = presets.filter((p) => p.category === activeCat);

  return (
    <>
      <CollapsibleSection title={i18nT('feat_properties.k_b6b079d5')} icon={<Wand2 className="w-3 h-3" />} sectionKey="animPresets">
        <p className="text-caption text-on-surface-variant/60">
          {presetSource === 'backend' ? i18nT('feat_properties.k_f4219a70', { v0: presets.length }) : i18nT('feat_properties.k_968018a0')}
        </p>
        <div className="flex gap-1">
          {categories.map((c) => (
            <button key={c} type="button" onClick={() => setActiveCat(c)}
              className={`flex-1 px-1.5 py-1 rounded-cw-xs text-label-sm transition-colors cursor-pointer ${
                activeCat === c ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
              }`}>
              {animationCategoryLabel(c)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {visible.length === 0 && (
            <p className="col-span-3 text-center text-caption text-on-surface-variant/50 py-1.5">{i18nT('feat_properties.k_ba8382cb')}</p>
          )}
          {visible.map((p) => (
            <button key={p.id} type="button" onClick={() => applyPreset(p.id)} title={i18nT('feat_properties.k_6503754b', { v0: p.name })}
              className="flex flex-col items-center gap-1 px-1 py-2 rounded-cw-sm bg-surface-container-high border border-outline-variant/20
                hover:border-primary/50 hover:bg-primary/10 transition-all duration-short3 cursor-pointer group">
              <span className="text-body text-on-surface-variant group-hover:text-primary transition-colors">{p.icon}</span>
              <span className="text-caption text-on-surface-variant group-hover:text-on-surface transition-colors truncate max-w-full">{p.name}</span>
            </button>
          ))}
        </div>
      </CollapsibleSection>

      <CollapsibleSection
        title={i18nT('feat_properties.k_eadec5be')}
        icon={<Diamond className="w-3 h-3" />}
        sectionKey="keyframes"
        badge={kfs.length > 0 ? <span className="text-[10px] font-mono text-primary">{kfs.length}</span> : undefined}
      >
        {/* Unified mini keyframe timeline strip */}
        <div>
          <p className="text-caption text-on-surface-variant mb-1">{i18nT('feat_properties.k_b9d805ba')}</p>
          <div
            onClick={seekStrip}
            className="relative h-7 bg-surface rounded-cw-xs border border-outline-variant/30 cursor-pointer overflow-hidden"
          >
            <ClipPlayheadNeedle startSec={clip.start_sec} durationSec={dur} />
            {kfs.map((kf, i) => (
              <span
                key={i}
                className="absolute top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-keyframe-dot border border-black/30 hover:scale-125 transition-transform z-20"
                style={{ left: `${kf.time * 100}%` }}
                title={`${(kf.time * dur).toFixed(2)}s (${kf.time.toFixed(2)})`}
              />
            ))}
            {kfs.length === 0 && (
              <span className="absolute inset-0 flex items-center justify-center text-caption text-on-surface-variant/50">
                {i18nT('feat_properties.k_4106ed00')}
              </span>
            )}
          </div>
        </div>

        {/* Add / Jump / Speed keyframe toolbar */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={addAtPlayhead}
            disabled={!inClip}
            className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-cw-xs
              bg-primary-container text-on-primary-container text-label-sm font-medium
              hover:opacity-90 disabled:opacity-30 transition-opacity cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {inClip ? i18nT('feat_properties.k_2b3789c6', { v0: (localT * dur).toFixed(2) }) : i18nT('feat_properties.k_3ebed21f')}
          </button>
          <button type="button" onClick={() => jumpTo(-1)} disabled={kfs.length === 0}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer"
            title={i18nT('feat_properties.k_c408040f')}>
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => jumpTo(1)} disabled={kfs.length === 0}
            className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer"
            title={i18nT('feat_properties.k_d6100a91')}>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={addSpeedAtPlayhead}
          disabled={!inClip}
          className="w-full flex items-center justify-center gap-1.5 px-2 py-1 rounded-cw-xs
            bg-surface-container text-on-surface-variant text-label-sm font-medium border border-outline-variant/30
            hover:text-primary hover:border-primary/40 disabled:opacity-30 transition-colors cursor-pointer"
          title={i18nT('feat_properties.k_8b5253e8')}
        >
          <Gauge className="w-3.5 h-3.5" />
          {inClip ? i18nT('feat_properties.k_a192e9ec') : i18nT('feat_properties.k_3ebed21f')}
        </button>

        {kfs.length === 0 ? (
          <p className="text-label-sm text-on-surface-variant leading-relaxed">
            {i18nT('feat_properties.k_dbeca7a6')}
          </p>
        ) : (
          <div className="space-y-1.5">
            {kfs.map((kf, i) => {
              const kfSec = kf.time * dur;
              return (
                <div key={`${kf.time}-${i}`} className="rounded-cw-xs bg-surface-container px-2 py-1.5 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCurrentTime(clip.start_sec + kfSec)}
                      className="text-keyframe-dot hover:scale-110 transition-transform cursor-pointer shrink-0"
                      title={i18nT('feat_properties.k_032cfeca')}
                    >
                      <Diamond className="w-3 h-3" />
                    </button>
                    {/* WP-3.3：直接编辑秒时间戳 */}
                    <NumericField
                      value={kfSec}
                      min={0}
                      max={dur}
                      step={0.05}
                      compact
                      suffix="s"
                      title={i18nT('feat_properties.kfTimeSecTitle')}
                      onChange={(sec) => moveKeyframeTimeSec(kf.time, sec)}
                    />
                    <select
                      value={kf.easing ?? 'linear'}
                      onChange={(e) => setEasing(kf.time, e.target.value)}
                      className="flex-1 min-w-0 bg-surface rounded-cw-xs px-1.5 py-0.5 text-caption font-mono text-on-surface-variant
                        outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
                      title={i18nT('feat_properties.k_43c7df04')}
                    >
                      {EASING_NAMES.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    <button
                      type="button"
                      onClick={() => { pushKfHistory(); removeKeyframe(clip.id, kf.time); }}
                      className="p-1 rounded-cw-xs text-on-surface-variant hover:text-error cursor-pointer shrink-0"
                      title={i18nT('feat_properties.k_2effa774')}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>

                  {/* 统一属性值行（去除重复的 speed 徽标，speed 与其他属性共用一份 NumericField） */}
                  {Object.entries(kf.properties).length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap pl-4">
                      {Object.entries(kf.properties).map(([prop, val]) => (
                        <span key={prop} className="inline-flex items-center gap-0.5 text-caption font-mono text-on-surface-variant" title={`${prop} = ${val}`}>
                          <span className="text-[10px] uppercase">{shortPropLabel(prop)}</span>
                          <NumericField
                            value={val}
                            compact
                            step={0.05}
                            min={KEYFRAME_PROP_RANGES[prop]?.[0]}
                            max={KEYFRAME_PROP_RANGES[prop]?.[1]}
                            onChange={(n) => setProperty(kf.time, prop, n)}
                          />
                          {prop === 'speed' && (
                            <button
                              type="button"
                              onClick={() => removePropAt(kf.time, 'speed')}
                              className="p-0.5 rounded text-on-surface-variant/50 hover:text-error cursor-pointer"
                              title={i18nT('feat_properties.k_d5b73fd7')}
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {kfs.length > 1 && curveTarget && (
          <BezierCurveEditor
            value={curveTarget.bezier}
            segmentLabel={curveTarget.label}
            onPreset={(handles) => setBezier(curveTarget.time, handles, true)}
            onChange={(handles) => setBezier(curveTarget.time, handles, false)}
            onCommit={(handles) => setBezier(curveTarget.time, handles, true)}
          />
        )}
      </CollapsibleSection>
    </>
  );
}
