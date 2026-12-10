// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PlanReviewPanel } from './PlanReviewPanel';

afterEach(cleanup);

describe('PlanReviewPanel per-scene style_override (R2-FE-1)', () => {
  it('shows override badge when style_override exists and emits updated override on edit', () => {
    const onChange = vi.fn();
    render(
      <PlanReviewPanel
        plan={{
          target_duration_sec: 30,
          sections: [
            { id: 'A01', name: '开场', t0: 0, t1: 15, purpose: '引入' },
            {
              id: 'A02',
              name: '高潮',
              t0: 15,
              t1: 30,
              purpose: '反转',
              style_override: { motion_intensity: 'high', color_palette: { accent: '#EF4444' } },
            },
          ],
        }}
        onChange={onChange}
        hideConfirm
      />,
    );

    expect(screen.queryByTestId('scene-override-badge-A01')).toBeNull();
    expect(screen.getByTestId('scene-override-badge-A02')).toBeTruthy();

    fireEvent.click(screen.getByTestId('scene-override-toggle-A01'));
    const editor = screen.getByTestId('scene-override-editor-A01');
    const select = editor.querySelector('select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'high' } });

    expect(onChange).toHaveBeenCalled();
    const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    expect(lastCall.sections[0].style_override.motion_intensity).toBe('high');
  });
});
