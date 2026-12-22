// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TypeMakerPage } from './TypeMakerPage';

const navigateMock = vi.fn();
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  validate: vi.fn(),
  create: vi.fn(),
  fork: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigateMock,
}));

vi.mock('@/services/api', () => ({
  typeMakerApi: mocks,
}));

vi.mock('@/services/api/creativeAssets', () => ({
  creativeAssetsApi: {
    listSkills: vi.fn().mockResolvedValue([
      {
        id: 'knowledge_abroll_pacing',
        name: '知识百大 AB-Roll 与信息节奏法',
        summary: '钩子冲击与图解留白',
        tags: ['知识'],
        scope: ['master'],
        trigger_when: '深度知识长片',
        required_capabilities: [],
        source: 'builtin',
      },
    ]),
    listVisualThemes: vi.fn().mockResolvedValue([
      {
        id: 'editorial_dark_gold',
        name: '黑金学术杂志',
        description: '深炭黑底暖金',
        aspect_defaults: ['16:9'],
        tokens: { '--cw-bg': '#0F1115', '--cw-primary': '#E6C17A', '--cw-accent': '#D97736' },
        css_scoped: '',
        preview_swatches: ['#0F1115', '#181B22', '#E6C17A', '#D97736'],
        source: 'builtin',
      },
    ]),
    listSemanticCapabilities: vi.fn().mockResolvedValue([
      { name: 'web_search', providers: ['tavily'], available: true, category: 'material' },
    ]),
    listMaterialSources: vi.fn().mockResolvedValue([{ id: 'local', name: '本地素材' }]),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue([
    {
      id: 'knowledge_longform',
      name: '知识区长片',
      description: '深度解析',
      builtin: true,
      tags: ['知识'],
      visual_theme_id: 'editorial_dark_gold',
      preview_swatches: ['#0F1115', '#E6C17A'],
      skill_ids: ['knowledge_abroll_pacing'],
      capability_count: 3,
    },
  ]);
  mocks.validate.mockResolvedValue({ ok: true, errors: [], warnings: [] });
  mocks.create.mockResolvedValue({ status: 'created', id: 'vibe_business' });
  mocks.fork.mockResolvedValue({ status: 'forked', id: 'knowledge_longform_copy_1234', forked_from: 'knowledge_longform' });
});

afterEach(() => cleanup());

describe('TypeMakerPage (Six-Element Manual Authoring)', () => {
  it('renders six-element bundle editor with zero range sliders and creates a new type', async () => {
    const { container } = render(<TypeMakerPage />);
    expect(await screen.findByText('知识区长片')).toBeTruthy();

    // 彻底零滑块、零毫秒输入框
    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);
    expect(screen.queryByText(/cut_interval_ms/)).toBeNull();

    fireEvent.change(screen.getByTestId('type-maker-id-input'), {
      target: { value: 'vibe_business' },
    });
    fireEvent.change(screen.getByTestId('type-maker-name-input'), {
      target: { value: 'Vibe 商业深度解析' },
    });

    fireEvent.submit(screen.getByTestId('type-maker-create-form'));

    await waitFor(() => {
      expect(mocks.validate).toHaveBeenCalledTimes(1);
      expect(mocks.create).toHaveBeenCalledTimes(1);
    });
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      id: 'vibe_business',
      name: 'Vibe 商业深度解析',
    });
    expect(mocks.create.mock.calls[0][0].bundle).toBeDefined();
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/settings/type-maker/$typeId',
      params: { typeId: 'vibe_business' },
    });
  });

  it('blocks creation when backend validate reports prompt injection', async () => {
    mocks.validate.mockResolvedValueOnce({
      ok: false,
      errors: [{ code: 'prompt_injection', message: '命中越权模式' }],
      warnings: [],
    });

    render(<TypeMakerPage />);
    await screen.findByText('知识区长片');

    fireEvent.change(screen.getByTestId('type-maker-id-input'), { target: { value: 'bad_type' } });
    fireEvent.change(screen.getByTestId('type-maker-name-input'), { target: { value: '异常类型' } });
    fireEvent.submit(screen.getByTestId('type-maker-create-form'));

    expect(await screen.findByText(/命中越权模式/)).toBeTruthy();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('forks builtin type into editable custom copy', async () => {
    render(<TypeMakerPage />);
    await screen.findByText('知识区长片');

    fireEvent.click(screen.getByRole('button', { name: /Fork/ }));
    await waitFor(() => expect(mocks.fork).toHaveBeenCalledTimes(1));
    expect(mocks.fork.mock.calls[0][0]).toBe('knowledge_longform');
  });
});
