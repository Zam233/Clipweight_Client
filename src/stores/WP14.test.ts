import { describe, it, expect, beforeEach } from 'vitest';
import { terminalStatusOf, useTaskStore } from './taskStore';
import { useSessionTimelineStore } from './sessionTimelineStore';

describe('WP-1.4 任务终态、缺口检测与时间线水合保护', () => {
  beforeEach(() => {
    useTaskStore.getState().reset();
    useSessionTimelineStore.getState().reset();
  });

  it('S5：terminalStatusOf 优先识别 detail.status=capped 与 detail.terminal_reason', () => {
    expect(terminalStatusOf('gate:max_rounds', 'capped', 'max_rounds')).toBe('capped');
    expect(terminalStatusOf('gate:budget', undefined, 'budget_exhausted')).toBe('capped');
    expect(terminalStatusOf('gate:legacy_only')).toBe('failed');
  });

  it('S17：applyEvent 实时检测 seqGap 且兼容 detail.text 思考合并', () => {
    useTaskStore.setState({ activeTaskId: 't1', lastSeq: 0, events: [] });
    useTaskStore.getState().applyEvent({
      seq: 1, type: 'thinking', ts: 't', message: '', detail: { text: '第一步', round: 1 },
    }, 't1');
    useTaskStore.getState().applyEvent({
      seq: 2, type: 'thinking', ts: 't', message: '', detail: { text: '，第二步', round: 1 },
    }, 't1');
    expect(useTaskStore.getState().events).toHaveLength(1);
    expect(useTaskStore.getState().events[0].detail.delta).toBe('第一步，第二步');

    // 跳号 seq=5（漏了 3..4）→ 标记 seqGap
    useTaskStore.getState().applyEvent({
      seq: 5, type: 'step_start', ts: 't', message: 'ok', detail: {},
    }, 't1');
    expect(useTaskStore.getState().seqGap).toEqual({ from: 3, to: 4 });
  });

  it('S4：sessionTimelineStore.hydrate 不把 done 降级回 streaming，也不截短正在增长的流式条目', () => {
    const store = useSessionTimelineStore.getState();
    store.hydrate('s1', [
      { seq: 1, time: 't1', type: 'assistant', state: 'done', content: '完整回答内容' } as never,
      { seq: 2, time: 't2', type: 'assistant', state: 'streaming', content: '正在流式输出的较长内容' } as never,
    ], { latestSeq: 2 });

    store.hydrate('s1', [
      { seq: 1, time: 't1', type: 'assistant', state: 'streaming', content: '半截' } as never,
      { seq: 2, time: 't2', type: 'assistant', state: 'streaming', content: '较短' } as never,
    ], { latestSeq: 2 });

    const b = useSessionTimelineStore.getState().bySession.s1;
    expect(b[1].state).toBe('done');
    expect(b[1].content).toBe('完整回答内容');
    expect(b[2].content).toBe('正在流式输出的较长内容');
  });
});
