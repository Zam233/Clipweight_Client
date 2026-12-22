// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PersonaForgePage } from './PersonaForgePage';

const navigateMock = vi.fn();
const mocks = vi.hoisted(() => ({
  chatForgeSessions: vi.fn(),
  chatForgeStart: vi.fn(),
  chatForgeDetail: vi.fn(),
  chatForgeMessageStream: vi.fn(),
  chatForgePatch: vi.fn(),
  chatForgeCommit: vi.fn(),
  chatForgeDeleteSession: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigateMock }));
vi.mock('@/services/api', () => ({
  personaApi: mocks,
  voiceApi: { list: vi.fn().mockResolvedValue([{ voice_id: 'v1', voice_name: '冷静男声' }]) },
}));
vi.mock('@/services/api/creativeAssets', () => ({
  creativeAssetsApi: {
    listSkills: vi.fn().mockResolvedValue([]),
    listVisualThemes: vi.fn().mockResolvedValue([]),
    listSemanticCapabilities: vi.fn().mockResolvedValue([]),
    listMaterialSources: vi.fn().mockResolvedValue([]),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.chatForgeSessions.mockResolvedValue({ sessions: [], total: 0 });
  mocks.chatForgeStart.mockResolvedValue({ session_id: 'cf_1', reply: '你好，描述你的频道风格吧' });
  mocks.chatForgePatch.mockResolvedValue({ revision: 1 });
  mocks.chatForgeCommit.mockResolvedValue({ persona_id: 'zam_forged' });
});

afterEach(() => cleanup());

describe('PersonaForgePage (Six-Element Dual-Pane Workbench)', () => {
  it('renders zero range sliders, starts session, and commits v2 persona with six-element bundle', async () => {
    const { container } = render(<PersonaForgePage />);
    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: /新建捏人格会话/ }));
    expect(await screen.findByText(/描述你的频道风格吧/)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/人格 \/ 频道名称/), {
      target: { value: 'Zam 商业观察' },
    });

    fireEvent.click(screen.getByTestId('persona-forge-commit-btn'));
    await waitFor(() => expect(mocks.chatForgeCommit).toHaveBeenCalledTimes(1));
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/persona/$personaId',
      params: { personaId: 'zam_forged' },
    });
  });
});
