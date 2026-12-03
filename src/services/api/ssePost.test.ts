// @vitest-environment jsdom
/**
 * POST + fetch 流式 SSE 读取器（`streamPostSse`）。
 *
 * 项目既有 SSE 都是 GET + EventSource；对话消息必须 POST（正文长、带附件），
 * 所以这里手工按帧解析。测试用一个假的 fetch + ReadableStream 喂分片数据。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { streamPostSse, StreamTimeoutError } from './ssePost';

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(chunks[i]));
      i += 1;
    },
  });
}

function mockFetch(init: { ok?: boolean; status?: number; chunks?: string[]; body?: string }) {
  return vi.fn(async () => ({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    body: init.chunks ? streamOf(init.chunks) : null,
    text: async () => init.body ?? '',
  })) as unknown as typeof fetch;
}

describe('streamPostSse', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch({ chunks: [] }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('逐帧解析 data: JSON 行', async () => {
    vi.stubGlobal('fetch', mockFetch({
      chunks: [
        'data: {"type":"delta","text":"你"}\n\n',
        'data: {"type":"delta","text":"好"}\n\ndata: {"type":"done","reply":"你好"}\n\n',
      ],
    }));
    const events: unknown[] = [];
    await streamPostSse('/api/x', { a: 1 }, { onEvent: (e) => events.push(e) });
    expect(events).toEqual([
      { type: 'delta', text: '你' },
      { type: 'delta', text: '好' },
      { type: 'done', reply: '你好' },
    ]);
  });

  it('跨分片拆开的帧也能拼回来', async () => {
    vi.stubGlobal('fetch', mockFetch({
      chunks: ['data: {"type":"del', 'ta","text":"半"}\n', '\ndata: {"type":"done"}\n\n'],
    }));
    const events: { type?: string; text?: string }[] = [];
    await streamPostSse('/api/x', {}, { onEvent: (e) => events.push(e as never) });
    expect(events.map((e) => e.type)).toEqual(['delta', 'done']);
    expect(events[0].text).toBe('半');
  });

  it('忽略心跳/注释行与非 data 行', async () => {
    vi.stubGlobal('fetch', mockFetch({
      chunks: [': keep-alive\n\n', 'event: ping\n\n', 'data: {"type":"done"}\n\n'],
    }));
    const events: unknown[] = [];
    await streamPostSse('/api/x', {}, { onEvent: (e) => events.push(e) });
    expect(events).toEqual([{ type: 'done' }]);
  });

  it('非 JSON 载荷原样透传（不吞掉未知事件）', async () => {
    vi.stubGlobal('fetch', mockFetch({ chunks: ['data: plain-text\n\n'] }));
    const events: unknown[] = [];
    await streamPostSse('/api/x', {}, { onEvent: (e) => events.push(e) });
    expect(events).toEqual(['plain-text']);
  });

  it('非 2xx 抛出响应体文本（SSE 尚未开始时的普通 HTTP 错误）', async () => {
    vi.stubGlobal('fetch', mockFetch({ ok: false, status: 400, body: '附件过大' }));
    await expect(streamPostSse('/api/x', {}, { onEvent: () => {} })).rejects.toThrow('附件过大');
  });

  it('没有响应体时抛出明确错误', async () => {
    vi.stubGlobal('fetch', mockFetch({ ok: true }));
    await expect(streamPostSse('/api/x', {}, { onEvent: () => {} })).rejects.toThrow(/可读流|流式读取/);
  });

  it('带上 Authorization 头与 JSON 正文', async () => {
    const spy = mockFetch({ chunks: ['data: {"type":"done"}\n\n'] });
    vi.stubGlobal('fetch', spy);
    const { useSettingsStore } = await import('@/stores/settingsStore');
    useSettingsStore.setState({ authToken: 'tok-123' });
    await streamPostSse('/api/x', { message: 'hi' }, { onEvent: () => {} });
    const [url, init] = (spy as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    // URL 由 API client 的 baseURL 拼接（测试环境 .env / 默认值可能带 host）
    expect(String(url).endsWith('/api/x')).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-123');
    expect(init.body).toBe(JSON.stringify({ message: 'hi' }));
    useSettingsStore.setState({ authToken: null });
  });

  it('AbortSignal 取消后抛出中止错误', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      const signal = init.signal as AbortSignal;
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    })) as unknown as typeof fetch);
    const controller = new AbortController();
    const promise = streamPostSse('/api/x', {}, { onEvent: () => {}, signal: controller.signal });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('WP-1.1：兼容 CRLF 分帧、同帧多行 data: 合并与 EOF 无空行尾帧冲刷', async () => {
    vi.stubGlobal('fetch', mockFetch({
      chunks: [
        'data: {"a":1}\r',
        '\n\r\ndata: line1\r\ndata: line2\r\n\r\ndata: {"eof":true}',
      ],
    }));
    const events: unknown[] = [];
    await streamPostSse('/api/x', {}, { onEvent: (e) => events.push(e) });
    expect(events).toEqual([
      { a: 1 },
      'line1\nline2',
      { eof: true },
    ]);
  });

  it('WP-1.1：空闲超时随收到 chunk 自动续期，不误杀长流', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();
    let step = 0;
    const reader = {
      read: vi.fn(() => new Promise<{ done: boolean; value?: Uint8Array }>((resolve) => {
        if (step === 0) {
          step += 1;
          setTimeout(() => resolve({ done: false, value: encoder.encode('data: {"n":1}\n\n') }), 60);
        } else if (step === 1) {
          step += 1;
          setTimeout(() => resolve({ done: false, value: encoder.encode('data: {"n":2}\n\n') }), 60);
        } else {
          setTimeout(() => resolve({ done: true }), 10);
        }
      })),
      cancel: vi.fn(async () => {}),
    };
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      body: { getReader: () => reader },
    })) as unknown as typeof fetch);

    const events: unknown[] = [];
    const p = streamPostSse('/api/x', {}, { onEvent: (e) => events.push(e), timeoutMs: 100 });
    await vi.advanceTimersByTimeAsync(150);
    await p;
    expect(events).toEqual([{ n: 1 }, { n: 2 }]);
    vi.useRealTimers();
  });

  it('WP-1.3：入口已 aborted 直接抛出 AbortError 且不发起 fetch', async () => {
    const spy = mockFetch({ chunks: [] });
    vi.stubGlobal('fetch', spy);
    const controller = new AbortController();
    controller.abort();
    await expect(
      streamPostSse('/api/x', {}, { onEvent: () => {}, signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('WP-1.3：空闲超时抛出具名 StreamTimeoutError，与用户取消区分', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      const signal = init.signal as AbortSignal;
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    })) as unknown as typeof fetch);

    const p = streamPostSse('/api/x', {}, { onEvent: () => {}, timeoutMs: 80 });
    const caught = p.catch((e) => e);
    await vi.advanceTimersByTimeAsync(100);
    const err = await caught;
    expect(err).toBeInstanceOf(StreamTimeoutError);
    vi.useRealTimers();
  });

  it('WP-1.3：onEvent 抛错时 finally 仍会 cancel reader 且保留 event 类型与空白载荷', async () => {
    const encoder = new TextEncoder();
    const cancel = vi.fn(async () => {});
    let step = 0;
    const reader = {
      read: vi.fn(async () => {
        if (step === 0) {
          step += 1;
          return { done: false, value: encoder.encode('event: token\ndata:  \n\ndata: {"boom":true}\n\n') };
        }
        return { done: true, value: undefined };
      }),
      cancel,
    };
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      body: { getReader: () => reader },
    })) as unknown as typeof fetch);

    const seen: Array<{ payload: unknown; eventType?: string }> = [];
    await expect(
      streamPostSse('/api/x', {}, {
        onEvent: (payload, eventType) => {
          seen.push({ payload, eventType });
          if (typeof payload === 'object' && payload !== null) {
            throw new Error('handler boom');
          }
        },
      }),
    ).rejects.toThrow('handler boom');
    expect(seen[0]).toEqual({ payload: ' ', eventType: 'token' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
