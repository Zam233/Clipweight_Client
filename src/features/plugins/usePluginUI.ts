/**
 * usePluginUI — Fetch a plugin's UI layout definition from the backend.
 *
 * WP-0.2 (P8)：同时兼容旧版 `{ widgets: [...] }` 与新版 `{ api_version, slots: [{ layout: { widgets } }] }`。
 */
import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { getApiClient } from '@/services/api';
import type { UILayout, UIWidget } from './types';

function normalizePluginUiLayout(data: unknown): UILayout | null {
  if (!data || typeof data !== 'object') return null;
  const rec = data as {
    widgets?: unknown;
    slots?: Array<{ layout?: { widgets?: unknown } }>;
  };
  if (Array.isArray(rec.widgets)) {
    return data as UILayout;
  }
  if (Array.isArray(rec.slots)) {
    const merged: UIWidget[] = [];
    for (const slot of rec.slots) {
      const ws = slot?.layout?.widgets;
      if (Array.isArray(ws)) merged.push(...(ws as UIWidget[]));
    }
    if (merged.length > 0) {
      return { widgets: merged };
    }
  }
  return null;
}

export function usePluginUI(pluginId: string) {
  const [layout, setLayout] = useState<UILayout | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // 切换插件时清空旧布局，避免上一个插件的 UI 残留
    setLayout(null);
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const { data } = await getApiClient().get(`/api/plugin/${encodeURIComponent(pluginId)}/ui`);
        if (!alive) return;
        setLayout(normalizePluginUiLayout(data));
      } catch {
        if (alive) {
          setError(i18nT('feat_plugins.k_2aba4d3f'));
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [pluginId]);

  return { layout, loading, error };
}
