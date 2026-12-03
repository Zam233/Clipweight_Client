// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LiveStreamBanner } from './LiveStreamBanner';
import { EventFeed } from '@/features/task/EventFeed';
import { TaskToolTrace } from '@/features/task/TaskToolTrace';
import { TimelineDiffView } from '@/features/agent/TimelineDiffView';
import { Markdown } from '@/components/shared/Markdown';
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { taskApi } from '@/services/api';
import type { TaskEvent } from '@/types/task';
import type { Timeline } from '@/types/timeline';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('WP-1.4 Copilot/SSE & D3 Diff UI', () => {
  it('LiveStreamBanner shows reconnect button when stalled (while running) or down, and suppresses stalled when idle', () => {
    const onReconnect = vi.fn();
    const { rerender } = render(
      <LiveStreamBanner
        link="stalled"
        running={false}
        onReconnect={onReconnect}
      />,
    );
    expect(screen.queryByTestId('live-stream-banner')).toBeNull();

    rerender(
      <LiveStreamBanner
        link="stalled"
        running
        onReconnect={onReconnect}
      />,
    );
    const btn = screen.getByTestId('live-stream-reconnect');
    fireEvent.click(btn);
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it('EventFeed supports keyword search and only-failed toggle', () => {
    const events: TaskEvent[] = [
      { seq: 1, type: 'tool_result', ts: '2026-11-29T00:00:01Z', message: 'trim ok', detail: { tool: 'video_trim', status: 'ok' } },
      { seq: 2, type: 'tool_result', ts: '2026-11-29T00:00:02Z', message: 'render boom', detail: { tool: 'ffmpeg_render', status: 'error' } },
      { seq: 3, type: 'step_start', ts: '2026-11-29T00:00:03Z', message: 'edit start', detail: { stage: 'edit' } },
    ];
    render(<EventFeed events={events} />);
    fireEvent.click(screen.getByTestId('event-feed-only-failed'));
    expect(screen.getByText(/render boom/)).toBeTruthy();
    expect(screen.queryByText(/trim ok/)).toBeNull();

    fireEvent.click(screen.getByTestId('event-feed-only-failed'));
    fireEvent.change(screen.getByTestId('event-feed-search'), { target: { value: 'trim' } });
    expect(screen.getByText(/trim ok/)).toBeTruthy();
    expect(screen.queryByText(/render boom/)).toBeNull();
  });

  it('TaskToolTrace shows attempt selector when a single stage has multiple attempts', async () => {
    vi.spyOn(taskApi, 'toolCalls').mockResolvedValue({
      task_id: 't1',
      stage: 'edit',
      attempt: 2,
      path: 'reports/tool_calls/edit-2.json',
      available: ['edit-1', 'edit-2'],
      total: 1,
      failed: 0,
      internal: 0,
      offset: 0,
      limit: 200,
      has_more: false,
      items: [{ seq: 1, tool: 'video_trim', status: 'ok', duration_ms: 50 }],
    } as never);

    render(<TaskToolTrace taskId="t1" active={false} />);
    const toggle = await screen.findByTestId('tool-trace-toggle');
    fireEvent.click(toggle);
    await waitFor(() => {
      const stagesDiv = screen.getByTestId('tool-trace-stages');
      expect(stagesDiv.querySelectorAll('button').length).toBe(2);
    });
  });

  it('TimelineDiffView renders non-occluding drawer, click-to-seek, expandable field diff, and merge select-all', () => {
    const current: Timeline = {
      id: 'tl1',
      fps: 30,
      width: 1920,
      height: 1080,
      duration_sec: 10,
      tracks: [
        {
          id: 't1',
          name: 'V1',
          kind: 'video',
          muted: false,
          locked: false,
          index: 0,
          clips: [
            { id: 'c1', track_id: 't1', asset_id: 'a1', kind: 'video', start_sec: 2.5, duration_sec: 3, source_offset_sec: 0, speed: 1, volume: 1, opacity: 1, keyframes: [], metadata: { title: 'Intro' } },
          ],
        },
      ],
    };
    const proposed: Timeline = {
      ...current,
      tracks: [
        {
          ...current.tracks[0],
          clips: [
            { ...current.tracks[0].clips[0], duration_sec: 5 },
            { id: 'c2', track_id: 't1', asset_id: 'a2', kind: 'video', start_sec: 7.5, duration_sec: 2, source_offset_sec: 0, speed: 1, volume: 1, opacity: 1, keyframes: [], metadata: { title: 'Outro' } },
          ],
        },
      ],
    };

    useTimelineStore.getState().setTimeline(current);
    const seekSpy = vi.spyOn(usePreviewStore.getState(), 'setCurrentTime');
    render(<TimelineDiffView agentTimeline={proposed} onDone={vi.fn()} />);

    expect(screen.getByTestId('timeline-diff-drawer')).toBeTruthy();

    // Click modified row to seek playhead & expand before->after field diff
    fireEvent.click(screen.getByText('Intro'));
    expect(seekSpy).toHaveBeenCalledWith(2.5);
    const fields = screen.getByTestId('diff-fields-c1');
    expect(fields.textContent).toContain('duration_sec');
    expect(fields.textContent).toContain('3');
    expect(fields.textContent).toContain('5');

    // Merge mode: select all & clear all
    fireEvent.click(screen.getByRole('button', { name: /选择合并/ }));
    fireEvent.click(screen.getByRole('button', { name: /全选/ }));
    expect(screen.getByRole('button', { name: /合并所选.*2/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /清空/ }));
    expect(screen.getByRole('button', { name: /合并所选.*0/ })).toBeTruthy();
  });

  it('Markdown tolerates unclosed streaming code fences without losing text', () => {
    const { container } = render(<Markdown text={'Hello\n```ts\nconst x = 1;'} />);
    expect(container.textContent).toContain('Hello');
    expect(container.textContent).toContain('const x = 1;');
  });
});
