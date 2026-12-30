/**
 * M8：受信任 UI bundle 宿主（iframe 沙箱档，默认关闭）。
 *
 * WP-0.2 (P3 / P14)：
 * - 沙箱 iframe 为不透明 origin（'null'），按 HTML 规范向其回执必须用 `targetOrigin: '*'`
 *   （直接投递到已校验 `e.source === ref.current.contentWindow` 的窗口句柄），传 `'null'` 在真实浏览器恒抛 DOMException；
 * - 鉴权取档完成前不挂载 `src`（避免首帧发无 Authorization 裸 GET）；
 * - `useEffect` 补全 `title` 依赖，避免确认弹窗显示旧标题。
 */
import { useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { getApiClient } from '@/services/api';
import { apiBase } from '@/services/api/sse';
import { authorizePluginCall, pluginCallNeedsConfirm, toPluginProxyRequest } from './pluginApiGuard';

/** B16：sandbox iframe 来信的 origin 恒为字符串 'null'（无 same-origin）。 */
const SANDBOX_ORIGIN = 'null';

function withCsp(html: string): string {
  const csp = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "connect-src 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
  const meta = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head([^>]*)>/i, `<head$1>${meta}`);
  return meta + html;
}

interface BundleMessage {
  type?: string;
  height?: number;
  text?: unknown;
  api?: { endpoint?: string; method?: string; body?: unknown };
}

export function PluginBundleFrame({ pluginId, title, contributionId }: {
  /** C4：贡献归属 owner（不是贡献 id）——bundle 取档与代理路由都用它。 */
  pluginId: string;
  title: string;
  /** C4：贡献 id，写入 proxy.body.contribution_id 供后端核对归属。 */
  contributionId?: string;
}) {
  useTranslation();
  const ref = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  // B7：带 Authorization 取档；仅在失败时标记 denied 并按开放模式回落 src（在途时不发裸请求）
  useEffect(() => {
    let cancelled = false;
    setHtml(null);
    setDenied(false);
    getApiClient()
      .get(`/api/plugin/${encodeURIComponent(pluginId)}/bundle`, { responseType: 'text' })
      .then((res) => {
        if (cancelled) return;
        const body = typeof res.data === 'string' ? res.data : '';
        if (body.trim()) setHtml(withCsp(body));
        else setDenied(true);
      })
      .catch(() => {
        if (!cancelled) setDenied(true);
      });
    return () => { cancelled = true; };
  }, [pluginId]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      if (e.origin !== SANDBOX_ORIGIN && e.origin !== window.location.origin) return;
      const data = e.data as BundleMessage;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'resize' && typeof data.height === 'number') {
        ref.current.style.height = `${Math.min(720, Math.max(80, Math.floor(data.height)))}px`;
        return;
      }
      if (data.type === 'copy' && typeof data.text === 'string' && data.text.length <= 65536) {
        const reply = (payload: unknown) => {
          try {
            ref.current?.contentWindow?.postMessage(payload, '*');
          } catch {
            /* ignore */
          }
        };
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(data.text)
            .then(() => reply({ type: 'copy-result', ok: true }))
            .catch(() => reply({ type: 'copy-result', ok: false }));
        } else {
          reply({ type: 'copy-result', ok: false });
        }
        return;
      }
      if (data.type === 'call' && data.api?.endpoint) {
        const decision = authorizePluginCall(data.api);
        // WP-0.2 (P3)：HTML 规范规定 targetOrigin 不能为 'null'，对不透明沙箱句柄必须用 '*'
        const reply = (payload: unknown) => {
          try {
            ref.current?.contentWindow?.postMessage(payload, '*');
          } catch {
            /* 回执通道不可用时不让宿主异常外泄 */
          }
        };
        if (!decision.ok) {
          reply({ type: 'result', ok: false, error: decision.message, reason: decision.reason });
          return;
        }
        if (pluginCallNeedsConfirm(decision.call.endpoint) || decision.call.method !== 'GET') {
          const confirmed = typeof window !== 'undefined' && typeof window.confirm === 'function'
            ? window.confirm(i18nT('feat_plugins.k_13f20e8b', { v0: title, v1: decision.call.endpoint }))
            : false;
          if (!confirmed) {
            reply({ type: 'result', ok: false, error: i18nT('feat_plugins.k_f88c94b9'), reason: 'cancelled' });
            return;
          }
        }
        const proxy = toPluginProxyRequest(pluginId, decision.call, contributionId);
        const client = getApiClient();
        client.post(proxy.url, proxy.body)
          .then((res) => reply({ type: 'result', ok: true, data: res.data }))
          .catch((err: unknown) => reply({
            type: 'result', ok: false, error: String((err as Error)?.message ?? err),
          }));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [pluginId, title, contributionId]);

  const iframeProps = html
    ? { srcDoc: html }
    : denied
      ? { src: `${apiBase()}/api/plugin/${encodeURIComponent(pluginId)}/bundle` }
      : {};

  return (
    <iframe
      ref={ref}
      title={title}
      data-testid="plugin-bundle-frame"
      sandbox="allow-scripts"
      {...iframeProps}
      data-denied={denied ? 'true' : 'false'}
      className="w-full border border-outline-variant/30 rounded-cw-sm bg-transparent"
      style={{ height: 180 }}
    />
  );
}
