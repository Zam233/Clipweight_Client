// @vitest-environment jsdom
/**
 * WP-0.3 回归：
 * 1. ApprovalRows 收到 approval_result 或批准成功后不重弹 ExecPermissionDialog；
 * 2. capped 终态按终态对待（TaskArtifacts 启用、TaskToolTrace 停止轮询）；
 * 3. PlanPanel 正确收到 onStart / onReplan 回调。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CopilotTaskRunTab } from './CopilotTaskRunTab';
import { useCopilotStore, REQUIREMENTS_TAB } from '@/stores/copilotStore';
import type { TaskEvent } from '@/types/task';

const h = vi.hoisted(() => ({
  task: null as Record<string, unknown> | null,
  events: [] as TaskEvent[],
  start: vi.fn(() => Promise.resolve()),
  replan: vi.fn(() => Promise.resolve()),
  approveExec: vi.fn(() => Promise.resolve()),
  rejectExec: vi.fn(() => Promise.resolve()),
  lastArtifactsEnabled: null as boolean | null,
  lastPlanProps: null as { onStart?: () => void; onReplan?: () => void } | null,
}));

vi.mock('@/features/task/useTaskEvents', () => ({ useTaskEvents: () => undefined }));
vi.mock('@/services/api', () => ({
  supervisorApi: {
    approveExec: h.approveExec,
    rejectExec: h.rejectExec,
  },
}));
vi.mock('@/stores/taskStore', () => ({
  useTaskStore: (sel: (s: Record<string, unknown>) => unknown) => sel({
    task: h.task,
    events: h.events,
    runEvents: h.events,
    loading: false,
    error: '',
    hasEarlierEvents: false,
    seqGap: null,
    loadEarlierEvents: vi.fn(),
    start: h.start,
    replan: h.replan,
    pause: vi.fn(),
    resume: vi.fn(),
    cancel: vi.fn(),
    inject: vi.fn(),
  }),
}));
vi.mock('@/features/task/EventFeed', () => ({ EventFeed: () => <div data-testid="event-feed" /> }));
vi.mock('@/features/task/PlanPanel', () => ({
  PlanPanel: (props: { onStart?: () => void; onReplan?: () => void }) => {
    h.lastPlanProps = props;
    return (
      <div data-testid="plan-panel">
        <button type="button" onClick={props.onStart}>start-plan</button>
        <button type="button" onClick={props.onReplan}>replan-plan</button>
      </div>
    );
  },
}));
vi.mock('@/features/task/TaskArtifacts', () => ({
  TaskArtifacts: (props: { enabled?: boolean }) => {
    h.lastArtifactsEnabled = Boolean(props.enabled);
    return <div data-testid="artifacts" data-enabled={String(Boolean(props.enabled))} />;
  },
}));
vi.mock('@/features/task/TaskToolbar', () => ({ TaskToolbar: () => <div data-testid="toolbar" /> }));
vi.mock('@/features/task/TaskRuns', () => ({ TaskRuns: () => null }));
vi.mock('@/features/task/TaskToolTrace', () => ({
  TaskToolTrace: (props: { active?: boolean }) => <div data-testid="tool-trace" data-active={String(Boolean(props.active))} />,
}));

describe('WP-0.3 CopilotTaskRunTab 回归', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.task = null;
    h.events = [];
    h.lastArtifactsEnabled = null;
    h.lastPlanProps = null;
    useCopilotStore.setState({ projectId: 'p1', tabs: [REQUIREMENTS_TAB], activeId: REQUIREMENTS_TAB.id });
  });
  afterEach(() => cleanup());

  it('已存在 approval_result 时不再自动弹出 ExecPermissionDialog 且不显示待操作按钮', () => {
    h.events = [
      { seq: 1, type: 'approval_request', ts: '', message: '执行命令', detail: { approval_id: 'ap_done', risk: 'low', command: 'echo 1' } },
      { seq: 2, type: 'approval_result', ts: '', message: '已授权', detail: { approval_id: 'ap_done', status: 'approved' } },
    ];
    render(<CopilotTaskRunTab taskId="t1" />);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[data-approval-approve="ap_done"]')).toBeNull();
  });

  it('批准成功后将 approvalId 加入 dismissed，ExecPermissionDialog 不再无限重弹', async () => {
    h.events = [
      { seq: 1, type: 'approval_request', ts: '', message: '执行命令', detail: { approval_id: 'ap_live', risk: 'low', command: 'echo hi' } },
    ];
    render(<CopilotTaskRunTab taskId="t1" />);
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();

    const approveBtn = dialog!.querySelector('button:not([data-testid])') as HTMLButtonElement | null;
    const allBtns = Array.from(dialog!.querySelectorAll('button'));
    const confirmBtn = allBtns.find((b) => /批准|授权|允许|Approve/i.test(b.textContent ?? '')) ?? approveBtn;
    expect(confirmBtn).toBeTruthy();
    fireEvent.click(confirmBtn!);

    await waitFor(() => expect(h.approveExec).toHaveBeenCalledWith('t1', 'ap_live', true, false));
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
  });

  it('capped 终态启用 TaskArtifacts 并停止 TaskToolTrace 轮询', () => {
    h.task = {
      id: 't_cap',
      status: 'capped',
      plan: { version: 1, steps: [], hypothesis_only: true },
      finish: { conclusion: '达到上限已交付', reason: 'capped', completed: ['step1'], unfinished: [] },
      usage: { turns: 10, tool_calls: 10, tokens: 100, cost_usd: 0.1, wall_sec: 10, unknown_cost_calls: 0 },
      limits: { max_turns: 10, max_tool_calls: 100, max_wall_sec: 0, budget_usd: null },
    };
    render(<CopilotTaskRunTab taskId="t_cap" />);
    expect(h.lastArtifactsEnabled).toBe(true);
    expect(screen.getByTestId('tool-trace').getAttribute('data-active')).toBe('false');
  });

  it('PlanPanel 正确接收 onStart 与 onReplan 并调用 taskStore', () => {
    h.task = {
      id: 't_plan',
      status: 'planned',
      plan: { version: 1, steps: [], hypothesis_only: true },
      finish: null,
      usage: { turns: 0, tool_calls: 0, tokens: 0, cost_usd: 0, wall_sec: 0, unknown_cost_calls: 0 },
      limits: { max_turns: 10, max_tool_calls: 100, max_wall_sec: 0, budget_usd: null },
    };
    render(<CopilotTaskRunTab taskId="t_plan" />);
    fireEvent.click(screen.getByText('start-plan'));
    fireEvent.click(screen.getByText('replan-plan'));
    expect(h.start).toHaveBeenCalledWith('t_plan');
    expect(h.replan).toHaveBeenCalledWith('t_plan');
  });
});
