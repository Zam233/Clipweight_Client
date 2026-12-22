// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TypeForgePage } from './TypeForgePage';

const navigateMock = vi.fn();
const mocks = vi.hoisted(() => ({
  sessions: vi.fn(),
  start: vi.fn(),
  detail: vi.fn(),
  messageStream: vi.fn(),
  patchDraft: vi.fn(),
  commit: vi.fn(),
  remove: vi.fn(),
  validate: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigateMock }));
vi.mock('@/services/api', () => ({
  typeForgeApi: {
    sessions: mocks.sessions,
    start: mocks.start,
    detail: mocks.detail,
    messageStream: mocks.messageStream,
    patchDraft: mocks.patchDraft,
    commit: mocks.commit,
    remove: mocks.remove,
  },
  typeMakerApi: { validate: mocks.validate },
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
  mocks.sessions.mockResolvedValue({ sessions: [], total: 0 });
  mocks.start.mockResolvedValue({ session_id: 'tf_1', draft: { id: '', name: '', bundle: {} } });
  mocks.messageStream.mockResolvedValue({
    reply: '已生成 Vibe 金融类型草案',
    draft: {
      id: 'vibe_fin',
      name: 'Vibe 金融科普',
      description: '墨黑骨白极简金融',
      bundle: { visual_theme_id: 'vibe_obsidian_wire', skills: ['vibe_code_motion'] },
      forged_skills: [
        {
          id: 'macro_curve_skill',
          name: '宏观曲线法',
          summary: '折线拆解周期',
          playbook_md: '# 正文',
          selected: true,
        },
      ],
    },
    missing_fields: [],
    progress: {},
  });
  mocks.validate.mockResolvedValue({ ok: true, errors: [], warnings: [] });
  mocks.commit.mockResolvedValue({ status: 'created', id: 'vibe_fin' });
  mocks.patchDraft.mockResolvedValue({});
});

afterEach(() => cleanup());

describe('TypeForgePage (Six-Element Dual-Pane Workbench)', () => {
  it('renders six-element bundle editor + forged skill draft and commits cleanly', async () => {
    const { container } = render(<TypeForgePage />);
    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: /新建类型/ }));
    await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(1));

    const input = screen.getByTestId('type-forge-chat-input');
    fireEvent.change(input, { target: { value: '我要做一个 Vibe 金融科普类型' } });
    fireEvent.click(container.querySelector('button svg.lucide-send')?.closest('button') as HTMLElement);

    expect(await screen.findByText('宏观曲线法')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /保存类型/ }));
    await waitFor(() => expect(mocks.commit).toHaveBeenCalledTimes(1));
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/settings/type-maker/$typeId',
      params: { typeId: 'vibe_fin' },
    });
  });
});
