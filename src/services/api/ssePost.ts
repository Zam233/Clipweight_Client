import { getApiClient } from './client';
import { t as i18nT } from '@/i18n';
import { useSettingsStore } from '@/stores/settingsStore';

/**
 * WHATWG SSE 增量帧解析器（WP-1.1）：
 * - 同时兼容 `\r\n` / `\n` / `\r` 换行与跨分片边界的 `\r` + `\n`；
 * - 同一事件块内的多行 `data:` 按规范以 `\n` 拼接；
 * - 忽略 `:` 注释/心跳行与非 `data:` 字段；
 * - `flush()` 在流 EOF 时冲刷尾部尚未跟空行的残留事件。
 */
export interface SseFrameParser {
  push: (chunk: string) => void;
  flush: () => void;
}

export function createSseFrameParser(onData: (payload: string) => void): SseFrameParser {
  let lineBuf = '';
  let dataLines: string[] = [];
  let pendingCR = false;

  const emitEvent = () => {
    if (dataLines.length === 0) return;
    const payload = dataLines.join('\n');
    dataLines = [];
    onData(payload);
  };

  const processLine = (line: string) => {
    if (line === '') {
      emitEvent();
      return;
    }
    if (line.startsWith(':')) return; // 注释 / 心跳
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    if (field !== 'data') return;
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    dataLines.push(value);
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
 * POST 版 SSE 读取器 v2（WP-1.1）：
 * - 复用 `createSseFrameParser` 完整支持 CRLF、多行 `data:` 与 EOF 冲刷；
 * - 超时改为**无数据空闲超时**（默认 90s，每收到任意 chunk 自动续期）；
 * - 提前终止或异常退出时自动 `reader.cancel()` 释放底层 HTTP 连接。
 */
export interface PostSseOptions {
  /** 每收到一个事件调用（已 JSON.parse；解析失败回退原始字符串）。返回 false 可提前结束流。 */
  onEvent: (event: unknown) => unknown;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 无数据空闲超时（毫秒，默认 90000；每次收到分片重置） */
  timeoutMs?: number;
}

export async function streamPostSse(
  url: string,
  body: unknown,
  options: PostSseOptions,
): Promise<void> {
  const base = getApiClient().defaults.baseURL || '';
  const token = useSettingsStore.getState().authToken;
  const idleMs = options.timeoutMs ?? 90_000;
  const controller = new AbortController();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const resetIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (idleMs > 0) {
      idleTimer = setTimeout(() => controller.abort(), idleMs);
    }
  };
  resetIdle();
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort);

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let stoppedEarly = false;

  try {
    const resp = await fetch(`${base}${url}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body ?? {}),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      throw new Error(text || `HTTP ${resp.status}`);
    }
    if (!resp.body) throw new Error(i18nT('runtime.k_fa254dbd'));

    reader = resp.body.getReader();
    const decoder = new TextDecoder();
    const parser = createSseFrameParser((rawPayload) => {
      if (stoppedEarly) return;
      const trimmed = rawPayload.trim();
      if (!trimmed) return;
      let parsed: unknown = trimmed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        parsed = rawPayload;
      }
      if (options.onEvent(parsed) === false) {
        stoppedEarly = true;
      }
    });

    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        parser.push(decoder.decode());
        parser.flush();
        break;
      }
      resetIdle();
      parser.push(decoder.decode(value, { stream: true }));
      if (stoppedEarly) break;
    }
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    options.signal?.removeEventListener('abort', onAbort);
    if (reader && stoppedEarly) {
      await reader.cancel?.().catch(() => {});
    }
  }
}
