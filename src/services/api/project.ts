import { getApiClient } from './client';
import { apiBase } from './sse';
import { asText, textList } from '@/lib/render';
import type { Project, ProjectSummary, ProjectSaveRequest, HealthResponse, AnimationDef } from '@/types/api';

/**
 * 项目摘要出站收口（2026-10-31）。
 *
 * 实测库里存在 `"name": {"name": "guard-smoke"}` 这类记录（早期脚本直接写盘留下），
 * 前端 `{proj.name}` 把它当子节点 → 整页崩在
 * `Objects are not valid as a React child (found: object with keys {name})`。
 * 后端读接口也已收口，这里再兜一层：即便旧版后端/插件/缓存给出脏数据，
 * 也保证前端拿到的 `name`/`folder` 是字符串、`tags` 是字符串数组。
 */
function normalizeProjectSummary(p: ProjectSummary): ProjectSummary {
  if (!p || typeof p !== 'object') return p;
  return {
    ...p,
    name: asText((p as { name?: unknown }).name),
    folder: asText((p as { folder?: unknown }).folder),
    tags: textList((p as { tags?: unknown }).tags),
  } as ProjectSummary;
}

/** 插件 UI 定义（兼容新旧两种响应形态，见 getUI 注释）。 */
export interface PluginUIDefinition {
  title?: string;
  widgets?: unknown[];
  api_version?: string;
  legacy?: boolean;
  slots?: Array<{ slot: string; id: string; title?: string; layout?: { title?: string; widgets?: unknown[] } }>;
}

/** `/api/plugin/health` 里每个插件的健康条目（字段与后端 plugin_health() 对齐）。 */
export interface PluginHealthItem {
  plugin_id: string;
  name: string;
  version: string;
  /** ok / degraded / error */
  status: string;
  issues: string[];
  enabled: boolean;
  /** 已发现但未加载时为 null（后端如实置空，不是 false） */
  signed: boolean | null;
  verified: boolean | null;
  dependency_ok: boolean | null;
  missing_dependencies: string[];
  hooks: number;
  agents: number;
}

export interface PluginHealthResponse {
  overall: string;
  plugins: PluginHealthItem[];
  errors_total: number;
  /** 已注册的插件提示词条数（按插件分组） */
  prompts_registered?: number;
  /** C3: 风格解释器「多注册按 priority 取活跃项」——活跃 owner 与候选 */
  style_interpreter?: {
    active?: string;
    candidates?: Array<{ owner: string; priority: number }>;
  };
}

export interface PromptSymbolLayer {
  layer: 'builtin' | 'category' | 'persona' | 'skill' | 'plugin' | string;
  source_id: string;
  active: boolean;
  chars: number;
}

/** 提示词符号的一条（常量或 builder）。字段与后端 `/api/plugin/prompt-symbols` 对齐。 */
export interface PluginPromptSymbol {
  name: string;
  /** 常量才有：当前生效值长度 */
  chars?: number;
  builtin_chars?: number;
  /** builder 才有：默认实现的签名 */
  signature?: string;
  /** 是否已被消费方在运行时解析（false = 覆盖了也不生效） */
  wired: boolean;
  override?: { plugin_id: string; kind: string; source: string } | null;
  /** R4-FE-1（#6）：四层覆盖链元数据与只读预览 */
  active_layer?: string;
  layers?: PromptSymbolLayer[];
  preview?: string;
}

export interface PluginPromptSymbolsResponse {
  constants: PluginPromptSymbol[];
  builders: PluginPromptSymbol[];
  errors?: Array<{ plugin_id?: string; problem?: string }>;
}
export interface PluginContributionItem {
  kind: string;
  id: string;
  owner: string;
  meta: Record<string, unknown>;
  title?: string;
  order?: number;
  icon?: string;
  slot?: string;
  layout?: unknown;
  payload?: unknown;
}

export interface PluginContributionsResponse {
  contributions: PluginContributionItem[];
  /** 后端附带的总数（含被 admin_only 过滤掉的？以返回为准） */
  total?: number;
}

export const projectApi = {
  /** Create a new project (backend assigns id) */
  async create(request: ProjectSaveRequest) {
    const { data } = await getApiClient().post<Project>('/api/project', request);
    return data;
  },

  /** Save/update an existing project (PUT) */
  async save(projectId: string, request: ProjectSaveRequest) {
    const { data } = await getApiClient().put<Project>(`/api/project/${projectId}`, request);
    return data;
  },

  /** Load a project by id */
  async load(projectId: string) {
    const { data } = await getApiClient().get<Project>(`/api/project/${projectId}`);
    if (data && typeof data === 'object') {
      return {
        ...data,
        name: asText((data as { name?: unknown }).name),
        folder: asText((data as { folder?: unknown }).folder),
        tags: textList((data as { tags?: unknown }).tags),
      } as Project;
    }
    return data;
  },

  /** List all projects (returns summaries, not full timeline) */
  async list(folder?: string, tag?: string, trash = false) {
    const params: Record<string, string> = {};
    if (folder) params.folder = folder;
    if (tag) params.tag = tag;
    if (trash) params.trash = '1'; // A2: 回收站视图
    const { data } = await getApiClient().get<ProjectSummary[]>('/api/project', { params });
    return (data ?? []).map(normalizeProjectSummary);
  },

  /** A2: 移入回收站（软删除，可恢复） */
  async trashProject(projectId: string) {
    const { data } = await getApiClient().post(`/api/project/${projectId}/trash`);
    return data;
  },

  /** A2: 从回收站恢复 */
  async restoreProject(projectId: string) {
    const { data } = await getApiClient().post(`/api/project/${projectId}/restore`);
    return data;
  },

  /** A2: 从回收站永久删除 */
  async purgeProject(projectId: string) {
    const { data } = await getApiClient().delete(`/api/project/${projectId}/trash`);
    return data;
  },

  /** P8: 项目归档 zip 下载（project.json + 时间线引用的本地媒体） */
  async archive(projectId: string, projectName = 'project') {
    const resp = await getApiClient().get(`/api/project/${projectId}/archive`, {
      responseType: 'blob',
    });
    const url = URL.createObjectURL(resp.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectName || projectId}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  /** Delete a project */
  async remove(projectId: string) {
    const { data } = await getApiClient().delete(`/api/project/${projectId}`);
    return data;
  },

  /** Rename a project */
  async rename(projectId: string, name: string) {
    const { data } = await getApiClient().patch<Project>(`/api/project/${projectId}/rename`, { name });
    return data;
  },

  /** Set project folder */
  async setFolder(projectId: string, folder: string) {
    const { data } = await getApiClient().patch<Project>(`/api/project/${projectId}/folder`, { folder });
    return data;
  },

  /** Add a tag to a project */
  async addTag(projectId: string, tag: string) {
    const { data } = await getApiClient().post<Project>(`/api/project/${projectId}/tags`, { tag });
    return data;
  },

  /** Remove a tag from a project */
  async removeTag(projectId: string, tag: string) {
    const { data } = await getApiClient().delete<Project>(`/api/project/${projectId}/tags/${encodeURIComponent(tag)}`);
    return data;
  },

  /** Get thumbnail URL for a project */
  getThumbnailUrl(projectId: string, version?: string): string {
    const v = encodeURIComponent(version || String(Date.now()));
    return `${apiBase()}/api/project/${projectId}/thumbnail?v=${v}`;
  },

  /** Refresh (force-regenerate) thumbnail */
  refreshThumbnailUrl(projectId: string): string {
    return `${apiBase()}/api/project/${projectId}/thumbnail?force=1&v=${Date.now()}`;
  },

  /** Duplicate a project */
  async duplicate(projectId: string) {
    const { data } = await getApiClient().post<Project>(`/api/project/${projectId}/duplicate`);
    return data;
  },

  /** Rename a folder across all projects */
  async renameFolder(oldName: string, newName: string) {
    const { data } = await getApiClient().post<{ updated: number }>('/api/project/folders/rename', { old: oldName, new: newName });
    return data;
  },

  /** Delete a folder (unfile all its projects) */
  async deleteFolder(name: string) {
    const { data } = await getApiClient().post<{ updated: number }>('/api/project/folders/delete', { name });
    return data;
  },
};

/** G1: 项目时间线版本管理（版本历史 UI 接线后端 VersionManager API）。 */
export interface TimelineVersionEntry {
  version_id: string;
  time: string;
  label: string;
  position: number;
  is_current: boolean;
}

export const versionApi = {
  /** 列出项目全部版本快照 */
  async list(projectId: string) {
    const { data } = await getApiClient().get<TimelineVersionEntry[]>(`/api/project/${projectId}/versions`);
    return data;
  },

  /** 把当前时间线存为版本快照 */
  async snapshot(projectId: string, label = '') {
    const { data } = await getApiClient().post<{ version_id: string; count: number }>(
      `/api/project/${projectId}/versions`, { label });
    return data;
  },

  /** 恢复指定版本（写回项目 timeline） */
  async restore(projectId: string, position: number) {
    const { data } = await getApiClient().post<{ version_id: string; timeline: import('@/types/timeline').Timeline }>(
      `/api/project/${projectId}/versions/${position}/restore`);
    return data;
  },

  /** M4-02：按稳定 version_id 恢复版本快照（避免版本列表变化造成误恢复） */
  async restoreById(projectId: string, versionId: string) {
    const { data } = await getApiClient().post<{
      version_id: string;
      revision: number;
      timeline: import('@/types/timeline').Timeline;
    }>(`/api/project/${encodeURIComponent(projectId)}/versions/by-id/${encodeURIComponent(versionId)}/restore`);
    return data;
  },

  /** 清空全部版本快照 */
  async clear(projectId: string) {
    const { data } = await getApiClient().delete<{ deleted: boolean }>(`/api/project/${projectId}/versions`);
    return data;
  },
};

/** M4-02 / M4-04：局部修改提案（预演 → 幂等应用 → 取消 / 稳定撤销） */
export const editProposalApi = {
  async create(
    projectId: string,
    body: {
      base_revision: number;
      target_clip_ids: string[];
      replacement: Record<string, unknown>;
      allow_fields?: string[];
      task_id?: string;
      run_id?: string;
      board_revision?: number;
      policy_digest?: string;
    },
  ) {
    const { data } = await getApiClient().post<import('@/types/timeline').EditProposal>(
      `/api/project/${encodeURIComponent(projectId)}/edit-proposals`,
      body,
    );
    return data;
  },

  async apply(
    projectId: string,
    proposalId: string,
    body: { base_revision: number; idempotency_key: string },
  ) {
    const { data } = await getApiClient().post<import('@/types/timeline').EditProposalApplyReceipt>(
      `/api/project/${encodeURIComponent(projectId)}/edit-proposals/${encodeURIComponent(proposalId)}/apply`,
      body,
    );
    return data;
  },

  async cancel(projectId: string, proposalId: string) {
    const { data } = await getApiClient().post<{ schema_version: number; proposal_id: string; status: string }>(
      `/api/project/${encodeURIComponent(projectId)}/edit-proposals/${encodeURIComponent(proposalId)}/cancel`,
    );
    return data;
  },

  async undo(
    projectId: string,
    proposalId: string,
    body: { current_revision: number; idempotency_key: string },
  ) {
    const { data } = await getApiClient().post<import('@/types/timeline').EditProposalUndoReceipt>(
      `/api/project/${encodeURIComponent(projectId)}/edit-proposals/${encodeURIComponent(proposalId)}/undo`,
      body,
    );
    return data;
  },
};

export const healthApi = {
  async check() {
    const { data } = await getApiClient().get<HealthResponse>('/health');
    return data;
  },
};

export const pluginApi = {
  async discover() {
    const { data } = await getApiClient().get<string[]>('/api/plugin/discover');
    return data;
  },

  async list() {
    const { data } = await getApiClient().get('/api/plugin/list');
    return data as { manifest: { id: string; name: string; description?: string; version?: string; kind?: string }; enabled: boolean; agents?: string[] }[];
  },

  async loadAll() {
    const { data } = await getApiClient().post<string[]>('/api/plugin/load-all');
    return data;
  },

  async load(pluginId: string) {
    const { data } = await getApiClient().post(`/api/plugin/load/${pluginId}`);
    return data;
  },

  async unload(pluginId: string) {
    const { data } = await getApiClient().post(`/api/plugin/unload/${pluginId}`);
    return data;
  },

  /** M8: 启用插件（持久化 + 加载） */
  async enable(pluginId: string) {
    const { data } = await getApiClient().post(`/api/plugin/${pluginId}/enable`);
    return data;
  },

  /** M8: 禁用插件（持久化 + 卸载） */
  async disable(pluginId: string) {
    const { data } = await getApiClient().post(`/api/plugin/${pluginId}/disable`);
    return data;
  },

  /** M1: 已知权限白名单 */
  async permissions() {
    const { data } = await getApiClient().get('/api/plugin/permissions');
    return data as { allowed: string[] };
  },

  /** M7: 插件错误通道 */
  async errors(limit = 50) {
    const { data } = await getApiClient().get(`/api/plugin/errors?limit=${limit}`);
    return data as Array<{ plugin_id: string; phase: string; message: string; details: string; ts: number }>;
  },

  async clearErrors(pluginId?: string) {
    const { data } = await getApiClient().delete(`/api/plugin/errors${pluginId ? `?plugin_id=${pluginId}` : ''}`);
    return data as { status: string; removed: number };
  },

  async capabilities() {
    const { data } = await getApiClient().get('/api/plugin/capabilities');
    return data;
  },

  /** P10: 插件健康聚合（overall / 每插件 issues·签名·依赖·Hook·Agent / 风格解释器活跃 owner）。
   *
   * 为什么前端要消费它：`/api/plugin/health` 已经把「加载失败、签名校验不过、缺依赖、
   * 声明了但没注册」这些**非致命但用户看不见**的问题聚合好了；不展示出来，用户就只能
   * 看到插件"在列表里"却不知道为什么没生效。 */
  async health() {
    const { data } = await getApiClient().get('/api/plugin/health');
    return data as PluginHealthResponse;
  },

  /** A-6/D-1: 已注册贡献（可按 kind / slot / owner 过滤）——「谁提供了这个工具/页面」的溯源。 */
  /**
   * 提示词符号清单与当前来源（B5-T7）。
   *
   * `wired=false` 表示该符号**尚未被任何消费方在运行时解析**——覆盖了也不会生效，
   * UI 必须如实显示，避免「以为改了」。
   */
  async promptSymbols() {
    const { data } = await getApiClient().get('/api/plugin/prompt-symbols');
    return data as PluginPromptSymbolsResponse;
  },
  async contributions(params: { kind?: string; slot?: string; owner?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.kind) qs.set('kind', params.kind);
    if (params.slot) qs.set('slot', params.slot);
    if (params.owner) qs.set('owner', params.owner);
    const suffix = qs.toString() ? `?${qs}` : '';
    const { data } = await getApiClient().get(`/api/plugin/contributions${suffix}`);
    return data as PluginContributionsResponse;
  },

  /** M8: 删除插件（卸载 + 落盘移除）。 */
  async remove(pluginId: string) {
    const { data } = await getApiClient().delete(`/api/plugin/${pluginId}`);
    return data;
  },

  async getConfig(pluginId: string) {
    const { data } = await getApiClient().get(`/api/plugin/${pluginId}/config`);
    return data as { fields: Record<string, { type: string; value: unknown; label: string; description?: string }> };
  },

  async saveConfig(pluginId: string, yaml: string) {
    const { data } = await getApiClient().put(`/api/plugin/${pluginId}/config`, yaml, {
      headers: { 'Content-Type': 'text/plain' },
    });
    return data;
  },

  async deleteConfig(pluginId: string) {
    const { data } = await getApiClient().delete(`/api/plugin/${pluginId}/config`);
    return data;
  },

  /** 获取插件的 UI 布局定义 (ui.json)
   *
   * D-1 后响应有两种形态（同一端点）：旧格式文件被包装为
   * `{title, widgets, api_version, legacy, slots}`；新格式文件原样返回
   * `{api_version, slots:[{layout:{widgets}}]}`。消费方需两者都接受。
   */
  async getUI(pluginId: string): Promise<PluginUIDefinition | null> {
    const { data } = await getApiClient().get(`/api/plugin/${pluginId}/ui`);
    return (data ?? null) as PluginUIDefinition | null;
  },
};

export const animationApi = {
  /** 列出所有（或指定类型的）动画定义 */
  async list() {
    const { data } = await getApiClient().get<AnimationDef[]>('/api/animation/list');
    return data;
  },

  /** 列出所有屏幕动画 */
  async onscreen() {
    const { data } = await getApiClient().get<AnimationDef[]>('/api/animation/onscreen');
    return data;
  },

  /** 列出所有转场动画 */
  async transitions() {
    const { data } = await getApiClient().get<AnimationDef[]>('/api/animation/transitions');
    return data;
  },

  /** 获取单个动画定义的详细信息 */
  async get(animationId: string) {
    const { data } = await getApiClient().get<AnimationDef>(`/api/animation/get/${animationId}`);
    return data;
  },

  /** 列出内置 MG 模板（预览工坊） */
  async mgList() {
    const { data } = await getApiClient().get<MgTemplateInfo[]>('/api/animation/mg/list');
    return data;
  },

  /** 单镜头 MG 预览（Hyperframes 直出 MP4） */
  async preview(body: { animation_id?: string; mg_json?: unknown; params?: Record<string, string>; width?: number; height?: number; fps?: number }) {
    const { data } = await getApiClient().post<MgPreviewResult>('/api/animation/preview', body, { timeout: 180_000 });
    return data;
  },

  /** P2-3: MG HTML 即时预览——只取合成 HTML，不渲染（前端 iframe 内 seek 驱动） */
  async mgHtml(body: { animation_id?: string; mg_json?: unknown; params?: Record<string, string>; width?: number; height?: number; fps?: number }) {
    const { data } = await getApiClient().post<MgHtmlPreviewResult>('/api/animation/mg/html', body, { timeout: 30_000 });
    return data;
  },

  /** M6: 列出最近 MG 生成记录（generation_id 摘要，新→旧） */
  async mgGenerations(limit = 24) {
    const { data } = await getApiClient().get<MgGenerationInfo[]>('/api/animation/mg/generations', { params: { limit } });
    return data;
  },

  /** M6: 按 generation_id 取完整生成记录（含 mg_def，可送 preview 回看） */
  async mgGeneration(generationId: string) {
    const { data } = await getApiClient().get<MgGenerationRecord>(`/api/animation/mg/generations/${encodeURIComponent(generationId)}`);
    return data;
  },
};

export interface MgTemplateInfo {
  animation_id: string;
  name: string;
  description?: string;
  duration_sec: number;
  params?: Record<string, { type?: string; default?: string }>;
  shot_type?: string;
}

/** M6: MG 生成记录摘要 */
export interface MgGenerationInfo {
  generation_id: string;
  created_at: string;
  animation_id: string;
  element_count: number;
  duration_sec: number;
}

/** M6: MG 生成记录全文（mg_def 可直接送 /api/animation/preview） */
export interface MgGenerationRecord extends MgGenerationInfo {
  mg_def: Record<string, unknown>;
}

export interface MgPreviewResult {
  url: string;
  path: string;
  duration_sec: number;
  width: number;
  height: number;
  fps: number;
}

/** P2-3: HTML 即时预览响应（不渲染，前端 iframe 内用 __timelines.seek 驱动） */
export interface MgHtmlPreviewResult {
  html: string;
  duration_sec: number;
  width: number;
  height: number;
  fps: number;
  animation_id: string;
}

export const skillApi = {
  async list() {
    const { data } = await getApiClient().get('/api/skill/list');
    return data;
  },

  async execute(skillName: string, params: Record<string, unknown>) {
    const { data } = await getApiClient().post('/api/skill/execute', {
      name: skillName,
      params,
    });
    return data;
  },
};

