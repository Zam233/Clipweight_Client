/**
 * MotionSpecSection — WP-3.3 增强：
 * - 补齐 cubic-bezier / steps / spring 缓动参数表单；
 * - 连续点击「+ 添加 keyframe」自动寻找空闲时间点（不再重复撞 duration/2）；
 * - 切换片段或编辑草稿时给出未保存草稿提示；
 * - 合并重复的两套 JSON 面板为单一可切换视图/编辑器；
 * - 保存编译提交时推入撤销栈。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Sparkles, Code2, AlertTriangle } from 'lucide-react';
import { useTimelineStore } from '@/stores/timelineStore';
import { useHistoryStore } from '@/stores/historyStore';
import { useProjectStore } from '@/stores/projectStore';
import { usePreviewStore } from '@/stores/previewStore';
import { motionSpecOf, motionSpecMetaOf } from '@/features/textMotion/adapter';
import { textMotionApi } from '@/services/api/textMotion';
import { isServerFrameEnabled } from '@/features/textMotion/rollout';
import { validateDraftSpec } from '@/features/textMotion/schema';
import {
  addKeyframe, removeKeyframe, updateCameraValue, updateKeyframeEasing,
  updateKeyframeTime, updateKeyframeValue, updatePathPoint, updatePathType,
  updateTrackSegment, removeEffect, addEffect,
} from '@/features/textMotion/draft';
import type { Easing, MotionSpec } from '@/features/textMotion/types';
import { initialAuthorState, isAuthorTerminal, reduceAuthorState } from '@/features/textMotion/authorTask';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import { NumericField } from '../controls/NumericField';
import type { Clip } from '@/types/timeline';

/** 为「+ 添加 keyframe」找一个未被占用的空闲时间点（依次尝试中点、四分位、微步网格）。 */
export function findFreeMotionTime(existingTimes: number[], durationSec: number): number {
  const dur = Math.max(0.2, durationSec || 1);
  const occupied = (t: number) => existingTimes.some((e) => Math.abs(e - t) < 0.02);
  const candidates = [0.5, 0.25, 0.75, 0.1, 0.9, 0.35, 0.65, 0.15, 0.85];
  for (const frac of candidates) {
    const t = Math.round(dur * frac * 100) / 100;
    if (!occupied(t)) return t;
  }
  for (let i = 1; i <= 50; i += 1) {
    const t = Math.round(((dur * i) / 51) * 100) / 100;
    if (!occupied(t)) return t;
  }
  return Math.round(dur * 50) / 100;
}

function normalizeEasingObj(raw: Easing | string | undefined): Easing {
  if (!raw) return { type: 'linear' };
  if (typeof raw === 'string') return { type: 'named', name: raw };
  return raw;
}

function defaultEasingForType(type: Easing['type']): Record<string, unknown> {
  switch (type) {
    case 'cubic-bezier':
      return { type: 'cubic-bezier', x1: 0.42, y1: 0, x2: 0.58, y2: 1 };
    case 'steps':
      return { type: 'steps', count: 4, position: 'end' };
    case 'spring':
      return { type: 'spring', stiffness: 180, damping: 18, mass: 1 };
    case 'named':
      return { type: 'named', name: 'easeInOut' };
    default:
      return { type };
  }
}

export function MotionSpecSection({ clip }: { clip: Clip }) {
  useTranslation();
  const spec = motionSpecOf(clip.metadata);
  const meta = motionSpecMetaOf(clip.metadata);
  const projectId = useProjectStore((s) => s.projectId);

  const [draft, setDraft] = useState<MotionSpec | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState('');
  const [unsavedWarning, setUnsavedWarning] = useState(false);
  const [authorState, setAuthorState] = useState(initialAuthorState);
  const authorStream = useRef<ReturnType<typeof textMotionApi.watchAuthor> | null>(null);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState('');
  const [frameUrl, setFrameUrl] = useState('');
  const [frameBusy, setFrameBusy] = useState(false);
  const [frameError, setFrameError] = useState('');

  const dirtyRef = useRef(false);
  const prevClipIdRef = useRef(clip.id);

  const isDirtyDraft = useMemo(() => {
    if (!spec || !draft) return false;
    return JSON.stringify(spec) !== JSON.stringify(draft);
  }, [spec, draft]);
  dirtyRef.current = isDirtyDraft;

  useEffect(() => {
    const switchedClip = prevClipIdRef.current !== clip.id;
    if (switchedClip) {
      // S12：切换片段时立即关闭旧片段的 author SSE 并重置任务态，防止旧片段回写新片段草稿
      authorStream.current?.close();
      authorStream.current = null;
      setAuthorState(initialAuthorState);
    }
    if (switchedClip && dirtyRef.current) {
      setUnsavedWarning(true);
    } else {
      setUnsavedWarning(false);
    }
    prevClipIdRef.current = clip.id;
    setDraft(spec ? JSON.parse(JSON.stringify(spec)) as MotionSpec : null);
    setSaveError('');
    setSaved('');
    setJsonOpen(false);
    setJsonError('');
  }, [clip.id, meta.hash]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { authorStream.current?.close(); }, []);
  useEffect(() => () => { if (frameUrl) URL.revokeObjectURL(frameUrl); }, [frameUrl]);

  if (!spec) return null;
  const effective = draft ?? spec;
  const errors = validateDraftSpec(effective);
  const canEdit = !busy && Boolean(projectId);
  const frameEnabled = isServerFrameEnabled(projectId);

  const runAuthor = async () => {
    if (!projectId || busy) return;
    const targetClipId = clip.id;
    setAuthorState(reduceAuthorState(initialAuthorState, { type: 'start', taskId: '' }));
    setSaveError('');
    try {
      const start = await textMotionApi.startAuthor({
        clip_id: targetClipId, project_id: projectId,
        text: clip.text ?? '', duration_sec: clip.duration_sec,
        style: (clip.metadata?.style as Record<string, unknown>) ?? {},
      });
      if (prevClipIdRef.current !== targetClipId) return;
      setAuthorState((s) => reduceAuthorState(s, { type: 'start', taskId: start.task_id }));
      authorStream.current?.close();
      authorStream.current = textMotionApi.watchAuthor(
        start.task_id,
        (st) => {
          if (prevClipIdRef.current !== targetClipId) {
            authorStream.current?.close();
            return;
          }
          setAuthorState((s) => reduceAuthorState(s, {
            type: 'progress', seq: st.seq, progress: st.progress,
          }));
          if (st.status === 'succeeded') {
            if (st.spec) setDraft(st.spec as unknown as MotionSpec);
            setAuthorState((s) => reduceAuthorState(s, { type: 'succeed' }));
            authorStream.current?.close();
          } else if (st.status === 'failed' || st.status === 'timed_out' || st.status === 'cancelled') {
            setAuthorState((s) => reduceAuthorState(s, {
              type: st.status === 'timed_out' ? 'timeout' : st.status === 'cancelled' ? 'cancelled' : 'fail',
              error: st.error,
            }));
            authorStream.current?.close();
          }
        },
        () => { /* 重连中由共享 sseStream 退避 */ },
        () => {
          if (prevClipIdRef.current !== targetClipId) return;
          setAuthorState((s) => reduceAuthorState(s, { type: 'fail', error: i18nT('feat_properties.k_35009887') }));
        },
      );
    } catch (e) {
      if (prevClipIdRef.current !== targetClipId) return;
      setAuthorState((s) => reduceAuthorState(s, { type: 'fail', error: e instanceof Error ? e.message : i18nT('feat_properties.k_fcbaaa9e') }));
    }
  };

  const save = async () => {
    if (!projectId || busy) return;
    setBusy(true); setSaveError(''); setSaved('');
    try {
      const base = {
        clip_id: clip.id, base_hash: meta.hash,
        schema_version: 'motion_spec/1', capability_version: '1',
        draft_spec: effective,
      };
      const v = await textMotionApi.validateSpec(base);
      if (!v.ok) throw new Error(v.errors?.[0]?.message || i18nT('feat_properties.k_1c8dcbb2'));
      const compiled = await textMotionApi.compile(base);
      if (!compiled.spec_hash) throw new Error(i18nT('feat_properties.k_27448e82'));
      const committed = await textMotionApi.commit({
        project_id: projectId, clip_id: clip.id, base_hash: meta.hash,
        spec: effective, spec_hash: compiled.spec_hash,
        compiler_version: compiled.compiler_version, fidelity: compiled.fidelity,
      });
      // WP-3.3：提交前推撤销快照，支持 Ctrl+Z 撤销 MotionSpec 修改
      useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, 'motion-spec');
      const ok = useTimelineStore.getState().commitMotionSpecBundle(clip.id, meta.hash, {
        motion_spec: effective,
        motion_spec_hash: committed.spec_hash,
        motion_spec_version: 'motion_spec/1',
        motion_spec_compiler_version: compiled.compiler_version,
        mg_def: compiled.mg_def,
        preview_ops: compiled.preview_ops,
        fidelity: compiled.fidelity,
        text_provider_id: 'motion_spec',
      });
      if (!ok) throw new Error(i18nT('feat_properties.k_8852c156'));
      setSaved(i18nT('feat_properties.k_cdfab96f'));
      setUnsavedWarning(false);
    } catch (e) {
      const err = e as { response?: { status?: number; data?: { detail?: unknown } } };
      if (err.response?.status === 409) setSaveError(i18nT('feat_properties.k_1266d8bb'));
      else setSaveError(e instanceof Error ? e.message : i18nT('settingsPanels.k_40525a73'));
    } finally {
      setBusy(false);
    }
  };

  const grabFrame = async () => {
    if (!projectId || frameBusy) return;
    setFrameBusy(true); setFrameError('');
    try {
      const t = usePreviewStore.getState().currentTimeSec;
      const blob = await textMotionApi.previewFrame({
        project_id: projectId, clip_id: clip.id,
        time_sec: Math.min(clip.start_sec + clip.duration_sec, Math.max(clip.start_sec, t)),
        spec_hash: meta.hash,
      });
      if (frameUrl) URL.revokeObjectURL(frameUrl);
      setFrameUrl(URL.createObjectURL(blob));
    } catch (e) {
      setFrameError(e instanceof Error ? e.message : i18nT('feat_properties.k_12dd0aee'));
    } finally { setFrameBusy(false); }
  };

  const toggleJson = () => {
    if (!jsonOpen) {
      setJsonText(JSON.stringify(effective, null, 2));
      setJsonError('');
    }
    setJsonOpen((v) => !v);
  };

  const applyJson = () => {
    try {
      const parsed = JSON.parse(jsonText) as MotionSpec;
      if (!parsed || parsed.schema !== 'motion_spec/1' || !Array.isArray(parsed.layers)) {
        throw new Error(i18nT('feat_properties.k_fda9e27a'));
      }
      setDraft(parsed);
      setJsonError('');
      setJsonOpen(false);
    } catch (e) {
      setJsonError(e instanceof Error ? e.message : i18nT('feat_properties.k_c18abb43'));
    }
  };

  return (
    <CollapsibleSection
      title={i18nT('feat_properties.k_0b8f2473')}
      icon={<Sparkles className="w-3 h-3" />}
      sectionKey="motionSpec"
      badge={isDirtyDraft ? <span className="rounded-cw-xs bg-warning/15 px-1 text-[10px] text-warning">{i18nT('feat_properties.unsavedDraftBadge')}</span> : undefined}
    >
      {unsavedWarning && (
        <div className="flex items-center gap-1 rounded-cw-xs border border-warning/40 bg-warning/10 px-2 py-1 text-caption text-warning">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>{i18nT('feat_properties.unsavedDraftDiscarded')}</span>
        </div>
      )}

      <Row label="Spec">
        <span className="text-body-sm font-mono text-on-surface truncate">{effective.spec_id || '—'}</span>
      </Row>
      <Row label="Provider">
        <span className="text-body-sm text-on-surface-variant">{meta.provider || '—'}</span>
      </Row>
      <Row label="Hash">
        <span className="text-body-sm font-mono text-on-surface-variant">{meta.hash ? `${meta.hash.slice(0, 8)}…` : i18nT('feat_properties.k_673bded5')}</span>
      </Row>
      <Row label="Fidelity">
        <span className="text-body-sm text-on-surface-variant">{String(clip.metadata?.fidelity ?? 'unsupported')}</span>
      </Row>

      {errors.length > 0 && (
        <div className="rounded-cw-xs border border-error/30 bg-error/10 p-2 text-caption text-error">
          {errors.slice(0, 5).map((e) => (
            <div key={`${e.layerId}:${e.field}:${e.time ?? ''}`}>
              {e.layerId ? `${e.layerId}.` : ''}{e.field}: {e.message}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        {effective.layers.map((layer) => (
          <div key={layer.id} className="rounded-cw-xs bg-surface-container/60 px-2 py-1.5 space-y-1">
            <div className="flex items-center justify-between text-caption">
              <span className="font-mono text-on-surface">{layer.id}</span>
              <span className="text-on-surface-variant">{layer.type} · {layer.keyframes?.length ?? 0} kf</span>
            </div>
            {(layer.keyframes ?? []).map((kf, i) => {
              const easingObj = normalizeEasingObj(kf.easing);
              const isLast = i >= (layer.keyframes?.length ?? 0) - 1;
              return (
                <div key={`${layer.id}-${i}`} className="space-y-1 border-t border-outline-variant/15 pt-1">
                  <div className="flex items-center gap-1 text-[10px]">
                    <NumericField
                      value={Number(kf.time)}
                      min={0}
                      max={effective.duration_sec}
                      step={0.05}
                      compact
                      suffix="s"
                      disabled={!canEdit}
                      title={i18nT('feat_properties.k_bf57ae40')}
                      onChange={(v) => setDraft(updateKeyframeTime(effective, layer.id, i, v))}
                    />
                    <span className="text-on-surface-variant">op</span>
                    <NumericField
                      value={Number(kf.opacity ?? 1)}
                      min={0}
                      max={1}
                      step={0.05}
                      compact
                      disabled={!canEdit}
                      onChange={(v) => setDraft(updateKeyframeValue(effective, layer.id, i, 'opacity', v))}
                    />
                    <select
                      value={easingObj.type}
                      disabled={!canEdit || isLast}
                      onChange={(e) => {
                        const nextType = e.target.value as Easing['type'];
                        setDraft(updateKeyframeEasing(effective, layer.id, i, defaultEasingForType(nextType)));
                      }}
                      title={i18nT('feat_properties.k_b45f8b89')}
                      className="flex-1 min-w-0 bg-surface rounded px-1 py-0.5 text-on-surface disabled:opacity-40"
                    >
                      {['linear', 'named', 'cubic-bezier', 'steps', 'hold', 'spring'].map((e) => (
                        <option key={e} value={e}>{e}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setDraft(removeKeyframe(effective, layer.id, i))}
                      className="text-error disabled:opacity-30 cursor-pointer"
                      title={i18nT('feat_properties.k_9108d1fe')}
                    >
                      ×
                    </button>
                  </div>

                  {/* WP-3.3：补齐 cubic-bezier / steps / spring 参数表单 */}
                  {!isLast && easingObj.type === 'cubic-bezier' && (
                    <div className="flex items-center gap-1 pl-2 text-[10px] text-on-surface-variant flex-wrap">
                      {(['x1', 'y1', 'x2', 'y2'] as const).map((k) => (
                        <label key={k} className="inline-flex items-center gap-0.5">
                          <span>{k}</span>
                          <NumericField
                            value={Number(easingObj[k] ?? (k === 'x1' ? 0.42 : k === 'x2' ? 0.58 : k === 'y2' ? 1 : 0))}
                            min={k.startsWith('x') ? 0 : -2}
                            max={k.startsWith('x') ? 1 : 2}
                            step={0.05}
                            compact
                            disabled={!canEdit}
                            onChange={(v) => setDraft(updateKeyframeEasing(effective, layer.id, i, { ...easingObj, [k]: v }))}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                  {!isLast && easingObj.type === 'steps' && (
                    <div className="flex items-center gap-1.5 pl-2 text-[10px] text-on-surface-variant">
                      <label className="inline-flex items-center gap-0.5">
                        <span>count</span>
                        <NumericField
                          value={Number(easingObj.count ?? 4)}
                          min={1}
                          max={60}
                          step={1}
                          decimals={0}
                          compact
                          disabled={!canEdit}
                          onChange={(v) => setDraft(updateKeyframeEasing(effective, layer.id, i, { ...easingObj, count: Math.max(1, Math.round(v)) }))}
                        />
                      </label>
                      <select
                        value={easingObj.position ?? 'end'}
                        disabled={!canEdit}
                        onChange={(e) => setDraft(updateKeyframeEasing(effective, layer.id, i, { ...easingObj, position: e.target.value }))}
                        className="bg-surface rounded px-1 py-0.5 text-on-surface"
                      >
                        <option value="start">start</option>
                        <option value="end">end</option>
                        <option value="both">both</option>
                      </select>
                    </div>
                  )}
                  {!isLast && easingObj.type === 'spring' && (
                    <div className="flex items-center gap-1 pl-2 text-[10px] text-on-surface-variant flex-wrap">
                      {([
                        ['stiffness', 180, 10],
                        ['damping', 18, 1],
                        ['mass', 1, 0.1],
                      ] as const).map(([k, def, st]) => (
                        <label key={k} className="inline-flex items-center gap-0.5">
                          <span>{k.slice(0, 4)}</span>
                          <NumericField
                            value={Number(easingObj[k] ?? def)}
                            min={0.1}
                            step={st}
                            compact
                            disabled={!canEdit}
                            onChange={(v) => setDraft(updateKeyframeEasing(effective, layer.id, i, { ...easingObj, [k]: v }))}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => {
                const freeTime = findFreeMotionTime(
                  (layer.keyframes ?? []).map((k) => Number(k.time)),
                  effective.duration_sec,
                );
                setDraft(addKeyframe(effective, layer.id, freeTime));
              }}
              className="text-[10px] text-primary disabled:opacity-30 cursor-pointer"
            >
              {i18nT('feat_properties.k_7b002a23')}
            </button>
          </div>
        ))}
      </div>

      {(effective.camera || effective.layers.some((l) => l.motion_path || (l.tracks?.length ?? 0) > 0)) && (
        <div className="space-y-1 rounded-cw-xs bg-surface-container/40 px-2 py-1 text-[10px] text-on-surface-variant">
          {effective.camera && (
            <div className="space-y-1">
              <div>Camera（{effective.camera.keyframes?.length ?? 0} keyframes）</div>
              {(effective.camera.keyframes ?? []).map((kf, i) => (
                <div key={`cam-${i}`} className="flex flex-wrap gap-1">
                  {(['scale', 'x', 'y', 'rotate'] as const).map((key) => (
                    <label key={key} className="flex items-center gap-0.5">
                      <span>{key}</span>
                      <NumericField
                        value={Number(kf[key] ?? (key === 'scale' ? 1 : 0))}
                        step={0.02}
                        compact
                        disabled={!canEdit}
                        onChange={(v) => setDraft(updateCameraValue(effective, i, key, v))}
                      />
                    </label>
                  ))}
                </div>
              ))}
            </div>
          )}
          {effective.layers.filter((l) => l.motion_path || (l.tracks?.length ?? 0) > 0).map((l) => (
            <div key={`adv-${l.id}`} className="space-y-1">
              <div>{l.id}{l.effects?.length ? ` · effects=${l.effects.length}` : ''}</div>
              <div className="flex gap-1">
                <button type="button" disabled={!canEdit}
                  onClick={() => setDraft(addEffect(effective, l.id, { type: 'glow', color: '#ffffff', blur: 14 }))}
                  className="text-[10px] text-primary disabled:opacity-30 cursor-pointer">+ glow</button>
                <button type="button" disabled={!canEdit}
                  onClick={() => setDraft(addEffect(effective, l.id, { type: 'blur', radius: 8 }))}
                  className="text-[10px] text-primary disabled:opacity-30 cursor-pointer">+ blur</button>
              </div>
              {(l.effects ?? []).map((fx, fi) => (
                <div key={`${l.id}-fx-${fi}`} className="flex items-center gap-1">
                  <span>{String((fx as Record<string, unknown>).type ?? 'effect')}</span>
                  <button
                    type="button" disabled={!canEdit}
                    onClick={() => setDraft(removeEffect(effective, l.id, fi))}
                    className="text-error disabled:opacity-30 cursor-pointer"
                    title={i18nT('feat_properties.k_7e89c7c0')}
                  >×</button>
                </div>
              ))}
              {(l.tracks ?? []).map((tr, ti) => (
                <div key={`${l.id}-tr-${ti}`} className="flex flex-wrap items-center gap-1">
                  <span>{tr.property}</span>
                  {(tr.segments ?? []).map((seg, si) => (
                    <span key={si} className="flex items-center gap-0.5">
                      <NumericField
                        value={Number(seg.start)} step={0.05} compact disabled={!canEdit}
                        onChange={(v) => setDraft(updateTrackSegment(effective, l.id, ti, si, 'start', v))}
                        title="segment start"
                      />
                      <span>→</span>
                      <NumericField
                        value={Number(seg.end)} step={0.05} compact disabled={!canEdit}
                        onChange={(v) => setDraft(updateTrackSegment(effective, l.id, ti, si, 'end', v))}
                        title="segment end"
                      />
                    </span>
                  ))}
                </div>
              ))}
              {l.motion_path && (
                <div className="flex flex-wrap items-center gap-1">
                  <span>path</span>
                  <select
                    value={l.motion_path.type} disabled={!canEdit}
                    onChange={(e) => setDraft(updatePathType(effective, l.id, e.target.value))}
                    className="bg-surface rounded px-1 py-0.5 text-on-surface"
                  >
                    {['line', 'polyline', 'cubic-bezier', 'arc', 'circle'].map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                  {(l.motion_path.points ?? []).map((pt, i) => (
                    <span key={`p-${i}`} className="flex gap-0.5">
                      {(['x', 'y'] as const).map((axis) => (
                        <NumericField
                          key={axis} value={Number(pt[axis] ?? 0)} step={0.01} compact disabled={!canEdit}
                          onChange={(v) => setDraft(updatePathPoint(effective, l.id, i, axis, v))}
                          title={`point ${i} ${axis}`}
                        />
                      ))}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <button
          type="button" disabled={!canEdit || authorState.status === 'authoring'}
          onClick={() => void runAuthor()}
          className="px-2 py-1 rounded-cw-xs text-caption bg-surface-container text-on-surface disabled:opacity-40 cursor-pointer"
          title={i18nT('feat_properties.k_d142c82b')}
        >
          {authorState.status === 'authoring' ? i18nT('feat_properties.k_171c83b9', { v0: authorState.progress ?? 0 }) : i18nT('feat_properties.k_72a407db')}
        </button>
        {authorState.status === 'authoring' && (
          <button
            type="button"
            onClick={() => {
              if (authorState.taskId) void textMotionApi.cancelAuthor(authorState.taskId).catch(() => null);
              authorStream.current?.close();
              setAuthorState((s) => reduceAuthorState(s, { type: 'cancelled' }));
            }}
            className="px-2 py-1 rounded-cw-xs text-caption bg-error/10 text-error cursor-pointer"
          >
            {i18nT('common.cancel')}
          </button>
        )}
        {isAuthorTerminal(authorState.status) && (
          <span className="text-caption text-on-surface-variant">
            {authorState.status}{authorState.error ? `: ${authorState.error}` : ''}
          </span>
        )}
        <button
          type="button" disabled={!canEdit || frameBusy || !frameEnabled}
          onClick={() => void grabFrame()}
          className="px-2 py-1 rounded-cw-xs text-caption bg-surface-container text-on-surface disabled:opacity-40 cursor-pointer"
          title={i18nT('feat_properties.k_301fba77')}
        >
          {frameBusy ? i18nT('feat_properties.k_c609a0ba') : i18nT('feat_properties.k_fe4275be')}
        </button>
        <button
          type="button" disabled={!canEdit}
          onClick={() => void save()}
          className="px-2 py-1 rounded-cw-xs text-caption bg-primary/15 text-primary disabled:opacity-40 cursor-pointer"
        >
          {busy ? i18nT('feat_properties.k_ab694106') : i18nT('feat_properties.k_0ed299e7')}
        </button>
        <span className="text-caption text-on-surface-variant">
          {!projectId ? i18nT('feat_properties.k_cff516d0') : saved || i18nT('feat_properties.k_9b7cb4ac')}
        </span>
      </div>

      {saveError && <p className="text-caption text-error">{saveError}</p>}
      {frameError && <p className="text-caption text-error">{frameError}</p>}
      {frameUrl && (
        <div className="rounded-cw-xs overflow-hidden border border-outline-variant/30 bg-black">
          <img src={frameUrl} alt={i18nT('feat_properties.k_5e32ac72')} className="w-full" />
          <p className="px-2 py-1 text-caption text-on-surface-variant">{i18nT('feat_properties.k_0ee591ab')}</p>
        </div>
      )}

      {/* WP-3.3：合并原两套重复 JSON 面板为单一可切换 JSON 查看/编辑器 */}
      <button
        type="button"
        onClick={toggleJson}
        className="inline-flex items-center gap-1 text-caption text-primary hover:underline cursor-pointer"
      >
        <Code2 className="w-3 h-3" />
        {jsonOpen ? i18nT('feat_properties.hideJsonEditor') : i18nT('feat_properties.k_bc524933')}
      </button>
      {jsonOpen && (
        <div className="space-y-1.5">
          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            rows={10}
            className="w-full bg-surface-container rounded-cw-xs p-2 font-mono text-[10px] text-on-surface border border-outline-variant/30 focus:border-primary outline-none"
          />
          {jsonError && <p className="text-caption text-error">{jsonError}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={applyJson} className="text-caption text-primary hover:underline cursor-pointer">
              {i18nT('feat_properties.k_3ac8fd76')}
            </button>
            <button type="button" onClick={() => setJsonOpen(false)} className="text-caption text-on-surface-variant hover:text-on-surface cursor-pointer">
              {i18nT('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </CollapsibleSection>
  );
}
