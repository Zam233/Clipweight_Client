/**
 * extractApiErrorMessage — 统一提取后端/Axios 错误文案。
 *
 * 优先级：
 * 1. `client.ts` 拦截器规范化的 `err.userMessage`（401/503/422/400 detail）
 * 2. Axios `response.data.detail`（字符串或 FastAPI 校验错误数组）
 * 3. `Error.message`（排除无信息的空串）
 * 4. 兜底 `fallback`
 */
import { asText } from '@/lib/render';

type ApiLikeError = {
  userMessage?: unknown;
  response?: {
    data?: {
      detail?: unknown;
      message?: unknown;
      error?: unknown;
    };
  };
  message?: unknown;
};

function formatDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail.trim();
  if (Array.isArray(detail) && detail.length > 0) {
    const parts = detail
      .slice(0, 3)
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const rec = item as { loc?: unknown; msg?: unknown; message?: unknown };
          const loc = Array.isArray(rec.loc) ? rec.loc.filter((x) => x !== 'body').join('.') : '';
          const msg = asText(rec.msg ?? rec.message ?? '');
          return loc && msg ? `${loc}: ${msg}` : msg || asText(item);
        }
        return asText(item);
      })
      .filter(Boolean);
    return parts.join('; ');
  }
  if (detail && typeof detail === 'object') {
    const rec = detail as { message?: unknown; error?: unknown };
    if (rec.message) return asText(rec.message);
    if (rec.error) return asText(rec.error);
  }
  return '';
}

export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err.trim() || fallback;
  const e = err as ApiLikeError;
  if (typeof e.userMessage === 'string' && e.userMessage.trim()) {
    return e.userMessage.trim();
  }
  const data = e.response?.data;
  if (data) {
    const detail = formatDetail(data.detail ?? data.message ?? data.error);
    if (detail) return detail;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  if (typeof e.message === 'string' && e.message.trim()) {
    return e.message.trim();
  }
  return fallback;
}
