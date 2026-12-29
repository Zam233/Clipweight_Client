import { getApiClient } from './client';
import { apiBase } from './sse';
import type { AssetRecognition, RecognitionSummary } from '@/types/harnessEntry';

/**
 * 工作区（PRD docs/workspace-prd-2026-10-24.md）
 *
 * 一个项目 = 一个目录：工程文件、素材、下载、成片、缓存都在里面。
 * `materials/` 是用户唯一写入区（系统下载也落这里），新文件会被自动索引 + 视觉解读。
 */

/**
 * 工作区事件（扫描/索引进度）。
 *
 * 后端形状（`clipwright/services/workspace.py::add_event`）：
 * `{seq, ts, level, message, detail}`；seq 单调递增，用作增量游标。
 */
export interface WorkspaceEvent {
  seq: number;
  /** 秒级时间戳（后端用 time.time()，不是 ISO 字符串） */
  ts: number;
  level: string;
  message: string;
  detail: Record<string, unknown>;
}

export interface WorkspaceEventsBatch {
  project_id: string;
  events: WorkspaceEvent[];
  last_seq: number;
}

export interface WorkspaceCounts {
  total: number;
  video: number;
  image: number;
  audio: number;
  other: number;
  indexed: number;
  pending: number;
}

export interface WorkspaceStatus {
  project_id: string;
  exists: boolean;
  name?: string;
  root: string;
  counts: WorkspaceCounts;
  index: {
    vision?: boolean;
    provider?: string;
    provider_stale?: string;
    spent_today_usd?: number;
    daily_budget_usd?: number;
  };
  scan: { auto?: boolean; interval_sec?: number; last_scan_at?: string; pending?: number };
  dirs?: Record<string, string>;
  health: 'ok' | 'degraded' | 'missing';
}

export interface WorkspaceMaterial {
  sha256: string;
  asset_id?: string;
  path: string;
  rel: string;
  kind: 'video' | 'image' | 'audio' | string;
  size: number;
  status: 'indexed' | 'unindexed' | 'failed' | 'deferred' | string;
  tags?: string[];
  meta?: Record<string, unknown>;
  vision?: {
    status?: string;
    provider?: string;
    /** 来源：llm=真看了画面；clip=本地零样本；classifier=本地分类器；filename=只看文件名 */
    source?: string;
    tags?: string[];
    summary?: string;
    degraded_reason?: string;
    evidence?: Record<string, string>;
  };
  indexed_at?: string;
  /** M1-02 / MAT-01：统一分析状态 */
  analysis_status?: 'pending' | 'analyzing' | 'partial' | 'ready' | 'failed' | 'removed' | string;
  shot_index?: { status?: string; shot_count?: number; index_version?: number; error?: string };
  /** #13：识别摘要（后端识别完成后回填） */
  recognition_summary?: RecognitionSummary;
}

/** M4-04 / MAT-01：工作区素材分析分页条目 */
export interface WorkspaceAnalysisItem {
  sha256: string;
  asset_id: string;
  rel: string;
  kind: string;
  status: 'pending' | 'analyzing' | 'partial' | 'ready' | 'failed' | 'removed' | string;
  completed_dimensions: string[];
  missing_dimensions: string[];
  shot_count: number;
  index_version: number;
  index_generation: number;
  retryable_reason: string;
  indexed_at: string;
}

export interface WorkspaceAnalysisPage {
  schema_version: number;
  project_id: string;
  total: number;
  offset: number;
  limit: number;
  has_more: boolean;
  items: WorkspaceAnalysisItem[];
}

/** 子 agent 报告（v2 DTO：机器事实来自 AgentResult；正文是自由 Markdown） */
export interface WorkspaceReport {
  schema_version: number;
  seq: number;
  run_id: string;
  task_id: string;
  stage: string;
  status: string;
  attempt: number;
  path: string;
  summary: string;
  handoff_summary: string;
  report_state: 'written' | 'unavailable' | 'not_applicable';
  cost_usd?: number | null;
  cost_unknown: boolean;
  created_at?: string;
}

/** 读报告正文的分页响应（offset/max_chars） */
export interface WorkspaceReportBody {
  project_id: string;
  schema_version: number;
  seq: number;
  run_id: string;
  stage: string;
  path: string;
  total_chars: number;
  offset: number;
  next_offset: number | null;
  truncated: boolean;
  report_state: string;
  content: string;
}

/** 需求文档（docs/brief.md、docs/plan.md） */
export interface WorkspaceDoc {
  name: string;
  path: string;
  bytes: number;
  updated_at: string;
  content: string;
  truncated: boolean;
}

export interface ScanReport {  scanned: number;
  changed: number;
  new: number;
  deduped: number;
  indexed: number;
  deferred: number;
  failed: number;
  dry_run?: boolean;
  items?: Array<{ rel: string; kind?: string; status: string; tags?: string[]; vision?: string }>;
}

export const workspaceApi = {
  /** 创建或取回（幂等） */
  async create(body: {
    project_id: string;
    name?: string;
    root?: string;
    auto_index?: boolean;
    vision?: boolean;
  }): Promise<WorkspaceStatus> {
    const { data } = await getApiClient().post('/api/workspace', body);
    return data;
  },

  async get(projectId: string): Promise<WorkspaceStatus> {
    const { data } = await getApiClient().get(`/api/workspace/${encodeURIComponent(projectId)}`);
    return data;
  },

  async enable(projectId: string, patch: { auto_index?: boolean; vision?: boolean }): Promise<WorkspaceStatus> {
    const { data } = await getApiClient().post(
      `/api/workspace/${encodeURIComponent(projectId)}/enable`, patch,
    );
    return data;
  },

  async scan(projectId: string, body: { dry_run?: boolean; vision?: boolean } = {}): Promise<ScanReport> {
    const { data } = await getApiClient().post(
      `/api/workspace/${encodeURIComponent(projectId)}/scan`, body,
    );
    return data;
  },

  /** 工作区媒体树（按目录结构；含未索引文件，视频/图片/音频） */
  async mediaTree(projectId: string, limit = 2000): Promise<{
    project_id: string;
    root: string;
    count: number;
    kinds: Record<string, number>;
    dirs: Array<{
      dir: string;
      count: number;
      files: Array<{
        path: string; rel: string; name: string; kind: string; size: number; mtime: number;
      }>;
    }>;
  }> {
    const { data } = await getApiClient().get(
      `/api/workspace/${encodeURIComponent(projectId)}/media-tree`,
      { params: { limit } },
    );
    return data;
  },

  async materials(projectId: string, kind = ''): Promise<{
    project_id: string; root: string; count: number; items: WorkspaceMaterial[]; pending: number;
  }> {
    const { data } = await getApiClient().get(
      `/api/workspace/${encodeURIComponent(projectId)}/materials`,
      { params: kind ? { kind } : undefined },
    );
    return data;
  },

  /** 上传到 materials/<kind>/；支持透传 overwrite / autoIndex / autoRecognize（默认不抢跑识别） */
  async upload(
    projectId: string,
    file: File,
    opts?: { overwrite?: boolean; autoIndex?: boolean; autoRecognize?: boolean },
  ): Promise<{
    saved: string;
    kind: string;
    bytes?: number;
    scan: ScanReport;
    rel_path?: string;
    sha256?: string;
    asset_id?: string;
    recognition?: { status: string; error?: string; summary?: Record<string, unknown> };
  }> {
    const form = new FormData();
    form.append('file', file);
    const params: Record<string, boolean> = {};
    if (opts?.overwrite !== undefined) params.overwrite = opts.overwrite;
    if (opts?.autoIndex !== undefined) params.auto_index = opts.autoIndex;
    if (opts?.autoRecognize !== undefined) params.auto_recognize = opts.autoRecognize;
    const { data } = await getApiClient().post(
      `/api/workspace/${encodeURIComponent(projectId)}/materials`,
      form,
      {
        params: Object.keys(params).length ? params : undefined,
        headers: { 'Content-Type': 'multipart/form-data' },
      },
    );
    return data;
  },

  /** #13：读取素材结构化识别结果 */
  async recognition(projectId: string, assetId: string): Promise<AssetRecognition> {
    const { data } = await getApiClient().get(
      `/api/workspace/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(assetId)}/recognition`,
    );
    return data as AssetRecognition;
  },

  /** #13：触发/重试素材识别 */
  async recognize(projectId: string, assetId: string, body: { force?: boolean; features?: string[]; role?: string } = {}): Promise<{
    project_id: string;
    asset_id: string;
    status: string;
    recognition?: AssetRecognition | null;
  }> {
    const { data } = await getApiClient().post(
      `/api/workspace/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(assetId)}/recognize`,
      body,
    );
    return data;
  },

  /** 默认只删索引记录；purge=true 才删磁盘文件 */
  async remove(projectId: string, sha256: string, purge = false): Promise<{
    ok: boolean; purged: boolean; removed_file: string;
  }> {
    const { data } = await getApiClient().delete(
      `/api/workspace/${encodeURIComponent(projectId)}/materials/${encodeURIComponent(sha256)}`,
      { params: purge ? { purge: true } : undefined },
    );
    return data;
  },

  /**
   * 工作区事件（JSON，立即返回）——用于首屏回填与断线后补齐。
   *
   * PRD B2：`/events` 是**快照**端点（后端注释：拆两个端点就是为了避免普通 GET 挂死），
   * 持续进度必须订阅 `eventsStreamUrl()` 那条 SSE。
   */
  async events(projectId: string, since = 0): Promise<WorkspaceEventsBatch> {
    const { data } = await getApiClient().get(
      `/api/workspace/${encodeURIComponent(projectId)}/events`,
      { params: { since } },
    );
    const batch = (data ?? {}) as Partial<WorkspaceEventsBatch>;
    return {
      project_id: String(batch.project_id ?? projectId),
      events: Array.isArray(batch.events) ? batch.events : [],
      last_seq: Number(batch.last_seq ?? since) || 0,
    };
  },

  /**
   * 工作区事件流（SSE，`seq` 游标 + `data:` 帧）。
   *
   * 旧实现 `eventsUrl()` 拼的是 JSON 端点、且全仓 0 处调用（死方法），
   * 这里换成真正的 stream URL；`since` 用于断线续传。
   */
  eventsStreamUrl(projectId: string, since = 0): string {
    return `${apiBase()}/api/workspace/${encodeURIComponent(projectId)}/events/stream?since=${since}`;
  },

  /** 子 agent 报告索引（PRD §19.6 docs 标签数据源） */
  async reports(projectId: string, limit = 50): Promise<{
    project_id: string; root: string; count: number; reports: WorkspaceReport[];
  }> {
    const { data } = await getApiClient().get(
      `/api/workspace/${encodeURIComponent(projectId)}/reports`,
      { params: { limit } },
    );
    return data;
  },

  /** 读一份报告正文（v2：自由 Markdown，offset/max_chars 分页；没有 section） */
  async report(projectId: string, seq: number,
               opts: { offset?: number; maxChars?: number } = {}): Promise<WorkspaceReportBody> {
    const { data } = await getApiClient().get(
      `/api/workspace/${encodeURIComponent(projectId)}/reports/${seq}`,
      { params: { max_chars: opts.maxChars ?? 20000, offset: opts.offset ?? 0 } },
    );
    return data;
  },

  /** 需求文档（brief.md / plan.md，只读） */
  async docs(projectId: string): Promise<{
    project_id: string; count: number; docs: WorkspaceDoc[];
  }> {
    const { data } = await getApiClient().get(
      `/api/workspace/${encodeURIComponent(projectId)}/docs`,
    );
    return data;
  },

  /** 可选的工作区父目录（04 步下拉） */
  async roots(): Promise<{ roots: Array<{ path: string; writable: boolean; default: boolean }> }> {
    const { data } = await getApiClient().get('/api/workspace/roots');
    return data;
  },

  /**
   * 读取工作区内的**文本**产物（产物预览 tab 用）。
   * 二进制（图片/音视频）由 `fileRawUrl()` 交给 <img>/<video>，不走这里。
   */
  async fileText(path: string, maxChars = 400000): Promise<{
    path: string; name: string; size: number; suffix: string;
    text: string; truncated: boolean; chars: number;
  }> {
    const { data } = await getApiClient().get('/api/workspace/artifact/file', {
      params: { path, max_chars: maxChars },
    });
    return data;
  },

  /** 原样字节 URL（图片/音视频预览）。带 SSE 同款一次性 token，EventSource 不适用但 <img> 需要。 */
  fileRawUrl(path: string, token = ''): string {
    const params = new URLSearchParams({ path });
    if (token) params.set('token', token);
    return `${apiBase()}/api/workspace/artifact/raw?${params.toString()}`;
  },

  /** 用**系统默认程序**打开（Ctrl/⌘ + 点击产物走这条）。 */
  async reveal(path: string): Promise<{ opened: boolean; path: string }> {
    const { data } = await getApiClient().post('/api/workspace/reveal', { path });
    return data;
  },

  // ── 旧素材库兼容（devplan T3.3/T3.4）────────────────────────────────────
  /** 只读列出旧素材库条目（带"是否已在工作区"）。 */
  async legacyAssets(projectId: string): Promise<{
    count: number;
    assets: Array<{
      asset_id: string; filename: string; kind: string; sha256: string;
      path: string; exists: boolean; in_workspace: boolean;
    }>;
  }> {
    const { data } = await getApiClient().get(
      `/api/workspace/${encodeURIComponent(projectId)}/legacy-assets`,
    );
    return data;
  },

  /**
   * 把旧素材**复制**进工作区（不移动、不删源）。
   * `dryRun=true` 只拿计划；`false` 才真复制（SHA256 去重，已在库里的算 reused）。
   */
  async legacyImport(projectId: string, dryRun = true): Promise<{
    dry_run: boolean; migrated: number; reused: number; missing: number; failed: number;
    planned: Array<{ filename: string; status: string; target?: string }>;
  }> {
    const { data } = await getApiClient().post(
      `/api/workspace/${encodeURIComponent(projectId)}/legacy-import`,
      null,
      { params: { dry_run: dryRun } },
    );
    return data;
  },

  /** M1-FE-1：上传预览框选批注双帧图（整帧标注图 + 框选裁剪图）落盘至 `materials/annotations/` */
  async uploadAnnotationFrames(
    projectId: string,
    commentId: string,
    annotatedFrame: Blob,
    cropFrame?: Blob | null,
  ): Promise<{
    project_id: string;
    comment_id: string;
    annotated_frame_path: string;
    crop_frame_path: string;
    annotated_bytes: number;
    crop_bytes: number;
  }> {
    const form = new FormData();
    form.append('comment_id', commentId);
    form.append('annotated_frame', annotatedFrame, `${commentId}_full.jpg`);
    if (cropFrame) {
      form.append('crop_frame', cropFrame, `${commentId}_crop.jpg`);
    }
    const { data } = await getApiClient().post(
      `/api/workspace/${encodeURIComponent(projectId)}/annotations/frame`,
      form,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return data;
  },

  /** M1/M3：批量持久化上传本地素材至工作区 `materials/<subdir>/` */
  async uploadMaterialsBatch(
    projectId: string,
    files: File[],
    subdir = 'user_uploads',
  ): Promise<{
    project_id: string;
    count: number;
    paths: string[];
    items: Array<{ filename: string; kind: string; path: string; bytes: number }>;
  }> {
    const form = new FormData();
    form.append('subdir', subdir);
    for (const file of files) {
      form.append('files', file, file.name);
    }
    const { data } = await getApiClient().post(
      `/api/workspace/${encodeURIComponent(projectId)}/materials/batch`,
      form,
      { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300_000 },
    );
    return data;
  },

  /** M4-04 / MAT-01：分页查询工作区素材分析进度、已完成维度与可重试原因 */
  async analysis(
    projectId: string,
    opts?: { offset?: number; limit?: number; kind?: string },
  ): Promise<WorkspaceAnalysisPage> {
    const { data } = await getApiClient().get<WorkspaceAnalysisPage>(
      `/api/workspace/${encodeURIComponent(projectId)}/analysis`,
      { params: opts },
    );
    return data;
  },
};

