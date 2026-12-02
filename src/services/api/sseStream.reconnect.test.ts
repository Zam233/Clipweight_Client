// @vitest-environment jsdom
/**
 * E-06 线索 5（复核确认，PRD §5A）：`sseStream.reconnect()` 不清理旧连接
 * 与重连定时器 → 双连接（onMessage 收两份）。
 *
 * 修复：reconnect 先 clearTimeout + es.close() 再 open。
 * 这里用「重连后 onMessage 只被调用一次/事件」验证。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type FakeES = {
  onmessage: ((e: { data: string }) => void) | null;
  onerror: (() => void) | null;
  close: () => void;
};

class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }
  close() { this.closed = true; }
  emit(data: string) { this.onmessage?.({ data }); }
  fail() { this.onerror?.(); }
}

vi.stubGlobal('EventSource', MockEventSource as unknown as typeof EventSource);

// fetchSseToken 内部可能发请求拿 token；测试里直接给固定值
vi.mock('./sse', () => ({
  fetchSseToken: vi.fn(async () => 'tok'),
  withSseToken: (url: string, tok: string) => `${url}?t=${tok}`,
}));

import { connectSseStream } from './sseStream';

beforeEach(() => {
  MockEventSource.instances = [];
  vi.useFakeTimers();
});

describe('E-06 线索 5：reconnect 不产生双连接', () => {
  /** open() 是 async（先取 token），EventSource 在微任务后才实例化。 */
  const flush = () => Promise.resolve().then(() => {}).then(() => {});

  it('reconnect 后只有一条活跃连接，事件只收到一份', async () => {
    const onMessage = vi.fn();
    const handle = connectSseStream({ url: 'http://x/stream', onMessage, retryDelayMs: 10 });
    await flush(); // 第一条连接建立

    // 模拟断线 → 自动重连定时器排队
    MockEventSource.instances[0].fail();
    vi.advanceTimersByTime(10);
    await flush();
    // 此时已有第二条连接；再手动 reconnect（旧实现会建第三条）
    handle.reconnect();
    await flush();

    const es2 = MockEventSource.instances[1];
    const es3 = MockEventSource.instances[2];
    // 旧连接必须已被关闭，只剩最新一条
    expect(es2.closed).toBe(true);
    expect(es3.closed).toBe(false);
    expect(MockEventSource.instances.filter((e) => !e.closed)).toHaveLength(1);

    es3.emit(JSON.stringify({ seq: 1 }));
    expect(onMessage).toHaveBeenCalledTimes(1);
    handle.close();
  });

  it('reconnect 会取消挂起的自动重连定时器', async () => {
    const onMessage = vi.fn();
    const handle = connectSseStream({ url: 'http://x/stream', onMessage, retryDelayMs: 10 });
    await flush();
    MockEventSource.instances[0].fail(); // 定时器挂起
    handle.reconnect();                  // 立即手动重连并清掉定时器
    await flush();
    const before = MockEventSource.instances.length;
    vi.advanceTimersByTime(1000);        // 若定时器未清，这里会再开一条
    await flush();
    expect(MockEventSource.instances.length).toBe(before);
    handle.close();
  });

  it('WP-1.1：url 函数每次重连动态计算最新 since_seq', async () => {
    let seq = 0;
    const handle = connectSseStream({
      url: () => `http://x/stream?since_seq=${seq}`,
      onMessage: (d) => { seq = (d as { seq: number }).seq; },
      retryDelayMs: 10,
    });
    await flush();
    expect(MockEventSource.instances[0].url).toContain('since_seq=0');

    MockEventSource.instances[0].emit(JSON.stringify({ seq: 42 }));
    MockEventSource.instances[0].fail();
    vi.advanceTimersByTime(10);
    await flush();
    expect(MockEventSource.instances[1].url).toContain('since_seq=42');
    handle.close();
  });

  it('WP-1.1：并发 reconnect 在 fetchSseToken 挂起期间不建双连接（openEpoch 防竞态）', async () => {
    const sse = await import('./sse');
    const resolvers: Array<(v: string) => void> = [];
    vi.mocked(sse.fetchSseToken).mockImplementation(
      () => new Promise<string>((r) => { resolvers.push(r); }),
    );
    const handle = connectSseStream({ url: 'http://x/stream', onMessage: vi.fn(), retryDelayMs: 10 });
    handle.reconnect();
    handle.reconnect();
    // 三个挂起的 token 全部返回，只有最后一个 epoch 会创建 EventSource
    for (const r of resolvers) r('tok');
    await flush();
    expect(MockEventSource.instances).toHaveLength(1);
    handle.close();
    vi.mocked(sse.fetchSseToken).mockResolvedValue('tok');
  });

  it('WP-1.1：fetchSseToken 网络异常转退避重试，401 鉴权失败触发 onAuthError 停止重试', async () => {
    const sse = await import('./sse');
    const onRetry = vi.fn();
    const onAuthError = vi.fn();
    vi.mocked(sse.fetchSseToken)
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce('tok');
    const h1 = connectSseStream({ url: 'http://x/s1', onMessage: vi.fn(), onRetry, retryDelayMs: 10 });
    await flush();
    expect(onRetry).toHaveBeenCalledWith(1);
    vi.advanceTimersByTime(10);
    await flush();
    expect(MockEventSource.instances).toHaveLength(1);
    h1.close();

    vi.mocked(sse.fetchSseToken).mockRejectedValueOnce({ response: { status: 401 } });
    const h2 = connectSseStream({ url: 'http://x/s2', onMessage: vi.fn(), onAuthError, retryDelayMs: 10 });
    await flush();
    expect(onAuthError).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    await flush();
    expect(MockEventSource.instances).toHaveLength(1);
    h2.close();
    vi.mocked(sse.fetchSseToken).mockResolvedValue('tok');
  });

  it('WP-1.1：30s 静默触发 onStall，收到下一帧自动恢复 onOpen', async () => {
    const onStall = vi.fn();
    const onOpen = vi.fn();
    const handle = connectSseStream({
      url: 'http://x/stall',
      onMessage: vi.fn(),
      onStall,
      onOpen,
      stallTimeoutMs: 30_000,
    });
    await flush();
    vi.advanceTimersByTime(30_000);
    expect(onStall).toHaveBeenCalledTimes(1);
    MockEventSource.instances[0].emit(JSON.stringify({ ok: true }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    handle.close();
  });

  it("WP-0.3 (S2)：200 立即 EOF（onopen 后秒断且无消息）达 maxRetries 后触发 onGiveUp，不陷入死循环", async () => {
    const onGiveUp = vi.fn();
    const onRetry = vi.fn();
    const handle = connectSseStream({
      url: "http://x/eof",
      onMessage: vi.fn(),
      onRetry,
      onGiveUp,
      maxRetries: 3,
      retryDelayMs: 10,
      jitter: false,
      stableOpenMs: 5000,
    });
    for (let i = 0; i < 4; i += 1) {
      await flush();
      const es = MockEventSource.instances[MockEventSource.instances.length - 1];
      es.onopen?.(); // HTTP 200 建立
      es.fail();     // 立即 EOF 断流（未收到任何消息且未存活满 5s）
      vi.advanceTimersByTime(100);
    }
    await flush();
    expect(onRetry).toHaveBeenCalledTimes(3);
    expect(onGiveUp).toHaveBeenCalledTimes(1);
    const total = MockEventSource.instances.length;
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(MockEventSource.instances.length).toBe(total);
    handle.close();
  });
});
