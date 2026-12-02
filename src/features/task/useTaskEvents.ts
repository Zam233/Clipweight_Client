/**
 * 任务事件订阅（路线 C / C4 / WP-1.2 / WP-1.4）。
 *
 * WP-1.4 升级：
 * - S5：收到 `task_end` 后触发保序 `refreshAfterTaskEnd(taskId)` 补水 `usage/closeout/escrow`；
 * - S6：`_terminal()` 跳过 `resume` 前已见过的旧 `task_end` seq，使恢复运行后立即重连；
 * - S7：全部 SSE 回调严格校验 `activeTaskId === taskId`，防止后台子 Agent Tab 覆写主任务连接态；
 * - S10：建连前保持 `'loading'`，待 `onOpen` 或首帧确认再转 `'live'`。
 */

import { useEffect } from 'react';

import { connectSseStream } from '@/services/api/sseStream';
import type { SseStreamHandle } from '@/services/api/sseStream';
import { taskApi } from '@/services/api/task';
import { useTaskStore } from '@/stores/taskStore';
import type { TaskEvent } from '@/types/task';

/** 只认 TaskEvent 形状（有 seq + type），其余丢弃——不猜、不兜底。 */
export function toTaskEvent(raw: unknown): TaskEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const ev = raw as Partial<TaskEvent>;
  if (typeof ev.seq !== 'number' || typeof ev.type !== 'string') return null;
  const causation = typeof ev.causation_id === 'string' ? ev.causation_id : '';
  return {
    seq: ev.seq,
    type: ev.type,
    ts: String(ev.ts || ''),
    message: String(ev.message || ''),
    detail: (ev.detail as Record<string, unknown>) || {},
    ...(causation ? { causation_id: causation } : {}),
    ...(typeof ev.run_id === 'string' && ev.run_id ? { run_id: ev.run_id } : {}),
    ...(typeof ev.trace_id === 'string' && ev.trace_id ? { trace_id: ev.trace_id } : {}),
    ...(typeof ev.span === 'string' && ev.span ? { span: ev.span } : {}),
  };
}

interface TaskSub {
  refs: number;
  handle: SseStreamHandle | null;
  closed: boolean;
  reconnectTick: number;
}

const _taskSubs = new Map<string, TaskSub>();

function _terminal(): boolean {
  const st = useTaskStore.getState();
  if (st.task && ['done', 'failed', 'cancelled', 'capped', 'unknown_terminal'].includes(st.task.status)) {
    return true;
  }
  const lastEv = st.events[st.events.length - 1];
  // S6：resume 后忽略旧 task_end，仅对 seq > ignoreEndUpToSeq 的新 task_end 视作终态
  return Boolean(lastEv && lastEv.type === 'task_end' && lastEv.seq > st.ignoreEndUpToSeq);
}

export function useTaskEvents(taskId: string | null, enabled = true): void {
  const applyEvent = useTaskStore((s) => s.applyEvent);
  const hydrateEvents = useTaskStore((s) => s.hydrateEvents);
  const setStreamLink = useTaskStore((s) => s.setStreamLink);
  const refreshAfterTaskEnd = useTaskStore((s) => s.refreshAfterTaskEnd);
  const reconnectTick = useTaskStore((s) => s.streamReconnectTick);

  useEffect(() => {
    if (!taskId || !enabled) return;
    let entry = _taskSubs.get(taskId);
    const isManualReconnect = Boolean(entry && entry.reconnectTick !== reconnectTick);
    if (!entry) {
      entry = { refs: 0, handle: null, closed: false, reconnectTick };
      _taskSubs.set(taskId, entry);
    }
    entry.refs += 1;
    const sub = entry;

    const isActive = () => useTaskStore.getState().activeTaskId === taskId;

    const close = () => {
      sub.closed = true;
      sub.handle?.close();
      sub.handle = null;
    };

    const start = async () => {
      sub.closed = false;
      sub.reconnectTick = reconnectTick;
      sub.handle?.close();
      sub.handle = null;
      if (sub.refs <= 0) return;

      const curActive = useTaskStore.getState().activeTaskId;
      if (curActive && curActive !== taskId) return;

      if (isActive() || !curActive) {
        setStreamLink('loading', { retryCount: 0, error: '' });
      }
      await hydrateEvents(taskId, { sinceSeq: 0, limit: 2000 });
      if (sub.closed || sub.refs <= 0) return;
      if (!isActive()) return;
      if (_terminal()) {
        setStreamLink('ended', { retryCount: 0, error: '' });
        close();
        return;
      }
      // S10：建连前保持 'loading'，待 onOpen 或首条有效事件再置 'live'
      sub.handle = connectSseStream({
        url: () => taskApi.eventsStreamUrl(taskId, useTaskStore.getState().lastSeq),
        onOpen: () => {
          if (sub.closed || sub.refs <= 0 || !isActive()) return;
          setStreamLink('live', { retryCount: 0, error: '' });
        },
        onMessage: (raw) => {
          if (sub.closed || sub.refs <= 0 || !isActive()) return;
          const event = toTaskEvent(raw);
          if (!event) return;
          applyEvent(event, taskId);
          if (event.type === 'task_end') {
            setStreamLink('ended', { retryCount: 0, error: '' });
            close();
            // S5：补水任务终态的 usage / closeout / escrow / blocker_code
            void refreshAfterTaskEnd(taskId);
          } else if (useTaskStore.getState().streamLink !== 'live') {
            setStreamLink('live', { retryCount: 0, error: '' });
          }
        },
        onRetry: (attempt) => {
          if (sub.closed || sub.refs <= 0 || !isActive()) return;
          setStreamLink('retry', { retryCount: attempt });
          const last = useTaskStore.getState().lastSeq;
          void hydrateEvents(taskId, { sinceSeq: last, limit: 2000 });
        },
        onStall: () => {
          if (sub.closed || sub.refs <= 0 || !isActive()) return;
          setStreamLink('stalled');
        },
        onAuthError: () => {
          if (sub.closed || sub.refs <= 0 || !isActive()) return;
          setStreamLink('down', { error: 'HTTP 401' });
        },
        onGiveUp: () => {
          if (sub.closed || sub.refs <= 0 || !isActive()) return;
          setStreamLink('down');
        },
      });
    };

    if (sub.refs === 1 || isManualReconnect) void start();

    return () => {
      sub.refs -= 1;
      if (sub.refs <= 0) {
        close();
        if (_taskSubs.get(taskId) === sub) _taskSubs.delete(taskId);
      }
    };
  }, [taskId, enabled, applyEvent, hydrateEvents, setStreamLink, refreshAfterTaskEnd, reconnectTick]);
}
