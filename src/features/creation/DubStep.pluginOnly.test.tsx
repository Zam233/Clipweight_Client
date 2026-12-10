// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DubStep } from './DubStep';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...props }: { children: React.ReactNode; to: string; [k: string]: unknown }) => (
    <a href={props.to} {...props}>{children}</a>
  ),
}));

vi.mock('@/features/plugins/Slot', () => ({
  Slot: ({ name }: { name: string }) => <div data-testid={`mock-slot-${name}`} />,
}));

afterEach(cleanup);

const baseProps = {
  mode: 'voiceover' as const,
  done: false,
  audio: null,
  uploading: false,
  uploadErr: null,
  uploadNote: null,
  voices: [{ id: 'v1', voice_id: 'voice_1', voice_name: 'Demo', provider: 'edge' }] as never[],
  voicePick: '',
  autoDubPref: false,
  cutOnBeat: false,
  beatBpm: null,
  splitMode: 'period' as const,
  captions: [],
  captionTimes: [],
  dubOptionSources: { voices: [{ value: 'voice_1', label: 'Demo' }] },
  audioInputRef: { current: null },
  onPluginDubChange: vi.fn(),
  onVoicePickChange: vi.fn(),
  onAutoDubChange: vi.fn(),
  onCutOnBeatChange: vi.fn(),
  onBeatBpmChange: vi.fn(),
  onSplitModeChange: vi.fn(),
  onPickAudioFile: vi.fn(),
  onClearAudio: vi.fn(),
};

describe('DubStep plugin-only contract (R3-FE-1 · AGENTS.md #25)', () => {
  it('renders plugin missing guidance card when create.dub has no contribution', () => {
    render(<DubStep {...baseProps} hasDubPluginSlot={false} />);
    expect(screen.getByTestId('dub-plugin-missing-card')).toBeTruthy();
    expect(screen.queryByTestId('mock-slot-create.dub')).toBeNull();
  });

  it('renders create.dub Slot when plugin contribution exists', () => {
    render(<DubStep {...baseProps} hasDubPluginSlot={true} />);
    expect(screen.getByTestId('mock-slot-create.dub')).toBeTruthy();
    expect(screen.queryByTestId('dub-plugin-missing-card')).toBeNull();
  });
});
