// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ProviderSecretKeys } from './ProviderSecretKeys';
import { ProviderSchemaFields } from './ProviderSchemaFields';
import { validateGeneration, validateSourceForm } from '@/services/api/providers';

afterEach(cleanup);

describe('WP-1.1 ProviderSecretKeys (D1)', () => {
  it('已保存掩码密钥以只读芯片呈现，支持置顶切换主用与替换', () => {
    const onChange = vi.fn();
    render(<ProviderSecretKeys keys={['sk-a****', 'sk-b****']} onChange={onChange} />);

    const first = screen.getByDisplayValue('sk-a****') as HTMLInputElement;
    expect(first.readOnly).toBe(true);
    expect(first.type).toBe('text');

    // 将第 2 条置顶为主用
    fireEvent.click(screen.getByLabelText('将第 2 条密钥设为当前使用'));
    expect(onChange).toHaveBeenCalledWith(['sk-b****', 'sk-a****']);

    // 点「替换」输入新明文并确认
    fireEvent.click(screen.getByLabelText('替换第 1 条密钥'));
    const newInput = screen.getByPlaceholderText(/sk-a\*\*\*\*/);
    fireEvent.change(newInput, { target: { value: 'sk-fresh-123' } });
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(onChange).toHaveBeenCalledWith(['sk-fresh-123', 'sk-b****']);
  });
});

describe('WP-1.1 ProviderSchemaFields (不变量 #13 & #24)', () => {
  it('未知控件类型显式报错且不静默吞掉；空 config_schema 时仍展示 unknown_capability_keys', () => {
    render(
      <ProviderSchemaFields
        declared={{
          id: 'my-prov',
          plugin_id: 'plug_x',
          config_schema: {
            mystery: { type: 'matrix_slider', label: '神秘参数' },
            flag: { type: 'bool', label: '开启开关' },
          },
          capabilities: {},
          unknown_capability_keys: ['foo_cap'],
        }}
        config={{ flag: 'false' }}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId('f-plugin-unsupported-mystery').textContent).toContain('matrix_slider');
    expect(screen.getByTestId('unknown-capability-keys').textContent).toContain('foo_cap');

    cleanup();
    render(
      <ProviderSchemaFields
        declared={{
          id: 'empty-schema',
          plugin_id: 'plug_y',
          config_schema: {},
          capabilities: {},
          unknown_capability_keys: ['weird_cap'],
        }}
        config={{}}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId('unknown-capability-keys').textContent).toContain('weird_cap');
  });
});

describe('WP-1.1 校验增强 (B10 / B11)', () => {
  it('空白生成参数视为未填（不提交 0）；浮点 max_tokens 报错而非静默取整', () => {
    const r1 = validateGeneration({ temperature: '   ', top_p: '', max_tokens: '100.5' });
    expect(r1.value.temperature).toBeUndefined();
    expect(r1.errors.temperature).toBeUndefined();
    expect(r1.errors.max_tokens).toContain('整数');
  });

  it('validateSourceForm 拦截非法超时、重复 Header 与必填插件字段', () => {
    expect(validateSourceForm({
      name: 'a', provider: 'p', timeoutSec: '-5', headers: [], config: {},
    }, null)).toContain('大于 0');

    expect(validateSourceForm({
      name: 'a', provider: 'p', timeoutSec: '30',
      headers: [{ key: 'X-Auth', value: '1' }, { key: 'x-auth', value: '2' }],
      config: {},
    }, null)).toContain('重复');

    expect(validateSourceForm({
      name: 'a', provider: 'p', timeoutSec: '', headers: [], config: {},
    }, {
      id: 'p', plugin_id: 'pl', config_schema: { region: { type: 'string', label: '区域', required: true } },
      capabilities: {}, unknown_capability_keys: [],
    })).toContain('区域');
  });
});
