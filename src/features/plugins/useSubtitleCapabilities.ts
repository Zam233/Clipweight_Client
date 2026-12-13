/**
 * 字幕语义能力前端探测器（R3-FE-1 · #1）。
 *
 * 复用后端既有 `GET /api/plugin/capabilities`：
 * - 30s TTL 缓存 + 监听 `onPluginSlotsInvalidated`（插件启停/安装/卸载后立即刷新）；
 * - 聚合 `semantic_capabilities` 与 `tools[].capability` / `tools[].name`；
 * - 供 `FileMediaMenu`、`SubtitleStudioPanel`、`CreatePage` 动态控制字幕入口启停，杜绝死按钮 404/500。
 */
import { useEffect, useState } from 'react';
import { getApiClient } from '@/services/api/client';
import { onPluginSlotsInvalidated } from './usePluginSlots';

export type SubtitleCapabilityName =
  | 'subtitle_import'
  | 'subtitle_export'
  | 'subtitle_segment'
  | 'subtitle_style'
  | 'subtitle_transcribe'
  | 'subtitle_align'
  | 'subtitle_translate';

export const SUBTITLE_CAPABILITIES: readonly SubtitleCapabilityName[] = [
  'subtitle_import',
  'subtitle_export',
  'subtitle_segment',
  'subtitle_style',
  'subtitle_transcribe',
  'subtitle_align',
  'subtitle_translate',
] as const;

const CACHE_TTL_MS = 30_000;

interface CacheEntry {
  caps: Set<string>;
  fetchedAt: number;
}

let _cache: CacheEntry | null = null;
let _inflight: Promise<Set<string>> | null = null;

export function resetSubtitleCapabilitiesCache(): void {
  _cache = null;
  _inflight = null;
}

function parseCapabilitiesPayload(data: unknown): Set<string> {
  const out = new Set<string>();
  if (!data || typeof data !== 'object') return out;
  const obj = data as Record<string, unknown>;
  if (Array.isArray(obj.semantic_capabilities)) {
    for (const c of obj.semantic_capabilities) {
      if (typeof c === 'string' && c.trim()) out.add(c.trim());
    }
  }
  if (Array.isArray(obj.tools)) {
    for (const item of obj.tools) {
      if (typeof item === 'string' && item.trim()) {
        out.add(item.trim());
      } else if (item && typeof item === 'object') {
        const t = item as Record<string, unknown>;
        const avail = t.available !== false;
        if (!avail) continue;
        if (typeof t.capability === 'string' && t.capability.trim()) out.add(t.capability.trim());
        if (typeof t.name === 'string' && t.name.trim()) out.add(t.name.trim());
      }
    }
  }
  // 别名映射：whisper_transcribe / transcribe 满足 subtitle_transcribe
  if (out.has('transcribe') || out.has('whisper_transcribe')) {
    out.add('subtitle_transcribe');
  }
  return out;
}

export async function fetchSubtitleCapabilities(force = false): Promise<Set<string>> {
  const now = Date.now();
  if (!force && _cache && now - _cache.fetchedAt < CACHE_TTL_MS) {
    return _cache.caps;
  }
  if (_inflight && !force) return _inflight;
  _inflight = getApiClient()
    .get('/api/plugin/capabilities')
    .then(({ data }) => {
      const caps = parseCapabilitiesPayload(data);
      _cache = { caps, fetchedAt: Date.now() };
      return caps;
    })
    .finally(() => {
      _inflight = null;
    });
  return _inflight;
}

export function useSubtitleCapabilities(): {
  loaded: boolean;
  capabilities: Set<string>;
  has: (cap: SubtitleCapabilityName | string) => boolean;
} {
  const [state, setState] = useState<{ loaded: boolean; caps: Set<string> }>(() =>
    _cache ? { loaded: true, caps: _cache.caps } : { loaded: false, caps: new Set() },
  );

  useEffect(() => {
    let alive = true;
    const refresh = (force: boolean) => {
      void fetchSubtitleCapabilities(force)
        .then((caps) => {
          if (alive) setState({ loaded: true, caps });
        })
        .catch(() => {
          // 离线/单测无后端时保持 loaded=false，避免把正常入口误锁死
        });
    };
    refresh(false);
    const unsub = onPluginSlotsInvalidated(() => {
      resetSubtitleCapabilitiesCache();
      refresh(true);
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  return {
    loaded: state.loaded,
    capabilities: state.caps,
    has: (cap) => {
      if (!state.loaded) return true;
      return state.caps.has(cap);
    },
  };
}
