// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useWorkspaceStore, CENTER_MIN_WIDTH } from './workspaceStore';

describe('workspaceStore WP-0.1 viewport clamping & D2 right tab', () => {
  const origInnerWidth = window.innerWidth;

  beforeEach(() => {
    useWorkspaceStore.getState().resetLayout();
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
  });

  it('clamps agent width on 1280px viewport so center stage retains >= 480px', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    // On 1280px (<1440), single right dock mode; assets=260, dividers=12 → max agent = 1280 - 260 - 12 - 480 = 528
    useWorkspaceStore.getState().setPanelWidth('agent', 1000);
    const w = useWorkspaceStore.getState().panelWidths.agent;
    expect(w).toBeLessThanOrEqual(1280 - 260 - 12 - CENTER_MIN_WIDTH);
    expect(w).toBeGreaterThanOrEqual(240);
  });

  it('clamps agent width on 1440px dual-right viewport considering both assets and properties', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    // Dual right: assets=260, properties=280, dividers=12 → max agent = 1440 - 260 - 280 - 12 - 480 = 408
    useWorkspaceStore.getState().setPanelWidth('agent', 900);
    const w = useWorkspaceStore.getState().panelWidths.agent;
    expect(w).toBe(1440 - 260 - 280 - 12 - CENTER_MIN_WIDTH);
  });

  it('openRightTab switches active tab and guarantees panel visibility', () => {
    useWorkspaceStore.getState().togglePanel('properties');
    expect(useWorkspaceStore.getState().panels.properties).toBe(false);
    useWorkspaceStore.getState().openRightTab('properties');
    expect(useWorkspaceStore.getState().panels.properties).toBe(true);
    expect(useWorkspaceStore.getState().rightActiveTab).toBe('properties');
  });
});
