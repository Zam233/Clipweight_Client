import { getApiClient } from './client';

export interface FontInfo {
  name: string;
  path: string;
  family: string;
  style: string;
}

export interface FontCheckResult {
  requested: string;
  available: boolean;
  resolved_name: string;
  resolved_path: string;
  fallback_used: boolean;
}

export const fontApi = {
  async list(): Promise<{ fonts: FontInfo[]; count: number }> {
    const { data } = await getApiClient().get('/api/fonts/list');
    return data;
  },

  async getDefault(): Promise<{ path: string; fontspec: string; available: boolean }> {
    const { data } = await getApiClient().get('/api/fonts/default');
    return data;
  },

  async resolve(name: string): Promise<{ name: string; path: string; fontspec: string; found: boolean }> {
    const { data } = await getApiClient().get('/api/fonts/resolve', { params: { name } });
    return data;
  },

  /** R2-FE-1（#10）：批量检测字体本机可用性与回退字体。 */
  async checkBatch(names: string[]): Promise<{ results: FontCheckResult[]; count: number }> {
    const cleaned = names.map((n) => n.trim()).filter(Boolean).slice(0, 20);
    if (!cleaned.length) return { results: [], count: 0 };
    const { data } = await getApiClient().get('/api/fonts/check', {
      params: { names: cleaned.join(',') },
    });
    return {
      results: Array.isArray(data?.results) ? data.results : [],
      count: Number(data?.count ?? 0),
    };
  },

  async clearCache(): Promise<{ status: string }> {
    const { data } = await getApiClient().post('/api/fonts/clear-cache');
    return data;
  },
};
