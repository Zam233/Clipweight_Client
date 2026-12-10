// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TaskFinishSummary } from './TaskFinishSummary';

afterEach(cleanup);

describe('TaskFinishSummary scene resume card (R1-FE-1)', () => {
  it('renders completed vs pending scene pills and triggers resume callback on capped task', () => {
    const onResume = vi.fn();
    render(
      <TaskFinishSummary
        status="capped"
        finish={{
          conclusion: '已达到本轮上限，部分幕已完成并保留缓存。',
          completed: ['A01 完成', 'A02 完成'],
          unfinished: ['A03 未完成', 'A04 未完成'],
          reason: 'capped',
          terminal_reason: 'capped',
          scene_status: [
            { scene_id: 'A01', title: '开场', state: 'idle', done: true },
            { scene_id: 'A02', title: '铺垫', state: 'idle', done: true },
            { scene_id: 'A03', title: '高潮', state: 'failed', done: false },
            { scene_id: 'A04', title: '收尾', state: 'cancelled', done: false },
          ],
        }}
        onResumeRemainingScenes={onResume}
      />,
    );

    expect(screen.getByTestId('finish-scenes-completed').textContent).toContain('A01');
    expect(screen.getByTestId('finish-scenes-completed').textContent).toContain('A02');
    expect(screen.getByTestId('finish-scenes-pending').textContent).toContain('A03');
    expect(screen.getByTestId('finish-scenes-pending').textContent).toContain('A04');

    fireEvent.click(screen.getByTestId('resume-remaining-scenes-btn'));
    expect(onResume).toHaveBeenCalledWith(['A03', 'A04']);
  });

  it('hides resume button when task status is done', () => {
    render(
      <TaskFinishSummary
        status="done"
        finish={{
          conclusion: '全部完成',
          completed: ['A01'],
          unfinished: [],
          reason: 'achieved',
          scene_status: [{ scene_id: 'A01', state: 'idle', done: true }],
        }}
      />,
    );
    expect(screen.queryByTestId('resume-remaining-scenes-btn')).toBeNull();
  });
});
