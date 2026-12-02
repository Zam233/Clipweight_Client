import { asText } from '@/lib/render';
import type { PluginHealthItem } from '@/services/api/project';

/** 插件列表项（UI 形态）——由 `/api/plugin/list` + `/api/plugin/discover` + `/api/plugin/health` 合并。 */
export interface PluginItem {
  id: string;
  name: string;
  description?: string;
  version?: string;
  kind?: string;
  loaded: boolean;
  has_ui?: boolean;
  agents?: string[];
  /** B2：已注册贡献（kind/id） */
  contributions?: Array<{ kind: string; id: string }>;
  /** B2：manifest 声明了但运行时没注册（如缺 API Key） */
  declaredOnly?: string[];
  /** P10：健康聚合里属于该插件的条目（后端不可达时为 undefined） */
  health?: PluginHealthItem;
}

/**
 * 把 `/api/plugin/list` 的响应规整为 PluginItem。
 *
 * 兼容两种形态：新格式 `{manifest:{...}, enabled}` 与旧格式直接把 manifest 摊平。
 * 抽到独立文件是因为首页与插件管理页都要用——两份 normalize 必然漂移。
 * 全部展示文本统一过 `asText()`，避免脏对象变成 `[object Object]`（P12）。
 */
export function normalizePluginList(data: unknown): PluginItem[] {
  if (!Array.isArray(data)) return [];
  return data.map((d) => {
    const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
    const m = ((o.manifest && typeof o.manifest === 'object' ? o.manifest : o) ?? {}) as Record<string, unknown>;
    const id = asText(m.id ?? o.id).trim();
    const name = asText(m.name ?? o.name ?? id).trim() || id;
    const desc = asText(m.description ?? o.description).trim();
    const version = asText(m.version ?? o.version).trim();
    const kind = asText(m.kind ?? o.kind).trim();
    const hasUiRaw = o.has_ui ?? m.has_ui;
    return {
      id,
      name,
      description: desc || undefined,
      version: version || undefined,
      kind: kind || undefined,
      loaded: Boolean(o.enabled ?? o.loaded ?? true),
      has_ui: typeof hasUiRaw === 'boolean' ? hasUiRaw : undefined,
      agents: Array.isArray(o.agents) ? o.agents.map((a) => asText(a)).filter(Boolean) : undefined,
      // B2：已注册贡献与「声明未注册」——让「已加载但零能力」可见
      contributions: Array.isArray(o.contributions)
        ? (o.contributions as Array<Record<string, unknown>>).map((c) => ({
          kind: asText(c?.kind),
          id: asText(c?.id),
        }))
        : undefined,
      declaredOnly: Array.isArray(o.declared_only)
        ? (o.declared_only as unknown[]).map((x) => asText(x)).filter(Boolean)
        : undefined,
    };
  }).filter((p) => Boolean(p.id));
}

/** 把健康聚合的结果挂到对应插件上（按 plugin_id 对齐，找不到就留空）。 */
export function attachPluginHealth(
  plugins: PluginItem[],
  health: PluginHealthItem[] | undefined,
): PluginItem[] {
  if (!health || health.length === 0) return plugins;
  const byId = new Map(health.map((h) => [h.plugin_id, h]));
  return plugins.map((p) => ({ ...p, health: byId.get(p.id) }));
}
