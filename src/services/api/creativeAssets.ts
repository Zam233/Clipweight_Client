import { getApiClient } from './client';
import { assetApi } from './asset';
import { pluginApi } from './project';
import type {
  CreativeSkillCreateInput,
  CreativeSkillDetail,
  CreativeSkillSummary,
  EffectiveCreativeBlueprint,
  VisualStyleTheme,
} from '@/types/creativeBundle';

export interface SemanticCapabilityItem {
  name: string;
  providers: string[];
  available: boolean;
  category: string;
}

export interface MaterialSourceItem {
  id: string;
  name: string;
}

function inferCapabilityCategory(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('search') || n.includes('web') || n.includes('material') || n.includes('image')) {
    return 'material';
  }
  if (n.includes('subtitle') || n.includes('caption') || n.includes('speech') || n.includes('stt')) {
    return 'subtitle';
  }
  if (n.includes('tts') || n.includes('voice') || n.includes('audio') || n.includes('bgm') || n.includes('sfx')) {
    return 'audio';
  }
  if (n.includes('mg') || n.includes('anim') || n.includes('text_motion') || n.includes('diagram')) {
    return 'animation';
  }
  if (n.includes('video') || n.includes('trim') || n.includes('edl') || n.includes('cut')) {
    return 'edit';
  }
  if (n.includes('frame') || n.includes('audit') || n.includes('qa') || n.includes('judge')) {
    return 'quality';
  }
  return 'general';
}

/**
 * 统一创作资产 API：Creative Skills · CSS Visual Themes · Blueprint Preview · 能力与素材库目录。
 */
export const creativeAssetsApi = {
  async listSkills(params?: { scope?: string; q?: string }): Promise<CreativeSkillSummary[]> {
    const { data } = await getApiClient().get<CreativeSkillSummary[]>('/api/creative-skills', {
      params,
    });
    return Array.isArray(data) ? data : [];
  },

  async getSkill(skillId: string): Promise<CreativeSkillDetail> {
    const { data } = await getApiClient().get<CreativeSkillDetail>(
      `/api/creative-skills/${encodeURIComponent(skillId)}`,
    );
    return data;
  },

  async createSkill(input: CreativeSkillCreateInput): Promise<CreativeSkillDetail> {
    const { data } = await getApiClient().post<CreativeSkillDetail>('/api/creative-skills', input);
    return data;
  },

  async updateSkill(
    skillId: string,
    patch: Partial<Omit<CreativeSkillCreateInput, 'id'>>,
  ): Promise<CreativeSkillDetail> {
    const { data } = await getApiClient().put<CreativeSkillDetail>(
      `/api/creative-skills/${encodeURIComponent(skillId)}`,
      patch,
    );
    return data;
  },

  async deleteSkill(skillId: string): Promise<{ deleted: boolean; skill_id: string }> {
    const { data } = await getApiClient().delete<{ deleted: boolean; skill_id: string }>(
      `/api/creative-skills/${encodeURIComponent(skillId)}`,
    );
    return data;
  },

  async listVisualThemes(): Promise<VisualStyleTheme[]> {
    const { data } = await getApiClient().get<VisualStyleTheme[]>('/api/visual-themes');
    return Array.isArray(data) ? data : [];
  },

  async createVisualTheme(input: Omit<VisualStyleTheme, 'source'>): Promise<VisualStyleTheme> {
    const { data } = await getApiClient().post<VisualStyleTheme>('/api/visual-themes', input);
    return data;
  },

  async previewBlueprint(params: {
    typeId: string;
    personaId?: string | null;
    visualThemeId?: string | null;
  }): Promise<EffectiveCreativeBlueprint> {
    const { data } = await getApiClient().get<EffectiveCreativeBlueprint>('/api/blueprint/preview', {
      params: {
        type_id: params.typeId,
        ...(params.personaId ? { persona_id: params.personaId } : {}),
        ...(params.visualThemeId ? { visual_theme_id: params.visualThemeId } : {}),
      },
    });
    return data;
  },

  /** 复用既有 GET /api/plugin/capabilities 并归一为按领域分组的真实语义能力列表。 */
  async listSemanticCapabilities(): Promise<SemanticCapabilityItem[]> {
    try {
      const raw = await pluginApi.capabilities();
      const map: Record<string, string[]> = {};
      if (raw && typeof raw === 'object') {
        const record = raw as Record<string, unknown>;
        const tools = Array.isArray(record.tools) ? record.tools : [];
        const providersByCap: Record<string, string[]> = {};
        for (const t of tools) {
          if (t && typeof t === 'object') {
            const cap = String((t as Record<string, unknown>).capability || '').trim();
            const name = String((t as Record<string, unknown>).name || '').trim();
            if (cap) {
              providersByCap[cap] = providersByCap[cap] ?? [];
              if (name && !providersByCap[cap].includes(name)) {
                providersByCap[cap].push(name);
              }
            }
          }
        }

        // 标准后端响应：{ semantic_capabilities: string[], tools: [...], ... }
        if (Array.isArray(record.semantic_capabilities)) {
          for (const item of record.semantic_capabilities) {
            const cap = String(item || '').trim();
            if (!cap) continue;
            map[cap] = providersByCap[cap]?.length ? providersByCap[cap] : [cap];
          }
        } else if (
          record.semantic_capabilities &&
          typeof record.semantic_capabilities === 'object'
        ) {
          for (const [cap, val] of Object.entries(
            record.semantic_capabilities as Record<string, unknown>,
          )) {
            map[cap] = Array.isArray(val) ? val.map(String) : val ? [String(val)] : [];
          }
        } else if (record.capabilities && typeof record.capabilities === 'object') {
          for (const [cap, val] of Object.entries(
            record.capabilities as Record<string, unknown>,
          )) {
            if (Array.isArray(val)) {
              map[cap] = val.map((item) =>
                typeof item === 'string'
                  ? item
                  : typeof item === 'object' && item && 'name' in item
                    ? String((item as Record<string, unknown>).name)
                    : String(item),
              );
            } else if (val && typeof val === 'object' && 'providers' in val) {
              const p = (val as Record<string, unknown>).providers;
              map[cap] = Array.isArray(p) ? p.map(String) : [];
            } else if (typeof val === 'string') {
              map[cap] = [val];
            }
          }
        } else {
          // 兜底：若只返回 tools 列表，从 tools[*].capability 提取
          for (const [cap, provs] of Object.entries(providersByCap)) {
            map[cap] = provs;
          }
        }
      }
      return Object.entries(map)
        .map(([name, providers]) => ({
          name,
          providers,
          available: providers.length > 0,
          category: inferCapabilityCategory(name),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return [];
    }
  },

  /** 复用既有 GET /api/material/sources 读取真实素材库清单。 */
  async listMaterialSources(): Promise<MaterialSourceItem[]> {
    try {
      const items = await assetApi.listSources();
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  },
};
