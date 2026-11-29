import { create } from 'zustand';
import { loadPref, savePref } from '@/services/storage/localPrefs';

interface WorkspacePanel {
  assets: boolean;
  properties: boolean;
  agent: boolean;
  /** B10：时间线区域（含插件下栏）的显隐——插件下栏必须跟随它 */
  timeline: boolean;
}

/** 抽屉形态只覆盖可停靠/滑出的三栏（时间线是常驻区域，不在抽屉内渲染） */
type MobilePanelName = 'assets' | 'properties' | 'agent';

/** D2：1024–1439px 单栏合并停靠时的右侧活跃标签 */
export type RightDockTab = 'properties' | 'agent';

/** 桌面端中心预览 + 时间线区域不可压缩的最小宽度（WP-0.1） */
export const CENTER_MIN_WIDTH = 480;

interface WorkspaceState {
  /** Panel visibility */
  panels: WorkspacePanel;
  /** Panel widths in pixels */
  panelWidths: {
    assets: number;
    properties: number;
    agent: number;
  };
  /** Timeline height in pixels */
  timelineHeight: number;
  /** Whether the timeline is collapsed */
  timelineCollapsed: boolean;
  /** Active bottom tab in timeline area */
  activeBottomTab: 'timeline' | 'keyframes' | 'audio';
  /** 轮69：<lg 视口下的折叠抽屉面板（桌面端恒为 null，不持久化） */
  mobilePanel: MobilePanelName | null;
  /** D2：1024–1439px 单右栏模式下的当前标签 */
  rightActiveTab: RightDockTab;

  // Actions
  togglePanel: (panel: keyof WorkspacePanel) => void;
  setMobilePanel: (panel: MobilePanelName | null) => void;
  setRightActiveTab: (tab: RightDockTab) => void;
  openRightTab: (tab: RightDockTab) => void;
  setPanelWidth: (panel: keyof WorkspacePanel, width: number) => void;
  setTimelineHeight: (height: number) => void;
  toggleTimelineCollapsed: () => void;
  setActiveBottomTab: (tab: 'timeline' | 'keyframes' | 'audio') => void;
  resetLayout: () => void;
}

const DEFAULT_PANEL_WIDTHS = {
  assets: 260,
  properties: 280,
  agent: 340,
};

/** 各面板宽度上下限（Agent 放宽见 setPanelWidth 注释）。 */
const PANEL_WIDTH_LIMITS: Record<string, [number, number]> = {
  assets: [200, 500],
  properties: [200, 500],
  agent: [240, 1100],
};

const DEFAULT_TIMELINE_HEIGHT = 280;

/** Safe layout loader — guards against malformed localStorage data. */
function loadLayout() {
  try {
    const raw = loadPref('layout', {
      panels: { assets: true, properties: true, agent: true, timeline: true },
      panelWidths: { ...DEFAULT_PANEL_WIDTHS },
      timelineHeight: DEFAULT_TIMELINE_HEIGHT,
    });
    return {
      panels: raw?.panels && typeof raw.panels === 'object'
        ? {
          // 缺失的键视为默认可见（旧版本数据没有 agent 键时不应把面板永久隐藏）
          assets: raw.panels.assets === undefined ? true : Boolean(raw.panels.assets),
          properties: raw.panels.properties === undefined ? true : Boolean(raw.panels.properties),
          agent: raw.panels.agent === undefined ? true : Boolean(raw.panels.agent),
          timeline: raw.panels.timeline === undefined ? true : Boolean(raw.panels.timeline),
        }
        : { assets: true, properties: true, agent: true, timeline: true },
      panelWidths: raw?.panelWidths && typeof raw.panelWidths === 'object'
        ? {
          assets: typeof raw.panelWidths.assets === 'number' ? raw.panelWidths.assets : DEFAULT_PANEL_WIDTHS.assets,
          properties: typeof raw.panelWidths.properties === 'number' ? raw.panelWidths.properties : DEFAULT_PANEL_WIDTHS.properties,
          agent: typeof raw.panelWidths.agent === 'number' ? raw.panelWidths.agent : DEFAULT_PANEL_WIDTHS.agent,
        }
        : { ...DEFAULT_PANEL_WIDTHS },
      timelineHeight: typeof raw?.timelineHeight === 'number' ? raw.timelineHeight : DEFAULT_TIMELINE_HEIGHT,
    };
  } catch {
    return {
      panels: { assets: true, properties: true, agent: true, timeline: true },
      panelWidths: { ...DEFAULT_PANEL_WIDTHS },
      timelineHeight: DEFAULT_TIMELINE_HEIGHT,
    };
  }
}

/** 计算给定面板在当前视口下允许的最大宽度，确保中心预览+时间线不少于 CENTER_MIN_WIDTH。 */
function maxWidthForViewport(
  panel: 'assets' | 'properties' | 'agent',
  panels: WorkspacePanel,
  widths: WorkspaceState['panelWidths'],
  rightActiveTab: RightDockTab,
): number {
  const [minW, hardMax] = PANEL_WIDTH_LIMITS[panel];
  if (typeof window === 'undefined' || !window.innerWidth || window.innerWidth < 1024) {
    return hardMax;
  }
  const vw = window.innerWidth;
  const dualRight = vw >= 1440;
  let otherWidth = 12; // 分隔条预留
  if (panel !== 'assets' && panels.assets) {
    otherWidth += widths.assets;
  }
  if (dualRight) {
    if (panel !== 'properties' && panels.properties) otherWidth += widths.properties;
    if (panel !== 'agent' && panels.agent) otherWidth += widths.agent;
  } else if (panel === 'assets' && (panels.properties || panels.agent)) {
    otherWidth += widths[rightActiveTab];
  }
  const budget = vw - otherWidth - CENTER_MIN_WIDTH;
  return Math.max(minW, Math.min(hardMax, budget));
}

const layout = loadLayout();

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  panels: layout.panels,
  panelWidths: layout.panelWidths,
  timelineHeight: layout.timelineHeight,
  timelineCollapsed: false,
  activeBottomTab: 'timeline',
  mobilePanel: null,
  rightActiveTab: 'agent',

  togglePanel: (panel) =>
    set((state) => ({
      panels: { ...state.panels, [panel]: !state.panels[panel] },
    })),

  setMobilePanel: (panel) => set({ mobilePanel: panel }),

  setRightActiveTab: (tab) => set({ rightActiveTab: tab }),

  openRightTab: (tab) =>
    set((state) => ({
      rightActiveTab: tab,
      panels: { ...state.panels, [tab]: true },
    })),

  setPanelWidth: (panel, width) =>
    set((state) => {
      if (panel === 'timeline') return state;
      const [minW] = PANEL_WIDTH_LIMITS[panel];
      const maxW = maxWidthForViewport(panel, state.panels, state.panelWidths, state.rightActiveTab);
      return {
        panelWidths: {
          ...state.panelWidths,
          [panel]: Math.max(minW, Math.min(maxW, width)),
        },
      };
    }),

  setTimelineHeight: (height) =>
    set({ timelineHeight: Math.max(150, Math.min(600, height)) }),

  toggleTimelineCollapsed: () =>
    set((state) => ({ timelineCollapsed: !state.timelineCollapsed })),

  setActiveBottomTab: (tab) => set({ activeBottomTab: tab }),

  resetLayout: () =>
    set({
      panels: { assets: true, properties: true, agent: true, timeline: true },
      panelWidths: { ...DEFAULT_PANEL_WIDTHS },
      timelineHeight: DEFAULT_TIMELINE_HEIGHT,
      timelineCollapsed: false,
      rightActiveTab: 'agent',
    }),
}));

// Persist layout changes (debounced to avoid excessive localStorage writes)
let _persistTimer: ReturnType<typeof setTimeout> | null = null;
useWorkspaceStore.subscribe((state) => {
  if (_persistTimer) clearTimeout(_persistTimer);
  _persistTimer = setTimeout(() => {
    savePref('layout', {
      panels: state.panels,
      panelWidths: state.panelWidths,
      timelineHeight: state.timelineHeight,
    });
  }, 300);
});
