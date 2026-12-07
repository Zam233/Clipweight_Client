// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DeliverySummaryCard } from './DeliverySummaryCard';
import { usePreviewStore } from '@/stores/previewStore';
import { useCopilotStore } from '@/stores/copilotStore';

describe('DeliverySummaryCard (M3-FE-2 / M4-FE-1)', () => {
  beforeEach(() => {
    usePreviewStore.setState({ currentTimeSec: 0, isPlaying: true });
  });

  it('renders scene diffs, hit rate, unassigned explanations, and jumps preview on click', () => {
    render(
      <DeliverySummaryCard
        data={{
          headline: '全片增量交付完成',
          scene_count: 2,
          duration_sec: 125,
          assigned_count: 11,
          total_materials: 13,
          scenes: [
            { scene_id: 'A04', title: '牢大冰红茶', summary: '替换 720p 模糊图为高清梗图', time_sec: 64 },
            { scene_id: 'A08', title: '降格引文卡', summary: '修复 \\n 换行符并重新对齐字幕', time_sec: 531 },
          ],
          unassigned: [
            { path: 'materials/images/extra.png', reason: '目标幕槽位已满' },
          ],
          visual_judge: {
            checked: 16,
            passed: 15,
            repaired: 1,
            avg_score: 4.6,
          },
          animation_artifacts: [
            { clip_id: 'mg_01', plan_path: 'artifacts/animation/mg_01.plan.json' },
          ],
        }}
      />,
    );

    expect(screen.getByTestId('delivery-summary-card')).toBeTruthy();
    expect(screen.getByTestId('delivery-hit-rate').textContent).toContain('11');
    expect(screen.getByTestId('delivery-judge-badge').textContent).toContain('15');
    expect(screen.getByTestId('delivery-unassigned').textContent).toContain('目标幕槽位已满');

    fireEvent.click(screen.getByTestId('delivery-seek-A08'));
    expect(usePreviewStore.getState().currentTimeSec).toBe(531);
    expect(usePreviewStore.getState().isPlaying).toBe(false);

    fireEvent.click(screen.getByText('mg_01.plan.json'));
    const tabs = useCopilotStore.getState().tabs;
    expect(tabs.some((t) => t.kind === 'artifact' && t.payload?.path === 'artifacts/animation/mg_01.plan.json')).toBe(true);
  });
});
