import React, { useCallback, useRef, useState, useEffect } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/ui';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Slot } from '@/features/plugins/Slot';
import { usePluginSlots } from '@/features/plugins/usePluginSlots';
import { usableContributions } from '@/features/plugins/slots';
import { keybindingEngine } from '@/features/keyboard/KeybindingEngine';
import { AssetPanel } from '@/features/assets/AssetPanel';
import { PreviewPanel } from '@/features/preview/PreviewPanel';
import { TimelinePanel } from '@/features/timeline/components/TimelinePanel';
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
import type { SelectionMode } from '@/stores/selectionStore';
import { formatTimecode } from '@/lib/utils';
import { secondsToFrame } from '@/lib/mediaTime';

/**
 * EditorLayout — 4-panel Premiere-style layout
 *
 * ┌──────────────────────────────────────────────────────────┐
 * │                    EditorToolbar                          │
 * ├──────────┬───────────────────────────┬───────────────────┤
 * │          │                           │                   │
 * │  Assets  │      Preview Window       │   Properties      │
 * │  Panel   │                           │   Panel           │
 * │          ├───────────────────────────┤                   │
 * │          │      Timeline Panel       │                   │
 * │          │                           │                   │
 * ├──────────┴───────────────────────────┴───────────────────┤
 * │                    Status Bar                             │
 * └──────────────────────────────────────────────────────────┘
 *
 * Agent panel docks to the right of Properties or as overlay.
 */
export function EditorLayout() {
  useTranslation();
  const { panels, panelWidths, timelineHeight, setPanelWidth, setTimelineHeight } =
    useWorkspaceStore();
  // 轮69 响应式 3b：<lg 视口折叠抽屉——docked 面板隐藏，同组件渲染进右侧滑出抽屉；
  // ≥lg 恢复 docked；≥xl 才停靠 Properties（否则 1024px 下三栏挤压预览）
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isWide = useMediaQuery('(min-width: 1280px)');
  // <768 只读（设计规范排除移动端剪辑）：时间线覆盖提示层，阻断编辑手势
  const isNarrow = !useMediaQuery('(min-width: 768px)');
  // P2-45: 窄屏「只读」此前只挡鼠标（覆盖层）——同步停用编辑类快捷键
  useEffect(() => {
    keybindingEngine.setReadOnly(isNarrow);
    return () => keybindingEngine.setReadOnly(false);
  }, [isNarrow]);
  const mobilePanel = useWorkspaceStore((s) => s.mobilePanel);
  // D-3c：编辑区右栏插件面板（无贡献时整列不渲染，零布局影响）
  // B10：缺失该键（旧持久化数据/外部注入）按可见处理——与 store 加载约定一致
  const timelineVisible = panels.timeline !== false;
  const rightPanelContribs = usePluginSlots('editor.right-panel');
  const leftPanelContribs = usePluginSlots('editor.left-panel');
  const bottomPanelContribs = usePluginSlots('editor.bottom-panel');
  // C4：列数必须与 Slot 用同一集合——visibleWhen=false 或无 layout/bundle 的贡献
  // 不会渲染任何东西，旧实现按原始 length 计数会留下空白列。
  const panelContext = { hasTimeline: true };
  const withContent = (c: (typeof leftPanelContribs)[number]) =>
    Boolean(c.layout || c.payload?.bundle);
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

  // Ensure drag listeners are cleaned up on unmount (memory leak prevention)
  useEffect(() => {
    return () => {
      if (activeDragRef.current) {
        activeDragRef.current.cleanup();
        activeDragRef.current = null;
      }
    };
  }, []);

  // 轮69：回到桌面宽度时关闭抽屉（避免遗留遮罩）；抽屉打开时 Esc 关闭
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

  // Shared drag core — both the mouse and pointer (touch/pen) paths funnel into
  // this so the resize math stays identical. Idempotent per coordinate: if both
  // pointer and compatibility mouse events fire for one gesture, applying the
  // same delta twice yields the same width.
  const beginDividerDrag = useCallback(
    (panel: 'assets' | 'properties' | 'timeline' | 'agent', clientX: number, clientY: number) => {
      // If a gesture fired both pointerdown and mousedown, drop the previous
      // listeners before re-arming so a single drag never accumulates doubles.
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
          // BUG2 修复：Agent 面板的 divider 位于面板左侧（与 properties 同侧），
          // 向右拖（dx>0）面板应收窄、向左拖（dx<0）应加宽 → 用 w - dx。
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

  // Fallback for touch/pen and pointer-event-only browsers (defect F4).
  const handleDividerPointerDown = useCallback(
    (panel: 'assets' | 'properties' | 'timeline' | 'agent', e: React.PointerEvent) => {
      e.preventDefault();
      beginDividerDrag(panel, e.clientX, e.clientY);
    },
    [beginDividerDrag],
  );

  return (
    <div className="flex flex-col h-full w-full bg-surface overflow-hidden">
      {/* Top Toolbar */}
      {isNarrow ? (
        // P2-45: 窄屏只读——工具栏此前在遮罩之外，编辑按钮仍可点。整条工具栏停用
        // （导出/复制等只读动作也一并让位，移动端本来就不提供剪辑工作流）
        <div className="opacity-50 pointer-events-none select-none" aria-disabled="true"
          title={i18nT('editor.k_f56ece25')}>
          <EditorToolbar />
        </div>
      ) : (
        <EditorToolbar />
      )}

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

        {/* D-3c：插件左栏面板（无贡献时整列不渲染）
            B10：必须同时受「素材面板」开关约束——关掉面板后插件列不能残留 */}
        {leftItems.length > 0 && panels.assets && isDesktop && (
          <div
            className="h-full overflow-hidden shrink-0 border-r border-outline-variant/20"
            style={{ width: panelWidths.assets }}
          >
            <div className="h-full overflow-y-auto p-3 space-y-3">
              <Slot name="editor.left-panel" context={{ hasTimeline: true }} />
            </div>
          </div>
        )}

        {/* Center: Preview + Timeline */}
        <div className="flex flex-col flex-1 overflow-hidden min-w-0">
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

          {/* D-3c：插件下栏（时间线上方的横向条；无贡献零渲染）
              B10：下栏属于时间线区域，随时间线一起在窄屏折叠 */}
          {bottomItems.length > 0 && timelineVisible && isDesktop && (
            <div className="shrink-0 max-h-[200px] overflow-y-auto border-t border-outline-variant/20 px-3 py-2">
              <Slot name="editor.bottom-panel" context={{ hasTimeline: true }} />
            </div>
          )}

          {/* Timeline（B10：受「时间线」面板开关控制；插件下栏随之一并折叠） */}
          {timelineVisible && (
            <div
              className="shrink-0 overflow-hidden relative"
              style={{ height: timelineHeight }}
            >
              <ErrorBoundary region={i18nT('editor.k_4f8ef925')}><TimelinePanel /></ErrorBoundary>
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

        {/* Right: Properties + Agent */}
        {panels.properties && isWide && (
          <>
            <div
              className={cn('panel-divider shrink-0', dragging === 'properties' && 'bg-primary')}
              onMouseDown={(e) => handleDividerMouseDown('properties', e)}
              onPointerDown={(e) => handleDividerPointerDown('properties', e)}
            />
            <div
              className="h-full overflow-hidden shrink-0 flex flex-col"
              style={{ width: panelWidths.properties }}
            >
              <ErrorBoundary region={i18nT('feat_properties.k_7d3c35c2')}><PropertiesPanel /></ErrorBoundary>
              <AnimationContextMount />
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
                <Slot name="editor.right-panel" context={{ hasTimeline: true }} />
              </div>
            </div>
          </>
        )}

        {panels.agent && isDesktop && (
          <>
            <div
              className={cn('panel-divider shrink-0', dragging === 'agent' && 'bg-primary')}
              onMouseDown={(e) => handleDividerMouseDown('agent', e)}
              onPointerDown={(e) => handleDividerPointerDown('agent', e)}
            />
            <div
              className="h-full overflow-hidden shrink-0"
              style={{ width: panelWidths.agent }}
            >
              <CopilotDock />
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
            className="fixed inset-0 z-40 bg-black/40"
            onClick={() => setMobilePanel(null)}
            aria-hidden="true"
          />
          <div
            className="fixed top-0 right-0 bottom-0 z-50 w-[85vw] max-w-[420px] bg-surface border-l border-outline-variant/30 flex flex-col shadow-xl"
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
            planView={reviewMode === 'plan' ? ((productionPlan?.plan as unknown as PlanView | undefined) ?? null) : undefined}
            // 审阅覆盖层的结构化视图：规划书对象整份传入，由 Block 解析 display_specs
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
  // 轮75：时间轴有未落盘更改（自动保存 5s 窗口内也会显示）
  const isDirty = useTimelineStore((s) => s.isDirty);
  const currentTime = usePreviewStore((s) => s.currentTimeSec);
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

  let statusText = 'Ready';
  if (isSaving) statusText = i18nT('settingsPanels.k_6644f061');
  else if (saveError) statusText = i18nT('settingsPanels.k_40525a73');
  else if (isDirty) statusText = i18nT('editor.k_f6f46d6c');
  else if (lastSavedAt) {
    const t = new Date(lastSavedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    statusText = i18nT('editor.k_009785e5', { v0: t });
  }
  const statusDirty = isDirty && !isSaving && !saveError;

  // O1：帧号按整数 tick 推导（`Math.round(t * fps)` 在 29.97 下会与真实帧号差 1）
  const currentFrame = secondsToFrame(currentTime, fps);
  const totalFrames = secondsToFrame(duration, fps);

  return (
    <div className="flex items-center justify-between px-3 py-1 bg-surface-dim border-t border-outline-variant/30 text-caption text-on-surface-variant shrink-0">
      <div className="flex items-center gap-3">
        <span>ClipWright v0.1.0</span>
        <span className="text-on-surface-variant/60">
          {formatTimecode(duration, fps)} · {tracks.length} {i18nT('export.k_4e83cae9')} {tracks.reduce((s, tr) => s + tr.clips.length, 0)} {i18nT('feat_history.k_70a1195f')} </span>
        {undoCount > 0 && <span className="text-on-surface-variant/60">{i18nT('shortcuts.undo')} {undoCount} ({undoLabel})</span>}
        {redoCount > 0 && <span className="text-on-surface-variant/60">{i18nT('shortcuts.redo')} {redoCount} ({redoLabel})</span>}
        <span className="text-primary font-medium">{toolLabel(toolMode)}</span>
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
        <button
          onClick={() => setShowFrames(!showFrames)}
          className="font-mono hover:text-primary transition-colors cursor-pointer"
          title={i18nT('editor.k_574f3367')}
        >
          {showFrames ? i18nT('editor.k_586dbcf4', { v0: currentFrame, v1: totalFrames }) : formatTimecode(currentTime, fps)}
        </button>
        <span className={cn('font-mono', statusDirty && 'text-warning')}>{statusText}</span>
      </div>
    </div>
  );
}

function toolLabel(mode: SelectionMode): string {
  switch (mode) {
    case 'select': return '选择';
    case 'razor': return '剃刀';
    case 'range': return '范围';
    default: return mode;
  }
}

const MOBILE_PANEL_LABELS: Record<'assets' | 'properties' | 'agent', string> = {
  get assets() { return i18nT('feat_timeline.k_ddfcd3fb'); },
  get properties() { return i18nT('feat_timeline.k_82eb9700'); },
  get agent() { return i18nT('feat_timeline.k_c7babf6b'); },
};

