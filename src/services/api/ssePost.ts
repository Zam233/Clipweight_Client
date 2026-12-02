import { getApiClient } from './client';
import { t as i18nT } from '@/i18n';
import { useSettingsStore } from '@/stores/settingsStore';

/**
 * S9：区分空闲超时与用户主动取消的具名错误类型。
 */
export class StreamTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(timeoutMs: number, message?: string) {
    super(message || i18nT('feat_agent.streamTimeout'));
    this.name = 'StreamTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

/**
 * WHATWG SSE 增量帧解析器（WP-1.1 / WP-1.3）：
 * - 同时兼容 `\r\n` / `\n` / `\r` 换行与跨分片边界的 `\r` + `\n`；
 * - 同一事件块内的多行 `data:` 按规范以 `\n` 拼接；
 * - 保留 `event:` 字段并作为第二参数回调，忽略 `:` 注释/心跳行；
 * - `flush()` 在流 EOF 时冲刷尾部尚未跟空行的残留事件。
 */
export interface SseFrameParser {
  push: (chunk: string) => void;
  flush: () => void;
}

export function createSseFrameParser(
  onData: (payload: string, eventType?: string) => void,
): SseFrameParser {
  let lineBuf = '';
  let dataLines: string[] = [];
  let eventType = '';
  let pendingCR = false;

  const emitEvent = () => {
    if (dataLines.length === 0) {
      eventType = '';
      return;
    }
    const payload = dataLines.join('\n');
    const currentType = eventType || undefined;
    dataLines = [];
    eventType = '';
    onData(payload, currentType);
  };

  const processLine = (line: string) => {
    if (line === '') {
      emitEvent();
      return;
    }
    if (line.startsWith(':')) return; // 注释 / 心跳
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') {
      dataLines.push(value);
    } else if (field === 'event') {
      eventType = value;
    }
  };

  const push = (chunk: string) => {
    if (!chunk) return;
    let i = 0;
    if (pendingCR) {
      pendingCR = false;
      if (chunk[0] === '\n') i = 1;
    }
    for (; i < chunk.length; i += 1) {
      const ch = chunk[i];
      if (ch === '\r') {
        processLine(lineBuf);
        lineBuf = '';
        if (i + 1 < chunk.length) {
          if (chunk[i + 1] === '\n') i += 1;
        } else {
          pendingCR = true;
        }
      } else if (ch === '\n') {
        processLine(lineBuf);
        lineBuf = '';
      } else {
        lineBuf += ch;
      }
    }
  };

  const flush = () => {
    if (lineBuf.length > 0) {
      processLine(lineBuf);
      lineBuf = '';
    }
    emitEvent();
  };

  return { push, flush };
}

/**
 * POST 版 SSE 读取器 v3（WP-1.3）：
 * - 复用 `createSseFrameParser` 完整支持 CRLF、`event:` 字段、多行 `data:`、空白字符串载荷与 EOF 冲刷；
 * - 入口检查 `options.signal?.aborted`；区分具名 `StreamTimeoutError` 与用户 `AbortError`；
 * - 无论正常提前结束、回调抛错或中止，均在 `finally` 中安全取消 `reader`，杜绝连接泄漏。
 */
export interface PostSseOptions {
  /** 每收到一个事件调用（已 JSON.parse；解析失败回退原始字符串）。返回 false 可提前结束流。 */
  onEvent: (event: unknown, eventType?: string) => unknown;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 无数据空闲超时（毫秒，默认 90000；每次收到分片重置） */
  timeoutMs?: number;
  /** 自定义 Content-Type（默认 application/json） */
  contentType?: string;
  /** 直接传入已序列化正文（如 application/x-www-form-urlencoded） */
  rawBody?: string;
  /** 不自动附加 Bearer Authorization 头（例如已走 query token） */
  skipAuthHeader?: boolean;
  /** url 已是完整绝对地址，不再拼 baseURL */
  absoluteUrl?: boolean;
  /** 自定义非 2xx 错误格式化 */
  formatHttpError?: (status: number, bodyText: string) => string;
}

export async function streamPostSse(
  url: string,
  body: unknown,
  options: PostSseOptions,
): Promise<void> {
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const base = options.absoluteUrl ? '' : (getApiClient().defaults.baseURL || '');
  const token = options.skipAuthHeader ? '' : useSettingsStore.getState().authToken;
  const idleMs = options.timeoutMs ?? 90_000;
  const controller = new AbortController();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;

  const resetIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (idleMs > 0) {
      idleTimer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, idleMs);
    }
  };
  resetIdle();
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort);

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let stoppedEarly = false;
  let streamDone = false;

  try {
    const headers: Record<string, string> = {
      'Content-Type': options.contentType ?? 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const resp = await fetch(`${base}${url}`, {
      method: 'POST',
      headers,
      body: options.rawBody !== undefined ? options.rawBody : JSON.stringify(body ?? {}),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const text = await resp.text?.().catch(() => '') ?? '';
      const msg = options.formatHttpError
        ? options.formatHttpError(resp.status, text)
        : (text || `HTTP ${resp.status}`);
      throw new Error(msg);
    }
    if (!resp.body) throw new Error(i18nT('runtime.k_fa254dbd'));

    reader = resp.body.getReader();
    const decoder = new TextDecoder();
    const parser = createSseFrameParser((rawPayload, eventType) => {
      if (stoppedEarly) return;
      // S16：保留纯空白字符串载荷（如模型流式输出空格），仅跳过完全空串
      if (rawPayload === '') return;
      const trimmed = rawPayload.trim();
      let parsed: unknown = rawPayload;
      if (trimmed) {
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          parsed = rawPayload;
        }
      }
      if (options.onEvent(parsed, eventType) === false) {
        stoppedEarly = true;
      }
    });

    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        streamDone = true;
        parser.push(decoder.decode());
        parser.flush();
        break;
      }
      resetIdle();
      parser.push(decoder.decode(value, { stream: true }));
      if (stoppedEarly) break;
    }
  } catch (err) {
    if (timedOut && !options.signal?.aborted) {
      throw new StreamTimeoutError(idleMs);
    }
    throw err;
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    options.signal?.removeEventListener('abort', onAbort);
    // S16：任何未自然读到 EOF 的退出路径（提前 return false / onEvent 抛错 / 超时 / 中止）一律释放底层流
    if (reader && !streamDone) {
      await reader.cancel?.().catch(() => {});
    }
  }
}
