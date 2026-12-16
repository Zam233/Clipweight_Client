import { getApiClient } from './client';
import { t as i18nT } from '@/i18n';
import { apiBase, fetchSseToken, withSseToken } from './sse';
import { streamPostSse } from './ssePost';
import type { RequirementsInitRequest, RequirementsChatRequest } from '@/types/api';
import type { TaskEvent, TaskQuestionItem } from '@/types/task';
import type { SessionTimelineItem } from '@/features/sessionTimeline/types';
import type { VisualComment, VisualCommentStatus } from '@/types/visualComment';

export interface ContextRefItem {
  kind: 'scene' | 'clip' | 'track';
  id: string;
  label: string;
}

export const requirementsApi = {
  /** Initialize a requirements session */
  async init(request: RequirementsInitRequest) {
    const { data } = await getApiClient().post('/api/requirements/init', request);
    return data as { session_id: string; status: string };
  },

  /** 真 Harness 首轮启动：点击「发送」后立即建会话并唤醒主 Agent 自主识别素材与口播 */
  async harnessStart(request: {
    project_id: string;
    intake_text?: string;
    source_assets?: Array<Record<string, unknown>>;
    tts_preference?: Record<string, unknown>;
    category_plugin_id?: string;
    persona_id?: string;
    material_source_ids?: string[];
    workspace_name?: string;
  }) {
    const { data } = await getApiClient().post('/api/requirements/harness-start', request);
    return data as {
      session_id: string;
      task_id: string;
      status: string;
      project_id: string;
      workspace_root?: string;
    };
  },

  /** Send a chat message */
  /**
   * 用户点「停止」：中止本会话正在跑的任务。
   * 后端会：真取消任务 → 会话回 plan_ready（输入区恢复）→ 写一条「你点了停止」的记录
   * （续跑的主 agent 因此知道是用户主动喊停，不会当成异常终止）。
   */
  async stop(sessionId: string) {
    const { data } = await getApiClient().post(
      `/api/requirements/${encodeURIComponent(sessionId)}/stop`, {},
    );
    return data as { stopped: boolean; task_id: string; status: string; note: string };
  },

  async chat(request: RequirementsChatRequest, signal?: AbortSignal) {
    // 规划书生成需要结构 Agent + 翻译，耗时可达 2-5 分钟，
    // 覆盖 axios 默认 60s 超时。P1-35: signal 支持取消长请求。
    const { data } = await getApiClient().post('/api/requirements/chat', request, { timeout: 600_000, signal });
    return data;
  },

  /**
   * W1: 流式消费需求对话（SSE）— 边收边回调 chunk（type/status/result），
   * 返回最终 result payload。长耗时对话不再受 axios 超时影响，且能实时显示「思考中」。
   */
  async streamChat(
    sessionId: string,
    message: string,
    onChunk?: (chunk: { type: string; data: unknown }) => void,
    signal?: AbortSignal,
    projectId?: string,
    opts?: {
      visualComments?: VisualComment[];
      attachedMaterialPaths?: string[];
      contextRefs?: ContextRefItem[];
      /** #13：复合内容原文与原素材引用（可选） */
      intakeText?: string;
      sourceAssets?: Array<Record<string, unknown>>;
    },
  ): Promise<Record<string, unknown>> {
    const base = apiBase();
    const form = new URLSearchParams();
    form.append('message', message);
    // 带上项目 id：中止后「续跑」要靠它定位原工作区，否则会新建一个工作区,
    // docs/ 与成片都写不到当前项目里。
    if (projectId) form.append('project_id', projectId);
    if (opts?.visualComments && opts.visualComments.length > 0) {
      form.append('visual_comments_json', JSON.stringify(opts.visualComments));
    }
    if (opts?.attachedMaterialPaths && opts.attachedMaterialPaths.length > 0) {
      form.append('attached_material_paths_json', JSON.stringify(opts.attachedMaterialPaths));
    }
    if (opts?.contextRefs && opts.contextRefs.length > 0) {
      form.append('context_refs_json', JSON.stringify(opts.contextRefs));
    }
    if (opts?.intakeText) {
      form.append('intake_text', opts.intakeText);
    }
    if (opts?.sourceAssets && opts.sourceAssets.length > 0) {
      form.append('source_assets_json', JSON.stringify(opts.sourceAssets));
    }
    // S16：透传 signal 且不静默吞掉 401/网络异常
    const token = await fetchSseToken({ throwOnAuthOrNetwork: true, signal });
    // P1-36：一次性 SSE token 走 query（后端 _consume_sse_token 只消费 qtok）
    const url = withSseToken(`${base}/api/requirements/chat/stream/${sessionId}`, token);

    let streamError: Error | null = null;
    let result: Record<string, unknown> = {};

    await streamPostSse(url, null, {
      absoluteUrl: true,
      skipAuthHeader: true,
      contentType: 'application/x-www-form-urlencoded',
      rawBody: form.toString(),
      signal,
      timeoutMs: 90_000,
      formatHttpError: (status) => `chat stream failed: ${status}`,
      onEvent: (raw) => {
        if (streamError) return false;
        if (raw === '[DONE]') return undefined;
        if (!raw || typeof raw !== 'object') return undefined;
        const chunk = raw as { type?: unknown; data?: unknown };
        if (typeof chunk.type !== 'string') return undefined;
        onChunk?.({ type: chunk.type, data: chunk.data });
        if (chunk.type === 'error') {
          const detail = typeof chunk.data === 'string' ? chunk.data : i18nT('runtime.k_c64ac5e1');
          streamError = new Error(detail);
          return false;
        }
        if (chunk.type === 'result') {
          result = (chunk.data as Record<string, unknown>) ?? result;
          // Playwright route.fulfill 的 SSE 不保证触发 reader done；拿到权威 result 即收口。
          return false;
        }
        return undefined;
      },
    });
    if (streamError) throw streamError;
    return result;
  },

  /** Edit timeline by selected clips + natural-language instruction (C6/C7; W12 支持区域) */
  async edit(request: {
    session_id: string;
    message: string;
    timeline: unknown;
    selected_clip_ids: string[];
    region_start_sec?: number;
    region_end_sec?: number;
  }, signal?: AbortSignal) {
    // 换素材/重做动画/数值调整可能调用 Agent，耗时可长，对齐 chat 的超时
    const { data } = await getApiClient().post('/api/requirements/edit', request, { timeout: 600_000, signal });
    return data;
  },

  /** Get SSE stream URL for chat（token 由调用方用 withSseToken 附加） */
  getChatStreamUrl(sessionId: string): string {
    return `${apiBase()}/api/requirements/chat/stream/${sessionId}`;
  },

  /**
   * R6：解析一句自然语言剪辑指令 → 意图 + 落位预览（**不修改时间线**）。
   *
   * 返回 `{ intent, resolution: { preview, affected_clip_ids, questions, ... }, problems, blocked }`；
   * 前端"意图确认卡"据此展示"将改动什么"与"需要用户拍板的问题"。
   */
  async intent(sessionId: string, request: {
    message: string;
    timeline: unknown;
    selected_clip_ids?: string[];
    /** PRD W3：发送时冻结的选区摘要（服务端会做子集/上限校验） */
    selection_summary?: string;
    selection_truncated?: boolean;
    region_start_sec?: number;
    region_end_sec?: number;
    project_id?: string;
  }, signal?: AbortSignal) {
    const { data } = await getApiClient().post(
      `/api/requirements/${sessionId}/intent`, request, { timeout: 180_000, signal });
    return data as {
      session_id: string;
      intent: string;
      blocked: boolean;
      resolution: {
        preview: string[];
        affected_clip_ids: string[];
        questions: { code: string; text: string; options: { value: string; label: string }[]; op_index: number }[];
        problems: string[];
      };
      problems: { level: string; where: string; message: string }[];
    };
  },

  /**
   * R7：把确认过的意图**编译成时间线补丁**并执行（`apply: true`）。
   *
   * 与 `/intent` 的分工：`/intent` 负责"说清要干什么"（只读），本方法负责"干"。
   * 传 `intent_raw`（`/intent` 已解析的那份）+ `answers`（用户在卡上做的选择），
   * 保证**执行的就是用户确认过的那份意图**，而不是重新解析出来的另一份。
   *
   * 返回 `{ patch, report, applied, blocked, timeline? }`：
   * `applied=true` 时 `timeline` 是新的时间线；`blocked=true` 时 `report.problems`
   * 里是"为什么没执行"（硬错误，或仍有未答问题）。
   */
  async intentApply(sessionId: string, request: {
    message: string;
    timeline: unknown;
    selected_clip_ids?: string[];
    selection_summary?: string;
    selection_truncated?: boolean;
    region_start_sec?: number;
    region_end_sec?: number;
    project_id?: string;
    apply?: boolean;
    answers?: Record<string, string>;
    intent_raw?: unknown;
  }, signal?: AbortSignal) {
    const { data } = await getApiClient().post(
      `/api/requirements/${sessionId}/intent/apply`, request, { timeout: 180_000, signal });
    return data as {
      session_id: string;
      intent: string;
      applied: boolean;
      blocked: boolean;
      timeline?: unknown;
      report: {
        preview: string[];
        problems: { level: string; where: string; message: string }[];
        clips_before: number;
        clips_after: number;
        duration_before: number;
        duration_after: number;
        affected_clip_ids: string[];
      };
      problems: { level: string; where: string; message: string }[];
    };
  },

  /** Get session state */
  async getSession(sessionId: string) {
    const { data } = await getApiClient().get(`/api/requirements/session/${sessionId}`);
    return data;
  },

  /**
   * M5c：需求会话的问题列表（PRD §15.5）。
   *
   * 需求会话**不走任务 API**：问题归属会话，路由也在 `/api/requirements`。
   * `status=pending` 只要待答（校准用），`all` 给全部（刷新后重建卡片）。
   */
  async questions(sessionId: string, status: 'pending' | 'all' = 'all') {
    const { data } = await getApiClient().get(
      `/api/requirements/${sessionId}/questions`,
      { params: { status } },
    );
    return data as { session_id: string; items: TaskQuestionItem[]; status: string };
  },

  /** 回答需求会话的问题；后端会让 agent 带着答案继续。 */
  async answer(
    sessionId: string,
    body: { question_id: string; option_id?: string | null; text?: string | null },
  ) {
    const { data } = await getApiClient().post(
      `/api/requirements/${sessionId}/answer`,
      body,
      { timeout: 600_000 },
    );
    return data;
  },

  /**
   * M4：需求消息历史分页（unified-stream PRD §M4）。
   * `beforeId` = 上一页最早那条的 id（不含）；返回 `{items, has_more, oldest_id, total}`。
   */
  async messages(sessionId: string, opts: { beforeId?: string; limit?: number } = {}) {
    const { data } = await getApiClient().get(
      `/api/requirements/${sessionId}/messages`,
      { params: { before_id: opts.beforeId || '', limit: opts.limit ?? 50 } },
    );
    return data as {
      items: { id: string; role: string; content: string; timestamp?: string }[];
      has_more: boolean;
      oldest_id: string;
      total: number;
    };
  },

  /** 会话事件（question/answer）：刷新/重连按 seq 补齐。 */
  async sessionEvents(sessionId: string, sinceSeq = 0, limit = 200, beforeSeq = 0) {
    const { data } = await getApiClient().get(
      `/api/requirements/${sessionId}/events`,
      { params: { since_seq: sinceSeq, limit, ...(beforeSeq ? { before_seq: beforeSeq } : {}) } },
    );
    return data as {
      session_id: string;
      items: TaskEvent[];
      has_more: boolean;
      latest_seq: number;
    };
  },

  /**
   * 会话时间线（唯一有序流，session-timeline PRD §5.1）。
   *
   * 返回的条目**已按 seq 升序**，前端不做任何本地排序——顺序由服务端分配。
   */
  async timeline(
    sessionId: string,
    opts: { sinceSeq?: number; untilSeq?: number; beforeSeq?: number; limit?: number } = {},
  ) {
    const { data } = await getApiClient().get(
      `/api/requirements/${sessionId}/timeline`,
      {
        params: {
          since_seq: opts.sinceSeq ?? 0,
          ...(opts.untilSeq ? { until_seq: opts.untilSeq } : {}),
          ...(opts.beforeSeq ? { before_seq: opts.beforeSeq } : {}),
          limit: opts.limit ?? 200,
        },
      },
    );
    return data as {
      session_id: string;
      items: SessionTimelineItem[];
      has_more: boolean;
      latest_seq: number;
      archived_until_seq: number;
      /** 服务端在本次请求里回填了几条（存量会话迁移；0 = 没回填） */
      backfilled?: number;
      /** 绑定到本会话的任务（按绑定顺序）；「轨迹」固定标签靠它接上当前任务 */
      task_ids?: string[];
      counters?: Record<string, number>;
    };
  },

  /** 时间线实时流 URL（EventSource 直连；token 由 connectSseStream 拼）。 */
  timelineStreamUrl(sessionId: string, sinceSeq = -1): string {
    const base = `${apiBase()}/api/requirements/${sessionId}/timeline/stream`;
    return sinceSeq >= 0 ? `${base}?since_seq=${sinceSeq}` : base;
  },

  /**
   * 派发「生成制作规划书」（plan-dispatch PRD D1）。
   *
   * 幂等键在服务端是 `session_id:brief_hash`：同一版简报且任务还在跑就返回既有
   * `task_id`（`reused=true`），不会点两次建两个任务。`retry=true` 强制重建。
   */
  async dispatchPlan(sessionId: string, retry = false) {
    const { data } = await getApiClient().post(
      `/api/requirements/${sessionId}/plan/dispatch`,
      { retry },
    );
    return data as { task_id: string; run_id?: string; status: string; reused: boolean };
  },

  /** Get production plan */
  async getPlan(sessionId: string) {
    const { data } = await getApiClient().get(`/api/requirements/plan/${sessionId}`);
    return data;
  },

  /** Upload reference file */
  async upload(sessionId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const { data } = await getApiClient().post(
      `/api/requirements/upload/${sessionId}`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return data;
  },

  /** Proceed to pipeline（批B：projectId 可选——成品时间线自动保存回项目） */
  async proceed(sessionId: string, personaId: string, pluginId: string, extraParams?: Record<string, unknown>, projectId?: string, signal?: AbortSignal) {
    const { data } = await getApiClient().post('/api/requirements/proceed', {
      session_id: sessionId,
      persona_id: personaId,
      category_plugin_id: pluginId,
      project_id: projectId || '',
      extra_params: extraParams,
    }, { timeout: 300_000, signal });
    return data;
  },

  /** M1-FE-1：查询当前会话的预览框选批注列表 */
  async listComments(sessionId: string, projectId = '') {
    const { data } = await getApiClient().get(
      `/api/requirements/${encodeURIComponent(sessionId)}/comments`,
      { params: projectId ? { project_id: projectId } : undefined },
    );
    return data as { session_id: string; project_id: string; count: number; comments: VisualComment[] };
  },

  /** M1-FE-1：批量提交预览框选批注 */
  async submitComments(
    sessionId: string,
    body: { project_id?: string; message?: string; comments: VisualComment[]; trigger_agent?: boolean },
  ) {
    const { data } = await getApiClient().post(
      `/api/requirements/${encodeURIComponent(sessionId)}/comments`,
      body,
      { timeout: 300_000 },
    );
    return data as {
      session_id: string;
      project_id: string;
      count: number;
      comments: VisualComment[];
      chat_result?: Record<string, unknown>;
    };
  },

  /** M1-FE-1：局部更新单条批注 */
  async patchComment(
    sessionId: string,
    commentId: string,
    patch: {
      project_id?: string;
      comment?: string;
      status?: VisualCommentStatus;
      resolution_note?: string;
    },
  ) {
    const { data } = await getApiClient().patch(
      `/api/requirements/${encodeURIComponent(sessionId)}/comments/${encodeURIComponent(commentId)}`,
      patch,
    );
    return data as { session_id: string; comment: VisualComment };
  },

  /** M1-FE-1：删除单条批注 */
  async deleteComment(sessionId: string, commentId: string, projectId = '') {
    const { data } = await getApiClient().delete(
      `/api/requirements/${encodeURIComponent(sessionId)}/comments/${encodeURIComponent(commentId)}`,
      { params: projectId ? { project_id: projectId } : undefined },
    );
    return data as { session_id: string; comment_id: string; deleted: boolean };
  },

  /** M3-FE-1：获取规划书执行前预估报价（聚合插件自声明单价） */
  async getPlanQuote(sessionId: string) {
    const { data } = await getApiClient().get(
      `/api/requirements/${encodeURIComponent(sessionId)}/plan/quote`,
    );
    return data as {
      session_id: string;
      quote: PlanQuote;
    };
  },

  /** M3-FE-1：字段级局部修订规划书（视觉总纲/配色/字体/分幕微调），免整份重写 */
  async patchPlan(sessionId: string, patch: PlanPatchPayload) {
    const { data } = await getApiClient().patch(
      `/api/requirements/${encodeURIComponent(sessionId)}/plan`,
      patch,
    );
    return data as {
      session_id: string;
      production_plan: Record<string, unknown>;
      quote?: PlanQuote;
    };
  },
};

export interface VisualDirection {
  animation_style?: string;
  motion_intensity?: string;
  transition_preference?: string;
  color_palette?: Record<string, string>;
  typography?: Record<string, string>;
  audio_direction?: Record<string, unknown>;
}

export interface PlanQuote {
  scene_count: number;
  shot_count: number;
  estimated_duration_sec: number;
  estimated_wall_sec_min: number;
  estimated_wall_sec_max: number;
  estimated_cost_usd_min: number;
  estimated_cost_usd_max: number;
  unknown_cost_items: string[];
  breakdown: Array<Record<string, unknown>>;
}

export interface PlanPatchPayload {
  visual_direction?: VisualDirection;
  music_suggestion?: string;
  transition_style?: string;
  scene_patches?: Array<Record<string, unknown>>;
}

