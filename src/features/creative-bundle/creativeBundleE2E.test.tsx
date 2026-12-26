// @vitest-environment jsdom
/**
 * Creative Bundle & Soft Orchestration E2E Integration Suite
 *
 * Covers:
 *  - M0 / Invariant #13: SixElementBundleEditor + TypeDetailPage dirty backend payload resilience (asText / textList),
 *    zero <input type="range">, built-in read-only until forked, edit -> validate -> update round-trip
 *  - M2 Feature #21 (progressively gated): StageOrchestrationHint round-trip in normalizeCreativeBundle,
 *    SixElementBundleEditor, TypeDetailPage, and asText resilience on stage_notes / rationale objects
 */
import React from 'react';
import { asText } from '@/lib/render';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    get: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    validate: vi.fn(),
    fork: vi.fn(),
    navigate: vi.fn(),
    listSkills: vi.fn(),
    listVisualThemes: vi.fn(),
    listSemanticCapabilities: vi.fn(),
    listMaterialSources: vi.fn(),
  },
}));

vi.mock('@/services/api', () => ({
  typeMakerApi: {
    get: mocks.get,
    update: mocks.update,
    remove: mocks.remove,
    validate: mocks.validate,
    fork: mocks.fork,
  },
}));

vi.mock('@/services/api/creativeAssets', () => ({
  creativeAssetsApi: {
    listSkills: mocks.listSkills,
    listVisualThemes: mocks.listVisualThemes,
    listSemanticCapabilities: mocks.listSemanticCapabilities,
    listMaterialSources: mocks.listMaterialSources,
  },
}));

vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ typeId: 'custom_explainer' }),
  useNavigate: () => mocks.navigate,
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => (
    <a href={to ?? '#'}>{children}</a>
  ),
}));

vi.mock('@/stores/toastStore', () => ({ toast: vi.fn() }));

import { SixElementBundleEditor } from './SixElementBundleEditor';
import { TypeDetailPage } from '@/pages/admin/TypeDetailPage';
import {
  EMPTY_CREATIVE_BUNDLE,
  normalizeCreativeBundle,
  type CreativeBundle,
} from '@/types/creativeBundle';

const MOCK_SKILLS = [
  {
    id: 'skill_causal_chain',
    name: '因果链条图解',
    summary: '拆解核心因果链',
    tags: ['知识区'],
    scope: ['master' as const, 'animation' as const],
    trigger_when: '需要因果推演时',
    required_capabilities: ['generate_mg_batch'],
    source: 'builtin' as const,
  },
];

const MOCK_THEMES = [
  {
    id: 'editorial_dark_gold',
    name: '黑金学术杂志',
    description: '深炭黑底配香槟暖金',
    aspect_defaults: ['16:9'],
    tokens: { '--cw-bg': '#0F1115', '--cw-primary': '#E6C17A' },
    css_scoped: '',
    preview_swatches: ['#0F1115', '#E6C17A'],
    source: 'builtin' as const,
  },
];

const MOCK_CAPS = [
  { name: 'web_search', providers: ['tavily'], available: true, category: 'material' },
  {
    name: 'generate_mg_batch',
    providers: ['mg_builtin'],
    available: true,
    category: 'animation',
    plugin_id: 'logic_animations',
    plugin_name: '逻辑动画核心',
  },
];

const MOCK_SOURCES = [
  { id: 'local', name: '本地工作区素材' },
  { id: 'pexels', name: 'Pexels 素材库', plugin_id: 'pexels_material', plugin_name: 'Pexels 插件' },
];

function requireMilestoneFeature(
  ctx: { skip: () => void; task?: { meta?: object } },
  milestone: string,
  ready: boolean,
  reason: string,
): void {
  if (!ready && process.env.CLIPWRIGHT_E2E_REQUIRE_ALL_MILESTONES !== '1') {
    if (ctx.task?.meta) {
      (ctx.task.meta as Record<string, unknown>).skipReason = `[${milestone}] pending: ${reason}`;
    }
    ctx.skip();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listSkills.mockResolvedValue(MOCK_SKILLS);
  mocks.listVisualThemes.mockResolvedValue(MOCK_THEMES);
  mocks.listSemanticCapabilities.mockResolvedValue(MOCK_CAPS);
  mocks.listMaterialSources.mockResolvedValue(MOCK_SOURCES);
  mocks.validate.mockResolvedValue({ ok: true, errors: [], warnings: [] });
  mocks.update.mockResolvedValue({ status: 'updated', id: 'custom_explainer' });
  mocks.fork.mockResolvedValue({ status: 'forked', id: 'custom_explainer_fork', forked_from: 'builtin_knowledge' });
});

afterEach(() => {
  cleanup();
});

describe('M0 / Invariant #13: SixElementBundleEditor + TypeDetailPage dirty payload resilience & built-in fork guard', () => {
  it('renders SixElementBundleEditor with zero range sliders and survives {name:...} objects in skills, capabilities, and sources', () => {
    const dirtySkills = [
      {
        id: 'dirty_skill',
        name: { name: 'DirtySkillObjName' } as unknown as string,
        summary: { text: 'DirtySkillSummaryObj' } as unknown as string,
        tags: [{ name: 'DirtyTag' }] as unknown as string[],
        scope: [{ name: 'animation' }, 'edit'] as unknown as ('animation' | 'edit')[],
        trigger_when: 'anytime',
        required_capabilities: [],
        source: 'plugin' as const,
        plugin_id: { name: 'DirtyPluginId' } as unknown as string,
      },
    ];
    const dirtyCaps = [
      {
        name: 'web_search',
        providers: ['tavily'],
        available: true,
        category: 'material',
        plugin_id: { name: 'DirtyCapPlugin' } as unknown as string,
      },
    ];
    const dirtySources = [
      {
        id: 'src_dirty',
        name: { name: 'DirtySourceName' } as unknown as string,
        plugin_id: { name: 'DirtySourcePlugin' } as unknown as string,
      },
    ];
    const bundleWithDirtyTags = {
      ...structuredClone(EMPTY_CREATIVE_BUNDLE),
      animation_style: {
        genre: 'editorial_clean',
        visual_metaphors: ['因果链条图'],
        motion_temperament: '克制稳重',
        forbidden_effects: ['廉价霓虹发光'],
      },
    };

    const { container } = render(
      <SixElementBundleEditor
        mode="type"
        value={bundleWithDirtyTags}
        onChange={vi.fn()}
        skillsCatalog={dirtySkills}
        themesCatalog={MOCK_THEMES}
        capabilitiesCatalog={dirtyCaps}
        materialSourcesCatalog={dirtySources}
      />,
    );

    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);
    expect(container.textContent).toContain('DirtySkillObjName');
    expect(container.textContent).toContain('DirtySkillSummaryObj');
    expect(container.textContent).toContain('DirtyPluginId');
    expect(container.textContent).toContain('DirtySourceName');
    expect(container.textContent).toContain('DirtyCapPlugin');
  });

  it('renders TypeDetailPage cleanly when description, plugin_check, forked_from, and bundle contain object payloads', async () => {
    mocks.get.mockResolvedValue({
      id: 'custom_explainer',
      name: { name: 'DirtyTypeTitle' },
      description: { name: 'DirtyTypeDesc' },
      forked_from: { name: 'DirtyOriginType' },
      builtin: false,
      bundle: {
        capabilities: { preferred: ['web_search'], required: [], disabled: [] },
        skills: ['skill_causal_chain'],
        media_sources: ['local'],
        visual_theme_id: 'editorial_dark_gold',
        animation_style: {
          genre: 'editorial_clean',
          visual_metaphors: ['因果链条图'],
          motion_temperament: '干脆利落',
          forbidden_effects: [],
        },
        prompts: { genre: { text: '核心定位说明' } },
      },
      plugin_check: {
        ok: false,
        type_id: 'custom_explainer',
        missing_plugins: ['logic_animations'],
        disabled_plugins: [],
        message: { name: 'DirtyPluginCheckMsg' },
        required_plugins: [
          {
            plugin_id: { name: 'DirtyReqPlugin' },
            install_required: true,
            enable_required: true,
            status: 'missing',
            installed: false,
            enabled: false,
            reasons: [],
          },
        ],
      },
    });

    const { container } = render(<TypeDetailPage />);
    expect(await screen.findByText(/DirtyTypeTitle/)).toBeTruthy();
    expect(container.textContent).toContain('DirtyTypeDesc');
    expect(container.textContent).toContain('DirtyOriginType');
    expect(container.textContent).toContain('DirtyPluginCheckMsg');
    expect(container.textContent).toContain('DirtyReqPlugin');
    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);
  });

  it('keeps built-in type read-only until forked via Fork modal', async () => {
    mocks.get.mockResolvedValue({
      id: 'builtin_knowledge',
      name: '知识区长片',
      description: '官方内置基线',
      builtin: true,
      bundle: structuredClone(EMPTY_CREATIVE_BUNDLE),
    });

    const { container } = render(<TypeDetailPage />);
    expect(await screen.findByText('知识区长片')).toBeTruthy();

    // Edit and Delete buttons must be disabled for built-in types
    expect((screen.getByRole('button', { name: /编辑/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /删除/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);

    // Capability chip inside SixElementBundleEditor is disabled (readOnly)
    const capChip = await screen.findByTestId('cap-chip-web_search');
    expect((capChip as HTMLButtonElement).disabled).toBe(true);

    // Fork flow opens modal and submits new_id / new_name
    fireEvent.click(screen.getByTestId('type-detail-fork-btn'));
    const forkInput = screen.getByTestId('type-fork-id-input') as HTMLInputElement;
    fireEvent.change(forkInput, { target: { value: 'my_knowledge_v1' } });
    fireEvent.click(screen.getByRole('button', { name: /确认克隆并编辑/ }));

    await waitFor(() =>
      expect(mocks.fork).toHaveBeenCalledWith('builtin_knowledge', {
        new_id: 'my_knowledge_v1',
        new_name: expect.stringContaining('知识区长片'),
      }),
    );
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/settings/type-maker/$typeId',
      params: { typeId: 'my_knowledge_v1' },
    });
  });

  it('completes custom type edit -> validate -> update round-trip in TypeDetailPage with SixElementBundleEditor changes', async () => {
    mocks.get.mockResolvedValue({
      id: 'custom_explainer',
      name: '自定义科普',
      description: '可编辑自定义类型',
      builtin: false,
      bundle: structuredClone(EMPTY_CREATIVE_BUNDLE),
    });

    render(<TypeDetailPage />);
    expect(await screen.findByText('自定义科普')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /编辑/ }));
    fireEvent.click(await screen.findByTestId('cap-chip-web_search'));
    fireEvent.click(await screen.findByTestId('skill-card-skill_causal_chain'));
    fireEvent.change(screen.getByTestId('prompt-slot-genre'), {
      target: { value: '先给反常识钩子再展开三层因果' },
    });

    fireEvent.click(screen.getByRole('button', { name: /保存/ }));

    await waitFor(() => expect(mocks.validate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));

    const updatedPayload = mocks.update.mock.calls[0][1] as { bundle: CreativeBundle };
    expect(updatedPayload.bundle.capabilities.preferred).toContain('web_search');
    expect(updatedPayload.bundle.skills).toContain('skill_causal_chain');
    expect(updatedPayload.bundle.prompts.slots.genre?.text).toBe('先给反常识钩子再展开三层因果');
  });
});

describe('M2 Feature #21 (progressively gated): StageOrchestrationHint round-trip & asText resilience', () => {
  function detectStageOrchestrationSupport(): boolean {
    const normalized = normalizeCreativeBundle({
      stage_orchestration: {
        recommended_order: ['audio', 'edit', 'animation'],
        optional_stages: ['material'],
        stage_notes: { audio: '口播先定节拍' },
        rationale: '节拍驱动',
      },
    }) as unknown as Record<string, unknown>;
    return Boolean(normalized.stage_orchestration && typeof normalized.stage_orchestration === 'object');
  }

  it('preserves StageOrchestrationHint across normalizeCreativeBundle and SixElementBundleEditor edits', (ctx) => {
    const ready = detectStageOrchestrationSupport();
    requireMilestoneFeature(
      ctx,
      'M2',
      ready,
      'StageOrchestrationHint not yet added to normalizeCreativeBundle / CreativeBundle',
    );

    const inputWithHint = {
      ...structuredClone(EMPTY_CREATIVE_BUNDLE),
      stage_orchestration: {
        recommended_order: ['audio', 'edit', 'animation', 'quality'],
        optional_stages: ['material'],
        stage_notes: { audio: '口播先定时间轴锚点', material: '纯动画可跳过实拍检索' },
        rationale: '纯动画节奏由配音驱动',
      },
    };

    const normalized = normalizeCreativeBundle(inputWithHint) as unknown as Record<string, unknown>;
    expect(normalized.stage_orchestration).toEqual({
      recommended_order: ['audio', 'edit', 'animation', 'quality'],
      optional_stages: ['material'],
      stage_notes: { audio: '口播先定时间轴锚点', material: '纯动画可跳过实拍检索' },
      rationale: '纯动画节奏由配音驱动',
    });

    const expectedHint = structuredClone(inputWithHint.stage_orchestration);
    const onChange = vi.fn<(next: CreativeBundle) => void>();

    const { container } = render(
      <SixElementBundleEditor
        mode="type"
        value={normalized as unknown as CreativeBundle}
        onChange={onChange}
        skillsCatalog={MOCK_SKILLS}
        themesCatalog={MOCK_THEMES}
        capabilitiesCatalog={MOCK_CAPS}
        materialSourcesCatalog={MOCK_SOURCES}
      />,
    );

    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);
    // Soft orchestration section must surface rationale / stage notes without crashing
    expect(container.textContent).toContain('纯动画节奏由配音驱动');
    fireEvent.change(screen.getByLabelText('自然语言动效气质描述'), {
      target: { value: '节奏鲜明' },
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toMatchObject({
      animation_style: { motion_temperament: '节奏鲜明' },
      stage_orchestration: expectedHint,
    });
  });

  it('round-trips stage_orchestration through TypeDetailPage validate -> update and survives object payloads in stage_notes/rationale', async (ctx) => {
    const ready = detectStageOrchestrationSupport();
    requireMilestoneFeature(
      ctx,
      'M2',
      ready,
      'StageOrchestrationHint not yet supported in TypeDetailPage / CreativeBundle',
    );

    const dirtyOrchestration = {
      recommended_order: ['audio', 'edit', 'animation'],
      optional_stages: ['material'],
      stage_notes: {
        audio: { name: 'DirtyAudioNoteObj' },
        edit: '紧贴口播节拍',
      },
      rationale: { name: 'DirtyRationaleObj' },
    };

    mocks.get.mockResolvedValue({
      id: 'custom_explainer',
      name: '软编排测试类型',
      description: '测试 stage_orchestration 透传',
      builtin: false,
      bundle: {
        ...structuredClone(EMPTY_CREATIVE_BUNDLE),
        stage_orchestration: dirtyOrchestration,
      },
    });

    const { container } = render(<TypeDetailPage />);
    expect(await screen.findByText('软编排测试类型')).toBeTruthy();

    // Dirty object payloads inside stage_notes / rationale must pass through asText without crashing
    expect(container.textContent).toContain('DirtyRationaleObj');
    expect(container.textContent).toContain('DirtyAudioNoteObj');

    fireEvent.click(screen.getByRole('button', { name: /编辑/ }));
    fireEvent.change(screen.getByLabelText('自然语言动效气质描述'), {
      target: { value: '节拍驱动' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存/ }));

    await waitFor(() => expect(mocks.validate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));

    const validated = mocks.validate.mock.calls[0][0];
    expect(validated.bundle.animation_style.motion_temperament).toBe('节拍驱动');
    const hint = validated.bundle.stage_orchestration;
    expect(asText(hint.stage_notes.audio)).toContain('DirtyAudioNoteObj');
    expect(asText(hint.rationale)).toContain('DirtyRationaleObj');
    expect(hint).toMatchObject({
      recommended_order: ['audio', 'edit', 'animation'],
      optional_stages: ['material'],
      stage_notes: {
        edit: '紧贴口播节拍',
      },
    });
    expect(mocks.update).toHaveBeenCalledWith('custom_explainer', validated);
  });
});
