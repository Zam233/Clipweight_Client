// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { checkMock, listMock } = vi.hoisted(() => ({
  checkMock: vi.fn(),
  listMock: vi.fn(),
}));

vi.mock('@/services/api', () => ({
  healthApi: { check: checkMock },
  projectApi: { list: listMock },
}));

import { useHealthStore } from './healthStore';

describe('useHealthStore 全局单例健康与四态诊断', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useHealthStore.setState({
      status: 'checking',
      detail: null,
      contractMismatch: false,
      lastCheckedAt: null,
      latencyMs: null,
    });
  });

  it('多个订阅者共享同一轮询器，只触发一次初始 /health', async () => {
    checkMock.mockResolvedValue({ status: 'ok', contract_version: '2', llm: 'ok' });
    const releaseA = useHealthStore.getState().acquirePolling();
    const releaseB = useHealthStore.getState().acquirePolling();
    await vi.waitFor(() => expect(useHealthStore.getState().status).toBe('online'));
    expect(checkMock).toHaveBeenCalledTimes(1);
    releaseA();
    releaseB();
  });

  it('diagnoseConnection 区分在线鉴权通过、401 令牌失败、版本不匹配与离线', async () => {
    // 1. 正常
    checkMock.mockResolvedValue({ status: 'ok', contract_version: '2', llm: 'ok' });
    listMock.mockResolvedValue([]);
    const okRes = await useHealthStore.getState().diagnoseConnection();
    expect(okRes.state).toBe('ok');
    expect(okRes.latencyMs).toBeGreaterThan(0);

    // 2. 401 令牌失败
    listMock.mockRejectedValue({ response: { status: 401 } });
    const authRes = await useHealthStore.getState().diagnoseConnection();
    expect(authRes.state).toBe('auth_fail');

    // 3. 协议不匹配
    checkMock.mockResolvedValue({ status: 'ok', contract_version: '1' });
    listMock.mockResolvedValue([]);
    const mismatchRes = await useHealthStore.getState().diagnoseConnection();
    expect(mismatchRes.state).toBe('contract_mismatch');

    // 4. 离线
    checkMock.mockRejectedValue(new Error('network error'));
    const offRes = await useHealthStore.getState().diagnoseConnection();
    expect(offRes.state).toBe('offline');
  });
});
