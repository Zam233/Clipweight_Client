import { describe, it, expect } from 'vitest';
import { extractApiErrorMessage } from './errorMessage';

describe('extractApiErrorMessage', () => {
  it('优先返回 client.ts 规范化的 userMessage', () => {
    const err = Object.assign(new Error('Request failed with status code 422'), {
      userMessage: '参数校验失败：base_url 格式错误',
    });
    expect(extractApiErrorMessage(err, 'fallback')).toBe('参数校验失败：base_url 格式错误');
  });

  it('次优先读取 response.data.detail（字符串与 FastAPI 数组）', () => {
    const strErr = Object.assign(new Error('Request failed with status code 400'), {
      response: { data: { detail: 'API Key 无效' } },
    });
    expect(extractApiErrorMessage(strErr, 'fallback')).toBe('API Key 无效');

    const arrErr = Object.assign(new Error('Request failed with status code 422'), {
      response: { data: { detail: [{ loc: ['body', 'timeout_sec'], msg: 'must be > 0' }] } },
    });
    expect(extractApiErrorMessage(arrErr, 'fallback')).toBe('timeout_sec: must be > 0');
  });

  it('无响应详情时回落到 Error.message，空错误回落到 fallback', () => {
    expect(extractApiErrorMessage(new Error('后端离线'), 'fallback')).toBe('后端离线');
    expect(extractApiErrorMessage(null, 'fallback')).toBe('fallback');
  });
});
