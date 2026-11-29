import { useState, useEffect, useMemo, useRef } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useSelectionStore } from '@/stores/selectionStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useHistoryStore } from '@/stores/historyStore';
import { usePreviewStore } from '@/stores/previewStore';
import { Slider, Badge, Button } from '@/components/ui';
import { Tooltip } from '@/components/ui';
import { TRACK_COLORS } from '@/types/timeline';
import { EASING_NAMES, interpolateProperties } from '@/features/timeline/engine/easing';
import { BezierCurveEditor } from './BezierCurveEditor';
import {
  ANIMATION_PRESETS, presetKeyframes, backendPresetsToPresets, animationCategoryLabel,
  type AnimationCategory, type AnimationPreset, type BackendAnimationDef,
} from './animationPresets';
import { animationApi, personaApi } from '@/services/api';
import { getApiClient } from '@/services/api/client';
import {
  beginCoalesceWindow, endCoalesceWindow, isCoalesceWindowOpen, shouldPush,
} from './historyCoalesce';
import { sectionsForKind } from './sectionsForKind';
import { Slot } from '@/features/plugins/Slot';
import { useProjectStore } from '@/stores/projectStore';
// 不变量 #13：显示模型输出/接口响应的字段一律过 asText，不得直接当子节点渲染
import { asText } from '@/lib/render';
// MG spec 的解析与类型以预览渲染器为唯一来源（不另造一套 TypeScript 类型）
import { mgSpecOf } from '@/features/preview/mgRenderer';
import { motionSpecOf, motionSpecMetaOf } from '@/features/textMotion/adapter';
import { textMotionApi } from '@/services/api/textMotion';
import { textMotionFlags } from '@/features/textMotion/flags';
import { isServerFrameEnabled } from '@/features/textMotion/rollout';
import type { AssetPackSummary } from '@/services/api/textMotion';
import { validateDraftSpec } from '@/features/textMotion/schema';
import { addKeyframe, removeKeyframe, updateCameraValue, updateKeyframeEasing, updateKeyframeTime, updateKeyframeValue, updatePathPoint, updatePathType, updateTrackSegment, removeEffect, addEffect } from '@/features/textMotion/draft';
import type { MotionSpec } from '@/features/textMotion/types';
import { initialAuthorState, isAuthorTerminal, reduceAuthorState } from '@/features/textMotion/authorTask';
import {
  extractCopyableAttributes, filterFieldsForKind,
  useClipAttributeClipboard,
} from './clipAttributeClipboard';
import { toast } from '@/stores/toastStore';
import type { Clip, ClipKind } from '@/types/timeline';
import {
  SlidersHorizontal, Type, Diamond, Plus, Trash2, ChevronLeft, ChevronRight,
  Move, RotateCcw, Wand2, Eye, EyeOff, Shapes, BarChart3, Image as ImageIcon,
  Copy, ClipboardPaste, Gauge, X, Layers2, UnfoldVertical, Sparkles,
} from 'lucide-react';

// Coalesce rapid history pushes (slider drag / number input / typing) into a single
// undo point, scoped PER CLIP so switching clips always opens a fresh window.
// The first push captures the pre-edit state; pushes within the window are skipped
// so one gesture ≠ dozens of undo steps. 合并窗口按片段隔离。
//
// P2-15：显式拖拽边界——按下时开窗、抬起时关窗。旧实现只靠 600ms 滑动窗口，
// 一次长拖拽能落一个点，但「拖完立刻再拖」会被误合并成一个撤销点。
const draggingClipIds = new Set<string>();
let pointerIsDown = false;
/**
 * TL-10（PRD §5C P2）：模块级 `window` 监听在 HMR / 多次模块求值时会被**反复注册**，
 * 旧监听永不卸载 → 一次 pointerup 触发 N 次 endCoalesceWindow。
 * 用 globalThis 上的句柄记录上一次注册的两个监听，重新求值时先摘掉旧的再加新的。
 */
type PointerGuard = { down: () => void; up: () => void };
const POINTER_GUARD_KEY = '__clipwrightPointerGuard';
if (typeof window !== 'undefined') {
  const g = globalThis as unknown as Record<string, PointerGuard | undefined>;
  const prev = g[POINTER_GUARD_KEY];
  if (prev) {
    window.removeEventListener('pointerdown', prev.down, true);
    window.removeEventListener('pointerup', prev.up, true);
    window.removeEventListener('pointercancel', prev.up, true);
    window.removeEventListener('blur', prev.up);
  }
  const onDown = () => { pointerIsDown = true; };
  const onUp = () => {
    pointerIsDown = false;
    for (const id of draggingClipIds) endCoalesceWindow(id);
    draggingClipIds.clear();
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
  window.addEventListener('blur', onUp);
  g[POINTER_GUARD_KEY] = { down: onDown, up: onUp };
}

function pushHistoryCoalesced(clipId: string, label: string) {
  if (!clipId) return;
  if (pointerIsDown && !isCoalesceWindowOpen(clipId)) {
    beginCoalesceWindow(clipId);
    draggingClipIds.add(clipId);
  }
  if (!shouldPush(clipId)) return;
  useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, label);
}

/**
 * TL-11（PRD §5C P2）：`clip.keyframes` 在旧项目/脏数据里可能是 undefined，
 * 直接 `.map`/`.length` 会让属性面板整体崩溃。统一按空数组处理，
 * 与 `AnimationSection` 已有的 `?? []` 口径一致。
 */
function safeKeyframes(clip: { keyframes?: unknown }): NonNullable<Clip['keyframes']> {
  const kfs = (clip as { keyframes?: NonNullable<Clip['keyframes']> }).keyframes;
  return Array.isArray(kfs) ? kfs : [];
}

/**
 * PropertiesPanel — inspects and edits the selected clip's attributes.
 */
/** B11：未声明 payload.kinds 的 props.section 贡献只提示一次，避免刷屏。 */
const _warnedPropKinds = new Set<string>();
function warnUndeclaredPropKinds(id: string): void {
  if (_warnedPropKinds.has(id)) return;
  _warnedPropKinds.add(id);
  console.warn(
    `[plugin] props.section 贡献 ${id} 未声明 payload.kinds —— 已按「不适用」处理；`
    + '请在贡献声明里补 kinds（如 ["video"]）。',
  );
}

type TextStylePack = { id: string; name: string; style: Record<string, unknown> };

function MotionSpecSection({ clip }: { clip: Clip }) {
  useTranslation();
  const spec = motionSpecOf(clip.metadata);
  const projectId = useProjectStore((s) => s.projectId);
  const [draft, setDraft] = useState<MotionSpec | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState('');
  const [authorState, setAuthorState] = useState(initialAuthorState);
  const authorStream = useRef<ReturnType<typeof textMotionApi.watchAuthor> | null>(null);
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState('');
  const [frameUrl, setFrameUrl] = useState('');
  const [frameBusy, setFrameBusy] = useState(false);
  const [frameError, setFrameError] = useState('');
  useEffect(() => {
    setDraft(spec ? JSON.parse(JSON.stringify(spec)) as MotionSpec : null);
    setSaveError('');
    setSaved('');
  }, [clip.id, motionSpecMetaOf(clip.metadata).hash]);
  useEffect(() => () => { authorStream.current?.close(); }, []);
  useEffect(() => () => { if (frameUrl) URL.revokeObjectURL(frameUrl); }, [frameUrl]);
  if (!spec) return null;
  const effective = draft ?? spec;
  const meta = motionSpecMetaOf(clip.metadata);
  const errors = validateDraftSpec(effective);
  const canEdit = !busy && Boolean(projectId);
  const frameEnabled = isServerFrameEnabled(projectId);
  const runAuthor = async () => {
    if (!projectId || busy) return;
    setAuthorState(reduceAuthorState(initialAuthorState, { type: 'start', taskId: '' }));
    setSaveError('');
    try {
      const start = await textMotionApi.startAuthor({
        clip_id: clip.id, project_id: projectId,
        text: clip.text ?? '', duration_sec: clip.duration_sec,
        style: (clip.metadata?.style as Record<string, unknown>) ?? {},
      });
      setAuthorState((s) => reduceAuthorState(s, { type: 'start', taskId: start.task_id }));
      authorStream.current?.close();
      authorStream.current = textMotionApi.watchAuthor(
        start.task_id,
        (st) => {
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
          setAuthorState((s) => reduceAuthorState(s, { type: 'fail', error: i18nT('feat_properties.k_35009887') }));
        },
      );
    } catch (e) {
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

  const openJson = () => {
    setJsonText(JSON.stringify(effective, null, 2));
    setJsonError('');
    setJsonMode(true);
  };
  const applyJson = () => {
    try {
      const parsed = JSON.parse(jsonText) as MotionSpec;
      if (!parsed || parsed.schema !== 'motion_spec/1' || !Array.isArray(parsed.layers)) {
        throw new Error(i18nT('feat_properties.k_fda9e27a'));
      }
      setDraft(parsed);
      setJsonError('');
      setJsonMode(false);
    } catch (e) {
      setJsonError(e instanceof Error ? e.message : i18nT('feat_properties.k_c18abb43'));
    }
  };

  return (
    <Section title={i18nT('feat_properties.k_0b8f2473')} icon={<Sparkles className="w-3 h-3" />}>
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
        <div className="mt-2 rounded-cw-xs border border-error/30 bg-error/10 p-2 text-caption text-error">
          {errors.slice(0, 5).map((e) => (
            <div key={`${e.layerId}:${e.field}:${e.time ?? ''}`}>
              {e.layerId ? `${e.layerId}.` : ''}{e.field}: {e.message}
            </div>
          ))}
        </div>
      )}
      <div className="mt-2 space-y-1">
        {effective.layers.map((layer) => (
          <div key={layer.id} className="rounded-cw-xs bg-surface-container/60 px-2 py-1">
            <div className="flex items-center justify-between text-caption">
              <span className="font-mono text-on-surface">{layer.id}</span>
              <span className="text-on-surface-variant">{layer.type} · {layer.keyframes?.length ?? 0} kf</span>
            </div>
            {(layer.keyframes ?? []).map((kf, i) => (
              <div key={`${layer.id}-${i}`} className="mt-1 flex items-center gap-1 text-[10px]">
                <input
                  type="number" step="0.05" value={Number(kf.time).toFixed(2)}
                  disabled={!canEdit}
                  onChange={(e) => setDraft(updateKeyframeTime(effective, layer.id, i, Number(e.target.value)))}
                  className="w-16 bg-surface-container rounded px-1 py-0.5 text-on-surface"
                  title={i18nT('feat_properties.k_bf57ae40')}
                />
                <span className="text-on-surface-variant">s · opacity</span>
                <input
                  type="number" step="0.05" min={0} max={1} value={Number(kf.opacity ?? 1)}
                  disabled={!canEdit}
                  onChange={(e) => setDraft(updateKeyframeValue(effective, layer.id, i, 'opacity', Number(e.target.value)))}
                  className="w-14 bg-surface-container rounded px-1 py-0.5 text-on-surface"
                />
                <select
                  value={typeof kf.easing === 'string' ? kf.easing : (kf.easing?.type ?? 'linear')}
                  disabled={!canEdit || i >= (layer.keyframes?.length ?? 0) - 1}
                  onChange={(e) => setDraft(updateKeyframeEasing(effective, layer.id, i, { type: e.target.value }))}
                  title={i18nT('feat_properties.k_b45f8b89')}
                  className="bg-surface-container rounded px-1 py-0.5 text-on-surface disabled:opacity-40"
                >
                  {['linear', 'named', 'cubic-bezier', 'steps', 'hold', 'spring'].map((e) => (
                    <option key={e} value={e}>{e}</option>
                  ))}
                </select>
                <button
                  type="button" disabled={!canEdit}
                  onClick={() => setDraft(removeKeyframe(effective, layer.id, i))}
                  className="text-error disabled:opacity-30"
                  title={i18nT('feat_properties.k_9108d1fe')}
                >×</button>
              </div>
            ))}
            <button
              type="button" disabled={!canEdit}
              onClick={() => setDraft(addKeyframe(effective, layer.id, effective.duration_sec / 2))}
              className="mt-1 text-[10px] text-primary disabled:opacity-30"
            >{i18nT('feat_properties.k_7b002a23')}</button>
          </div>
        ))}
      </div>
      {(effective.camera || effective.layers.some((l) => l.motion_path || (l.tracks?.length ?? 0) > 0)) && (
        <div className="mt-2 space-y-1 rounded-cw-xs bg-surface-container/40 px-2 py-1 text-[10px] text-on-surface-variant">
          {effective.camera && (
            <div className="space-y-1">
              <div>Camera（{effective.camera.keyframes?.length ?? 0} keyframes）</div>
              {(effective.camera.keyframes ?? []).map((kf, i) => (
                <div key={`cam-${i}`} className="flex gap-1">
                  {(['scale', 'x', 'y', 'rotate'] as const).map((key) => (
                    <label key={key} className="flex items-center gap-0.5">
                      <span>{key}</span>
                      <input
                        type="number" step="0.02" value={Number(kf[key] ?? (key === 'scale' ? 1 : 0))}
                        disabled={!canEdit}
                        onChange={(e) => setDraft(updateCameraValue(effective, i, key, Number(e.target.value)))}
                        className="w-14 bg-surface-container rounded px-1 py-0.5 text-on-surface"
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
                  className="text-[10px] text-primary disabled:opacity-30">+ glow</button>
                <button type="button" disabled={!canEdit}
                  onClick={() => setDraft(addEffect(effective, l.id, { type: 'blur', radius: 8 }))}
                  className="text-[10px] text-primary disabled:opacity-30">+ blur</button>
              </div>
              {(l.effects ?? []).map((fx, fi) => (
                <div key={`${l.id}-fx-${fi}`} className="flex items-center gap-1">
                  <span>{String((fx as Record<string, unknown>).type ?? 'effect')}</span>
                  <button
                    type="button" disabled={!canEdit}
                    onClick={() => setDraft(removeEffect(effective, l.id, fi))}
                    className="text-error disabled:opacity-30"
                    title={i18nT('feat_properties.k_7e89c7c0')}
                  >×</button>
                </div>
              ))}
              {(l.tracks ?? []).map((tr, ti) => (
                <div key={`${l.id}-tr-${ti}`} className="flex flex-wrap items-center gap-1">
                  <span>{tr.property}</span>
                  {(tr.segments ?? []).map((seg, si) => (
                    <span key={si} className="flex items-center gap-0.5">
                      <input
                        type="number" step="0.05" value={Number(seg.start)} disabled={!canEdit}
                        onChange={(e) => setDraft(updateTrackSegment(effective, l.id, ti, si, 'start', Number(e.target.value)))}
                        className="w-12 bg-surface-container rounded px-1 py-0.5 text-on-surface"
                        title="segment start"
                      />
                      <span>→</span>
                      <input
                        type="number" step="0.05" value={Number(seg.end)} disabled={!canEdit}
                        onChange={(e) => setDraft(updateTrackSegment(effective, l.id, ti, si, 'end', Number(e.target.value)))}
                        className="w-12 bg-surface-container rounded px-1 py-0.5 text-on-surface"
                        title="segment end"
                      />
                    </span>
                  ))}
                </div>
              ))}
              {l.motion_path && (
                <div className="flex items-center gap-1">
                  <span>path</span>
                  <select
                    value={l.motion_path.type} disabled={!canEdit}
                    onChange={(e) => setDraft(updatePathType(effective, l.id, e.target.value))}
                    className="bg-surface-container rounded px-1 py-0.5 text-on-surface"
                  >
                    {['line', 'polyline', 'cubic-bezier', 'arc', 'circle'].map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                  {(l.motion_path.points ?? []).map((pt, i) => (
                    <span key={`p-${i}`} className="flex gap-0.5">
                      {(['x', 'y'] as const).map((axis) => (
                        <input
                          key={axis} type="number" step="0.01" value={Number(pt[axis] ?? 0)}
                          disabled={!canEdit}
                          onChange={(e) => setDraft(updatePathPoint(effective, l.id, i, axis, Number(e.target.value)))}
                          className="w-12 bg-surface-container rounded px-1 py-0.5 text-on-surface"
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
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button" disabled={!canEdit || authorState.status === 'authoring'}
          onClick={() => void runAuthor()}
          className="px-2 py-1 rounded-cw-xs text-caption bg-surface-container text-on-surface disabled:opacity-40"
          title={i18nT('feat_properties.k_d142c82b')}
        >
          {authorState.status === 'authoring' ? i18nT('feat_properties.k_171c83b9', { v0: authorState.progress ?? 0 }) : i18nT('feat_properties.k_72a407db')}
        </button>
        {authorState.status === 'authoring' && (
          <button
            type="button"
            onClick={() => {
              if (authorState.taskId) {
                void textMotionApi.cancelAuthor(authorState.taskId).catch(() => null);
              }
              authorStream.current?.close();
              setAuthorState((s) => reduceAuthorState(s, { type: 'cancelled' }));
            }}
            className="px-2 py-1 rounded-cw-xs text-caption bg-error/10 text-error"
          >{i18nT('common.cancel')}</button>
        )}
        {isAuthorTerminal(authorState.status) && (
          <span className="text-caption text-on-surface-variant">
            {authorState.status}{authorState.error ? `: ${authorState.error}` : ''}
          </span>
        )}
        <button
          type="button" disabled={!canEdit || frameBusy || !frameEnabled}
          onClick={() => void grabFrame()}
          className="px-2 py-1 rounded-cw-xs text-caption bg-surface-container text-on-surface disabled:opacity-40"
          title={i18nT('feat_properties.k_301fba77')}
        >
          {frameBusy ? i18nT('feat_properties.k_c609a0ba') : i18nT('feat_properties.k_fe4275be')}
        </button>
        <button
          type="button" disabled={!canEdit}
          onClick={() => void save()}
          className="px-2 py-1 rounded-cw-xs text-caption bg-primary/15 text-primary disabled:opacity-40"
        >
          {busy ? i18nT('feat_properties.k_ab694106') : i18nT('feat_properties.k_0ed299e7')}
        </button>
        <span className="text-caption text-on-surface-variant">
          {!projectId ? i18nT('feat_properties.k_cff516d0') : saved || i18nT('feat_properties.k_9b7cb4ac')}
        </span>
      </div>
      {saveError && <p className="mt-1 text-caption text-error">{saveError}</p>}
      {frameError && <p className="mt-1 text-caption text-error">{frameError}</p>}
      {frameUrl && (
        <div className="mt-2 rounded-cw-xs overflow-hidden border border-outline-variant/30 bg-black">
          <img src={frameUrl} alt={i18nT('feat_properties.k_5e32ac72')} className="w-full" />
          <p className="px-2 py-1 text-caption text-on-surface-variant">{i18nT('feat_properties.k_0ee591ab')}</p>
        </div>
      )}
      <button
        type="button"
        onClick={openJson}
        className="mt-2 text-caption text-primary"
      >{i18nT('feat_properties.k_bc524933')}</button>
      {jsonMode && (
        <div className="mt-2">
          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            rows={10}
            className="w-full bg-surface-container rounded-cw-xs p-2 font-mono text-[10px] text-on-surface"
          />
          {jsonError && <p className="text-caption text-error">{jsonError}</p>}
          <div className="mt-1 flex gap-2">
            <button type="button" onClick={applyJson} className="text-caption text-primary">{i18nT('feat_properties.k_3ac8fd76')}</button>
            <button type="button" onClick={() => setJsonMode(false)} className="text-caption text-on-surface-variant">{i18nT('common.cancel')}</button>
          </div>
        </div>
      )}
      <details className="mt-2">
        <summary className="text-caption text-on-surface-variant cursor-pointer">{i18nT('feat_properties.k_55c6b5ea')}</summary>
        <pre className="mt-2 max-h-48 overflow-auto rounded-cw-xs bg-surface-container p-2 text-[10px] leading-4 text-on-surface-variant">
          {JSON.stringify(effective, null, 2)}
        </pre>
      </details>
    </Section>
  );
}

export function PropertiesPanel() {
  useTranslation();
  const [textStylePacks, setTextStylePacks] = useState<TextStylePack[]>([]);
  const [assetPacks, setAssetPacks] = useState<AssetPackSummary[]>([]);
  const [assetPackError, setAssetPackError] = useState('');
  useEffect(() => {
    let alive = true;
    getApiClient()
      .get('/api/text-animation/style-packs')
      .then((r) => r.data)
      .then((data) => { if (alive && Array.isArray(data?.style_packs)) setTextStylePacks(data.style_packs); })
      .catch(() => { /* 后端未启动时不阻塞属性面板 */ });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    textMotionApi.assetPacks()
      .then((packs) => { if (alive) { setAssetPacks(packs); setAssetPackError(''); } })
      .catch(() => { if (alive) setAssetPackError(i18nT('feat_properties.k_b73b9b63')); });
    return () => { alive = false; };
  }, []);
  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds);
  const timeline = useTimelineStore((s) => s.timeline);
  const updateClip = useTimelineStore((s) => s.updateClip);
  const updateTrackClips = useTimelineStore((s) => s.updateTrackClips);

  // Resolve first selected clip
  let clip: Clip | null = null;
  let trackKind = 'video';
  let trackName = '';
  let trackId = '';
  if (selectedClipIds.length > 0) {
    outer: for (const track of timeline.tracks) {
      for (const c of track.clips) {
        if (c.id === selectedClipIds[0]) {
          clip = c;
          trackKind = track.kind;
          trackName = track.name;
          trackId = track.id;
          break outer;
        }
      }
    }
  }

  const pushHistory = () => pushHistoryCoalesced(clip?.id ?? selectedClipIds[0] ?? '', 'property');

  const batchUpdate = (updates: Partial<Clip>) => {
    if (selectedClipIds.length > 1) {
      pushHistory();
      selectedClipIds.forEach((id) => updateClip(id, updates));
    } else if (clip) {
      updateClip(clip.id, updates);
    }
  };

  const set = (updates: Partial<Clip>) => {
    if (selectedClipIds.length > 1) {
      batchUpdate(updates);
    } else if (clip) {
      updateClip(clip.id, updates);
    }
  };

  // 轮75：多选整体平移——按最小起点钳制位移，保持相对间距（不会把先到的片段挤到 0 后重叠）
  const shiftSelectedBy = (deltaSec: number) => {
    const store = useTimelineStore.getState();
    const clips = selectedClipIds
      .map((id) => store.getClip(id))
      .filter((c): c is Clip => Boolean(c));
    if (clips.length === 0) return;
    const d = effectiveShift(deltaSec, clips.map((c) => c.start_sec));
    if (d === 0) return;
    pushHistory();
    clips.forEach((c) => store.moveClip(c.id, c.track_id, c.start_sec + d));
  };

  // B16: 编辑事件上报 — 有活跃 Persona 时向 PersonaLearner 学习偏好（fire-and-forget）
  const personaId = useProjectStore((s) => s.personaId);
  const reportLearn = (action: string, params: Record<string, unknown>) => {
    if (!personaId) return;
    personaApi.learn(personaId, action, params).catch(() => {});
  };

  // Style edits cascade to every clip on the same caption layer (ONE history point);
  // text clips keep per-clip updateClip.
  // P2-05: 单选时仅改当前片段（可单条覆盖）；多选时保持整轨级联
  // （批量统一字幕样式的既有工作流零变化）。
  const applyStyle = (updates: Partial<Clip>) => {
    pushHistory();
    if (trackKind === 'caption' && trackId && selectedClipIds.length > 1) {
      updateTrackClips(trackId, updates);
    } else {
      set(updates);
    }
  };

  // M3: 跨项目复制/粘贴属性
  const { set: setClipboard, fields: clipboardFields, sourceKind } = useClipAttributeClipboard();
  const hasClipboardAttrs = clipboardFields !== null && Object.keys(clipboardFields).length > 0;
  const handleCopyAttributes = () => {
    if (!clip) return;
    setClipboard(extractCopyableAttributes(clip), trackKind as ClipKind);
    toast(i18nT('feat_keyboard.k_b978c924'), 'success');
  };

  const handlePasteAttributes = () => {
    if (!clip || !clipboardFields) return;
    const fields = filterFieldsForKind(clipboardFields, trackKind as ClipKind);
    const entries = Object.entries(fields);
    if (entries.length === 0) {
      toast(i18nT('feat_properties.k_6e435bdb'), 'info');
      return;
    }
    // P2-13: 按钮路径与快捷键路径同语义——先推撤销栈再写值
    pushHistory();
    // 全量 set：单片段用 updateClip，多选批量更新（沿用既有 set 语义）
    set(Object.fromEntries(entries) as Partial<Clip>);
    toast(i18nT('feat_properties.k_131c856c', { v0: entries.length }), 'success');
  };

  // C3: 嵌套序列 — 多选时折叠为嵌套片段；单选嵌套片段时可展开
  const handleCreateNested = () => {
    if (selectedClipIds.length < 2) return;
    pushHistory();
    const created = useTimelineStore.getState().createNestedSequence(selectedClipIds);
    if (created) {
      useSelectionStore.setState({ selectedClipIds: [created] });
      toast(i18nT('feat_properties.k_219c4e7f'), 'success');
      // 批C：诚实告知——后端渲染端尚未实现嵌套序列递归合成，
      // 导出 MP4 时该段内容不会出现在成片中
      toast(i18nT('feat_properties.k_a616643d'), 'error');
    } else {
      toast(i18nT('feat_properties.k_5112ab2d'), 'error');
    }
  };

  const handleExpandNested = () => {
    if (!clip?.nested_timeline) return;
    pushHistory();
    useTimelineStore.getState().expandNestedSequence(clip.id);
    toast(i18nT('feat_properties.k_d1916f7f'), 'success');
  };

  const color = TRACK_COLORS[trackKind as keyof typeof TRACK_COLORS] ?? '#4F8CFF';

  // M6: 音频类轨道（audio/waveform）显示增益与淡入淡出
  const isAudioLike = trackKind === 'audio' || trackKind === 'waveform';

  // 按素材类型决定渲染哪些分区（sectionsForKind 为单一事实来源）
  const sections = clip ? sectionsForKind(trackKind as ClipKind) : [];

  return (
    <div className="flex flex-col h-full bg-surface-container-low">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-outline-variant/30 shrink-0">
        <SlidersHorizontal className="w-4 h-4 text-on-surface-variant" />
        <span className="text-label font-medium text-on-surface-variant uppercase tracking-wide">
          {i18nT('feat_properties.k_7d3c35c2')} </span>
        {trackName && (
          <span className="text-caption text-on-surface-variant/60 ml-auto truncate">
            {trackName}
          </span>
        )}
        {/* M3: 跨项目复制/粘贴属性 */}
        {clip && (
          <div className="flex items-center gap-0.5 ml-1 shrink-0">
            <Tooltip content={i18nT('feat_properties.k_32eba571')}>
              <button onClick={handleCopyAttributes}
                className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
                aria-label={i18nT('feat_keyboard.k_8b0534ea')}>
                <Copy className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            <Tooltip content={hasClipboardAttrs ? i18nT('feat_properties.k_8b88fa23') : i18nT('feat_properties.k_adc3e533')}>
              <button onClick={handlePasteAttributes} disabled={!hasClipboardAttrs}
                className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary disabled:opacity-30 disabled:cursor-default transition-colors cursor-pointer"
                aria-label={i18nT('feat_history.k_8f96bfaf')}>
                <ClipboardPaste className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            {/* C3: 嵌套序列 — 多选折叠 / 单选嵌套片段展开 */}
            {selectedClipIds.length > 1 && (
              <Tooltip content={i18nT('feat_properties.k_a588bf9a', { v0: selectedClipIds.length })}>
                <button onClick={handleCreateNested}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-tertiary transition-colors cursor-pointer"
                  aria-label={i18nT('feat_properties.k_f2997fde')}>
                  <Layers2 className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            )}
            {clip?.nested_timeline && selectedClipIds.length === 1 && (
              <Tooltip content={i18nT('feat_properties.k_c7666cc7')}>
                <button onClick={handleExpandNested}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-tertiary transition-colors cursor-pointer"
                  aria-label={i18nT('feat_properties.k_c7666cc7')}>
                  <UnfoldVertical className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            )}
          </div>
        )}
      </div>

      <div data-app-undo className="flex-1 overflow-y-auto min-h-0">
        {selectedClipIds.length === 0 && <NoSelection />}
        {selectedClipIds.length > 1 && (
          <BatchEditSection count={selectedClipIds.length} set={set} pushHistory={pushHistory}
            onShift={shiftSelectedBy}
            initial={clip ? { speed: clip.speed, volume: clip.volume, opacity: clip.opacity } : { speed: 1, volume: 1, opacity: 1 }} />
        )}
        {clip && (
          <div className="p-3 space-y-4">
            {/* Clip identity */}
            <div className="flex items-center gap-2">
              <label title={i18nT('feat_properties.k_8a401baf')} className="cursor-pointer">
                <span className="block w-2.5 h-2.5 rounded-cw-full shrink-0" style={{ background: clip.label_color || color }} />
                <input
                  type="color"
                  value={clip.label_color || color}
                  onChange={(e) => { pushHistory(); set({ label_color: e.target.value }); }}
                  className="sr-only"
                />
              </label>
              <div className="flex-1 min-w-0">
                <p className="text-body-sm font-medium text-on-surface truncate">
                  {clipLabel(clip, trackKind)}
                </p>
                <p className="text-caption text-on-surface-variant font-mono">{clip.id}</p>
                {clip.asset_id && (
                  <p className="text-caption text-on-surface-variant/60 font-mono truncate" title={clip.asset_id}>
                    {i18nT('feat_properties.k_8a8aa6a3')} {clip.asset_id.length > 20 ? clip.asset_id.slice(0, 20) + '…' : clip.asset_id}
                  </p>
                )}
              </div>
              <Badge variant="info">{trackKind}</Badge>
              <Tooltip content={clip.enabled !== false ? i18nT('feat_properties.k_02d2239b') : i18nT('feat_properties.k_740001bc')}>
                <button
                  onClick={() => { pushHistory(); set({ enabled: clip.enabled === false }); }}
                  className={`p-1 rounded-cw-xs transition-colors cursor-pointer ${clip.enabled !== false ? 'text-on-surface-variant hover:text-on-surface' : 'text-error'}`}
                >
                  {clip.enabled !== false ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
              </Tooltip>
            </div>

            {/* Timing */}
            <Section title={i18nT('feat_properties.k_89b4aa63')}>
              <Row label={i18nT('feat_properties.k_a8505d2d')}>
                {/* TL-08（PRD §5C P2）：起点/时长走 store 的 trim 钳制（与画布拖拽
                    同口径——不越过前邻结尾/下一片段起点），旧实现裸 set 可拖出单轨重叠。 */}
                <NumberInput value={round2(clip.start_sec)} onChange={(v) => {
                  pushHistory();
                  const right = clip.start_sec + clip.duration_sec;
                  useTimelineStore.getState().trimClipStart(clip.id, Math.max(0, v));
                  const clamped = useTimelineStore.getState().getClip(clip.id);
                  const newStart = clamped?.start_sec ?? Math.max(0, v);
                  if (newStart !== clip.start_sec) {
                    // 起点移动保持右端不动：时长 = 原右端 − 新起点
                    useTimelineStore.getState().updateClip(clip.id, {
                      duration_sec: Math.max(0.1, right - newStart),
                    });
                  }
                }} />
              </Row>
              <Row label={i18nT('feat_properties.k_21b8e3cd')}>
                <NumberInput value={round2(clip.duration_sec)} onChange={(v) => {
                  pushHistory();
                  useTimelineStore.getState().trimClipEnd(
                    clip.id, clip.start_sec + Math.max(0.1, v));
                }} />
              </Row>
              <Row label={i18nT('feat_properties.k_df58d9a2')}>
                <NumberInput value={round2(clip.source_offset_sec)} onChange={(v) => { pushHistory(); set({ source_offset_sec: Math.max(0, v) }); }} />
              </Row>
            </Section>

            {/* Notes */}
            <Section title={i18nT('feat_properties.k_e0361480')}>
              <textarea
                value={clip.notes ?? ''}
                onChange={(e) => { pushHistory(); set({ notes: e.target.value || null }); }}
                rows={3}
                placeholder={i18nT('feat_properties.k_e9b14809')}
                className="w-full bg-surface-container rounded-cw-xs px-2 py-1.5 text-body-sm text-on-surface
                  outline-none border border-outline-variant/30 focus:border-primary resize-none
                  placeholder:text-on-surface-variant/40"
              />
            </Section>

            {/* Playback */}
            <Section title={i18nT('admin_mgPreview.k_21925350')}>
              <Slider label={i18nT('feat_properties.k_f2fdffbb')} min={0.25} max={4} step={0.25} value={clip.speed}
                onChange={(v) => { pushHistory(); reportLearn('change_video_speed', { speed: v }); set({ speed: v }); }} />
              {/* M6: 音频增益 — 音量 0-200%（增益可 >100%） */}
              <Slider label={isAudioLike ? i18nT('feat_properties.k_66630cef', { v0: Math.round(clip.volume * 100) }) : i18nT('feat_preview.k_1aa999a5')}
                min={0} max={isAudioLike ? 2 : 1} step={0.05} value={round2(clip.volume)}
                onChange={(v) => { pushHistory(); set({ volume: v }); }} />
              {/* M6: 音频淡入淡出 */}
              {isAudioLike && (
                <>
                  <Slider label={i18nT('feat_properties.k_a765fa6e')} min={0} max={fadeMaxSec(clip.duration_sec)} step={0.1}
                    value={round2(clip.audio_fade_in_sec ?? 0)}
                    onChange={(v) => { pushHistory(); set({ audio_fade_in_sec: v > 0 ? v : null }); }} />
                  <Slider label={i18nT('feat_properties.k_0a48c74b')} min={0} max={fadeMaxSec(clip.duration_sec)} step={0.1}
                    value={round2(clip.audio_fade_out_sec ?? 0)}
                    onChange={(v) => { pushHistory(); set({ audio_fade_out_sec: v > 0 ? v : null }); }} />
                </>
              )}
              {trackKind === 'audio' && (
                <Row label={i18nT('feat_properties.k_9a0158b4')}>
                  {/* E6/D2: 后端混音端无 EQ 滤镜（预留未实现），禁用避免设置无效参数 */}
                  <select
                    disabled
                    title={i18nT('feat_properties.k_e752f285')}
                    value={clip.eq_preset ?? 'none'}
                    onChange={(e) => { pushHistory(); set({ eq_preset: e.target.value || null }); }}
                    className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                      outline-none border border-outline-variant/30 opacity-50 cursor-not-allowed"
                  >
                    {EQ_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                </Row>
              )}
              <Slider label={i18nT('feat_properties.k_b4efb6cd')} min={0} max={1} step={0.05} value={round2(clip.opacity)}
                onChange={(v) => { pushHistory(); set({ opacity: v }); }} />
              {(trackKind === 'video' || trackKind === 'image') && (
                <Row label={i18nT('feat_properties.k_ed6d0c53')}>
                  <select
                    value={clip.blend_mode ?? 'normal'}
                    onChange={(e) => { pushHistory(); set({ blend_mode: e.target.value || null }); }}
                    className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                      outline-none border border-outline-variant/30 focus:border-primary"
                  >
                    {(() => {
                      const cur = clip.blend_mode ?? 'normal';
                      // PRD W1.3 不匹配项 2：后端 schema 接受任意字符串，但导出（FFmpeg blend）
                      // 只认 normal/screen/multiply/overlay。旧实现把历史值也塞进选项列表，
                      // 用户能选到"仅预览"的值并保存成功 → 导出静默不生效。
                      // 现在：选项**只给导出真正支持的**；历史遗留值单独只读展示 + 可清除。
                      return BLEND_MODES.map((m) => (
                        <option key={m} value={m}>{BLEND_LABELS[m] ?? m}</option>
                      ));
                    })()}
                  </select>
                  {clip.blend_mode && !BLEND_MODES.includes(clip.blend_mode) && (
                    <p className="mt-0.5 text-caption text-warning"
                      data-testid="blend-mode-legacy">
                      {i18nT('feat_properties.k_ed85628a')}{asText(clip.blend_mode)}{i18nT('feat_properties.k_b181e925')} <button
                        type="button"
                        onClick={() => { pushHistory(); set({ blend_mode: null }); }}
                        className="ml-1 underline hover:text-primary"
                      >{i18nT('feat_properties.k_1d8e3a63')}</button>
                    </p>
                  )}
                </Row>
              )}
            </Section>

            {/* Shape (shape only) */}
            {sections.includes('shape') && (
              <ShapeSection clip={clip} pushHistory={pushHistory} set={set} />
            )}

            {/* Waveform (waveform only) */}
            {sections.includes('waveform') && (
              <WaveformSection clip={clip} pushHistory={pushHistory} set={set} />
            )}

            {/* Image fit (image only) */}
            {sections.includes('image') && (
              <ImageSection clip={clip} pushHistory={pushHistory} set={set} />
            )}

            {/* Transform (video / image) */}
            {sections.includes('transform') && sections.includes('fx') && (
              <>
                <TransformSection clip={clip} pushHistory={pushHistory} set={set} />
                <Section title={i18nT('feat_properties.k_151ddd4f')}>
                  <Slider label={i18nT('feat_properties.k_5d419889')} min={0} max={2} step={0.05} value={round2(clip.fx_brightness ?? 1)}
                    onChange={(v) => { pushHistory(); set({ fx_brightness: v }); }} />
                  <Slider label={i18nT('feat_properties.k_9212a1ec')} min={0} max={2} step={0.05} value={round2(clip.fx_contrast ?? 1)}
                    onChange={(v) => { pushHistory(); set({ fx_contrast: v }); }} />
                  <Slider label={i18nT('feat_properties.k_1e9ac879')} min={0} max={2} step={0.05} value={round2(clip.fx_saturation ?? 1)}
                    onChange={(v) => { pushHistory(); set({ fx_saturation: v }); }} />
                  <Slider label={i18nT('feat_properties.k_86545979')} min={0} max={10} step={0.5} value={round2(clip.fx_blur ?? 0)}
                    onChange={(v) => { pushHistory(); set({ fx_blur: v }); }} />
                  <Slider label={i18nT('feat_properties.k_a50b1056')} min={0} max={360} step={5} value={round2(clip.fx_hue ?? 0)}
                    onChange={(v) => { pushHistory(); set({ fx_hue: v }); }} />
                </Section>
              </>
            )}

            {/* Text content (style fields live in the 字幕样式 section below) */}
            {sections.includes('text') && (
              <Section title={i18nT('export.k_f4d3dab8')} icon={<Type className="w-3 h-3" />}>
                <Row label={i18nT('feat_properties.k_163aec91')}>
                  <textarea
                    value={clip.text ?? ''}
                      onChange={(e) => { pushHistory(); set({ text: e.target.value }); }}
                    rows={2}
                    className="w-full bg-surface-container rounded-cw-xs px-2 py-1.5 text-body-sm text-on-surface
                      outline-none border border-outline-variant/30 focus:border-primary resize-none"
                  />
                </Row>
              </Section>
            )}

            {textMotionFlags.ui && sections.includes('text') && (
              <MotionSpecSection clip={clip} />
            )}

            {/* Caption / text style — on caption tracks every control cascades to the whole layer */}
            {sections.includes('captionStyle') && (
              <Section title={i18nT('feat_properties.k_41085f11')} icon={<Type className="w-3 h-3" />}>
                {trackKind === 'text' && textStylePacks.length > 0 && (
                  <Row label={i18nT('feat_properties.k_98d13730')}>
                    <select
                      value={String((clip.metadata as Record<string, unknown> | undefined)?.style_pack_id ?? '')}
                      onChange={(e) => {
                        const pack = textStylePacks.find((p) => p.id === e.target.value);
                        if (!pack) return;
                        const st = pack.style;
                        const updates: Partial<Clip> = {};
                        if (typeof st.font_size === 'number') updates.font_size = st.font_size;
                        if (typeof st.fill === 'string') updates.font_color = st.fill;
                        if (typeof st.stroke_width === 'number') updates.stroke_width = st.stroke_width;
                        if (typeof st.stroke_color === 'string') updates.stroke_color = st.stroke_color;
                        if (typeof st.shadow_blur === 'number') updates.shadow_blur = st.shadow_blur;
                        if (typeof st.shadow_y === 'number') updates.shadow_y = st.shadow_y;
                        applyStyle(updates);
                        const nextMeta = {
                          ...(clip.metadata ?? {}),
                          style_pack_id: pack.id,
                        };
                        useTimelineStore.getState().updateClip(clip.id, { metadata: nextMeta });
                      }}
                      className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                        outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
                    >
                      <option value="">{i18nT('feat_properties.k_258f5e48')}</option>
                      {textStylePacks.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </Row>
                )}
                {trackKind === 'text' && assetPackError && (
                  <p className="mt-1 text-caption text-error">{assetPackError}</p>
                )}
                {trackKind === 'text' && assetPacks.length > 0 && (
                  <Row label="Asset pack">
                    <select
                      value={String((clip.metadata as Record<string, unknown> | undefined)?.asset_pack_id ?? '')}
                      onChange={(e) => {
                        const next = e.target.value;
                        pushHistory();
                        useTimelineStore.getState().updateClip(clip.id, {
                          metadata: {
                            ...(clip.metadata ?? {}),
                            asset_pack_id: next,
                            asset_id: next ? String(assetPacks.find((p) => p.id === next)?.assets?.[0]?.id ?? '') : '',
                          },
                        });
                      }}
                      className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                        outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
                    >
                      <option value="">{i18nT('feat_properties.k_b81ca318')}</option>
                      {assetPacks.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </Row>
                )}
                <Row label={i18nT('feat_properties.k_df2cacb9')}>
                  <select
                    value={clip.font ?? 'Inter'}
                    onChange={(e) => applyStyle({ font: e.target.value })}
                    className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                      outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
                  >
                    {FONT_FAMILIES.map((f) => (
                      <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>
                    ))}
                  </select>
                </Row>
                <Row label={i18nT('admin_fonts.k_576ccdb1')}>
                  <NumberInput value={clip.font_size ?? 48} onChange={(v) => applyStyle({ font_size: Math.max(8, v) })} />
                </Row>
                <Row label={i18nT('feat_properties.k_8ef48860')}>
                  <input
                    type="color"
                    value={clip.font_color ?? '#FFFFFF'}
                    onChange={(e) => applyStyle({ font_color: e.target.value })}
                    className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
                  />
                </Row>
                <Row label={i18nT('feat_properties.k_4c379eb0')}>
                  <select
                    value={clip.font_weight ?? 'normal'}
                    onChange={(e) => applyStyle({ font_weight: e.target.value })}
                    className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                      outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
                  >
                    <option value="normal">{i18nT('feat_properties.k_f1484fa7')}</option>
                    <option value="bold">{i18nT('feat_properties.k_f670b2ad')}</option>
                  </select>
                </Row>
                <Row label={i18nT('feat_properties.k_af5a2c8b')}>
                  <select
                    value={clip.font_italic ? 'italic' : 'normal'}
                    onChange={(e) => applyStyle({ font_italic: e.target.value === 'italic' })}
                    className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                      outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
                  >
                    <option value="normal">{i18nT('feat_properties.k_f1484fa7')}</option>
                    <option value="italic">{i18nT('feat_properties.k_af5a2c8b')}</option>
                  </select>
                </Row>
                <Row label={i18nT('feat_properties.k_6ff4e893')}>
                  <select
                    value={clip.text_align ?? (trackKind === 'caption' ? 'center' : 'left')}
                    onChange={(e) => applyStyle({ text_align: e.target.value as 'left' | 'center' | 'right' })}
                    className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
                      outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
                  >
                    <option value="left">{i18nT('feat_properties.k_413f8db6')}</option>
                    <option value="center">{i18nT('feat_properties.k_5be891c5')}</option>
                    <option value="right">{i18nT('feat_properties.k_70fe40de')}</option>
                  </select>
                </Row>
                <Row label={i18nT('feat_properties.k_c86f1b36')}>
                  <NumberInput value={clip.letter_spacing ?? 0} onChange={(v) => applyStyle({ letter_spacing: v })} />
                  <span className="text-caption text-on-surface-variant" title={i18nT('feat_properties.k_b8218427')}>{i18nT('feat_properties.k_9be1c365')}</span>
                </Row>
                <Row label={i18nT('feat_properties.k_de4b5a59')}>
                  <NumberInput value={clip.stroke_width ?? 0} onChange={(v) => applyStyle({ stroke_width: Math.max(0, v) })} />
                </Row>
                <Row label={i18nT('feat_properties.k_eaa98f95')}>
                  <input
                    type="color"
                    value={clip.stroke_color ?? '#000000'}
                    onChange={(e) => applyStyle({ stroke_color: e.target.value })}
                    className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
                  />
                </Row>
                <Row label={i18nT('feat_properties.k_650f2d18')}>
                  <NumberInput value={clip.shadow_x ?? 0} onChange={(v) => applyStyle({ shadow_x: v })} />
                </Row>
                <Row label={i18nT('feat_properties.k_1f7af2a6')}>
                  <NumberInput value={clip.shadow_y ?? 0} onChange={(v) => applyStyle({ shadow_y: v })} />
                </Row>
                <Row label={i18nT('feat_properties.k_7f36b37b')}>
                  <NumberInput value={clip.shadow_blur ?? 0} onChange={(v) => applyStyle({ shadow_blur: Math.max(0, v) })} />
                  <span className="text-caption text-on-surface-variant" title={i18nT('feat_properties.k_ab157c4f')}>{i18nT('feat_properties.k_9be1c365')}</span>
                </Row>
                <Row label={i18nT('feat_properties.k_2dafdabe')}>
                  <input
                    type="color"
                    value={clip.shadow_color ?? '#000000'}
                    onChange={(e) => applyStyle({ shadow_color: e.target.value })}
                    className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
                  />
                </Row>
                <Row label={i18nT('feat_properties.k_45a7b662')}>
                  <NumberInput value={clip.glow_width ?? 0} onChange={(v) => applyStyle({ glow_width: Math.max(0, v) })} />
                </Row>
                <Row label={i18nT('feat_properties.k_ef6c5bc1')}>
                  <input
                    type="color"
                    value={clip.glow_color ?? '#FFFFFF'}
                    onChange={(e) => applyStyle({ glow_color: e.target.value })}
                    className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
                  />
                </Row>
              </Section>
            )}

            {/* Transitions */}
            <Section title={i18nT('admin_typeMaker.k_82b64f99')}>
              <Row label={i18nT('feat_properties.k_044f9d31')}>
                <TransitionSelect value={clip.transition_in ?? ''} onChange={(v) => { pushHistory(); reportLearn('apply_transition', { transition_type: v || 'hard_cut' }); set({ transition_in: v || null }); }} />
              </Row>
              <Row label={i18nT('feat_properties.k_2125eddd')}>
                <TransitionSelect value={clip.transition_out ?? ''} onChange={(v) => { pushHistory(); reportLearn('apply_transition', { transition_type: v || 'hard_cut' }); set({ transition_out: v || null }); }} />
              </Row>
              {clip.transition_in && (
                <Slider label={i18nT('admin_typeDetail.k_37307d8c')} min={0.1} max={2} step={0.1} value={round2(clip.transition_duration_sec ?? 0.5)}
                  onChange={(v) => { pushHistory(); set({ transition_duration_sec: v }); }} />
              )}
            </Section>

            {/* Animation presets + keyframe timeline */}
            <AnimationSection clip={clip} />

            {/* PRD W2.2：MG 动画的结构化信息（只读）。
                为什么只读：spec 由 animation agent 生成、由后端 validator 校验，
                面板里手改 spec 很容易绕过白名单（写进非法元素/easing → 渲染回退模板）。
                本期只做"看得见"：元素类型、文本、关键帧区间、缓动、时长。 */}
            {clip.kind === 'animation' && <MgSpecSection clip={clip} />}

            {/* Keyframes */}
            <KeyframeEditor clip={clip} />

            {/* D-3g：插件贡献的属性分区（payload.kinds 按片段类型过滤）
                B11：未声明 kinds 视为「不适用任何类型」（fail-closed）——
                否则插件的属性分区会出现在所有片段上，用户以为功能串味。
                插件作者应声明 payload.kinds，例如 ["video"] / ["audio","subtitle"]。 */}
            <Slot
              name="props.section"
              context={{ clipKind: trackKind, hasSelection: true }}
              filter={(c) => {
                const kinds = (c.payload as { kinds?: unknown } | undefined)?.kinds;
                if (!Array.isArray(kinds) || kinds.length === 0) {
                  warnUndeclaredPropKinds(c.id);
                  return false;
                }
                return kinds.map(String).includes(String(trackKind));
              }}
            />
          </div>
        )}
      </div>

      {selectedClipIds.length > 1 && (
        <div className="px-3 py-2 border-t border-outline-variant/30 text-label-sm text-on-surface-variant shrink-0">
          {i18nT('feat_properties.k_743aaf95')} {selectedClipIds.length} {i18nT('feat_properties.k_cd49ec09')} </div>
      )}
    </div>
  );
}

/**
 * MgSpecSection — MG 动画的结构化信息（PRD W2.2，只读）。
 *
 * 数据来源：`clip.metadata.mg_def`（后端动画 agent 写入的结构化 JSON spec）。
 * **绝不渲染 `metadata.mg_html`**——那是给后端 Hyperframes 出帧用的 HTML，
 * 在面板里当成可执行内容展示既不安全也误导（AGENTS #22）。
 *
 * 全部字符串过 `asText`（不变量 #13）：spec 来自模型生成，形状不可信。
 */
function MgSpecSection({ clip }: { clip: Clip }) {
  useTranslation();
  const spec = useMemo(() => mgSpecOf(clip.metadata), [clip.metadata]);
  const [expanded, setExpanded] = useState(false);

  if (!spec) {
    return (
      <Section title={i18nT('feat_properties.k_9243ec76')} icon={<Sparkles className="w-3 h-3" />}>
        <p className="text-caption text-on-surface-variant/80" data-testid="mg-spec-missing">
          {i18nT('feat_properties.k_eaed9062')} </p>
      </Section>
    );
  }

  const elements = Array.isArray(spec.elements) ? spec.elements : [];
  const duration = typeof spec.duration_sec === 'number' ? spec.duration_sec : clip.duration_sec;
  const width = typeof spec.width === 'number' ? spec.width : 0;
  const height = typeof spec.height === 'number' ? spec.height : 0;
  const animId = typeof spec.animation_id === 'string' ? spec.animation_id : '';

  return (
    <Section title={i18nT('feat_properties.k_9243ec76')} icon={<Sparkles className="w-3 h-3" />}>
      <Row label={i18nT('feat_properties.k_060eef3e')}>
        <span className="text-body-sm font-mono text-on-surface truncate" title={animId}>
          {animId ? asText(animId) : '—'}
        </span>
      </Row>
      <Row label={i18nT('feat_properties.k_51560e35')}>
        <span className="text-body-sm text-on-surface">
          {duration.toFixed(2)}s{width > 0 && height > 0 ? ` · ${width}×${height}` : ''}
        </span>
      </Row>
      <Row label={i18nT('feat_properties.k_9439681a')}>
        <span className="text-body-sm text-on-surface" data-testid="mg-spec-element-count">
          {elements.length}
        </span>
      </Row>

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="mt-1 w-full rounded-cw-xs border border-outline-variant/40 px-2 py-1 text-caption
          text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
        data-testid="mg-spec-toggle"
      >
        {expanded ? i18nT('feat_properties.k_4fb0eb1e') : i18nT('feat_properties.k_513cb76f', { v0: elements.length })}
      </button>

      {expanded && (
        <ul className="mt-1 space-y-1" data-testid="mg-spec-elements">
          {elements.slice(0, 30).map((el, i) => {
            const kfs = Array.isArray(el.keyframes) ? el.keyframes : [];
            const types = new Set<string>();
            for (const kf of kfs) {
              const props = (kf?.properties && typeof kf.properties === 'object')
                ? kf.properties as Record<string, unknown>
                : {};
              for (const [k, v] of Object.entries(props)) {
                // easing 是段属性而不是动画值，单独标出来更有用
                if (k === 'easing' && typeof v === 'string') types.add(`easing:${v}`);
              }
            }
            const first = kfs[0]?.time;
            const last = kfs[kfs.length - 1]?.time;
            const span = (typeof first === 'number' && typeof last === 'number')
              ? `${first.toFixed(2)}s → ${last.toFixed(2)}s`
              : '—';
            const text = typeof el.content === 'string' ? el.content : '';
            return (
              <li key={`${el.type}-${i}`}
                className="rounded-cw-xs bg-surface-container px-2 py-1 text-caption text-on-surface">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono text-primary">{asText(String(el.type || '?'))}</span>
                  <span className="text-on-surface-variant/70">{kfs.length} {i18nT('feat_properties.k_63917a8d')}</span>
                  <span className="ml-auto text-on-surface-variant/70">{span}</span>
                </div>
                {text && (
                  <p className="mt-0.5 truncate text-on-surface-variant"
                    title={text}>
                    「{asText(text.length > 60 ? `${text.slice(0, 60)}…` : text)}」
                  </p>
                )}
                {[...types].length > 0 && (
                  <p className="mt-0.5 truncate text-on-surface-variant/60"
                    title={[...types].join(' ')}>
                    {asText([...types].slice(0, 4).join(' · '))}
                  </p>
                )}
              </li>
            );
          })}
          {elements.length > 30 && (
            <li className="text-caption text-on-surface-variant/60">
              {i18nT('feat_assets.k_1cb39e38')} {elements.length - 30} {i18nT('feat_properties.k_06905e40')} </li>
          )}
        </ul>
      )}

      <p className="mt-1 text-caption text-on-surface-variant/50">
        {i18nT('feat_properties.k_146eef46')} </p>
    </Section>
  );
}

/**
 * AnimationSection — apply animation presets and visualize keyframes on a
 * mini timeline strip (P4-7 / P4-9).
 */
/** WP-2.1：独立高频播放头指针叶子，避免 AnimationSection 60Hz 重绘。 */
function ClipPlayheadNeedle({ startSec, durationSec }: { startSec: number; durationSec: number }) {
  // WP-2.1：播放中冻结订阅值（返回 -1），零 60Hz 重绘；暂停/拖动时精确响应
  const pausedTimeSec = usePreviewStore((s) => (s.isPlaying ? -1 : s.currentTimeSec));
  const currentTimeSec = pausedTimeSec < 0 ? usePreviewStore.getState().currentTimeSec : pausedTimeSec;
  if (currentTimeSec < startSec || currentTimeSec > startSec + durationSec) return null;
  const localT = durationSec > 0 ? Math.min(1, Math.max(0, (currentTimeSec - startSec) / durationSec)) : 0;
  return <span className="absolute top-0 bottom-0 w-px bg-playhead z-10" style={{ left: `${localT * 100}%` }} />;
}

function AnimationSection({ clip }: { clip: Clip }) {
  useTranslation();
  const updateClip = useTimelineStore((s) => s.updateClip);
  const setCurrentTime = usePreviewStore((s) => s.setCurrentTime);
  const [activeCat, setActiveCat] = useState<AnimationCategory>('入场');
  const [presets, setPresets] = useState<AnimationPreset[]>(ANIMATION_PRESETS);
  const [presetSource, setPresetSource] = useState<'backend' | 'static'>('static');

  // 挂载时请求后端动画预设（list + onscreen + transitions）；离线回退静态 ANIMATION_PRESETS
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [list, onscreen, transitions] = await Promise.all([
          animationApi.list(),
          animationApi.onscreen(),
          animationApi.transitions(),
        ]);
        const mapped = backendPresetsToPresets(
          [...list, ...onscreen, ...transitions] as unknown as BackendAnimationDef[],
        );
        if (alive && mapped.length > 0) {
          setPresets(mapped);
          setPresetSource('backend');
        }
      } catch {
        // 后端离线：保持静态预设兜底
      }
    })();
    return () => { alive = false; };
  }, []);

  const pushHistory = () => pushHistoryCoalesced(clip.id, 'animation');

  const applyPreset = (presetId: string) => {
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    pushHistory();
    // Merge preset keyframes with existing ones (preset wins on same time)
    const existing = safeKeyframes(clip);
    const presetKfs = presetKeyframes(preset);
    const presetTimes = new Set(presetKfs.map((k) => k.time));
    const kept = existing.filter((k) => !presetTimes.has(k.time));
    updateClip(clip.id, { keyframes: [...kept, ...presetKfs].sort((a, b) => a.time - b.time) });
  };

  const categories: AnimationCategory[] = ['入场', '出场', '强调', '循环'];
  const visible = presets.filter((p) => p.category === activeCat);


  const seekStrip = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setCurrentTime(clip.start_sec + frac * clip.duration_sec);
  };

  return (
    <Section title={i18nT('feat_properties.k_b6b079d5')} icon={<Wand2 className="w-3 h-3" />}>
      <p className="text-caption text-on-surface-variant/60 mb-2">
        {presetSource === 'backend' ? i18nT('feat_properties.k_f4219a70', { v0: presets.length }) : i18nT('feat_properties.k_968018a0')}
      </p>
      {/* category tabs */}
      <div className="flex gap-1 mb-2">
        {categories.map((c) => (
          <button key={c} onClick={() => setActiveCat(c)}
            className={`flex-1 px-1.5 py-1 rounded-cw-xs text-label-sm transition-colors cursor-pointer ${
              activeCat === c ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
            }`}>
            {animationCategoryLabel(c)}
          </button>
        ))}
      </div>

      {/* preset grid */}
      <div className="grid grid-cols-3 gap-1.5 mb-3">
        {visible.length === 0 && (
          <p className="col-span-3 text-center text-caption text-on-surface-variant/50 py-1.5">{i18nT('feat_properties.k_ba8382cb')}</p>
        )}
        {visible.map((p) => (
          <button key={p.id} onClick={() => applyPreset(p.id)} title={i18nT('feat_properties.k_6503754b', { v0: p.name })}
            className="flex flex-col items-center gap-1 px-1 py-2 rounded-cw-sm bg-surface-container-high border border-outline-variant/20
              hover:border-primary/50 hover:bg-primary/10 transition-all duration-short3 cursor-pointer group">
            <span className="text-body text-on-surface-variant group-hover:text-primary transition-colors">{p.icon}</span>
            <span className="text-caption text-on-surface-variant group-hover:text-on-surface transition-colors">{p.name}</span>
          </button>
        ))}
      </div>

      {/* keyframe timeline strip */}
      <div>
        <p className="text-caption text-on-surface-variant mb-1.5">{i18nT('feat_properties.k_b9d805ba')}</p>
        <div
          onClick={seekStrip}
          className="relative h-8 bg-surface rounded-cw-xs border border-outline-variant/30 cursor-pointer overflow-hidden group"
        >
          {/* playhead (WP-2.1 独立叶子) */}
          <ClipPlayheadNeedle startSec={clip.start_sec} durationSec={clip.duration_sec} />
          {/* keyframe diamonds */}
          {safeKeyframes(clip).map((kf, i) => (
            <span key={i}
              className="absolute top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-keyframe-dot border border-black/30
                hover:scale-125 transition-transform z-20"
              style={{ left: `${kf.time * 100}%` }}
              title={`t=${kf.time.toFixed(2)}`}
            />
          ))}
          {safeKeyframes(clip).length === 0 && (
            <span className="absolute inset-0 flex items-center justify-center text-caption text-on-surface-variant/50">
              {i18nT('feat_properties.k_4106ed00')} </span>
          )}
        </div>
      </div>
    </Section>
  );
}

/**
 * TransformSection — edit a video/image clip's static transform
 * (position / scale / rotation), stored in metadata.transform and applied
 * by the preview compositor.
 */
function TransformSection({ clip, pushHistory, set }: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
}) {
  useTranslation();
  const t = (clip.metadata?.transform ?? {}) as { x?: number; y?: number; scale?: number; rotation?: number };
  const x = t.x ?? 0;
  const y = t.y ?? 0;
  const scale = t.scale ?? 1;
  const rotation = t.rotation ?? 0;
  const { updateClip } = useTimelineStore.getState();

  const setTransform = (patch: Partial<{ x: number; y: number; scale: number; rotation: number }>) => {
    pushHistory();
    const apply = (c: Clip) => {
      const prev = (c.metadata?.transform ?? {}) as { x?: number; y?: number; scale?: number; rotation?: number };
      updateClip(c.id, {
        metadata: { ...c.metadata, transform: { x: prev.x ?? 0, y: prev.y ?? 0, scale: prev.scale ?? 1, rotation: prev.rotation ?? 0, ...patch } },
      });
    };
    const sel = useSelectionStore.getState().selectedClipIds;
    if (sel.length > 1) {
      // 多选时逐个合并各自 metadata，避免用第一个片段的 metadata 覆盖其他片段
      sel.forEach((id) => {
        const c = useTimelineStore.getState().getClip(id);
        if (c) apply(c);
      });
    } else {
      apply(clip);
    }
  };

  const reset = () => {
    pushHistory();
    const sel = useSelectionStore.getState().selectedClipIds;
    if (sel.length > 1) {
      sel.forEach((id) => {
        const c = useTimelineStore.getState().getClip(id);
        if (c) updateClip(c.id, { metadata: { ...c.metadata, transform: { x: 0, y: 0, scale: 1, rotation: 0 } } });
      });
    } else {
      set({ metadata: { ...clip.metadata, transform: { x: 0, y: 0, scale: 1, rotation: 0 } } });
    }
  };

  return (
    <Section title={i18nT('feat_properties.k_95fca933')} icon={<Move className="w-3 h-3" />}>
      <Slider label={i18nT('feat_properties.k_2d5b76ab')} min={-1} max={1} step={0.01} value={round2(x)}
        onChange={(v) => setTransform({ x: v })} />
      <Slider label={i18nT('feat_properties.k_36a65867')} min={-1} max={1} step={0.01} value={round2(y)}
        onChange={(v) => setTransform({ y: v })} />
      <Slider label={i18nT('feat_properties.k_12e2ed4d')} min={0.1} max={3} step={0.05} value={round2(scale)}
        onChange={(v) => setTransform({ scale: v })} />
      <Slider label={i18nT('feat_properties.k_cbd21045')} min={-180} max={180} step={1} value={rotation}
        onChange={(v) => setTransform({ rotation: v })} />
      <button onClick={reset}
        className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-cw-xs
          bg-surface-container-high text-on-surface-variant text-label-sm hover:text-on-surface
          hover:bg-surface-container transition-colors cursor-pointer">
        <RotateCcw className="w-3 h-3" /> {i18nT('feat_properties.k_9d39f009')} </button>
    </Section>
  );
}

/**
 * ShapeSection — shape clip 专属：形状类型 + 填充色。
 */
function ShapeSection({ clip, pushHistory, set }: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
}) {
  useTranslation();
  return (
    <Section title={i18nT('feat_properties.k_2899ac97')} icon={<Shapes className="w-3 h-3" />}>
      <Row label={i18nT('feat_properties.k_2899ac97')}>
        <select
          value={clip.shape ?? 'rect'}
          onChange={(e) => { pushHistory(); set({ shape: e.target.value }); }}
          className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
            outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
        >
          <option value="rect">{i18nT('feat_properties.k_b5d5ad39')}</option>
          <option value="ellipse">{i18nT('feat_properties.k_229298d2')}</option>
        </select>
      </Row>
      <Row label={i18nT('feat_properties.k_3c48d6f6')}>
        <input
          type="color"
          value={clip.fill ?? '#FFFFFF'}
          onChange={(e) => { pushHistory(); set({ fill: e.target.value }); }}
          className="w-8 h-7 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer"
        />
      </Row>
    </Section>
  );
}

/**
 * WaveformSection — waveform clip 专属：柱数 + 柱宽。
 */
function WaveformSection({ clip, pushHistory, set }: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
}) {
  useTranslation();
  return (
    <Section title={i18nT('feat_properties.k_2e7645b2')} icon={<BarChart3 className="w-3 h-3" />}>
      <Row label={i18nT('feat_properties.k_57119ce0')}>
        <NumberInput value={clip.bar_count ?? 32} onChange={(v) => { pushHistory(); set({ bar_count: Math.round(Math.min(256, Math.max(8, v))) }); }} />
      </Row>
      <Row label={i18nT('feat_properties.k_b77428f2')}>
        <NumberInput value={clip.bar_width ?? 0.5} onChange={(v) => { pushHistory(); set({ bar_width: Math.min(1, Math.max(0.1, v)) }); }} />
      </Row>
    </Section>
  );
}

/**
 * ImageSection — image clip 专属：适配方式 + 重置裁切区域。
 */
function ImageSection({ clip, pushHistory, set }: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
}) {
  useTranslation();
  // 裁切区域按整幅画面初始化：四个控件都基于「当前值 ?? 整幅」写回，
  // 避免只改一个字段时其它三个变 undefined（后端按 None 处理 → 裁出空画面）。
  const IMG_RECT = clip.image_rect ?? { x: 0, y: 0, w: 1, h: 1 };
  return (
    <Section title={i18nT('feat_properties.k_b72c8bf4')} icon={<ImageIcon className="w-3 h-3" />}>
      <Row label={i18nT('feat_properties.k_050b09d3')}>
        <select
          value={clip.image_fit ?? 'cover'}
          onChange={(e) => { pushHistory(); set({ image_fit: e.target.value as Clip['image_fit'] }); }}
          className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
            outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
        >
          <option value="cover">{i18nT('feat_properties.k_1f3efafe')}</option>
          <option value="contain">{i18nT('feat_properties.k_a9659fe2')}</option>
          <option value="free">{i18nT('feat_properties.k_48f1fede')}</option>
        </select>
      </Row>
      <button
        onClick={() => { pushHistory(); set({ image_rect: null }); }}
        disabled={!clip.image_rect}
        className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-cw-xs
          bg-surface-container-high text-on-surface-variant text-label-sm hover:text-on-surface
          hover:bg-surface-container transition-colors disabled:opacity-30 disabled:cursor-default cursor-pointer"
      >
        <RotateCcw className="w-3 h-3" /> {i18nT('feat_properties.k_dbdb76f3')} </button>

      {/* PRD W1.3 不匹配项 5：`image_rect` 前后端都有，但旧面板只给「重置」、没有可见数值编辑。
          现在补四个数值控件（归一化 0–1，与 schema 的 image_rect 语义一致）；
          没有值时先按整幅画面初始化，避免"点开就是空"。 */}
      <Row label={i18nT('feat_properties.k_02943180')}>
        <NumberInput
          value={clip.image_rect?.x ?? 0}
          onChange={(v) => { pushHistory(); set({ image_rect: { ...IMG_RECT, x: clampNum(v, 0, 1) } }); }}
        />
      </Row>
      <Row label={i18nT('feat_properties.k_b0d68881')}>
        <NumberInput
          value={clip.image_rect?.y ?? 0}
          onChange={(v) => { pushHistory(); set({ image_rect: { ...IMG_RECT, y: clampNum(v, 0, 1) } }); }}
        />
      </Row>
      <Row label={i18nT('feat_properties.k_f3c6837f')}>
        <NumberInput
          value={clip.image_rect?.w ?? 1}
          onChange={(v) => { pushHistory(); set({ image_rect: { ...IMG_RECT, w: clampNum(v, 0.01, 1) } }); }}
        />
      </Row>
      <Row label={i18nT('feat_properties.k_0b866109')}>
        <NumberInput
          value={clip.image_rect?.h ?? 1}
          onChange={(v) => { pushHistory(); set({ image_rect: { ...IMG_RECT, h: clampNum(v, 0.01, 1) } }); }}
        />
      </Row>

      {/* M4: 蒙版 */}
      <div className="pt-2 border-t border-outline-variant/20">
        <p className="text-label font-medium text-on-surface-variant mb-2">{i18nT('feat_properties.k_baa2fe61')}</p>
        <Row label={i18nT('admin_typeMaker.k_e4e46c72')}>
          <select
            value={clip.mask_type ?? 'none'}
            onChange={(e) => { pushHistory(); set({ mask_type: (e.target.value || 'none') as Clip['mask_type'] }); }}
            className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
          >
            <option value="none">{i18nT('feat_properties.k_72077749')}</option>
            <option value="rect">{i18nT('feat_properties.k_b5d5ad39')}</option>
            <option value="ellipse">{i18nT('feat_properties.k_229298d2')}</option>
          </select>
        </Row>
        {clip.mask_type && clip.mask_type !== 'none' && (
          <>
            <MaskRectEditor clip={clip} pushHistory={pushHistory} set={set} />
            {/* PRD W1.3 不匹配项 4：后端 schema 支持 mask_feather / mask_rotation /
                mask_inverted，旧面板一个都没暴露。羽毛与旋转是 FFmpeg 侧真实生效的
                （render.py 的蒙版滤镜），倒置是布尔开关，三个都补上；
                `mask_points`（多边形顶点）结构复杂，本期保持只读不新增编辑。 */}
            <Slider label={i18nT('feat_properties.k_1a79e874')} min={0} max={100} step={1} value={clip.mask_feather ?? 0}
              onChange={(v) => { pushHistory(); set({ mask_feather: v }); }} />
            <Row label={i18nT('feat_properties.k_a69e51e5')}>
              <NumberInput value={clip.mask_rotation ?? 0}
                onChange={(v) => { pushHistory(); set({ mask_rotation: v }); }} />
            </Row>
            <Row label={i18nT('feat_properties.k_627a0c31')}>
              <input
                type="checkbox"
                checked={!!clip.mask_inverted}
                onChange={(e) => { pushHistory(); set({ mask_inverted: e.target.checked }); }}
                className="h-3.5 w-3.5 accent-primary cursor-pointer"
                data-testid="mask-inverted"
              />
            </Row>
            {clip.mask_points != null && (
              <p className="text-caption text-on-surface-variant/70" data-testid="mask-points-note">
                {i18nT('feat_properties.k_0896f0e7')} {clip.mask_points} {i18nT('feat_properties.k_361a566a')} </p>
            )}
          </>
        )}
      </div>
    </Section>
  );
}

/** M4: 蒙版矩形编辑（归一化 x/y/w/h，四个滑杆）。 */
function MaskRectEditor({ clip, pushHistory, set }: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
}) {
  useTranslation();
  const r = clip.mask_rect ?? { x: 0, y: 0, w: 1, h: 1 };
  const patch = (p: Partial<{ x: number; y: number; w: number; h: number }>) => {
    pushHistory();
    set({ mask_rect: { ...r, ...p } });
  };
  return (
    <div className="space-y-2 pt-1">
      <Slider label="X" min={0} max={1} step={0.01} value={round2(r.x)}
        onChange={(v) => patch({ x: Math.min(v, 1 - r.w) })} />
      <Slider label="Y" min={0} max={1} step={0.01} value={round2(r.y)}
        onChange={(v) => patch({ y: Math.min(v, 1 - r.h) })} />
      <Slider label={i18nT('feat_properties.k_6395f44b')} min={0.05} max={1} step={0.01} value={round2(r.w)}
        onChange={(v) => patch({ w: Math.min(v, 1 - r.x) })} />
      <Slider label={i18nT('persona.k_b096b3f5')} min={0.05} max={1} step={0.01} value={round2(r.h)}
        onChange={(v) => patch({ h: Math.min(v, 1 - r.y) })} />
    </div>
  );
}

/**
 * KeyframeEditor — add/remove keyframes at the playhead, pick easing,
 * and jump between keyframes. Writes through timelineStore with history.
 */
function KeyframeEditor({ clip }: { clip: Clip }) {
  useTranslation();
  const addKeyframe = useTimelineStore((s) => s.addKeyframe);
  const removeKeyframe = useTimelineStore((s) => s.removeKeyframe);
  const updateKeyframe = useTimelineStore((s) => s.updateKeyframe);
  const updateClip = useTimelineStore((s) => s.updateClip);
  const currentTimeSec = usePreviewStore((s) => s.currentTimeSec);
  const setCurrentTime = usePreviewStore((s) => s.setCurrentTime);

  // Normalized playhead position within this clip (0-1)
  const localT = clip.duration_sec > 0
    ? Math.min(1, Math.max(0, (currentTimeSec - clip.start_sec) / clip.duration_sec))
    : 0;
  const inClip = currentTimeSec >= clip.start_sec && currentTimeSec <= clip.start_sec + clip.duration_sec;

  const pushHistory = () => pushHistoryCoalesced(clip.id, 'keyframe');

  // Current interpolated values at playhead (for the "add keyframe" snapshot)
  const liveProps = interpolateProperties(safeKeyframes(clip), localT);
  const snapshotProps: Record<string, number> = Object.keys(liveProps).length > 0
    ? liveProps
    : { opacity: clip.opacity };

  const addAtPlayhead = () => {
    if (!inClip) return;
    pushHistory();
    addKeyframe(clip.id, Math.round(localT * 1000) / 1000, snapshotProps);
  };

  // M5: 时间重映射 — 添加「速度」关键帧（预览层变速；无已有速度关键帧时以当前 clip.speed 为基准）
  const addSpeedAtPlayhead = () => {
    if (!inClip) return;
    pushHistory();
    const cur = interpolateProperties(safeKeyframes(clip), localT);
    const speedVal = cur.speed ?? clip.speed;
    addKeyframe(clip.id, Math.round(localT * 1000) / 1000, { speed: speedVal });
  };

  // M5: 移除指定时间的 speed 属性（回退为静态 clip.speed）
  const removeSpeedAt = (time: number) => {
    pushHistory();
    const kfs = safeKeyframes(clip).map((k) => {
      if (Math.abs(k.time - time) < 0.001) {
        const { speed: _s, ...rest } = k.properties;
        return { ...k, properties: rest };
      }
      return k;
    });
    updateClip(clip.id, { keyframes: kfs });
  };

  const removeAt = (time: number) => {
    pushHistory();
    removeKeyframe(clip.id, time);
  };

  const setEasing = (time: number, easing: string) => {
    pushHistory();
    // 显式选名字时清掉自定义曲线：否则 bezier 优先，用户会以为下拉没生效
    const kfs = safeKeyframes(clip).map((k) => (Math.abs(k.time - time) < 0.001
      ? { ...k, easing, bezier: undefined }
      : k));
    updateClip(clip.id, { keyframes: kfs });
  };

  /** 曲线编辑器写入自定义贝塞尔（保留 easing 名字作为回退/展示） */
  const setBezier = (time: number, handles: { x1: number; y1: number; x2: number; y2: number }, commit: boolean) => {
    if (commit) pushHistory();
    const kfs = safeKeyframes(clip).map((k) => (Math.abs(k.time - time) < 0.001 ? { ...k, bezier: handles } : k));
    updateClip(clip.id, { keyframes: kfs });
  };

  // W4: 关键帧属性值编辑（合并更新单个属性）
  // 轮73：按属性钳制范围——旧实现不透明度可填 42、缩放可填负数
  const setProperty = (time: number, prop: string, value: number) => {
    const range = KEYFRAME_PROP_RANGES[prop];
    const v = range ? Math.min(range[1], Math.max(range[0], value)) : value;
    pushHistory();
    updateKeyframe(clip.id, time, { [prop]: v });
  };

  /**
   * 曲线编辑器的目标区段。
   *
   * 缓动取自**区段的结束帧**（`interpolateProperties` 就是读 `next.easing/bezier`），
   * 因此这里定位「播放头所在区段的结束帧」，并把它前面的帧作为区段起点展示。
   */
  const curveTarget = useMemo(() => {
    if (!clip || safeKeyframes(clip).length < 2) return null;
    const sorted = [...clip.keyframes].sort((a, b) => a.time - b.time);
    let target = sorted[sorted.length - 1];
    for (let i = 1; i < sorted.length; i += 1) {
      if (localT <= sorted[i].time + 1e-6) { target = sorted[i]; break; }
    }
    const idx = sorted.indexOf(target);
    const prev = sorted[Math.max(0, idx - 1)];
    return {
      time: target.time,
      bezier: target.bezier,
      label: `${(clip.start_sec + prev.time * clip.duration_sec).toFixed(2)}s → ${(clip.start_sec + target.time * clip.duration_sec).toFixed(2)}s`,
    };
  }, [clip, localT]);

  const jumpTo = (dir: 1 | -1) => {
    const times = safeKeyframes(clip).map((k) => k.time).sort((a, b) => a - b);
    if (times.length === 0) return;
    const target = dir === 1
      ? times.find((t) => t > localT + 0.001)
      : [...times].reverse().find((t) => t < localT - 0.001);
    if (target !== undefined) {
      setCurrentTime(clip.start_sec + target * clip.duration_sec);
    }
  };

  return (
    <Section title={i18nT('feat_properties.k_eadec5be')} icon={<Diamond className="w-3 h-3" />}>
      {/* add-at-playhead row */}
      <div className="flex items-center gap-2">
        <button
          onClick={addAtPlayhead}
          disabled={!inClip}
          className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-cw-xs
            bg-primary-container text-on-primary-container text-label-sm font-medium
            hover:opacity-90 disabled:opacity-30 transition-opacity cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          {inClip ? i18nT('feat_properties.k_2b3789c6', { v0: localT.toFixed(2) }) : i18nT('feat_properties.k_3ebed21f')}
        </button>
        <button onClick={() => jumpTo(-1)} disabled={safeKeyframes(clip).length === 0}
          className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer"
          title={i18nT('feat_properties.k_c408040f')}>
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <button onClick={() => jumpTo(1)} disabled={safeKeyframes(clip).length === 0}
          className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface disabled:opacity-30 transition-colors cursor-pointer"
          title={i18nT('feat_properties.k_d6100a91')}>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* M5: 时间重映射 — 速度关键帧 */}
      <button
        onClick={addSpeedAtPlayhead}
        disabled={!inClip}
        className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-cw-xs
          bg-surface-container text-on-surface-variant text-label-sm font-medium border border-outline-variant/30
          hover:text-primary hover:border-primary/40 disabled:opacity-30 transition-colors cursor-pointer"
        title={i18nT('feat_properties.k_8b5253e8')}
      >
        <Gauge className="w-3.5 h-3.5" />
        {inClip ? i18nT('feat_properties.k_a192e9ec') : i18nT('feat_properties.k_3ebed21f')}
      </button>

      {safeKeyframes(clip).length === 0 ? (
        <p className="text-label-sm text-on-surface-variant leading-relaxed">
          {i18nT('feat_properties.k_dbeca7a6')} </p>
      ) : (
        <div className="space-y-1.5">
          {safeKeyframes(clip).map((kf, i) => (
            <div key={i} className="flex items-center gap-2 bg-surface-container rounded-cw-xs px-2 py-1.5 group">
              <Diamond className="w-3 h-3 text-keyframe-dot shrink-0" />
              <button
                onClick={() => setCurrentTime(clip.start_sec + kf.time * clip.duration_sec)}
                className="font-mono text-label-sm text-primary hover:underline cursor-pointer shrink-0"
                title={i18nT('feat_properties.k_032cfeca')}
              >
                {kf.time.toFixed(2)}
              </button>
              <select
                value={kf.easing ?? 'linear'}
                onChange={(e) => setEasing(kf.time, e.target.value)}
                className="flex-1 min-w-0 bg-surface rounded-cw-xs px-1.5 py-0.5 text-caption font-mono text-on-surface-variant
                  outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
                title={i18nT('feat_properties.k_43c7df04')}
              >
                {EASING_NAMES.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              {/* W4: 属性值编辑（opacity/speed/scale/position 等数值直接改） */}
              {Object.entries(kf.properties).length > 0 && (
                <div className="flex items-center gap-1 flex-wrap shrink-0 max-w-[140px]">
                  {Object.entries(kf.properties).map(([prop, val]) => (
                    <label key={prop} className="flex items-center gap-0.5 text-caption font-mono text-on-surface-variant"
                      title={`${prop} = ${val}`}>
                      <span className="text-[10px] uppercase">{shortPropLabel(prop)}</span>
                      <KfNumberInput
                        value={val}
                        step={0.05}
                        min={KEYFRAME_PROP_RANGES[prop]?.[0]}
                        max={KEYFRAME_PROP_RANGES[prop]?.[1]}
                        onChange={(n) => setProperty(kf.time, prop, n)}
                      />
                    </label>
                  ))}
                </div>
              )}
              {/* M5: 显示速度属性，可单独删除 */}
              {kf.properties.speed !== undefined && (
                <span className="shrink-0 flex items-center gap-1 text-caption font-mono text-track-video"
                  title={i18nT('feat_properties.k_8600034e')}>
                  <Gauge className="w-3 h-3" />
                  {round2(kf.properties.speed)}×
                  <button onClick={() => removeSpeedAt(kf.time)}
                    className="p-0.5 rounded text-on-surface-variant/50 hover:text-error transition-colors cursor-pointer"
                    title={i18nT('feat_properties.k_d5b73fd7')}>
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              <button
                onClick={() => removeAt(kf.time)}
                className="p-1 rounded-cw-xs text-on-surface-variant hover:text-error opacity-100 transition-all cursor-pointer"
                title={i18nT('feat_properties.k_2effa774')}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* O-曲线编辑：曲线上每个可调区段一个编辑器（默认展开第一个有曲线的区段） */}
      {safeKeyframes(clip).length > 1 && curveTarget && (
        <BezierCurveEditor
          value={curveTarget.bezier}
          segmentLabel={curveTarget.label}
          onPreset={(handles) => setBezier(curveTarget.time, handles, true)}
          onChange={(handles) => setBezier(curveTarget.time, handles, false)}
        />
      )}
    </Section>
  );
}

function NoSelection() {
  useTranslation();
  return (
    <div className="flex flex-col items-center justify-center h-full text-center px-6">
      <div className="w-12 h-12 rounded-cw-full bg-surface-container flex items-center justify-center mb-3">
        <SlidersHorizontal className="w-5 h-5 text-on-surface-variant/50" />
      </div>
      <p className="text-body-sm text-on-surface font-medium mb-1">{i18nT('feat_properties.k_818ebbab')}</p>
      <p className="text-label-sm text-on-surface-variant leading-relaxed">
        {i18nT('feat_properties.k_9013988f')} </p>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  useTranslation();
  return (
    <div>
      <h3 className="flex items-center gap-1.5 text-label font-medium text-on-surface-variant uppercase tracking-wide mb-2">
        {icon}
        {title}
      </h3>
      <div className="space-y-2 bg-surface-container/50 rounded-cw-sm p-2.5 border border-outline-variant/20">
        {children}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  useTranslation();
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-label text-on-surface-variant whitespace-nowrap">{label}</span>
      <div className="flex items-center gap-1 flex-1 justify-end">{children}</div>
    </div>
  );
}

function NumberInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  useTranslation();
  const [text, setText] = useState(String(round2(value)));
  const [focused, setFocused] = useState(false);
  // Sync from the clip value while the field is not being edited
  useEffect(() => {
    if (!focused) setText(String(round2(value)));
  }, [value, focused]);
  const commit = () => {
    const v = Number(text);
    // Infinity（如 1e999）会污染时间线时长并让合成器 NaN，必须拒绝
    if (text.trim() !== '' && !isNaN(v) && isFinite(v)) onChange(v);
    else setText(String(round2(value))); // revert invalid/empty input
  };
  return (
    <input
      type="number"
      step={0.1}
      value={text}
      onFocus={() => setFocused(true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { setFocused(false); commit(); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className="w-20 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm font-mono text-on-surface
        outline-none border border-outline-variant/30 focus:border-primary text-right"
    />
  );
}

/**
 * P2-14：关键帧属性框此前直接受控 `value={Math.round(val*100)/100}` + `Number('')→0`，
 * 清空输入会把属性写成 0。这里用本地草稿，空串/「-」等中间态不提交，失焦回原值。
 */
function KfNumberInput({
  value, step, min, max, onChange,
}: {
  value: number;
  step: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
}) {
  useTranslation();
  const fmt = (v: number) => String(Math.round(v * 100) / 100);
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(fmt(value));
  }, [value, focused]);
  const commit = () => {
    const s = text.trim();
    const n = Number(s);
    if (s !== '' && s !== '-' && Number.isFinite(n)) onChange(n);
    else setText(fmt(value));
  };
  return (
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      value={text}
      onFocus={() => setFocused(true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { setFocused(false); commit(); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className="w-12 bg-surface rounded-cw-xs px-1 py-0.5 text-caption font-mono text-on-surface
        outline-none border border-outline-variant/30 focus:border-primary"
    />
  );
}

const TRANSITIONS = ['', 'hard_cut', 'fade', 'dissolve', 'glitch', 'pixel_dissolve', 'slide', 'wipe'];

const TRANSITION_LABELS: Record<string, string> = {
  get ''() { return i18nT('feat_properties.k_72077749'); }, get hard_cut() { return i18nT('admin_typeMaker.k_96180841'); }, get fade() { return i18nT('feat_properties.k_31f825ff'); }, get dissolve() { return i18nT('feat_properties.k_854e15b9'); }, get glitch() { return i18nT('feat_properties.k_5e3fe540'); },
  get pixel_dissolve() { return i18nT('feat_properties.k_46386cd3'); }, get slide() { return i18nT('feat_properties.k_3723aab5'); }, get wipe() { return i18nT('feat_properties.k_c6e6ccc1'); },
};

// X2: 后端导出仅支持 normal + screen/multiply/overlay（PiP blend 滤镜），
// UI 收敛到支持集；已保存的历史不支持的值以「仅预览」标记展示
const BLEND_MODES = ['normal', 'screen', 'multiply', 'overlay'];

const BLEND_LABELS: Record<string, string> = {
  get normal() { return i18nT('feat_properties.k_f78d037a'); }, get multiply() { return i18nT('feat_properties.k_e13a9c43'); }, get screen() { return i18nT('feat_properties.k_6e2bfead'); }, get overlay() { return i18nT('export.k_072afa8c'); }, get darken() { return i18nT('feat_properties.k_b97d3301'); },
  get lighten() { return i18nT('feat_properties.k_a5f2585c'); }, get 'color-dodge'() { return i18nT('feat_properties.k_6d672cb2'); }, get 'color-burn'() { return i18nT('feat_properties.k_9ef5ca89'); }, get 'hard-light'() { return i18nT('feat_properties.k_92949da8'); },
  get 'soft-light'() { return i18nT('feat_properties.k_e749c6f7'); }, get difference() { return i18nT('feat_properties.k_49c4c804'); }, get exclusion() { return i18nT('feat_properties.k_7b37cc8d'); },
};

const FONT_FAMILIES = ['Inter', 'Noto Sans SC', 'JetBrains Mono', 'system-ui', 'Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Courier New', 'Impact', 'Verdana'];

const EQ_PRESETS = [
  { value: 'none', get label() { return i18nT('feat_properties.k_72077749'); } },
  { value: 'bass-boost', get label() { return i18nT('feat_properties.k_55267380'); } },
  { value: 'vocal-boost', get label() { return i18nT('feat_properties.k_75ffa283'); } },
  { value: 'treble-boost', get label() { return i18nT('feat_properties.k_61330599'); } },
  { value: 'bass-reduce', get label() { return i18nT('feat_properties.k_542522ae'); } },
  { value: 'loudness', get label() { return i18nT('feat_properties.k_bf13b023'); } },
  { value: 'podcast', get label() { return i18nT('feat_properties.k_10479ed5'); } },
  { value: 'voice', get label() { return i18nT('feat_properties.k_a8dbd8e5'); } },
];
function TransitionSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  useTranslation();
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-28 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
        outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
    >
      {TRANSITIONS.map((t) => (
        <option key={t} value={t}>{TRANSITION_LABELS[t] ?? t}</option>
      ))}
    </select>
  );
}

function BatchEditSection({ count, set, pushHistory, initial, onShift }: {
  count: number;
  set: (u: Partial<Clip>) => void;
  pushHistory: () => void;
  initial: Pick<Clip, 'speed' | 'volume' | 'opacity'>;
  /** 轮75：多选整体平移（秒，负数左移）；返回实际生效的位移（0 = 被 0s 边界钳制） */
  onShift: (deltaSec: number) => void;
}) {
  useTranslation();
  const [shift, setShift] = useState(0);
  return (
    <Section title={i18nT('feat_properties.k_8fa6ba2e', { v0: count })}>
      <Slider label={i18nT('feat_properties.k_2b494533')} min={0.25} max={4} step={0.25} value={initial.speed}
        onChange={(v) => { pushHistory(); set({ speed: v }); }} />
      <Slider label={i18nT('feat_properties.k_d0cf9bd6')} min={0} max={1} step={0.05} value={initial.volume}
        onChange={(v) => { pushHistory(); set({ volume: v }); }} />
      <Slider label={i18nT('feat_properties.k_133df510')} min={0} max={1} step={0.05} value={initial.opacity}
        onChange={(v) => { pushHistory(); set({ opacity: v }); }} />
      {/* 轮75：字幕/文字多选整体平移——旧实现只能逐条逐帧 nudge */}
      <div className="flex items-center gap-1.5 mt-2">
        <span className="text-label-sm text-on-surface-variant shrink-0">{i18nT('feat_properties.k_63ff533c')}</span>
        <input
          type="number"
          step="0.1"
          value={shift}
          onChange={(e) => {
            // P2-14: 非法中间态（空串/负号）不写 store
            const n = Number(e.target.value);
            if (Number.isFinite(n)) setShift(n);
          }}
          className="w-20 bg-surface-container rounded-cw-xs px-1.5 py-1 text-label-sm text-on-surface font-mono
            outline-none border border-outline-variant/30 focus:border-primary"
          title={i18nT('feat_properties.k_b00ca25e')}
        />
        <span className="text-caption text-on-surface-variant">{i18nT('feat_properties.k_eb6aaba1')}</span>
        <Button size="sm" variant="outline" disabled={shift === 0}
          onClick={() => onShift(shift)}>
          {i18nT('feat_properties.k_4562024d')} </Button>
      </div>
    </Section>
  );
}

function clipLabel(clip: Clip, kind: string): string {
  if ((kind === 'text' || kind === 'caption') && clip.text) return clip.text;
  if (clip.metadata && typeof clip.metadata.title === 'string') return clip.metadata.title as string;
  if (clip.asset_id) return clip.asset_id;
  return kind;
}

/** 轮75：多选整体平移的有效位移（按最小起点钳制，保持相对间距）。 */
export function effectiveShift(deltaSec: number, startSecs: number[]): number {
  if (!deltaSec || startSecs.length === 0) return 0;
  const minStart = Math.min(...startSecs);
  return Math.max(deltaSec, -minStart);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** 把数值夹到 [lo, hi]：面板写回前统一收口，避免把越界值写进时间线。 */
function clampNum(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(Math.max(v, lo), hi);
}

/** 轮73：关键帧属性取值域（未列出的属性不钳制）。 */
const KEYFRAME_PROP_RANGES: Record<string, [number, number]> = {
  opacity: [0, 1],
  speed: [0.25, 4],
  volume: [0, 1],
  scale: [0.01, 10],
  rotation: [-3600, 3600],
  position_x: [-10000, 10000],
  position_y: [-10000, 10000],
  fx_brightness: [-10, 10],
  fx_contrast: [0, 10],
};

/** W4: 关键帧属性名缩写（position_x → x 等）。 */
function shortPropLabel(prop: string): string {
  const map: Record<string, string> = {
    opacity: 'op', speed: 'sp', scale: 'sc', rotation: 'rot',
    position_x: 'x', position_y: 'y', fx_brightness: 'br', fx_contrast: 'ct',
  };
  return map[prop] ?? prop.replace('position_', '').slice(0, 4);
}

/** M6: 淡入/淡出滑块上限 = 片段时长（至少 0.1s），避免越过片段边界。 */
function fadeMaxSec(durationSec: number): number {
  return Math.max(0.1, Math.round(durationSec * 100) / 100);
}



