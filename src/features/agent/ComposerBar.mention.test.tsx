// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ComposerBar } from './ComposerBar';
import { useAgentStore } from '@/stores/agentStore';
import { useTimelineStore } from '@/stores/timelineStore';

beforeEach(() => {
  useAgentStore.setState({ requirementsSessionId: 'sess_mention_1' });
  useTimelineStore.setState({
    timeline: {
      fps: 30,
      width: 1920,
      height: 1080,
      scenes: [
        { scene_id: 'A04', act_index: 3, title: '牢大冰红茶', start_sec: 30, end_sec: 48, shot_count: 4, status: 'ready' },
      ],
      tracks: [
        {
          id: 't_caption',
          name: '字幕轨',
          kind: 'caption',
          index: 0,
          muted: false,
          locked: false,
          clips: [
            { id: 'cap_1', kind: 'caption', track_id: 't_caption', asset_id: '', start_sec: 31, duration_sec: 3, text: '核心反转台词' } as never,
          ],
        },
      ],
    } as never,
  });
});

afterEach(cleanup);

describe('ComposerBar @mention & quick prompts (R4-FE-1)', () => {
  it('opens @mention popover lazily, selects scene via keyboard Enter, and forwards context_refs on submit', () => {
    const onSendChat = vi.fn();
    render(
      <ComposerBar
        busy={false}
        selectedClips={[]}
        intentPending={null}
        onConfirmIntent={vi.fn()}
        onCancelIntent={vi.fn()}
        onSendChat={onSendChat}
        onSendEdit={vi.fn()}
        onCancelInFlight={vi.fn()}
        onUploadFile={vi.fn()}
      />,
    );

    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '请修改 @A04' } });

    expect(screen.getByTestId('composer-mention-popover')).toBeTruthy();
    expect(screen.getByTestId('mention-option-scene-A04')).toBeTruthy();

    // Press Enter to pick the highlighted mention
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(screen.getByTestId('composer-mention-pill-scene-A04')).toBeTruthy();

    // Press Enter again to submit the message
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onSendChat).toHaveBeenCalledTimes(1);
    const [, msg, , refs] = onSendChat.mock.calls[0];
    expect(msg).toContain('A04');
    expect(refs).toEqual([{ kind: 'scene', id: 'A04', label: 'A04 牢大冰红茶' }]);
  });

  it('toggles context-aware quick prompt templates and prefills textarea', () => {
    render(
      <ComposerBar
        busy={false}
        selectedClips={[]}
        intentPending={null}
        onConfirmIntent={vi.fn()}
        onCancelIntent={vi.fn()}
        onSendChat={vi.fn()}
        onSendEdit={vi.fn()}
        onCancelInFlight={vi.fn()}
        onUploadFile={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId('composer-quick-toggle'));
    const box = screen.getByTestId('composer-quick-prompts');
    const firstBtn = box.querySelector('button') as HTMLButtonElement;
    expect(firstBtn).toBeTruthy();
    fireEvent.click(firstBtn);
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(textarea.value.length).toBeGreaterThan(4);
  });
});
