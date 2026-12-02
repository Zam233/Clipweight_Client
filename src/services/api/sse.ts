import { getApiClient } from './client';

/**
 * P0-9/P0-10: EventSource 鉴权工具。
 * EventSource 无法携带 Authorization 头；令牌模式下改用后端签发的
 * 短期一次性 query token（POST /api/auth/sse-token，需 Bearer）。
 */

export interface FetchSseTokenOptions {
  /**
   * 为 true 时对 401/403 鉴权失败与网络/5xx 瞬时异常向上抛出，
   * 仅在 404/405/501（后端开放模式未启用鉴权端点）时返回空串。
   */
  throwOnAuthOrNetwork?: boolean;
  /** S16：透传取消信号，用户中止或切换会话时立即取消 token 请求 */
  signal?: AbortSignal;
}

/** 获取 SSE 一次性 token；开放模式返回空串。 */
export async function fetchSseToken(opts?: FetchSseTokenOptions): Promise<string> {
  try {
    const { data } = await getApiClient().post<{ token: string; expires_in: number }>(
      '/api/auth/sse-token',
      undefined,
      opts?.signal ? { signal: opts.signal } : undefined,
    );
    return data?.token ?? '';
  } catch (err) {
    if (opts?.throwOnAuthOrNetwork) {
      const status = (err as { response?: { status?: number }; status?: number })?.response?.status
        ?? (err as { status?: number })?.status;
      if (status === 404 || status === 405 || status === 501) {
        return '';
      }
      throw err;
    }
    return '';
  }
}

/** 为 EventSource URL 拼接一次性 token（token 为空时原样返回）。 */
export function withSseToken(url: string, token: string): string {
  if (!token) return url;
  return `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
}

/** API base 归一：配置了绝对地址用它；否则同源（生产部署/后端挂载静态）或浏览器 origin（EventSource 需要绝对 URL）。 */
export function apiBase(): string {
  const base = getApiClient().defaults.baseURL;
  if (base) return base;
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}
