// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SixElementBundleEditor } from './SixElementBundleEditor';
import {
  EMPTY_CREATIVE_BUNDLE,
  normalizeCreativeBundle,
  type CreativeBundle,
  type StageOrchestrationHint,
} from '@/types/creativeBundle';

afterEach(() => cleanup());

const MOCK_SKILLS = [
  {
    id: 'knowledge_abroll_pacing',
    name: '知识百大 AB-Roll 与信息节奏法',
    summary: '钩子冲击 + 论点稳态图解',
    tags: ['知识区'],
    scope: ['master' as const, 'edit' as const],
    trigger_when: '制作深度知识视频时',
    required_capabilities: ['web_search'],
    source: 'builtin' as const,
  },
];

const MOCK_THEMES = [
  {
    id: 'editorial_dark_gold',
    name: '黑金学术杂志',
    description: '深炭黑底配香槟暖金',
    aspect_defaults: ['16:9'],
    tokens: { '--cw-bg': '#0F1115', '--cw-primary': '#E6C17A', '--cw-accent': '#D97736' },
    css_scoped: '',
    preview_swatches: ['#0F1115', '#181B22', '#E6C17A', '#D97736'],
    source: 'builtin' as const,
  },
  {
    id: 'vibe_obsidian_wire',
    name: '墨黑骨白 Vibe',
    description: '极简细线设计感',
    aspect_defaults: ['16:9'],
    tokens: { '--cw-bg': '#0B0D10', '--cw-primary': '#F2EFE9', '--cw-accent': '#FF5A36' },
    css_scoped: '',
    preview_swatches: ['#0B0D10', '#F2EFE9', '#FF5A36'],
    source: 'builtin' as const,
  },
];

const MOCK_CAPS = [
  { name: 'web_search', providers: ['tavily'], available: true, category: 'material' },
  { name: 'generate_mg_batch', providers: ['mg_builtin'], available: true, category: 'animation' },
];

const MOCK_SOURCES = [
  { id: 'pexels', name: 'Pexels 素材库' },
  { id: 'local', name: '本地工作区素材' },
];

describe('SixElementBundleEditor', () => {
  it('renders zero range sliders and toggles capability, skill, and visual theme', () => {
    let current: CreativeBundle = structuredClone(EMPTY_CREATIVE_BUNDLE);
    const onChange = vi.fn((next: CreativeBundle) => {
      current = next;
    });

    const { container, rerender } = render(
      <SixElementBundleEditor
        mode="type"
        value={current}
        onChange={onChange}
        skillsCatalog={MOCK_SKILLS}
        themesCatalog={MOCK_THEMES}
        capabilitiesCatalog={MOCK_CAPS}
        materialSourcesCatalog={MOCK_SOURCES}
      />,
    );

    // 红线：彻底零数值滑块
    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);

    // 1. 语义能力芯片点击：默认 -> 优先 -> 禁用
    fireEvent.click(screen.getByTestId('cap-chip-web_search'));
    expect(current.capabilities.preferred).toContain('web_search');

    rerender(
      <SixElementBundleEditor
        mode="type"
        value={current}
        onChange={onChange}
        skillsCatalog={MOCK_SKILLS}
        themesCatalog={MOCK_THEMES}
        capabilitiesCatalog={MOCK_CAPS}
        materialSourcesCatalog={MOCK_SOURCES}
      />,
    );

    fireEvent.click(screen.getByTestId('cap-chip-web_search'));
    expect(current.capabilities.disabled).toContain('web_search');
    expect(current.capabilities.preferred).not.toContain('web_search');

    // 2. 勾选 CreativeSkill
    fireEvent.click(screen.getByTestId('skill-card-knowledge_abroll_pacing'));
    expect(current.skills).toContain('knowledge_abroll_pacing');

    // 3. 选择 CSS 视觉主题
    fireEvent.click(screen.getByTestId('visual-theme-card-vibe_obsidian_wire'));
    expect(current.visual_theme_id).toBe('vibe_obsidian_wire');
  });

  it('shows overlay hint and inherit option in persona mode', () => {
    render(
      <SixElementBundleEditor
        mode="persona"
        value={EMPTY_CREATIVE_BUNDLE}
        onChange={vi.fn()}
        skillsCatalog={MOCK_SKILLS}
        themesCatalog={MOCK_THEMES}
        capabilitiesCatalog={MOCK_CAPS}
        materialSourcesCatalog={MOCK_SOURCES}
      />,
    );
    expect(screen.getByText(/留空则自动沿用所选视频类型/)).toBeTruthy();
    expect(screen.getByText(/沿用所选视频类型的默认视觉主题/)).toBeTruthy();
  });

  it('derives required plugins and previews .plugins.json when binding plugin-registered tools/skills', () => {
    const bundleWithPluginBindings: CreativeBundle = {
      ...structuredClone(EMPTY_CREATIVE_BUNDLE),
      capabilities: { preferred: ['web_images'], required: [], disabled: [] },
      skills: ['plugin_motion_skill'],
      media_sources: ['pexels'],
    };
    render(
      <SixElementBundleEditor
        mode="type"
        value={bundleWithPluginBindings}
        onChange={vi.fn()}
        skillsCatalog={[
          ...MOCK_SKILLS,
          {
            id: 'plugin_motion_skill',
            name: '插件动效方法论',
            summary: '由插件贡献',
            tags: ['动效'],
            scope: ['animation'],
            trigger_when: '需要高级动效时',
            required_capabilities: [],
            source: 'plugin',
            plugin_id: 'motion_pack',
          },
        ]}
        themesCatalog={MOCK_THEMES}
        capabilitiesCatalog={[
          ...MOCK_CAPS,
          {
            name: 'web_images',
            providers: ['web_images'],
            available: true,
            category: 'material',
            plugin_id: 'web_media',
            plugin_name: '网页媒体与事实判断',
            builtin: false,
          },
        ]}
        materialSourcesCatalog={[
          { id: 'pexels', name: 'Pexels 素材库', plugin_id: 'pexels_material', plugin_name: 'Pexels 插件' },
          { id: 'local', name: '本地工作区素材' },
        ]}
      />,
    );

    expect(screen.getByTestId('type-plugin-requirements-panel')).toBeTruthy();
    expect(screen.getByTestId('required-plugin-card-web_media')).toBeTruthy();
    expect(screen.getByTestId('required-plugin-card-motion_pack')).toBeTruthy();
    expect(screen.getByTestId('required-plugin-card-pexels_material')).toBeTruthy();

    fireEvent.click(screen.getByTestId('toggle-plugin-json-preview'));
    const previewText = screen.getByTestId('plugin-requirements-json-preview').textContent || '';
    expect(previewText).toContain('"plugin_id": "web_media"');
    expect(previewText).toContain('"install_required": true');
    expect(previewText).toContain('"enable_required": true');
  });
});

describe('SixElementBundleEditor · StageOrchestrationHint (F2.2)', () => {
  const baseProps = {
    skillsCatalog: MOCK_SKILLS,
    themesCatalog: MOCK_THEMES,
    capabilitiesCatalog: MOCK_CAPS,
    materialSourcesCatalog: MOCK_SOURCES,
  };

  it('normalizes stage_orchestration while staying compatible with old/empty/malformed bundles', () => {
    const legacy = normalizeCreativeBundle({
      capabilities: { preferred: ['web_search'] },
      skills: ['knowledge_abroll_pacing'],
    });
    expect(legacy.stage_orchestration).toBeUndefined();

    const emptyHint = normalizeCreativeBundle({ stage_orchestration: {} });
    expect(emptyHint.stage_orchestration).toEqual({
      recommended_order: [],
      optional_stages: [],
      stage_notes: {},
      rationale: '',
    });

    const withHint = normalizeCreativeBundle({
      ...structuredClone(EMPTY_CREATIVE_BUNDLE),
      stage_orchestration: {
        recommended_order: ['audio', 'edit', 'custom_future_stage'],
        optional_stages: ['material'],
        stage_notes: {
          audio: '口播先定节拍',
          custom_future_stage: '未知阶段原样透传',
          blank_note: '   ',
        },
        rationale: '节拍驱动',
      },
    });
    expect(withHint.stage_orchestration).toEqual({
      recommended_order: ['audio', 'edit', 'custom_future_stage'],
      optional_stages: ['material'],
      stage_notes: {
        audio: '口播先定节拍',
        custom_future_stage: '未知阶段原样透传',
      },
      rationale: '节拍驱动',
    });

    const malformed = normalizeCreativeBundle({
      stage_orchestration: {
        recommended_order: [{ name: 'audio' }, 'edit'],
        optional_stages: null,
        stage_notes: 'oops',
        rationale: { name: 'ObjRationale' },
      },
    });
    expect(malformed.stage_orchestration).toEqual({
      recommended_order: ['audio', 'edit'],
      optional_stages: [],
      stage_notes: {},
      rationale: '{"name":"ObjRationale"}',
    });
  });

  it('reorders recommended_order, toggles optional_stages, edits notes/rationale, and serializes full bundle', () => {
    const initialHint: StageOrchestrationHint = {
      recommended_order: ['audio', 'edit', 'animation'],
      optional_stages: ['material'],
      stage_notes: { audio: '口播先定节拍', edit: '紧贴口播' },
      rationale: '配音驱动节奏',
    };
    const emissions: CreativeBundle[] = [];

    function Harness() {
      const [value, setValue] = React.useState<CreativeBundle>(() => ({
        ...structuredClone(EMPTY_CREATIVE_BUNDLE),
        capabilities: { preferred: ['web_search'], required: [], disabled: [] },
        skills: ['knowledge_abroll_pacing'],
        animation_style: {
          ...structuredClone(EMPTY_CREATIVE_BUNDLE.animation_style),
          motion_temperament: '克制稳重',
        },
        stage_orchestration: structuredClone(initialHint),
      }));
      return (
        <SixElementBundleEditor
          mode="type"
          value={value}
          onChange={(next) => {
            emissions.push(next);
            setValue(next);
          }}
          {...baseProps}
        />
      );
    }

    render(<Harness />);

    const latest = () => emissions[emissions.length - 1];

    // 1) 上下调序：audio 下移 -> ['edit', 'audio', 'animation']
    fireEvent.click(screen.getByTestId('stage-orch-down-audio'));
    expect(latest().stage_orchestration?.recommended_order).toEqual([
      'edit',
      'audio',
      'animation',
    ]);
    // animation 上移 -> ['edit', 'animation', 'audio']
    fireEvent.click(screen.getByTestId('stage-orch-up-animation'));
    expect(latest().stage_orchestration?.recommended_order).toEqual([
      'edit',
      'animation',
      'audio',
    ]);
    expect((screen.getByTestId('stage-orch-up-edit') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('stage-orch-down-audio') as HTMLButtonElement).disabled).toBe(true);

    // 2) 可选阶段勾选：行内 audio 检查/取消；独立的 material 默认勾选可取消
    fireEvent.click(screen.getByTestId('stage-orch-optional-audio'));
    expect(latest().stage_orchestration?.optional_stages).toEqual(['material', 'audio']);
    fireEvent.click(screen.getByTestId('stage-orch-optional-audio'));
    expect(latest().stage_orchestration?.optional_stages).toEqual(['material']);
    fireEvent.click(screen.getByTestId('stage-orch-optional-material'));
    expect(latest().stage_orchestration?.optional_stages).toEqual([]);
    expect(screen.queryByTestId('stage-orch-optional-material')).toBeNull();

    // 3) 阶段说明与依据填写
    fireEvent.change(screen.getByTestId('stage-orch-note-audio'), {
      target: { value: '先出配音时间轴' },
    });
    expect(latest().stage_orchestration?.stage_notes).toEqual({
      audio: '先出配音时间轴',
      edit: '紧贴口播',
    });
    fireEvent.change(screen.getByTestId('stage-orch-rationale'), {
      target: { value: '配音锚定剪辑与动画顺序' },
    });
    expect(latest().stage_orchestration?.rationale).toBe('配音锚定剪辑与动画顺序');

    // 4) 添加未知阶段并填写阶段说明（前端不拦截枚举，原样序列化）
    fireEvent.change(screen.getByTestId('stage-orch-add-input'), {
      target: { value: 'custom_future_stage' },
    });
    fireEvent.click(screen.getByTestId('stage-orch-add-btn'));
    expect(latest().stage_orchestration?.recommended_order).toEqual([
      'edit',
      'animation',
      'audio',
      'custom_future_stage',
    ]);
    fireEvent.change(screen.getByTestId('stage-orch-note-custom_future_stage'), {
      target: { value: '未来阶段说明' },
    });

    // 5) 修改既有六元字段时不得丢失 stage_orchestration
    fireEvent.change(screen.getByLabelText('自然语言动效气质描述'), {
      target: { value: '节奏鲜明' },
    });
    const finalBundle = latest();
    expect(finalBundle.animation_style.motion_temperament).toBe('节奏鲜明');
    expect(finalBundle.capabilities.preferred).toEqual(['web_search']);
    expect(finalBundle.skills).toEqual(['knowledge_abroll_pacing']);

    // 6) JSON 序列化往返完整透传
    const roundTripped = JSON.parse(JSON.stringify(finalBundle)) as CreativeBundle;
    expect(roundTripped.stage_orchestration).toEqual({
      recommended_order: ['edit', 'animation', 'audio', 'custom_future_stage'],
      optional_stages: [],
      stage_notes: {
        audio: '先出配音时间轴',
        edit: '紧贴口播',
        custom_future_stage: '未来阶段说明',
      },
      rationale: '配音锚定剪辑与动画顺序',
    });

    // 摘要回显同步更新（所有文本经 asText 安全渲染）
    const summaryText = screen.getByTestId('stage-orchestration-summary').textContent || '';
    expect(summaryText).toContain('先出配音时间轴');
    expect(summaryText).toContain('配音锚定剪辑与动画顺序');
    expect(summaryText).toContain('custom_future_stage');
  });

  it('renders dirty object stage_notes/rationale via asText and supports collapsing the section', () => {
    const normalized = normalizeCreativeBundle({
      ...structuredClone(EMPTY_CREATIVE_BUNDLE),
      stage_orchestration: {
        recommended_order: ['audio', 'edit'],
        optional_stages: ['material'],
        stage_notes: {
          audio: { name: 'DirtyNoteObj' },
          edit: '正常阶段说明',
        },
        rationale: { name: 'DirtyRationaleObj' },
      },
    });
    const { container } = render(
      <SixElementBundleEditor
        mode="type"
        value={normalized}
        onChange={vi.fn()}
        {...baseProps}
      />,
    );

    expect(container.querySelectorAll('input[type="range"]').length).toBe(0);
    expect(container.textContent).toContain('DirtyNoteObj');
    expect(container.textContent).toContain('DirtyRationaleObj');
    expect(container.textContent).toContain('正常阶段说明');
    expect(screen.getByTestId('stage-orchestration-section')).toBeTruthy();

    // 折叠后隐藏内部控件与摘要，展开后恢复
    fireEvent.click(screen.getByTestId('toggle-stage-orchestration'));
    expect(screen.queryByTestId('stage-orchestration-summary')).toBeNull();
    fireEvent.click(screen.getByTestId('toggle-stage-orchestration'));
    expect(screen.getByTestId('stage-orchestration-summary')).toBeTruthy();
  });
});
