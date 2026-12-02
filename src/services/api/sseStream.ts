import { fetchSseToken, withSseToken } from './sse';

/**
 * E3 / WP-1.1: 共享 SSE 连接工具 v2 — 一次性 token + 动态 URL + 代际防双连 + 指数抖动退避 + 静默心跳监测。
 */

export interface SseStreamOptions {
  /** EventSource 目标 URL（支持函数以便每次重连按最新 since_seq 动态计算） */
  url: string | (() => string);
  /** 收到消息（已尝试 JSON.parse，失败时透传原始字符串） */
  onMessage: (data: unknown) => void;
  /** 连接成功建立或从静默态恢复 */
  onOpen?: () => void;
  /** 单次重连尝试开始（用于显示"重连中"状态） */
  onRetry?: (attempt: number) => void;
  /** 静默超时（超过 stallTimeoutMs 未收到任何消息） */
  onStall?: (silentSec: number) => void;
  /** 401/403 鉴权失败（停止无意义重试） */
  onAuthError?: () => void;
  /** 连续重连失败达上限（调用方负责降级 UI / 手动重试） */
  onGiveUp?: () => void;
  /** 连续失败重试上限，默认 5；onopen 或收到消息即重置 */
  maxRetries?: number;
  /** 基础退避毫秒数，默认 3000（指数退避上限 20s，可抖动） */
  retryDelayMs?: number;
  /** 静默超时阈值毫秒，默认 30000（传 0 关闭） */
  stallTimeoutMs?: number;
  /** 连接建立后需稳定存活多久才清零 retries（默认 5000ms，防 200-EOF 死循环重连） */
  stableOpenMs?: number;
  /** 是否对退避加 ±15% 抖动（默认 >=100ms 时开启） */
  jitter?: boolean;
}

export interface SseStreamHandle {
  close: () => void;
  /** 手动立即重连（重置失败计数并递增代际，绝不产生双连接） */
  reconnect: () => void;
}

function isAuthFailure(err: unknown): boolean {
  const status = (err as { response?: { status?: number }; status?: number })?.response?.status
    ?? (err as { status?: number })?.status;
  return status === 401 || status === 403;
}

export function connectSseStream(opts: SseStreamOptions): SseStreamHandle {
  const maxRetries = opts.maxRetries ?? 5;
  const retryDelay = opts.retryDelayMs ?? 3000;
  const stallTimeoutMs = opts.stallTimeoutMs ?? 30_000;
  const stableOpenMs = opts.stableOpenMs ?? 5_000;
  let es: EventSource | null = null;
  let closed = false;
  let retries = 0;
  let openEpoch = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let stableTimer: ReturnType<typeof setTimeout> | null = null;
  let lastActivityAt = Date.now();
  let stalled = false;

  const clearTimers = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
    if (stableTimer) {
      clearTimeout(stableTimer);
      stableTimer = null;
    }
  };

  const armStallTimer = (epoch: number) => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
    if (stallTimeoutMs <= 0 || closed || epoch !== openEpoch) return;
    lastActivityAt = Date.now();
    stallTimer = setTimeout(() => {
      if (closed || epoch !== openEpoch) return;
      stalled = true;
      const silentSec = Math.max(1, Math.round((Date.now() - lastActivityAt) / 1000));
      opts.onStall?.(silentSec);
    }, stallTimeoutMs);
  };

  const computeBackoff = (attempt: number): number => {
    const exp = Math.min(20_000, retryDelay * 2 ** Math.max(0, attempt - 1));
    const useJitter = opts.jitter ?? (retryDelay >= 100);
    if (!useJitter) return exp;
    return Math.round(exp * (0.85 + Math.random() * 0.3));
  };

  const scheduleRetry = (epoch: number) => {
    if (closed || epoch !== openEpoch) return;
    clearTimers();
    if (retries >= maxRetries) {
      opts.onGiveUp?.();
      return;
    }
    retries += 1;
    opts.onRetry?.(retries);
    const delay = computeBackoff(retries);
    timer = setTimeout(() => {
      if (closed || epoch !== openEpoch) return;
      void open();
    }, delay);
  };

  const open = async () => {
    if (closed) return;
    const epoch = ++openEpoch;
    clearTimers();
    es?.close();
    es = null;

    let tok = '';
    try {
      tok = await fetchSseToken({ throwOnAuthOrNetwork: true });
    } catch (err) {
      if (closed || epoch !== openEpoch) return;
      if (isAuthFailure(err)) {
        opts.onAuthError?.();
        opts.onGiveUp?.();
        return;
      }
      scheduleRetry(epoch);
      return;
    }
    if (closed || epoch !== openEpoch) return;

    const rawUrl = typeof opts.url === 'function' ? opts.url() : opts.url;
    const nextEs = new EventSource(withSseToken(rawUrl, tok));
    es = nextEs;
    stalled = false;
    armStallTimer(epoch);

    nextEs.onopen = () => {
      if (closed || epoch !== openEpoch) return;
      stalled = false;
      armStallTimer(epoch);
      // WP-0.3 (S2)：不再在 onopen 立刻清零 retries——若服务端 200 空流秒断，
      // 须累计到 maxRetries 触发 onGiveUp；仅稳定存活 >= stableOpenMs 或收到真实消息才清零。
      if (stableTimer) clearTimeout(stableTimer);
      if (stableOpenMs <= 0) {
        retries = 0;
      } else {
        stableTimer = setTimeout(() => {
          if (!closed && epoch === openEpoch) retries = 0;
        }, stableOpenMs);
      }
      opts.onOpen?.();
    };

    nextEs.onmessage = (e) => {
      if (closed || epoch !== openEpoch) return;
      retries = 0;
      if (stalled) {
        stalled = false;
        opts.onOpen?.();
      }
      armStallTimer(epoch);
      let data: unknown = (e as MessageEvent).data;
      try {
        data = JSON.parse((e as MessageEvent).data);
      } catch {
        /* 保留原始字符串 */
      }
      opts.onMessage(data);
    };

    nextEs.onerror = () => {
      if (epoch !== openEpoch) {
        nextEs.close();
        return;
      }
      nextEs.close();
      if (es === nextEs) es = null;
      if (closed) return;
      scheduleRetry(epoch);
    };
  };

  void open();
  return {
    close: () => {
      closed = true;
      openEpoch += 1;
      clearTimers();
      es?.close();
      es = null;
    },
    reconnect: () => {
      retries = 0;
      closed = false;
      stalled = false;
      openEpoch += 1;
      clearTimers();
      es?.close();
      es = null;
      void open();
    },
  };
}
