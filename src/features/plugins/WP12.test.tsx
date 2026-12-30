// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { SLOT_ICON_WHITELIST } from './slots';
import { SLOT_ICON_MAP, resolveSlotIcon } from './SlotIcon';
import { ConfigValueInput } from '@/components/ConfigValueInput';
import { buildConfigYaml } from '@/features/settings/PluginsPanel';
import { PluginLayoutRenderer } from './PluginLayoutRenderer';
import type { UILayout } from './types';

afterEach(() => cleanup());

describe('WP-1.2 插件配置、图标白名单与布局渲染回归', () => {
  it('SlotIcon 完整覆盖 SLOT_ICON_WHITELIST 全部 39 个图标（含 CliBadge）', () => {
    expect(SLOT_ICON_WHITELIST.length).toBe(39);
    for (const name of SLOT_ICON_WHITELIST) {
      expect(SLOT_ICON_MAP[name], `missing icon ${name}`).toBeDefined();
      expect(resolveSlotIcon(name)).toBe(SLOT_ICON_MAP[name]);
    }
  });

  it('P4/P6：ConfigValueInput dict 本地草稿不回弹并展示 JSON 错误；secret 支持显隐切换', () => {
    const onChange = vi.fn();
    render(<ConfigValueInput type="dict" value={{ a: 1 }} onChange={onChange} />);
    const ta = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.focus(ta);
    fireEvent.change(ta, { target: { value: '{' } });
    // 不应回弹旧值，且显示语法错误
    expect(ta.value).toBe('{');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(ta, { target: { value: '{"b": 2}' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(onChange).toHaveBeenCalledWith({ b: 2 });

    cleanup();
    const onSecret = vi.fn();
    const { container } = render(
      <ConfigValueInput type="string" value="sk-1234" secret onChange={onSecret} />,
    );
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: '显示密钥' }));
    expect(input.type).toBe('text');
  });

  it('P5：buildConfigYaml 正确转义换行/制表符/引号/反斜杠，且不输出 undefined', () => {
    const yaml = buildConfigYaml({
      prompt: {
        type: 'string',
        label: '标题 "A"\n第二行',
        description: '路径 C:\\tmp\t说明',
        value: 'line1\nline2\\end',
      },
      extra: {
        type: 'dict',
        label: '扩展',
        value: undefined,
      },
    });
    expect(yaml).toBeTruthy();
    expect(yaml).toContain('label: "标题 \\"A\\"\\n第二行"');
    expect(yaml).toContain('description: "路径 C:\\\\tmp\\t说明"');
    expect(yaml).toContain('value: "line1\\nline2\\\\end"');
    expect(yaml).not.toContain('value: undefined');
    expect(yaml).toContain('value: null');
  });

  it('P10/P17：PluginLayoutRenderer 初始种入 defaultValue 且 readOnly 禁用全部输入控件', () => {
    const onChange = vi.fn();
    const layout: UILayout = {
      widgets: [
        { type: 'input', key: 'topic', label: '主题', defaultValue: '默认主题' },
        { type: 'select', key: 'style', label: '风格', options: ['轻松', '专业'] },
        { type: 'textarea', key: 'note', label: '备注', defaultValue: '初始备注' },
        { type: 'checkbox', key: 'flag', label: '开关', defaultValue: true },
        { type: 'slider', key: 'speed', label: '速度', min: 1, max: 10, defaultValue: 4 },
      ],
    };
    render(<PluginLayoutRenderer layout={layout} onChange={onChange} readOnly />);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      topic: '默认主题',
      style: '轻松',
      note: '初始备注',
      flag: true,
      speed: 4,
    }));
    expect((screen.getByLabelText('主题') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('风格') as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText('备注') as HTMLTextAreaElement).disabled).toBe(true);
    expect((screen.getByLabelText('开关') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/速度/) as HTMLInputElement).disabled).toBe(true);
  });
});
