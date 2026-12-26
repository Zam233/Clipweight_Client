import { useEffect, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import type { RefObject } from 'react';
import { useTimelineStore } from '@/stores/timelineStore';
import { usePreviewStore } from '@/stores/previewStore';
import { useOverlayStore } from './overlayStore';
import { buildOverlayPlan } from './mgDomPlan';
import { overlayEligibility } from './overlayEligibility';
import { transformCss, has3D } from './mgLayout';
import { mgParamsOf, mgSpecOf, requiresMgCanvas, resolveElementProps } from '../mgRenderer';
import { asText } from '@/lib/render';
import { computePreviewFrameRect, type FrameRect } from '../frameGeometry';
import { useProjectStore } from '@/stores/projectStore';
import { isMotionSpec3DEnabled } from '@/features/textMotion/rollout';
import { verdictForClip } from './fidelity';

function propsOfElement(el: Record<string, unknown>, local: number): Record<string, unknown> {
  // resolveElementProps returns interpolated numbers; add element static values.
  const f = { unsupportedTypes: [], blockedResources: [], unknownEasings: [], missingSpec: false, unsupportedProps: [], approxProps: [] };
  return { ...el, ...resolveElementProps(el as never, local, f as never) };
}

export function MotionSpecOverlay({ wrapRef }: { wrapRef: RefObject<HTMLDivElement | null> }) {
  useTranslation();
  const timeline = useTimelineStore((s) => s.timeline);
  const projectId = useProjectStore((s) => s.projectId);
  const enabled = isMotionSpec3DEnabled(projectId);
  const playing = usePreviewStore((s) => s.isPlaying);
  // WP-2.1：播放态由 Canvas 接管，禁止订阅 60Hz currentTimeSec
  const t = usePreviewStore((s) => (s.isPlaying ? -1 : s.currentTimeSec));
  const zoom = usePreviewStore((s) => s.zoomLevel);
  const [frame, setFrame] = useState<FrameRect | null>(null);
  const requestOverlay = useOverlayStore((s) => s.requestOverlay);
  const releaseOverlay = useOverlayStore((s) => s.releaseOverlay);
  const generation = useOverlayStore((s) => s.generation);
  const canvasGeneration = useOverlayStore((s) => s.canvasGeneration);
  const stageKey = useRef('');
  const nodeRefs = useRef(new Map<string, HTMLElement>());
  const animsRef = useRef<Array<{ a: Animation; clipId: string; start: number; speed: number; offset: number }>>([]);
  useEffect(() => {
    if (!enabled || !wrapRef.current) return;
    const update = () => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return;
      setFrame(computePreviewFrameRect(rect.width, rect.height, timeline.width, timeline.height, zoom));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [enabled, timeline.width, timeline.height, zoom, wrapRef]);

  const active = useMemo(() => {
    if (!enabled || playing) return [];
    return timeline.tracks
      .filter((tr) => tr.kind === 'text' && !tr.hidden)
      .flatMap((tr) => tr.clips.map((c) => ({ c, tr })))
      .filter(({ c, tr }) => overlayEligibility(c, tr, t, playing).ok)
      .map(({ c }) => c)
      .filter((c) => {
        const spec = mgSpecOf(c.metadata);
        return !!spec && !requiresMgCanvas(spec) && (spec.elements ?? []).some((el) => (el.keyframes ?? []).some(
          (k) => has3D({ ...el, ...(k.properties as Record<string, unknown>), ...k } as Record<string, unknown>),
        ));
      });
  }, [enabled, timeline, t, playing]);

  const clipIds = active.map((c) => c.id).join('|');
  useEffect(() => {
    if (!clipIds) { releaseOverlay(); return () => {}; }
    requestOverlay(clipIds.split('|'));
    return () => releaseOverlay();
  }, [clipIds, requestOverlay, releaseOverlay]);
  const visible = generation > 0 && canvasGeneration >= generation;

  // WAAPI：暂停态只 seek currentTime，不 play；播放态由 Canvas 接管。
  useEffect(() => {
    animsRef.current.forEach(({ a }) => a.cancel());
    animsRef.current = [];
    if (playing || active.length === 0) return () => {};
    for (const clip of active) {
      const spec = mgSpecOf(clip.metadata);
      if (!spec) continue;
      const plan = buildOverlayPlan(spec as never, mgParamsOf(clip.metadata), { width: timeline.width, height: timeline.height, fps: timeline.fps });
      plan.elements.forEach((pe) => {
        const el = nodeRefs.current.get(`${clip.id}-${pe.elementIndex}`);
        if (!el || pe.tag === 'img' || typeof el.animate !== 'function') return;
        const frames = pe.keyframes.map((k) => ({
          offset: k.offset,
          transform: `${pe.baseStyle.transform ?? ''} ${k.transform ?? ''}`.trim(),
          opacity: k.opacity ?? '1',
          ...(k.filter ? { filter: k.filter } : {}),
          ...(k.clipPath ? { clipPath: k.clipPath } : {}),
          ...(k.width ? { width: k.width } : {}),
          ...(k.height ? { height: k.height } : {}),
          ...(k.fontSize ? { fontSize: k.fontSize } : {}),
          ...(k.letterSpacing ? { letterSpacing: k.letterSpacing } : {}),
          ...(k.color ? { color: k.color } : {}),
          ...(k.background ? { background: k.background } : {}),
          ...(k.borderRadius ? { borderRadius: k.borderRadius } : {}),
          easing: 'linear',
        }));
        const a = el.animate(frames as Keyframe[], {
          duration: Math.max(1, pe.durationSec * 1000), fill: 'both', easing: 'linear',
        });
        a.pause();
        animsRef.current.push({ a, clipId: clip.id, start: clip.start_sec, speed: clip.speed, offset: clip.source_offset_sec });
      });
    }
    return () => { animsRef.current.forEach(({ a }) => a.cancel()); animsRef.current = []; };
  }, [clipIds, playing, timeline]);

  useEffect(() => {
    for (const it of animsRef.current) {
      const local = Math.max(0, (t - it.start) * it.speed + it.offset);
      try { it.a.currentTime = local * 1000; } catch { /* disposed */ }
    }
  }, [t, active]);

  if (!frame || active.length === 0) return null;
  const u = frame.fw / timeline.width;
  return (
    <div
      data-testid="mg-overlay"
      style={{
        position: 'absolute', left: frame.fx, top: frame.fy, width: frame.fw, height: frame.fh,
        overflow: 'hidden', pointerEvents: 'none', zIndex: 15, isolation: 'isolate',
        visibility: visible ? 'visible' : 'hidden',
      }}
    >
      <div style={{
        position: 'absolute', top: 8, left: 8, zIndex: 20, pointerEvents: 'none',
        background: 'rgba(14,16,26,.72)', color: '#9fd0ff', borderRadius: 4,
        padding: '2px 6px', fontSize: 11,
      }}>
        CSS3D · {verdictForClip(active[0], 'css3d-pause').approx.length ? i18nT('feat_preview.k_6e7e5f84', { v0: verdictForClip(active[0], 'css3d-pause').approx.join('/') }) : i18nT('feat_preview.k_be955bcc')}
      </div>
      <div style={{ position: 'absolute', left: 0, top: 0, width: timeline.width, height: timeline.height, transformOrigin: '0 0', transform: `scale(${u})` }}>
        {active.map((clip) => {
          const spec = mgSpecOf(clip.metadata);
          const plan = spec ? buildOverlayPlan(spec as never, mgParamsOf(clip.metadata), { width: timeline.width, height: timeline.height, fps: timeline.fps }) : null;
          if (!spec || !plan) return null;
          const local = Math.max(0, (t - clip.start_sec) * clip.speed + clip.source_offset_sec);
          return (
            <div key={clip.id} style={{ position: 'absolute', inset: 0, opacity: clip.opacity }}>
              {plan.elements.map((pe) => {
                const raw = (spec.elements ?? [])[pe.elementIndex] as Record<string, unknown>;
                if (!raw) return null;
                const p = propsOfElement(raw, local);
                const tr = transformCss(p);
                const baseTransform = pe.baseStyle.transform;
                const clipPath = Array.isArray(p.clip_inset) && p.clip_inset.length === 4
                  ? `inset(${Number(p.clip_inset[0] ?? 0)}px ${Number(p.clip_inset[1] ?? 0)}px ${Number(p.clip_inset[2] ?? 0)}px ${Number(p.clip_inset[3] ?? 0)}px)`
                  : undefined;
                const style: React.CSSProperties = {
                  ...(pe.baseStyle as React.CSSProperties),
                  transform: `${baseTransform ?? ''} ${tr}`.trim(),
                  opacity: Math.max(0, Math.min(1, Number(p.opacity ?? raw.opacity ?? 1))),
                  filter: p.blur !== undefined ? `blur(${Number(p.blur)}px)` : undefined,
                  ...(typeof p.width === 'number' && Number.isFinite(p.width) ? { width: `${p.width}px` } : {}),
                  ...(typeof p.height === 'number' && Number.isFinite(p.height) ? { height: `${p.height}px` } : {}),
                  ...(typeof p.font_size === 'number' && Number.isFinite(p.font_size) ? { fontSize: `${p.font_size}px` } : {}),
                  ...(typeof p.letter_spacing === 'number' && Number.isFinite(p.letter_spacing) ? { letterSpacing: `${p.letter_spacing}px` } : {}),
                  ...(clipPath ? { clipPath } : {}),
                };
                const refKey = `${clip.id}-${pe.elementIndex}`;
                const setNodeRef = (el: HTMLElement | null) => {
                  if (el) nodeRefs.current.set(refKey, el);
                  else nodeRefs.current.delete(refKey);
                };
                return pe.tag === 'img'
                  ? <img key={refKey} ref={setNodeRef} src={pe.attrs.src} alt="" style={style} />
                  : <div key={refKey} ref={setNodeRef} style={style}>{pe.text !== undefined ? asText(pe.text) : null}</div>;
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
