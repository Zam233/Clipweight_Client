/**
 * API types — request/response shapes for backend endpoints
 */

import type { Timeline } from './timeline';
import type { PipelineRequest, PipelineState } from './pipeline';
import type { Persona } from './persona';

// ── Health ──
/**
 * `GET /health` 的真实形状（见后端 `clipwright/main.py::health`）。
 * 除了 status/service，后端还逐项探测 mongodb / llm / ffmpeg / hyperframes 与渲染
 * 队列积压——这些字段过去在前端类型里完全没有，等于把诊断信息整块丢掉。
 * 各值语义：`ok` / `no_key` / `not_found` / `checking` / `disconnected` / `error`。
 */
export interface HealthResponse {
  status: string;
  service: string;
  mongodb?: string;
  llm?: string;
  ffmpeg?: string;
  hyperframes?: string;
  queue?: string;
  queue_pending?: number;
  queue_running?: number;
  /** X02 版本探针：双仓合同版本（缺省 = 旧后端，前端应提示不匹配） */
  contract_version?: string;
  contract_schema?: string;
}

// ── Project ──
export interface Project {
  id: string;
  name: string;
  /** M4-01：项目单调修订号（老工程缺省 0） */
  revision?: number;
  timeline: Timeline | null;
  created_at: string;
  updated_at: string;
  persona_id?: string;
  plugin_id?: string;
  folder: string;
  tags: string[];
  thumbnail?: string;
  agent_state?: AgentStateSnapshot | null;
}

/** Lightweight project summary returned by list (no full timeline). */
export interface ProjectSummary {
  id: string;
  name: string;
  revision?: number;
  created_at: string;
  updated_at: string;
  persona_id?: string;
  plugin_id?: string;
  folder?: string;
  tags?: string[];
  track_count?: number;
  duration_sec?: number;
  has_thumbnail?: boolean;
}

export interface ProjectSaveRequest {
  name: string;
  timeline: Timeline | null;
  persona_id?: string;
  plugin_id?: string;
  folder?: string;
  tags?: string[];
  agent_state?: AgentStateSnapshot | null;
  /** M4-01：乐观并发校验（不匹配时后端返回 409） */
  expect_revision?: number;
}

/** 随项目持久化的 Agent 状态快照（需求对话/简报/规划书/执行日志） */
export interface AgentStateSnapshot {
  requirementsSessionId?: string | null;
  requirementsStatus?: string;
  requirementsMessages?: unknown[];
  creativeBrief?: unknown;
  productionPlan?: unknown;
  logEntries?: unknown[];
}

// ── Asset ──
export interface Asset {
  id: string;
  filename: string;
  path: string;
  kind: 'video' | 'audio' | 'image' | 'text';
  duration_sec?: number;
  width?: number;
  height?: number;
  thumbnail_url?: string;
  tags: string[];
  created_at: string;
}

export interface AssetUploadResponse {
  id: string;
  filename: string;
  path: string;
  kind: string;
  asset_id?: string;
  file_path?: string;
  media_type?: string;
  duration_sec?: number;
  /** B9：同内容（sha256）重传命中既有素材 → 200 复用，非错误 */
  deduplicated?: boolean;
  /** ok / missing / violated / reused（reused = 本次命中去重复用） */
  status?: string;
  used_count?: number;
  error?: string;
}

export interface MaterialSearchRequest {
  query: string;
  /** 素材源过滤（可多选；逗号分隔传给后端） */
  source?: string | string[];
  limit?: number;
  offset?: number;
}

export interface MaterialSearchResult {
  id: string;
  title: string;
  url: string;
  thumbnail?: string;
  duration_sec?: number;
  score: number;
  source: string;
  reason?: string;
}

// ── Render ──
export interface ExportSettings {
  preset: string;
  width: number;
  height: number;
  fps: number;
  bitrate: string;
}

export interface RenderRequest {
  timeline: Timeline;
  output_path: string;
  audio_file_path?: string;
  bgm_file_path?: string;
  /** V32 负时间片头：画面先起 N 秒、音频延后同样时长（0/缺省 = 无片头，上限 15） */
  preroll_sec?: number;
  settings: ExportSettings;
  /**
   * 显式视频类型插件 id（如 shortform_category）。
   * 后端只在收到它时才让类型插件的 PRE_RENDER 改规格；缺省 = 不按类型改。
   */
  category_id?: string;
}

export interface RenderProgress {
  task_id: string;
  status: 'pending' | 'queued' | 'rendering' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  phase?: string;
  detail?: string;
}

export interface RenderPreset {
  id?: string;
  name: string;
  label?: string;
  width: number;
  height: number;
  fps: number;
  bitrate: string;
  icon?: string;
}

// ── Plugin ──
export interface PluginInfo {
  id: string;
  name: string;
  description: string;
  version: string;
  loaded: boolean;
}

// ── Animation ──
export interface AnimationDef {
  id: string;
  name: string;
  category: 'onscreen' | 'text' | 'transition';
  description: string;
  params: Record<string, unknown>;
}

// ── Requirements ──
export interface RequirementsInitRequest {
  topic?: string;
  persona_id?: string;
  category_plugin_id?: string;
  script_text?: string;
  audio_duration_sec?: number;
  extra?: Record<string, unknown>;
  /** #13：主输入框复合内容原文（后端模型解构并保留原文） */
  intake_text?: string;
  /** #13：口播原片/素材引用 `{asset_id|rel_path, kind?, role?}` */
  source_assets?: Array<Record<string, unknown>>;
}

export interface RequirementsChatRequest {
  session_id: string;
  message: string;
  /** 当前编辑器项目 id（中止后续跑要靠它定位原工作区/成片写回） */
  project_id?: string;
  /** R4-FE-1（#5）：用户在 Copilot 输入栏通过 @幕/@片段/@轨道 显式引用的上下文实体 */
  context_refs?: Array<{ kind: 'scene' | 'clip' | 'track'; id: string; label: string }>;
  /** #13：复合内容原文 + 原素材引用（可选） */
  intake_text?: string;
  source_assets?: Array<Record<string, unknown>>;
}

// ── Persona Forge ──
export interface PersonaForgeChatStartRequest {
  description?: string;
}

export interface PersonaForgeChatMessageRequest {
  session_id: string;
  message: string;
}

export interface PersonaForgeCommitRequest {
  session_id: string;
  persona_name: string;
}

// ── Edit Session ──
export interface EditSession {
  id: string;
  timeline: Timeline;
  history: EditHistoryEntry[];
}

export interface EditHistoryEntry {
  id: string;
  message: string;
  action: string;
  result: string;
  timestamp: string;
}

// ── Re-export for convenience ──
export type { Timeline, PipelineRequest, PipelineState, Persona };

// ── Plugin Config ──
export interface PluginConfigField {
  type: 'string' | 'int' | 'float' | 'bool' | 'dict' | 'list';
  value: unknown;
  label: string;
  description?: string;
  /** P1-10: secret 字段——GET 掩码回显；保存必须原样透传，否则后端不再加密落盘 */
  secret?: boolean;
}

export interface PluginConfigResponse {
  fields: Record<string, PluginConfigField>;
}
