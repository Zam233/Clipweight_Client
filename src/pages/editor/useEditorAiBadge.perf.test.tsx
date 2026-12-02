// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useEditorAiBadge } from './useEditorAiRuntime';
import { useAgentStore } from '@/stores/agentStore';
import {
  flushPendingChunks,
  setChunkBatchingForTest,
  useSessionTimelineStore,
} from '@/stores/sessionTimelineStore';
import {
  flushPendingThinking,
  setThinkingBatchingForTest,
  useTaskStore,
} from '@/stores/taskStore';
import type { SessionTimelineItem } from '@/features/sessionTimeline/types';

function mkItem(partial: Partial<SessionTimelineItem> & Pick<SessionTimelineItem, 'seq' | 'type'>): SessionTimelineItem {
  return {
    turn: 1,
    time: '2026-12-02T00:00:00Z',
    source: 'requirements',
    ref: '',
    state: 'done',
    content: '',
    content_ref: null,
    content_inline: true,
    meta: {},
    ...partial,
  };
}

function BadgeProbe({ onRender }: { onRender: () => void }) {
  onRender();
  const badge = useEditorAiBadge();
  return (
    <div
      data-testid="badge-probe"
      data-approvals={badge.pendingApprovals}
      data-questions={badge.pendingQuestions}
      data-stage={badge.stage}
      data-link={badge.streamLink}
    />
  );
}

describe('WP-3.1 · useEditorAiBadge 60 tok/s 高频流性能守卫 (S14)', () => {
  beforeEach(() => {
    setChunkBatchingForTest(false);
    setThinkingBatchingForTest(false);
    useSessionTimelineStore.getState().reset();
    useTaskStore.getState().reset();
    useAgentStore.setState({
      requirementsSessionId: 'sess-perf',
      requirementsStatus: 'gathering',
      requirementsBusy: false,
      agentTimeline: null,
    });
  });

  afterEach(() => {
    setChunkBatchingForTest(false);
    setThinkingBatchingForTest(false);
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('连续 100 帧 chunk 与 100 帧 thinking delta 不触发 useEditorAiBadge 订阅组件任何重绘', () => {
    const renders = vi.fn();
    useTaskStore.setState({ activeTaskId: 'task-perf' });
    useSessionTimelineStore.getState().applyFrame('sess-perf', {
      op: 'append',
      item: mkItem({ seq: 1, type: 'content', state: 'streaming', content: '' }),
    });

    render(<BadgeProbe onRender={renders} />);
    expect(renders).toHaveBeenCalledTimes(1);

    act(() => {
      for (let i = 0; i < 100; i += 1) {
        useSessionTimelineStore.getState().applyFrame('sess-perf', {
          op: 'chunk',
          seq: 1,
          delta: `tok_${i} `,
        });
      }
      for (let seq = 1; seq <= 100; seq += 1) {
        useTaskStore.getState().applyEvent(
          {
            seq,
            type: 'thinking',
            ts: '2026-12-02T00:00:00Z',
            message: '',
            detail: { round: 1, delta: `step_${seq} ` },
          },
          'task-perf',
        );
      }
    });

    // 高频 chunk/thinking 零触碰 badge 索引：总渲染次数保持初始 1 次（0 次额外重绘）
    expect(renders).toHaveBeenCalledTimes(1);
    expect(String(useSessionTimelineStore.getState().bySession['sess-perf']?.[1]?.content)).toContain('tok_99');
  });

  it('审批/提问/阶段事件即时准确更新徽标，且跨 task 与 session 同一 ID 去重不重复计数', () => {
    const renders = vi.fn();
    useTaskStore.setState({ activeTaskId: 'task-perf' });
    render(<BadgeProbe onRender={renders} />);

    act(() => {
      useTaskStore.getState().applyEvent(
        { seq: 1, type: 'step_start', ts: '2026-12-02T00:00:00Z', message: '', detail: { stage: 'edit' } },
        'task-perf',
      );
      useTaskStore.getState().applyEvent(
        { seq: 2, type: 'approval_request', ts: '2026-12-02T00:00:00Z', message: '', detail: { approval_id: 'a1' } },
        'task-perf',
      );
      useSessionTimelineStore.getState().applyFrame('sess-perf', {
        op: 'append',
        item: mkItem({
          seq: 10,
          type: 'approval',
          state: 'streaming',
          meta: { approval_id: 'a1', status: 'pending' },
        }),
      });
      useSessionTimelineStore.getState().applyFrame('sess-perf', {
        op: 'append',
        item: mkItem({
          seq: 11,
          type: 'question',
          state: 'streaming',
          meta: { question_id: 'q1' },
        }),
      });
    });

    const probe = screen.getByTestId('badge-probe');
    expect(probe.getAttribute('data-stage')).toBe('edit');
    expect(probe.getAttribute('data-approvals')).toBe('1');
    expect(probe.getAttribute('data-questions')).toBe('1');

    act(() => {
      useTaskStore.getState().applyEvent(
        { seq: 3, type: 'approval_result', ts: '2026-12-02T00:00:01Z', message: '', detail: { approval_id: 'a1', status: 'approved' } },
        'task-perf',
      );
      useSessionTimelineStore.getState().applyFrame('sess-perf', {
        op: 'append',
        item: mkItem({
          seq: 12,
          type: 'answer',
          state: 'done',
          content: 'yes',
          meta: { question_id: 'q1' },
        }),
      });
    });

    expect(probe.getAttribute('data-approvals')).toBe('0');
    expect(probe.getAttribute('data-questions')).toBe('0');
  });

  it('开启 rAF 合批时，同帧 60 条 chunk 合并为单次 store 提交，且 finish 到达前自动保序冲刷', () => {
    vi.useFakeTimers();
    setChunkBatchingForTest(true);
    setThinkingBatchingForTest(true);

    useSessionTimelineStore.getState().applyFrame('sess-perf', {
      op: 'append',
      item: mkItem({ seq: 1, type: 'content', state: 'streaming', content: '' }),
    });

    let bucketCommits = 0;
    const unsub = useSessionTimelineStore.subscribe((next, prev) => {
      if (next.bySession['sess-perf'] !== prev.bySession['sess-perf']) bucketCommits += 1;
    });

    for (let i = 0; i < 60; i += 1) {
      useSessionTimelineStore.getState().applyFrame('sess-perf', {
        op: 'chunk',
        seq: 1,
        delta: `${i},`,
      });
    }
    expect(bucketCommits).toBe(0);

    flushPendingChunks();
    expect(bucketCommits).toBe(1);
    expect(String(useSessionTimelineStore.getState().bySession['sess-perf']?.[1]?.content)).toContain('59,');

    // taskStore thinking rAF 合批
    useTaskStore.setState({ activeTaskId: 'task-perf' });
    let taskCommits = 0;
    const unsubTask = useTaskStore.subscribe((next, prev) => {
      if (next.events !== prev.events) taskCommits += 1;
    });
    for (let seq = 1; seq <= 30; seq += 1) {
      useTaskStore.getState().applyEvent(
        { seq, type: 'thinking', ts: '2026-12-02T00:00:00Z', message: '', detail: { round: 1, delta: `x${seq};` } },
        'task-perf',
      );
    }
    expect(taskCommits).toBe(0);
    flushPendingThinking();
    expect(taskCommits).toBe(1);
    expect(String((useTaskStore.getState().events[0]?.detail as { delta?: string })?.delta)).toContain('x30;');

    unsub();
    unsubTask();
  });
});
