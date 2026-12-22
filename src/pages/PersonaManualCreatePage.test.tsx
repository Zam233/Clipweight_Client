// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PersonaManualCreatePage } from './PersonaManualCreatePage';

const createMock = vi.fn().mockResolvedValue({ persona_id: 'my_v2_persona' });
const navigateMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigateMock }));
vi.mock('@/services/api', () => ({
  personaApi: { create: (...a: unknown[]) => createMock(...a) },
  voiceApi: { list: vi.fn().mockResolvedValue([{ voice_id: 'v1', voice_name: '知性男声' }]) },
}));
vi.mock('@/services/api/creativeAssets', () => ({
  creativeAssetsApi: {
    listSkills: vi.fn().mockResolvedValue([]),
    listVisualThemes: vi.fn().mockResolvedValue([]),
    listSemanticCapabilities: vi.fn().mockResolvedValue([]),
    listMaterialSources: vi.fn().mockResolvedValue([]),
  },
}));

afterEach(() => cleanup());

describe('PersonaManualCreatePage (v2 Six-Element, Zero Sliders)', () => {
  it('submits v2 PersonaManifest with bundle and exemplars without range sliders', async () => {
    const { container } = render(<PersonaManualCreatePage initialId="my_v2_persona" />);
    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);

    fireEvent.change(screen.getByTestId('persona-manual-name'), {
      target: { value: '硬核科技拆解官' },
    });
    fireEvent.click(screen.getByTestId('persona-manual-save-btn'));

    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    const payload = createMock.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.schema_version).toBe(2);
    expect(payload.persona_id).toBe('my_v2_persona');
    expect(payload.persona_name).toBe('硬核科技拆解官');
    expect(payload.bundle).toBeDefined();
    expect(payload.parameter).toBeUndefined();
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/persona/$personaId',
      params: { personaId: 'my_v2_persona' },
    });
  });
});
