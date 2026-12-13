import React, { useCallback, useRef, useState, useEffect } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/ui';
import { useWorkspaceStore, type RightDockTab } from '@/stores/workspaceStore';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Slot } from '@/features/plugins/Slot';
import { usePluginSlots } from '@/features/plugins/usePluginSlots';
import { usableContributions } from '@/features/plugins/slots';
import { keybindingEngine } from '@/features/keyboard/KeybindingEngine';
import { AssetPanel } from '@/features/assets/AssetPanel';
import { PreviewPanel } from '@/features/preview/PreviewPanel';
import { TimelinePanel } from '@/features/timeline/components/TimelinePanel';
import { SubtitleStudioPanel } from '@/features/subtitles/SubtitleStudioPanel';
import { PropertiesPanel } from '@/features/properties/PropertiesPanel';
import { AnimationContextMount } from '@/features/animation/AnimationContextMount';
import { CopilotDock } from '@/features/copilot/CopilotDock';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ReviewPanel } from '@/features/agent/ReviewPanel';
import type { PlanView } from '@/features/plan/PlanReviewPanel';
import { EditorToolbar } from '@/features/timeline/components/EditorToolbar';
import { useAgentStore } from '@/stores/agentStore';
import { useProjectStore } from '@/stores/projectStore';
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { useHistoryStore } from '@/stores/historyStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTaskStore } from '@/stores/taskStore';
import { useSessionTimelineStore } from '@/stores/sessionTimelineStore';
import type { SelectionMode } from '@/stores/selectionStore';
import { formatTimecode } from '@/lib/utils';
import { secondsToFrame } from '@/lib/mediaTime';
import { useEditorAiBadge } from '@/pages/editor/useEditorAiRuntime';

/**
 * EditorLayout — Adaptive Premiere-style layout
 * - <768px: read-only preview (toolbar keeps navigation/playback; timeline gestures blocked)
 * - 768–1023px: overlay drawers for side panels
 * - >=1024px: unified single right rail with Properties / AI Copilot dual tabs + >=480px center protection
 */
export function EditorLayout() {
  useTranslation();
  const { panels, panelWidths, timelineHeight, setPanelWidth, setTimelineHeight } =
    useWorkspaceStore();
  const rightActiveTab = useWorkspaceStore((s) => s.rightActiveTab ?? 'agent');
  const setRightActiveTab = useWorkspaceStore((s) => s.setRightActiveTab);
  const openRightTab = useWorkspaceStore((s) => s.openRightTab);

  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isNarrow = !useMediaQuery('(min-width: 768px)');
  const showUnifiedRight = isDesktop && (panels.properties || panels.agent);
  const effectiveRightTab: RightDockTab =
    panels.properties && panels.agent
      ? rightActiveTab
      : panels.properties
        ? 'properties'
        : 'agent';

  useEffect(() => {
    keybindingEngine.setReadOnly(isNarrow);
    return () => keybindingEngine.setReadOnly(false);
  }, [isNarrow]);

  const mobilePanel = useWorkspaceStore((s) => s.mobilePanel);
  const timelineVisible = panels.timeline !== false;
  const rightPanelContribs = usePluginSlots('editor.right-panel');
  const leftPanelContribs = usePluginSlots('editor.left-panel');
  const bottomPanelContribs = usePluginSlots('editor.bottom-panel');
  const activeBottomTab = useWorkspaceStore((s) => s.activeBottomTab ?? 'timeline');
  const setActiveBottomTab = useWorkspaceStore((s) => s.setActiveBottomTab);
  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds ?? []);
  const isPlaying = usePreviewStore((s) => s.isPlaying);
  const tlTracks = useTimelineStore((s) => s.timeline.tracks);
  const firstSelectedClip = selectedClipIds[0]
    ? tlTracks.flatMap((tr) => tr.clips).find((c) => c.id === selectedClipIds[0])
    : undefined;
  const panelContext = {
    hasTimeline: tlTracks.length > 0,
    hasSelection: selectedClipIds.length > 0,
    clipKind: firstSelectedClip?.kind,
    playing: isPlaying,
  };
  // P19：与 Slot.tsx 保持同一 bundle 判定（bundle === true 且必须具备 owner），避免空面板占位
  const withContent = (c: (typeof leftPanelContribs)[number]) =>
    Boolean(c.layout || ((c.payload as { bundle?: unknown } | undefined)?.bundle === true && c.owner));
  const leftItems = usableContributions(leftPanelContribs, panelContext, withContent);
  const bottomItems = usableContributions(bottomPanelContribs, panelContext, withContent);
  const rightItems = usableContributions(rightPanelContribs, panelContext, withContent);
  const setMobilePanel = useWorkspaceStore((s) => s.setMobilePanel);
  const reviewMode = useAgentStore((s) => s.reviewMode);
  const setReviewMode = useAgentStore((s) => s.setReviewMode);
  const creativeBrief = useAgentStore((s) => s.creativeBrief);
  const productionPlan = useAgentStore((s) => s.productionPlan);
  const handleCloseReview = useCallback(() => setReviewMode(null), [setReviewMode]);

  const [dragging, setDragging] = useState<'assets' | 'properties' | 'timeline' | 'agent' | null>(null);
  const dragStartRef = useRef({ x: 0, y: 0, w: 0, h: 0 });
  const activeDragRef = useRef<{
    cleanup: () => void;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (activeDragRef.current) {
        activeDragRef.current.cleanup();
        activeDragRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (isDesktop && mobilePanel) setMobilePanel(null);
  }, [isDesktop, mobilePanel, setMobilePanel]);

  useEffect(() => {
    if (!mobilePanel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobilePanel(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobilePanel, setMobilePanel]);

  const beginDividerDrag = useCallback(
    (panel: 'assets' | 'properties' | 'timeline' | 'agent', clientX: number, clientY: number) => {
      if (activeDragRef.current) {
        activeDragRef.current.cleanup();
        activeDragRef.current = null;
      }

      setDragging(panel);
      dragStartRef.current = {
        x: clientX,
        y: clientY,
        w: panel === 'assets' ? panelWidths.assets
          : panel === 'agent' ? panelWidths.agent
          : panelWidths.properties,
        h: timelineHeight,
      };

      const applyDrag = (mx: number, my: number) => {
        const dx = mx - dragStartRef.current.x;
        const dy = my - dragStartRef.current.y;
        if (panel === 'assets') {
          setPanelWidth('assets', dragStartRef.current.w + dx);
        } else if (panel === 'properties') {
          setPanelWidth('properties', dragStartRef.current.w - dx);
        } else if (panel === 'agent') {
          setPanelWidth('agent', dragStartRef.current.w - dx);
        } else if (panel === 'timeline') {
          setTimelineHeight(dragStartRef.current.h - dy);
        }
      };

      const handleMouseMove = (ev: MouseEvent) => applyDrag(ev.clientX, ev.clientY);
      const handlePointerMove = (ev: PointerEvent) => applyDrag(ev.clientX, ev.clientY);

      const endDrag = () => {
        setDragging(null);
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        document.removeEventListener('pointermove', handlePointerMove);
        document.removeEventListener('pointerup', handlePointerUp);
        activeDragRef.current = null;
      };
      const handleMouseUp = () => endDrag();
      const handlePointerUp = () => endDrag();

      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.addEventListener('pointermove', handlePointerMove);
      document.addEventListener('pointerup', handlePointerUp);
      activeDragRef.current = { cleanup: endDrag };
    },
    [panelWidths, timelineHeight, setPanelWidth, setTimelineHeight],
  );

  const handleDividerMouseDown = useCallback(
    (panel: 'assets' | 'properties' | 'timeline' | 'agent', e: React.MouseEvent) => {
      e.preventDefault();
      beginDividerDrag(panel, e.clientX, e.clientY);
    },
    [beginDividerDrag],
  );

  const handleDividerPointerDown = useCallback(
    (panel: 'assets' | 'properties' | 'timeline' | 'agent', e: React.PointerEvent) => {
      e.preventDefault();
      beginDividerDrag(panel, e.clientX, e.clientY);
    },
    [beginDividerDrag],
  );

  const selectRightTab = (tab: RightDockTab) => {
    if (openRightTab) openRightTab(tab);
    else setRightActiveTab?.(tab);
  };

  return (
    <div className="flex flex-col h-full w-full bg-surface overflow-hidden">
      {/* Top Toolbar（WP-0.1：窄屏只读不再整条停用，保留返回首页/搜索/播放/设置） */}
      <EditorToolbar readOnly={isNarrow} />

      {/* Main Content Area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: Assets Panel */}
        {panels.assets && isDesktop && (
          <>
            <div
              className="h-full overflow-hidden shrink-0"
              style={{ width: panelWidths.assets }}
            >
              <ErrorBoundary region={i18nT('feat_workspace.k_75e00c77')}><AssetPanel /></ErrorBoundary>
            </div>
            <div
              className={cn('panel-divider shrink-0', dragging === 'assets' && 'bg-primary')}
              onMouseDown={(e) => handleDividerMouseDown('assets', e)}
              onPointerDown={(e) => handleDividerPointerDown('assets', e)}
            />
          </>
        )}

        {/* D-3c：插件左栏面板（无贡献时整列不渲染） */}
        {leftItems.length > 0 && panels.assets && isDesktop && (
          <div
            className="h-full overflow-hidden shrink-0 border-r border-outline-variant/20"
            style={{ width: panelWidths.assets }}
          >
            <div className="h-full overflow-y-auto p-3 space-y-3">
              <Slot name="editor.left-panel" context={panelContext} />
            </div>
          </div>
        )}

        {/* Center: Preview + Timeline（WP-0.1：桌面端中心区 min-w-[480px] 硬保护） */}
        <div className={cn('flex flex-col flex-1 overflow-hidden', isDesktop ? 'min-w-[480px]' : 'min-w-0')}>
          {/* Preview */}
          <div className="flex-1 overflow-hidden min-h-0">
            <ErrorBoundary region={i18nT('admin_typeMaker.k_de61aa8e')}><PreviewPanel /></ErrorBoundary>
          </div>

          {/* Timeline divider */}
          {timelineVisible && (
            <div
              className={cn('panel-divider-h shrink-0', dragging === 'timeline' && 'bg-primary')}
              onMouseDown={(e) => handleDividerMouseDown('timeline', e)}
              onPointerDown={(e) => handleDividerPointerDown('timeline', e)}
            />
          )}

          {/* Timeline (+ WP-3.1 folded editor.bottom-panel tab when plugin contributes) */}
          {timelineVisible && (
            <div
              className="shrink-0 overflow-hidden relative flex flex-col"
              style={{ height: timelineHeight }}
            >
              {isDesktop && (
                <div className="flex items-center gap-1 border-b border-outline-variant/20 bg-surface-dim px-2 py-1 shrink-0" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    data-testid="bottom-tab-timeline"
                    aria-selected={activeBottomTab !== 'subtitles' && activeBottomTab !== 'plugins'}
                    onClick={() => setActiveBottomTab?.('timeline')}
                    className={cn(
                      'rounded-cw-xs px-2 py-0.5 text-caption transition-colors cursor-pointer',
                      activeBottomTab !== 'subtitles' && activeBottomTab !== 'plugins'
                        ? 'bg-primary-container text-on-primary-container font-medium'
                        : 'text-on-surface-variant hover:text-on-surface',
                    )}
                  >
                    {i18nT('editor.k_4f8ef925')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="bottom-tab-subtitles"
                    aria-selected={activeBottomTab === 'subtitles'}
                    onClick={() => setActiveBottomTab?.('subtitles')}
                    className={cn(
                      'rounded-cw-xs px-2 py-0.5 text-caption transition-colors cursor-pointer',
                      activeBottomTab === 'subtitles'
                        ? 'bg-primary-container text-on-primary-container font-medium'
                        : 'text-on-surface-variant hover:text-on-surface',
                    )}
                  >
                    {i18nT('subtitleProd.studioTab')}
                  </button>
                  {bottomItems.length > 0 && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeBottomTab === 'plugins'}
                      onClick={() => setActiveBottomTab?.('plugins')}
                      className={cn(
                        'rounded-cw-xs px-2 py-0.5 text-caption transition-colors cursor-pointer',
                        activeBottomTab === 'plugins'
                          ? 'bg-primary-container text-on-primary-container font-medium'
                          : 'text-on-surface-variant hover:text-on-surface',
                      )}
                    >
                      {i18nT('feat_timeline.bottomTabPlugins')} ({bottomItems.length})
                    </button>
                  )}
                </div>
              )}
              <div
                className={cn(
                  'flex-1 min-h-0 overflow-hidden relative',
                  isDesktop && (activeBottomTab === 'subtitles' || (bottomItems.length > 0 && activeBottomTab === 'plugins')) && 'hidden',
                )}
              >
                <ErrorBoundary region={i18nT('editor.k_4f8ef925')}><TimelinePanel /></ErrorBoundary>
              </div>
              {isDesktop && activeBottomTab === 'subtitles' && (
                <div className="flex-1 min-h-0 overflow-hidden">
                  <ErrorBoundary region={i18nT('subtitleProd.studioTab')}>
                    <SubtitleStudioPanel />
                  </ErrorBoundary>
                </div>
              )}
              {bottomItems.length > 0 && isDesktop && (
                <div className={cn('flex-1 min-h-0 overflow-y-auto px-3 py-2', activeBottomTab !== 'plugins' && 'hidden')}>
                  <Slot name="editor.bottom-panel" context={panelContext} />
                </div>
              )}
              {isNarrow && (
                <div
                  role="note"
                  aria-label={i18nT('editor.k_c154160e')}
                  className="absolute inset-0 z-10 bg-surface/70 flex items-center justify-center px-4 text-center"
                >
                  <span className="text-label-sm text-on-surface-variant">
                    {i18nT('editor.k_76838822')}<br />{i18nT('editor.k_5253f702')} </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: 全桌面端（>=1024px）统一单栏合并停靠（属性 / AI 副驾驶双 Tab，CSS hidden 保活） */}
        {showUnifiedRight && (
          <>
            <div
              className={cn('panel-divider shrink-0', (dragging === 'properties' || dragging === 'agent') && 'bg-primary')}
              onMouseDown={(e) => handleDividerMouseDown(effectiveRightTab, e)}
              onPointerDown={(e) => handleDividerPointerDown(effectiveRightTab, e)}
            />
            <div
              data-testid="right-unified-dock"
              className="h-full overflow-hidden shrink-0 flex flex-col border-l border-outline-variant/20 bg-surface"
              style={{ width: panelWidths[effectiveRightTab] }}
            >
              <div
                className="flex items-center gap-1 px-2 py-1.5 border-b border-outline-variant/20 bg-surface-dim shrink-0"
                role="tablist"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveRightTab === 'properties'}
                  data-testid="right-dock-tab-properties"
                  onClick={() => selectRightTab('properties')}
                  className={cn(
                    'flex-1 px-2 py-1 rounded-cw-xs text-label-sm font-medium transition-colors cursor-pointer',
                    effectiveRightTab === 'properties'
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container',
                  )}
                >
                  {i18nT('feat_timeline.k_82eb9700')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveRightTab === 'agent'}
                  data-testid="right-dock-tab-agent"
                  onClick={() => selectRightTab('agent')}
                  className={cn(
                    'flex-1 px-2 py-1 rounded-cw-xs text-label-sm font-medium transition-colors cursor-pointer',
                    effectiveRightTab === 'agent'
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container',
                  )}
                >
                  {i18nT('feat_timeline.k_c7babf6b')}
                </button>
              </div>
              <div className={cn('flex-1 overflow-hidden min-h-0 flex flex-col', effectiveRightTab !== 'properties' && 'hidden')}>
                <ErrorBoundary region={i18nT('feat_properties.k_7d3c35c2')}><PropertiesPanel /></ErrorBoundary>
                <AnimationContextMount />
              </div>
              <div className={cn('flex-1 overflow-hidden min-h-0', effectiveRightTab !== 'agent' && 'hidden')}>
                <CopilotDock />
              </div>
            </div>
          </>
        )}

        {rightItems.length > 0 && isDesktop && (
          <>
            <div className="panel-divider shrink-0" />
            <div
              className="h-full overflow-hidden shrink-0 flex flex-col"
              style={{ width: panelWidths.agent }}
            >
              <div className="h-full overflow-y-auto p-3 space-y-3">
                <Slot name="editor.right-panel" context={panelContext} />
              </div>
            </div>
          </>
        )}
      </div>

      {/* Status Bar */}
      <StatusBar />

      {/* 轮69 响应式 3b：<lg 折叠抽屉——右侧滑出，遮罩点击/Esc 关闭 */}
      {!isDesktop && mobilePanel && (
        <>
          <div
            className="fixed inset-0 z-[39] bg-black/40"
            onClick={() => setMobilePanel(null)}
            aria-hidden="true"
          />
          <div
            className="fixed top-0 right-0 bottom-0 z-40 w-[85vw] max-w-[420px] bg-surface border-l border-outline-variant/30 flex flex-col shadow-xl"
            role="dialog"
            aria-label={MOBILE_PANEL_LABELS[mobilePanel]}
          >
            <div className="flex items-center justify-between px-3 py-2 border-b border-outline-variant/20 shrink-0">
              <span className="text-label-sm text-on-surface">{MOBILE_PANEL_LABELS[mobilePanel]}</span>
              <button
                onClick={() => setMobilePanel(null)}
                aria-label={i18nT('editor.k_735da956')}
                className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden min-h-0">
              {mobilePanel === 'assets' && <AssetPanel />}
              {mobilePanel === 'properties' && <PropertiesPanel />}
              {mobilePanel === 'agent' && <CopilotDock />}
            </div>
          </div>
        </>
      )}

      {/* Full-screen Review Panel overlay */}
      {reviewMode && (
        <div
          className="fixed inset-0 z-50 bg-surface flex flex-col"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <ReviewPanel
            brief={reviewMode === 'brief' ? creativeBrief : null}
            planMarkdown={reviewMode === 'plan' ? (productionPlan?.markdown_content || productionPlan?.markdown || '') : undefined}
            planView={reviewMode === 'plan' ? (() => {
              const direct = (productionPlan?.plan as unknown as PlanView | undefined) ?? null;
              if (direct && (direct.sections?.length ?? 0) > 0) return direct;
              const rawScenes = Array.isArray(productionPlan?.scenes) ? productionPlan.scenes : [];
              if (!rawScenes.length) return direct;
              let cursor = 0;
              const sections = rawScenes.map((raw, idx) => {
                const sc = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
                const dur = Math.max(0.5, Number(sc.duration_sec ?? 5));
                const t0 = cursor;
                cursor += dur;
                return {
                  id: String(sc.scene_id || sc.id || `A${String(idx + 1).padStart(2, '0')}`),
                  name: String(sc.title || sc.name || ''),
                  t0,
                  t1: cursor,
                  purpose: String(sc.description || sc.purpose || ''),
                  style_override: (sc.style_override && typeof sc.style_override === 'object')
                    ? (sc.style_override as NonNullable<PlanView['sections']>[number]['style_override'])
                    : undefined,
                };
              });
              const totalDur = (productionPlan as unknown as Record<string, unknown> | null)?.total_duration_sec;
              return {
                target_duration_sec: Number(totalDur || cursor),
                sections,
              } satisfies PlanView;
            })() : undefined}
            plan={reviewMode === 'plan' ? productionPlan : undefined}
            onBack={handleCloseReview}
          />
        </div>
      )}
    </div>
  );
}

function StatusBar() {
  useTranslation();
  const isSaving = useProjectStore((s) => s.isSaving);
  const lastSavedAt = useProjectStore((s) => s.lastSavedAt);
  const saveError = useProjectStore((s) => s.saveError);
  const isDirty = useTimelineStore((s) => s.isDirty);
  const fps = useTimelineStore((s) => s.timeline.fps);
  const duration = useTimelineStore((s) => s.timeline.duration_sec);
  const tracks = useTimelineStore((s) => s.timeline.tracks);
  const loopRegion = usePreviewStore((s) => s.loopRegion);
  const isLooping = usePreviewStore((s) => s.isLooping);
  const toolMode = useSelectionStore((s) => s.toolMode);
  const showFramesInRuler = useSettingsStore((s) => s.showFramesInRuler);
  const setShowFramesInRuler = useSettingsStore((s) => s.setShowFramesInRuler);
  const undoCount = useHistoryStore((s) => s.undoStack.length);
  const redoCount = useHistoryStore((s) => s.redoStack.length);
  const undoLabel = useHistoryStore((s) => s.undoStack.length > 0 ? s.undoStack[s.undoStack.length - 1].label : '');
  const redoLabel = useHistoryStore((s) => s.redoStack.length > 0 ? s.redoStack[s.redoStack.length - 1].label : '');
  const [showFrames, setShowFrames] = useState(false);
  const aiBadge = useEditorAiBadge();

  let statusText = i18nT('editor.statusReady');
  if (isSaving) statusText = i18nT('settingsPanels.k_6644f061');
  else if (saveError) statusText = i18nT('settingsPanels.k_40525a73');
  else if (isDirty) statusText = i18nT('editor.k_f6f46d6c');
  else if (lastSavedAt) {
    const t = new Date(lastSavedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    statusText = i18nT('editor.k_009785e5', { v0: t });
  }
  const statusDirty = isDirty && !isSaving && !saveError;


  return (
    <div className="flex items-center justify-between px-3 py-1 bg-surface-dim border-t border-outline-variant/30 text-caption text-on-surface-variant shrink-0">
      <div className="flex items-center gap-3">
        <span>ClipWright v0.1.0</span>
        <span className="text-on-surface-variant/60">
          {formatTimecode(duration, fps)} · {tracks.length} {i18nT('export.k_4e83cae9')} {tracks.reduce((s, tr) => s + tr.clips.length, 0)} {i18nT('feat_history.k_70a1195f')} </span>
        {undoCount > 0 && <span className="text-on-surface-variant/60">{i18nT('shortcuts.undo')} {undoCount} ({undoLabel})</span>}
        {redoCount > 0 && <span className="text-on-surface-variant/60">{i18nT('shortcuts.redo')} {redoCount} ({redoLabel})</span>}
        <span className="text-primary font-medium">{toolLabel(toolMode)}</span>
        {aiBadge.running && (
          <span className="inline-flex items-center gap-1 text-primary" data-testid="statusbar-ai-running">
            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
            {i18nT('editor.aiRunningStatus')}
          </span>
        )}
        {(aiBadge.streamLink === 'retry' || aiBadge.streamLink === 'stalled' || aiBadge.streamLink === 'down') && (
          <button
            type="button"
            data-testid="statusbar-stream-health"
            data-link={aiBadge.streamLink}
            onClick={() => {
              const tid = useTaskStore.getState().task?.id;
              if (tid) useTaskStore.getState().reconnectStream?.();
              const sid = useAgentStore.getState().requirementsSessionId;
              if (sid) useSessionTimelineStore.getState().retry(sid);
            }}
            title={i18nT('feat_copilot.streamReconnectNow')}
            className={cn(
              'inline-flex items-center gap-1 rounded-cw-xs px-1.5 py-0.5 text-caption font-medium transition-colors cursor-pointer',
              aiBadge.streamLink === 'down'
                ? 'bg-error/15 text-error hover:bg-error/25'
                : 'bg-warning/15 text-warning hover:bg-warning/25',
            )}
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                aiBadge.streamLink === 'down' ? 'bg-error' : 'bg-warning animate-pulse',
              )}
            />
            {aiBadge.streamLink === 'down'
              ? i18nT('editor.streamDisconnected')
              : aiBadge.streamLink === 'stalled'
                ? i18nT('editor.streamStalled')
                : i18nT('editor.streamReconnecting')}
          </button>
        )}
        {isLooping && loopRegion && (
          <span className="text-track-video">
            {i18nT('editor.k_578a465f')} {formatTimecode(loopRegion.start, fps)} – {formatTimecode(loopRegion.end, fps)}
          </span>
        )}
        {saveError && (
          <button
            onClick={() => useProjectStore.getState().requestSave()}
            className="px-2 py-0.5 rounded-cw-xs bg-error/15 text-error text-caption font-medium hover:bg-error/25 transition-colors cursor-pointer"
          >
            {i18nT('editor.k_fcc26eae')} </button>
        )}
      </div>
      <div className="flex items-center gap-3">
        <Tooltip content={i18nT('editor.k_a98945dd')}>
          <button
            onClick={() => setShowFramesInRuler(!showFramesInRuler)}
            className="font-mono hover:text-primary transition-colors cursor-pointer"
          >
            {showFramesInRuler ? i18nT('feat_properties.k_63917a8d') : i18nT('editor.k_506fbaf0')}
          </button>
        </Tooltip>
        <StatusBarTimecode
          fps={fps}
          duration={duration}
          showFrames={showFrames}
          onToggle={() => setShowFrames(!showFrames)}
        />
        <span className={cn('font-mono', statusDirty && 'text-warning')}>{statusText}</span>
      </div>
    </div>
  );
}

/** WP-2.1：StatusBar 高频时间码独立叶子，避免 60Hz 播放时重绘整个 StatusBar。 */
function StatusBarTimecode({
  fps,
  duration,
  showFrames,
  onToggle,
}: {
  fps: number;
  duration: number;
  showFrames: boolean;
  onToggle: () => void;
}) {
  const currentTime = usePreviewStore((s) => s.currentTimeSec);
  const currentFrame = secondsToFrame(currentTime, fps);
  const totalFrames = secondsToFrame(duration, fps);
  return (
    <button
      onClick={onToggle}
      className="font-mono hover:text-primary transition-colors cursor-pointer"
      title={i18nT('editor.k_574f3367')}
    >
      {showFrames ? i18nT('editor.k_586dbcf4', { v0: currentFrame, v1: totalFrames }) : formatTimecode(currentTime, fps)}
    </button>
  );
}

function toolLabel(mode: SelectionMode): string {
  switch (mode) {
    case 'select': return i18nT('editor.toolSelect');
    case 'razor': return i18nT('editor.toolRazor');
    case 'range': return i18nT('editor.toolRange');
    default: return mode;
  }
}

const MOBILE_PANEL_LABELS: Record<'assets' | 'properties' | 'agent', string> = {
  get assets() { return i18nT('feat_timeline.k_ddfcd3fb'); },
  get properties() { return i18nT('feat_timeline.k_82eb9700'); },
  get agent() { return i18nT('feat_timeline.k_c7babf6b'); },
};
