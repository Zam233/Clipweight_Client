/**
 * PropertiesPanel — WP-3.3 分标签可折叠属性检查器壳（<300 行）。
 *
 * - 顶部 2–4 个分段 Tab（基础 / 文字与动效 / 画面与蒙版 / 动画与关键帧），按 clip kind 生成；
 * - 多选 >1 片段默认清晰多选模式（Mixed 占位），提供「检视第 1 个片段」切换开关；
 * - 统一内联保真度微徽标（与预览共享 previewFidelity）；
 * - 严格保留 D4：嵌套序列按钮（含双 Toast）与音频 EQ 禁用态现状不变。
 */
import { useEffect, useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import {
  SlidersHorizontal, Eye, EyeOff, Copy, ClipboardPaste,
  Layers2, UnfoldVertical, AlertTriangle,
} from 'lucide-react';
import { useSelectionStore } from '@/stores/selectionStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useProjectStore } from '@/stores/projectStore';
import { Badge, Tooltip } from '@/components/ui';
import { TRACK_COLORS, type Clip, type ClipKind } from '@/types/timeline';
import { personaApi } from '@/services/api';
import { getApiClient } from '@/services/api/client';
import { textMotionApi, type AssetPackSummary } from '@/services/api/textMotion';
import { textMotionFlags } from '@/features/textMotion/flags';
import { Slot } from '@/features/plugins/Slot';
import { inlineFidelitySummary } from '@/features/preview/previewFidelity';
import { toast } from '@/stores/toastStore';
import {
  extractCopyableAttributes, filterFieldsForKind, splitPastedAttributes,
  useClipAttributeClipboard,
} from './clipAttributeClipboard';
import { sectionsForKind, inspectorTabsForKind, type InspectorTabId } from './sectionsForKind';
import { effectiveShift, pushHistoryCoalesced } from './historyBridge';
import { TimingSection } from './sections/TimingSection';
import { AudioSection } from './sections/AudioSection';
import { TransformFxSection } from './sections/TransformFxSection';
import { TextStyleSection, type TextStylePack } from './sections/TextStyleSection';
import { MotionSpecSection } from './sections/MotionSpecSection';
import { MgSpecSection } from './sections/MgSpecSection';
import { AnimationKeyframeSection } from './sections/AnimationKeyframeSection';
import { BatchEditSection } from './sections/BatchEditSection';

export { effectiveShift };

const _warnedPropKinds = new Set<string>();
function warnUndeclaredPropKinds(id: string): void {
  if (_warnedPropKinds.has(id)) return;
  _warnedPropKinds.add(id);
  console.warn(`[plugin] props.section 贡献 ${id} 未声明 payload.kinds —— 已按「不适用」处理。`);
}

function clipLabel(clip: Clip, kind: string): string {
  if ((kind === 'text' || kind === 'caption') && clip.text) return clip.text;
  if (clip.metadata && typeof clip.metadata.title === 'string') return clip.metadata.title as string;
  if (clip.asset_id) return clip.asset_id;
  return kind;
}

export function PropertiesPanel() {
  useTranslation();
  const [textStylePacks, setTextStylePacks] = useState<TextStylePack[]>([]);
  const [assetPacks, setAssetPacks] = useState<AssetPackSummary[]>([]);
  const [assetPackError, setAssetPackError] = useState('');
  const [activeTab, setActiveTab] = useState<InspectorTabId>('basic');
  const [inspectFirstInMulti, setInspectFirstInMulti] = useState(false);

  useEffect(() => {
    let alive = true;
    getApiClient()
      .get('/api/text-animation/style-packs')
      .then((r) => r.data)
      .then((data) => { if (alive && Array.isArray(data?.style_packs)) setTextStylePacks(data.style_packs); })
      .catch(() => {});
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
  const personaId = useProjectStore((s) => s.personaId);

  const selectedClips = useMemo(() => {
    if (selectedClipIds.length === 0) return [] as Clip[];
    const idSet = new Set(selectedClipIds);
    const found = new Map<string, Clip>();
    for (const tr of timeline.tracks) {
      for (const c of tr.clips) {
        if (idSet.has(c.id)) found.set(c.id, c);
      }
    }
    return selectedClipIds.map((id) => found.get(id)).filter((c): c is Clip => Boolean(c));
  }, [selectedClipIds, timeline]);

  let clip: Clip | null = null;
  let trackKind: ClipKind = 'video';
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

  const tabs = useMemo(() => inspectorTabsForKind(trackKind), [trackKind]);
  const effectiveTab: InspectorTabId = tabs.some((t) => t.id === activeTab) ? activeTab : 'basic';
  const sections = clip ? sectionsForKind(trackKind) : [];
  const fidelityHint = useMemo(() => inlineFidelitySummary(clip), [clip]);

  const pushHistory = () => pushHistoryCoalesced(clip?.id ?? selectedClipIds[0] ?? '', 'property');

  const set = (updates: Partial<Clip>) => {
    if (selectedClipIds.length > 1) {
      pushHistory();
      selectedClipIds.forEach((id) => updateClip(id, updates));
    } else if (clip) {
      updateClip(clip.id, updates);
    }
  };

  const shiftSelectedBy = (deltaSec: number) => {
    const store = useTimelineStore.getState();
    const clips = selectedClipIds.map((id) => store.getClip(id)).filter((c): c is Clip => Boolean(c));
    if (clips.length === 0) return;
    const d = effectiveShift(deltaSec, clips.map((c) => c.start_sec));
    if (d === 0) return;
    pushHistory();
    clips.forEach((c) => store.moveClip(c.id, c.track_id, c.start_sec + d));
  };

  const reportLearn = (action: string, params: Record<string, unknown>) => {
    if (!personaId) return;
    personaApi.learn(personaId, action, params).catch(() => {});
  };

  const applyStyle = (updates: Partial<Clip>) => {
    pushHistory();
    if (trackKind === 'caption' && trackId && selectedClipIds.length > 1) {
      updateTrackClips(trackId, updates);
    } else {
      set(updates);
    }
  };

  const { set: setClipboard, fields: clipboardFields } = useClipAttributeClipboard();
  const hasClipboardAttrs = clipboardFields !== null && Object.keys(clipboardFields).length > 0;

  const handleCopyAttributes = () => {
    if (!clip) return;
    setClipboard(extractCopyableAttributes(clip), trackKind);
    toast(i18nT('feat_keyboard.k_b978c924'), 'success');
  };

  const handlePasteAttributes = () => {
    if (!clip || !clipboardFields) return;
    const filtered = filterFieldsForKind(clipboardFields, trackKind);
    const count = Object.keys(filtered).length;
    if (count === 0) {
      toast(i18nT('feat_properties.k_6e435bdb'), 'info');
      return;
    }
    pushHistory();
    if (selectedClipIds.length > 1) {
      const store = useTimelineStore.getState();
      selectedClipIds.forEach((id) => {
        const target = store.getClip(id);
        if (target) updateClip(id, splitPastedAttributes(filtered, target));
      });
    } else {
      updateClip(clip.id, splitPastedAttributes(filtered, clip));
    }
    toast(i18nT('feat_properties.k_131c856c', { v0: count }), 'success');
  };

  // D4 锁定保留：嵌套序列折叠（含双 Toast 提示）与展开
  const handleCreateNested = () => {
    if (selectedClipIds.length < 2) return;
    pushHistory();
    const created = useTimelineStore.getState().createNestedSequence(selectedClipIds);
    if (created) {
      useSelectionStore.setState({ selectedClipIds: [created] });
      toast(i18nT('feat_properties.k_219c4e7f'), 'success');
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
  const isMulti = selectedClipIds.length > 1;
  const showSingleInspector = Boolean(clip) && (!isMulti || inspectFirstInMulti);

  return (
    <div className="flex flex-col h-full bg-surface-container-low" data-testid="properties-panel">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-outline-variant/30 shrink-0">
        <SlidersHorizontal className="w-4 h-4 text-on-surface-variant shrink-0" />
        <span className="text-label font-medium text-on-surface-variant uppercase tracking-wide">
          {i18nT('feat_properties.k_7d3c35c2')}
        </span>
        {trackName && (
          <span className="text-caption text-on-surface-variant/60 ml-auto truncate">{trackName}</span>
        )}
        {clip && (
          <div className="flex items-center gap-0.5 ml-1 shrink-0">
            <Tooltip content={i18nT('feat_properties.k_32eba571')}>
              <button type="button" onClick={handleCopyAttributes}
                className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
                aria-label={i18nT('feat_keyboard.k_8b0534ea')}>
                <Copy className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            <Tooltip content={hasClipboardAttrs ? i18nT('feat_properties.k_8b88fa23') : i18nT('feat_properties.k_adc3e533')}>
              <button type="button" onClick={handlePasteAttributes} disabled={!hasClipboardAttrs}
                className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary disabled:opacity-30 disabled:cursor-default transition-colors cursor-pointer"
                aria-label={i18nT('feat_history.k_8f96bfaf')}>
                <ClipboardPaste className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            {isMulti && (
              <Tooltip content={i18nT('feat_properties.k_a588bf9a', { v0: selectedClipIds.length })}>
                <button type="button" onClick={handleCreateNested}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-tertiary transition-colors cursor-pointer"
                  aria-label={i18nT('feat_properties.k_f2997fde')}>
                  <Layers2 className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            )}
            {clip.nested_timeline && !isMulti && (
              <Tooltip content={i18nT('feat_properties.k_c7666cc7')}>
                <button type="button" onClick={handleExpandNested}
                  className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-tertiary transition-colors cursor-pointer"
                  aria-label={i18nT('feat_properties.k_c7666cc7')}>
                  <UnfoldVertical className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            )}
          </div>
        )}
      </div>

      {/* Top segmented tabs (when inspecting a single clip) */}
      {showSingleInspector && (
        <div className="flex border-b border-outline-variant/25 px-2 pt-1 gap-1 shrink-0" role="tablist" data-testid="properties-tabs">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={effectiveTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 py-1.5 px-1 text-caption font-medium border-b-2 transition-colors cursor-pointer truncate ${
                effectiveTab === tab.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {i18nT(tab.labelKey)}
            </button>
          ))}
        </div>
      )}

      {/* Body */}
      <div data-app-undo className="flex-1 overflow-y-auto min-h-0 p-3 space-y-3">
        {selectedClipIds.length === 0 && <NoSelection />}

        {isMulti && (
          <>
            <BatchEditSection clips={selectedClips} set={set} pushHistory={pushHistory} onShift={shiftSelectedBy} />
            <button
              type="button"
              data-testid="inspect-first-clip-toggle"
              onClick={() => setInspectFirstInMulti((v) => !v)}
              className="w-full rounded-cw-xs border border-outline-variant/30 bg-surface-container/60 px-2.5 py-1.5 text-caption text-on-surface-variant hover:text-primary hover:border-primary/40 transition-colors cursor-pointer"
            >
              {inspectFirstInMulti ? i18nT('feat_properties.hideFirstClipInspector') : i18nT('feat_properties.inspectFirstClip')}
            </button>
          </>
        )}

        {showSingleInspector && clip && (
          <>
            {/* Clip identity + inline fidelity micro-badge */}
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
                <p className="text-body-sm font-medium text-on-surface truncate">{clipLabel(clip, trackKind)}</p>
                <p className="text-caption text-on-surface-variant font-mono truncate">{clip.id}</p>
              </div>
              <Badge variant="info">{trackKind}</Badge>
              <Tooltip content={clip.enabled !== false ? i18nT('feat_properties.k_02d2239b') : i18nT('feat_properties.k_740001bc')}>
                <button
                  type="button"
                  onClick={() => { pushHistory(); set({ enabled: clip.enabled === false }); }}
                  className={`p-1 rounded-cw-xs transition-colors cursor-pointer ${clip.enabled !== false ? 'text-on-surface-variant hover:text-on-surface' : 'text-error'}`}
                >
                  {clip.enabled !== false ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
              </Tooltip>
            </div>

            {fidelityHint && (
              <div
                data-testid="inspector-fidelity-badge"
                className="flex items-center gap-1.5 rounded-cw-xs border border-warning/30 bg-warning/10 px-2 py-1 text-caption text-warning"
              >
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span className="truncate" title={fidelityHint}>{fidelityHint}</span>
              </div>
            )}

            {effectiveTab === 'basic' && (
              <>
                <TimingSection clip={clip} pushHistory={pushHistory} set={set} reportLearn={reportLearn} />
                <AudioSection clip={clip} trackKind={trackKind} pushHistory={pushHistory} set={set} reportLearn={reportLearn} />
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
              </>
            )}

            {effectiveTab === 'visual' && (
              <TransformFxSection clip={clip} sections={sections} pushHistory={pushHistory} set={set} />
            )}

            {effectiveTab === 'text' && (
              <>
                <TextStyleSection
                  clip={clip}
                  trackKind={trackKind}
                  textStylePacks={textStylePacks}
                  assetPacks={assetPacks}
                  assetPackError={assetPackError}
                  pushHistory={pushHistory}
                  set={set}
                  applyStyle={applyStyle}
                />
                {textMotionFlags.ui && <MotionSpecSection clip={clip} />}
              </>
            )}

            {effectiveTab === 'motion' && (
              <>
                {clip.kind === 'animation' && <MgSpecSection clip={clip} />}
                <AnimationKeyframeSection clip={clip} />
              </>
            )}
          </>
        )}
      </div>

      {isMulti && (
        <div className="px-3 py-1.5 border-t border-outline-variant/30 text-caption text-on-surface-variant shrink-0">
          {i18nT('feat_properties.k_743aaf95')} {selectedClipIds.length} {i18nT('feat_properties.k_cd49ec09')}
        </div>
      )}
    </div>
  );
}

function NoSelection() {
  return (
    <div className="flex flex-col items-center justify-center h-full text-center px-6">
      <div className="w-12 h-12 rounded-cw-full bg-surface-container flex items-center justify-center mb-3">
        <SlidersHorizontal className="w-5 h-5 text-on-surface-variant/50" />
      </div>
      <p className="text-body-sm text-on-surface font-medium mb-1">{i18nT('feat_properties.k_818ebbab')}</p>
      <p className="text-label-sm text-on-surface-variant leading-relaxed">
        {i18nT('feat_properties.k_9013988f')}
      </p>
    </div>
  );
}
