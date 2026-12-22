// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SixElementBundleEditor } from './SixElementBundleEditor';
import { EMPTY_CREATIVE_BUNDLE, type CreativeBundle } from '@/types/creativeBundle';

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
