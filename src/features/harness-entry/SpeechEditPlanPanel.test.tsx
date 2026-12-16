// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { SpeechEditPlanPanel } from './SpeechEditPlanPanel';

const { mocks } = vi.hoisted(() => ({
  mocks: { getPlan: vi.fn(), patchPlan: vi.fn(), inject: vi.fn() },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      (opts ? `${key}:${JSON.stringify(opts)}` : key),
  }),
}));

vi.mock('@/services/api/speechEdit', () => ({
  speechEditApi: { getPlan: mocks.getPlan, patchPlan: mocks.patchPlan },
}));
vi.mock('@/services/api', () => ({
  taskApi: { inject: mocks.inject },
}));

const PLAN = {
  plan_id: 'sep_1', version: 1, source_asset_id: 'sha1', source_duration_sec: 12,
  estimated_duration_sec: 8, status: 'draft',
  items: [
    { id: 'e1', action: 'keep', src_start_sec: 0, src_end_sec: 5, reason_code: 'keep', text: '第一句', source: 'model' },
    { id: 'e2', action: 'keep', src_start_sec: 5, src_end_sec: 12, reason_code: 'keep', text: '第二句', source: 'model' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  cleanup();
  mocks.getPlan.mockResolvedValue({ task_id: 'task_1', plan: PLAN });
  mocks.patchPlan.mockResolvedValue({
    task_id: 'task_1',
    plan: { ...PLAN, version: 2, items: [PLAN.items[0], { ...PLAN.items[1], action: 'cut', reason_code: 'other' }] },
  });
  mocks.inject.mockResolvedValue({ injected: true });
});

describe('SpeechEditPlanPanel', () => {
  it('loads plan, toggles an item and saves via optimistic PATCH', async () => {
    render(<SpeechEditPlanPanel taskId="task_1" />);
    await waitFor(() => expect(screen.getByTestId('speech-edit-item-e1')).toBeTruthy());
    expect(mocks.getPlan).toHaveBeenCalledWith('task_1');
    expect(screen.getByTestId('speech-edit-plan-version').textContent).toBeTruthy();

    fireEvent.click(screen.getByTestId('speech-edit-toggle-e2'));
    fireEvent.click(screen.getByTestId('speech-edit-plan-save'));
    await waitFor(() => expect(mocks.patchPlan).toHaveBeenCalled());
    expect(mocks.patchPlan).toHaveBeenCalledWith('task_1', {
      version: 1,
      items: [{ id: 'e2', action: 'cut', reason_code: 'other' }],
    });
    await waitFor(() => expect(screen.getByTestId('speech-edit-plan-notice')).toBeTruthy());
  });

  it('confirm sends a message to the main agent instead of writing timeline directly', async () => {
    render(<SpeechEditPlanPanel taskId="task_1" />);
    await waitFor(() => expect(screen.getByTestId('speech-edit-plan-confirm')).toBeTruthy());
    fireEvent.click(screen.getByTestId('speech-edit-plan-confirm'));
    await waitFor(() => expect(mocks.inject).toHaveBeenCalled());
    expect(mocks.inject.mock.calls[0][0]).toBe('task_1');
    expect(String(mocks.inject.mock.calls[0][1])).toContain('"v0":"1"');
    expect(mocks.patchPlan).not.toHaveBeenCalled();
  });

  it('shows conflict error when PATCH returns 409', async () => {
    mocks.patchPlan.mockRejectedValue({ response: { status: 409 } });
    render(<SpeechEditPlanPanel taskId="task_1" />);
    await waitFor(() => expect(screen.getByTestId('speech-edit-item-e1')).toBeTruthy());
    fireEvent.click(screen.getByTestId('speech-edit-toggle-e1'));
    fireEvent.click(screen.getByTestId('speech-edit-plan-save'));
    await waitFor(() => expect(screen.getByTestId('speech-edit-plan-error')).toBeTruthy());
  });

  it('renders nothing when there is no plan (404)', async () => {
    mocks.getPlan.mockRejectedValue({ response: { status: 404 } });
    const { container } = render(<SpeechEditPlanPanel taskId="task_1" />);
    await waitFor(() => expect(mocks.getPlan).toHaveBeenCalled());
    expect(container.textContent).not.toContain('speech-edit-plan-panel');
  });
});
