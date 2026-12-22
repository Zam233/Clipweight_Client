// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PersonaDetailPage } from './PersonaDetailPage';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  getRawWithRevision: vi.fn(),
  update: vi.fn(),
  getKnowledge: vi.fn(),
  deleteKnowledgeDoc: vi.fn(),
  derive: vi.fn(),
  previewBlueprint: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ personaId: 'zam_v2' }),
  useNavigate: () => vi.fn(),
}));

vi.mock('@/layouts/StandardLayout', () => ({
  StandardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/services/api', () => ({
  personaApi: {
    get: mocks.get,
    getRawWithRevision: mocks.getRawWithRevision,
    update: mocks.update,
    getKnowledge: mocks.getKnowledge,
    deleteKnowledgeDoc: mocks.deleteKnowledgeDoc,
    derive: mocks.derive,
    duplicate: vi.fn(),
    export: vi.fn(),
    addKnowledge: vi.fn(),
    ragIndex: vi.fn(),
    ragStatus: vi.fn(),
    ragDelete: vi.fn(),
  },
  voiceApi: { list: vi.fn().mockResolvedValue([]) },
  typeMakerApi: {
    list: vi.fn().mockResolvedValue([
      { id: 'knowledge_longform', name: '知识区长片', description: '', builtin: true, tags: [] },
      { id: 'talking_head', name: '口播包装', description: '', builtin: true, tags: [] },
    ]),
  },
  creativeAssetsApi: {
    previewBlueprint: mocks.previewBlueprint,
    listSkills: vi.fn().mockResolvedValue([]),
    listVisualThemes: vi.fn().mockResolvedValue([]),
    listSemanticCapabilities: vi.fn().mockResolvedValue([]),
    listMaterialSources: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('@/services/api/creativeAssets', () => ({
  creativeAssetsApi: {
    previewBlueprint: mocks.previewBlueprint,
    listSkills: vi.fn().mockResolvedValue([]),
    listVisualThemes: vi.fn().mockResolvedValue([]),
    listSemanticCapabilities: vi.fn().mockResolvedValue([]),
    listMaterialSources: vi.fn().mockResolvedValue([]),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({
    schema_version: 2,
    persona_id: 'zam_v2',
    persona_name: 'Zam 商业观察',
    version: '2.0.0',
    positioning: '犀利商业拆解',
    voice_id: 'voice_01',
    bundle: {
      capabilities: { preferred: ['web_search'], required: [], disabled: [] },
      skills: ['vibe_code_motion'],
      media_sources: ['local'],
      visual_theme_id: 'vibe_obsidian_wire',
      animation_style: { genre: 'vibe_wire', visual_metaphors: [], motion_temperament: '', forbidden_effects: [] },
      prompts: { slots: { genre: { text: '观点犀利' } }, version: 1 },
    },
    exemplars: [],
    parameter: {
      identity: { persona_id: 'zam_v2', persona_name: 'Zam 商业观察', version: '2.0.0', tone: 'neutral', knowledge_domains: [] },
      language: {},
      rhythm: {},
      visual: {},
      audio: {},
      constraints: {},
    },
  });
  mocks.getRawWithRevision.mockResolvedValue({ data: { persona_id: 'zam_v2' }, revision: 1 });
  mocks.getKnowledge.mockResolvedValue([{ id: 'doc1', title: '芯片笔记', content: '核心内容' }]);
  mocks.deleteKnowledgeDoc.mockResolvedValue({ status: 'deleted' });
  mocks.derive.mockResolvedValue({ persona_id: 'zam_v2_derived', persona_name: '派生版' });
  mocks.previewBlueprint.mockResolvedValue({
    type_id: 'knowledge_longform',
    type_name: '知识区长片',
    persona_id: 'zam_v2',
    persona_name: 'Zam 商业观察',
    capabilities: { preferred: ['web_search'], required: [], disabled: [] },
    skills: [{ id: 'vibe_code_motion', name: 'Vibe 知识风代码动画法', summary: '', tags: [], scope: ['master'], trigger_when: '', required_capabilities: [], source: 'builtin' }],
    media_sources: ['local'],
    visual_theme_id: 'vibe_obsidian_wire',
    visual_theme: { id: 'vibe_obsidian_wire', name: '墨黑骨白 Vibe', description: '', aspect_defaults: ['16:9'], tokens: {}, css_scoped: '', preview_swatches: ['#0B0D10', '#F2EFE9'], source: 'builtin' },
    animation_style: { genre: 'vibe_wire', visual_metaphors: [], motion_temperament: '锐利', forbidden_effects: [] },
    prompts: { slots: { genre: { text: '[类型工艺] 知识\n[人格风格] 观点犀利' } }, version: 1 },
    voice_id: 'voice_01',
    positioning: '犀利商业拆解',
    audience: '',
    knowledge_domains: [],
    brand_assets: {},
    exemplars: [],
    knowledge_count: 1,
    provenance: {
      capabilities: { web_search: 'persona' },
      skills: { vibe_code_motion: 'persona' },
      media_sources: { local: 'persona' },
      visual_theme: 'persona',
      animation_style_genre: 'persona',
      animation_style_temperament: 'type',
      prompts: { genre: 'merged' },
      voice_id: 'persona',
    },
  });
});

afterEach(() => cleanup());

describe('PersonaDetailPage (v2 Four-Tab Six-Element)', () => {
  it('renders zero range sliders and switches to Overlay Preview calling previewBlueprint', async () => {
    const { container } = render(<PersonaDetailPage />);
    expect(await screen.findByText('Zam 商业观察')).toBeTruthy();
    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);

    fireEvent.click(screen.getByTestId('persona-tab-preview'));
    await waitFor(() => expect(mocks.previewBlueprint).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('墨黑骨白 Vibe')).toBeTruthy();
    expect(screen.getByText('Vibe 知识风代码动画法')).toBeTruthy();
  });

  it('supports knowledge doc deletion and persona derivation', async () => {
    render(<PersonaDetailPage />);
    await screen.findByText('Zam 商业观察');

    fireEvent.click(screen.getByTestId('persona-tab-knowledge'));
    expect(await screen.findByText('芯片笔记')).toBeTruthy();
    fireEvent.click(screen.getByTitle('删除文档'));
    await waitFor(() => expect(mocks.deleteKnowledgeDoc).toHaveBeenCalledWith('zam_v2', 'doc1'));

    fireEvent.click(screen.getByTestId('persona-tab-derive'));
    fireEvent.click(screen.getByRole('button', { name: /生成派生人格/ }));
    await waitFor(() => expect(mocks.derive).toHaveBeenCalledTimes(1));
  });
});
