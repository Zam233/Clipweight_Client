// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PersonaPage } from './PersonaPage';

const navigateMock = vi.fn();
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  importPersona: vi.fn(),
  duplicate: vi.fn(),
  export: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigateMock }));
vi.mock('@/services/api', () => ({ personaApi: mocks }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue([
    {
      persona_id: 'zam_v2',
      persona_name: 'Zam 商业观察',
      version: '2.0.0',
      positioning: '硬核科技商业拆解',
      voice_id: 'voice_01',
      bundle: {
        capabilities: { preferred: ['web_search'], required: [], disabled: [] },
        skills: ['vibe_code_motion'],
        media_sources: ['local'],
        visual_theme_id: 'vibe_obsidian_wire',
        animation_style: { genre: 'vibe_wire', visual_metaphors: [], motion_temperament: '', forbidden_effects: [] },
        prompts: { slots: {}, version: 1 },
      },
      exemplars: [],
      parameter: {
        identity: { persona_id: 'zam_v2', persona_name: 'Zam 商业观察', version: '2.0.0', tone: 'neutral', knowledge_domains: ['AI'] },
        language: {},
        rhythm: {},
        visual: {},
        audio: {},
        constraints: {},
      },
    },
  ]);
  mocks.importPersona.mockResolvedValue({});
});

afterEach(() => cleanup());

describe('PersonaPage (v2 Gallery)', () => {
  it('renders persona cards with six-element badges and navigates to /persona/new for manual create', async () => {
    render(<PersonaPage />);
    expect(await screen.findByText('Zam 商业观察')).toBeTruthy();
    expect(screen.getByText('硬核科技商业拆解')).toBeTruthy();
    expect(screen.getByText(/1 项 Skill/)).toBeTruthy();

    fireEvent.click(screen.getByTestId('persona-manual-create-btn'));
    expect(navigateMock).toHaveBeenCalledWith({ to: '/persona/new' });
  });

  it('imports persona JSON via inline import panel', async () => {
    render(<PersonaPage />);
    await screen.findByText('Zam 商业观察');
    fireEvent.click(screen.getByRole('button', { name: /导入/ }));
    const box = screen.getByPlaceholderText(/persona_id/);
    fireEvent.change(box, { target: { value: JSON.stringify({ persona: { persona_id: 'p_imp' } }) } });
    fireEvent.click(screen.getByRole('button', { name: /确认导入/ }));
    await waitFor(() => expect(mocks.importPersona).toHaveBeenCalledTimes(1));
  });
});
