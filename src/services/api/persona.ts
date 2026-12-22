import { getApiClient } from './client';
import { t as i18nT } from '@/i18n';
import { streamPostSse } from './ssePost';
import { personaFromBackend, type Persona } from '@/types/persona';

export const personaApi = {
  /** List all persona IDs */
  async listIds() {
    const { data } = await getApiClient().get<string[]>('/api/persona/list');
    return data;
  },

  /** List all personas with full details (batch fetch) */
  async list(): Promise<Persona[]> {
    const ids = await personaApi.listIds();
    if (ids.length === 0) return [];
    const results = await Promise.allSettled(ids.map((id) => personaApi.get(id)));
    return results
      .filter((r): r is PromiseFulfilledResult<Persona> => r.status === 'fulfilled')
      .map((r) => r.value);
  },

  /** Get a single persona（P0-5: 后端规范字段 → 前端 UI 模型映射） */
  async get(personaId: string) {
    const { data } = await getApiClient().get(`/api/persona/${personaId}`);
    return personaFromBackend(data as Record<string, unknown>);
  },

  /** P0-05: 取未经 UI 映射的原始 manifest（保存时用于保留后端专有字段） */
  async getRaw(personaId: string): Promise<Record<string, unknown>> {
    const { data } = await getApiClient().get(`/api/persona/${personaId}`);
    return data as Record<string, unknown>;
  },

  /** 原始 manifest + revision（保存时 If-Match，防并发覆盖）。 */
  async getRawWithRevision(personaId: string) {
    const res = await getApiClient().get(`/api/persona/${personaId}`);
    return {
      data: res.data as Record<string, unknown>,
      revision: Number(res.headers['x-persona-revision'] ?? 0),
    };
  },

  /** Create a new persona */
  async create(persona: Partial<Persona>) {
    const { data } = await getApiClient().post('/api/persona/create', persona);
    return data;
  },

  /** Update a persona（P0-05: updates 为 buildUpdatePayload 产出的合并负载） */
  async update(personaId: string, updates: Record<string, unknown>, revision?: number) {
    const { data } = await getApiClient().put(`/api/persona/${personaId}`, updates, {
      ...(revision != null ? { headers: { 'If-Match': `"${revision}"` } } : {}),
    });
    return data;
  },

  /** Delete a persona */
  async remove(personaId: string) {
    const { data } = await getApiClient().delete(`/api/persona/${personaId}`);
    return data;
  },

  // ── P10: 复制 / 派生 / 导出 / 导入 ──

  /** Duplicate a persona (new id, inherits all params/prompt/knowledge) */
  async duplicate(personaId: string) {
    const { data } = await getApiClient().post(`/api/persona/${personaId}/duplicate`);
    return personaFromBackend(data as Record<string, unknown>);
  },

  /** Derive a persona from base + adjustments */
  async derive(basePersonaId: string, adjustments: string, newPersonaId?: string, newPersonaName?: string) {
    const { data } = await getApiClient().post('/api/persona/derive', {
      base_persona_id: basePersonaId,
      new_persona_id: newPersonaId,
      new_persona_name: newPersonaName,
      adjustments,
    });
    return personaFromBackend(data as Record<string, unknown>);
  },

  /** Export a persona as JSON */
  async export(personaId: string) {
    const { data } = await getApiClient().get(`/api/persona/${personaId}/export`);
    return data as { persona: Record<string, unknown>; version: string };
  },

  /** Import a persona from exported JSON */
  async importPersona(persona: Record<string, unknown>, newPersonaId?: string, newPersonaName?: string) {
    const { data } = await getApiClient().post('/api/persona/import', {
      persona,
      new_persona_id: newPersonaId,
      new_persona_name: newPersonaName,
    });
    return personaFromBackend(data as Record<string, unknown>);
  },

  // ── Knowledge / RAG ──

  /** Upload knowledge document for a persona (auto-indexed by backend) */
  async addKnowledge(personaId: string, doc: { title: string; content: string; source?: string }) {
    const { data } = await getApiClient().post(
      `/api/persona/${personaId}/knowledge`,
      { title: doc.title, content: doc.content, source: doc.source || 'upload' },
    );
    return data;
  },

  /** List knowledge documents for a persona */
  async getKnowledge(personaId: string) {
    const { data } = await getApiClient().get(`/api/persona/${personaId}/knowledge`);
    return data as Array<{ id: string; title?: string; content: string; source?: string; created_at?: string }>;
  },

  /** Rename/replace a knowledge document */
  async updateKnowledgeDoc(personaId: string, docId: string, doc: { title?: string; content?: string }) {
    const { data } = await getApiClient().put(
      `/api/persona/${personaId}/knowledge/${docId}`,
      { id: docId, title: doc.title ?? '', content: doc.content ?? '' },
    );
    return data as { status: string; doc_id: string };
  },

  /** Delete a knowledge document */
  async deleteKnowledgeDoc(personaId: string, docId: string) {
    const { data } = await getApiClient().delete(`/api/persona/${personaId}/knowledge/${docId}`);
    return data as { status: string; doc_id: string };
  },

  /** B16: 上报一次编辑事件（PersonaLearner 学习偏好） */
  async learn(personaId: string, action: string, params: Record<string, unknown>) {
    const { data } = await getApiClient().post(`/api/persona/${personaId}/learn`, { action, params });
    return data as { status: string; persona_id: string; edit_count: number };
  },

  /** B16: 读取学习器偏好统计 */
  async learnStats(personaId: string) {
    const { data } = await getApiClient().get(`/api/persona/${personaId}/learn/stats`);
    return data as { persona_id: string; edit_count: number; preferences: Record<string, unknown> };
  },

  /** Run RAG query against a persona's knowledge base */
  async ragQuery(personaId: string, query: string) {
    const { data } = await getApiClient().post(
      `/api/persona/${personaId}/rag/query`,
      { query },
    );
    return data as { answer?: string; chunks?: Array<{ content: string; score: number }> };
  },

  /** Build/refresh a persona's vector index */
  async ragIndex(personaId: string, forceRebuild = false) {
    const { data } = await getApiClient().post(
      `/api/persona/${personaId}/rag/index`,
      { force_rebuild: forceRebuild },
    );
    return data as { status: string; persona_id: string; total_docs?: number; total_chunks?: number };
  },

  /** Query a persona's vector index status */
  async ragStatus(personaId: string) {
    const { data } = await getApiClient().get(`/api/persona/${personaId}/rag/status`);
    return data as { persona_id: string; has_index: boolean; knowledge_doc_count: number; indexed: boolean };
  },

  /** Delete a persona's vector index */
  async ragDelete(personaId: string) {
    const { data } = await getApiClient().delete(`/api/persona/${personaId}/rag/index`);
    return data as { status: string; persona_id: string };
  },

  // ── Prompt 管理 ──

  /** Get a persona's prompt instruction */
  async getPrompt(personaId: string) {
    const { data } = await getApiClient().get(`/api/persona/${personaId}/prompt`);
    return data as { persona_id: string; prompt: string };
  },

  /** Save/update a persona's prompt instruction */
  async updatePrompt(personaId: string, prompt: string) {
    const { data } = await getApiClient().put(`/api/persona/${personaId}/prompt`, { prompt });
    return data as { status: string; persona_id: string };
  },

  /** Get a persona's vision prompt instruction */
  async getVisionPrompt(personaId: string) {
    const { data } = await getApiClient().get(`/api/persona/${personaId}/vision-prompt`);
    return data as { persona_id: string; vision_prompt: string };
  },

  /** Save/update a persona's vision prompt instruction */
  async updateVisionPrompt(personaId: string, visionPrompt: string) {
    const { data } = await getApiClient().put(`/api/persona/${personaId}/vision-prompt`, { vision_prompt: visionPrompt });
    return data as { status: string; persona_id: string };
  },

  // ── Chat Forge ──

  /** Start a chat forge session */
  async chatForgeStart(personaId?: string) {
    const { data } = await getApiClient().post('/api/persona/forge/chat/start', {
      persona_id: personaId || '',
    });
    return data as { session_id: string; persona_draft?: unknown; progress?: Record<string, number>; reply?: string };
  },

  /** Send a chat forge message（可带图片/文件附件） */
  async chatForgeMessage(
    sessionId: string,
    message: string,
    attachments?: Array<{ type: 'image' | 'file'; name?: string; mime?: string; data_url: string }>,
  ) {
    const { data } = await getApiClient().post('/api/persona/forge/chat/message', {
      session_id: sessionId,
      message,
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
    });
    return data as { reply?: string; persona_draft?: unknown; progress?: Record<string, number>; missing_dimensions?: string[] };
  },

  /**
   * 流式发送消息（SSE）：`onDelta` 逐块拿到模型新增文本，`onDone` 拿到完整状态。
   *
   * 用 POST + fetch 流读取（见 `ssePost.ts`）：对话正文可能很长、还可能带图片附件，
   * EventSource 发不了 POST 体。历史欠账：此前只能等完整 JSON 才渲染。
   */
  async chatForgeMessageStream(
    sessionId: string,
    message: string,
    handlers: {
      onDelta?: (text: string) => void;
      onDone?: (state: {
        session_id?: string; reply?: string; persona_draft?: unknown;
        progress?: Record<string, number>; missing_dimensions?: string[];
      }) => void;
      onError?: (detail: string, partial?: string) => void;
    },
    attachments?: Array<{ type: 'image' | 'file'; name?: string; mime?: string; data_url: string }>,
    signal?: AbortSignal,
  ) {
    await streamPostSse('/api/persona/forge/chat/message/stream', {
      session_id: sessionId,
      message,
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
    }, {
      signal,
      onEvent: (raw) => {
        const event = raw as { type?: string; text?: string; detail?: string; partial?: string };
        if (event?.type === 'delta' && typeof event.text === 'string') handlers.onDelta?.(event.text);
        else if (event?.type === 'done') handlers.onDone?.(event as never);
        else if (event?.type === 'error') handlers.onError?.(event.detail ?? i18nT('runtime.k_e6029c1d'), event.partial);
      },
    });
  },

  // ── Chat Forge 历史欠账补齐：会话列表 / 知识库 CRUD（O5 后一轮） ──

  /** 受控附件读取：返回可渲染的 blob URL。 */
  async chatForgeAttachment(sessionId: string, attachmentId: string) {
    const { data } = await getApiClient().get(
      `/api/persona/forge/chat/sessions/${sessionId}/attachments/${attachmentId}`,
      { responseType: 'blob' },
    );
    return URL.createObjectURL(data as Blob);
  },

  /** 会话详情：真实消息 + 草稿 + 两类 Prompt 草稿（GET /sessions/{id}） */
  async chatForgeDetail(sessionId: string) {
    const { data } = await getApiClient().get(`/api/persona/forge/chat/sessions/${sessionId}`);
    return data as {
      session_id: string;
      messages: Array<{
        role: 'user' | 'assistant';
        content: string;
        attachments?: Array<{
          type: 'image' | 'file'; name?: string; mime?: string; data_url?: string;
          id?: string; storage_ref?: string; size?: number; sha256?: string;
        }>;
      }>;
      persona_draft?: Record<string, unknown>;
      prompt_draft?: string;
      vision_prompt_draft?: string;
      progress?: Record<string, number>;
      missing_dimensions?: string[];
      knowledge_base_count?: number;
      created_at?: string;
      updated_at?: string;
    };
  },

  /** 列出会话（scope=mine 只看自己的；off 鉴权下两者等价） */
  async chatForgeSessions(scope: 'mine' | 'all' = 'mine') {
    const { data } = await getApiClient().get('/api/persona/forge/chat/sessions', { params: { scope } });
    return data as {
      sessions: Array<{
        session_id: string; title: string; message_count: number; knowledge_count: number;
        created_at: string; updated_at: string; progress: Record<string, number>;
        draft_summary?: { tone?: string; cut_profile?: string; palette?: string };
      }>;
      total: number;
    };
  },

  /** 删除会话 */
  async chatForgeDeleteSession(sessionId: string) {
    const { data } = await getApiClient().delete(`/api/persona/forge/chat/sessions/${sessionId}`);
    return data as { deleted: boolean; session_id: string };
  },

  /** 列出会话知识库条目 */
  async chatForgeKnowledgeList(sessionId: string) {
    const { data } = await getApiClient().get(`/api/persona/forge/chat/knowledge/${sessionId}`);
    return data as {
      items: Array<{ id: string; source: string; chars: number; preview: string }>;
      total: number;
    };
  },

  /** 读取单条知识全文 */
  async chatForgeKnowledgeGet(sessionId: string, kbId: string) {
    const { data } = await getApiClient().get(`/api/persona/forge/chat/knowledge/${sessionId}/${kbId}`);
    return data as { id: string; source: string; content: string };
  },

  /** 编辑一条知识（只改存储上下文，不重跑 LLM） */
  async chatForgeKnowledgeUpdate(sessionId: string, kbId: string, patch: { content?: string; source?: string }) {
    const { data } = await getApiClient().put(
      `/api/persona/forge/chat/knowledge/${sessionId}/${kbId}`, patch,
    );
    return data as { id: string; source: string; content: string };
  },

  /** 删除一条知识 */
  async chatForgeKnowledgeDelete(sessionId: string, kbId: string) {
    const { data } = await getApiClient().delete(`/api/persona/forge/chat/knowledge/${sessionId}/${kbId}`);
    return data as { deleted: boolean; id: string };
  },

  /** 清空会话知识库 */
  async chatForgeKnowledgeClear(sessionId: string) {
    const { data } = await getApiClient().delete(`/api/persona/forge/chat/knowledge/${sessionId}`);
    return data as { deleted: number };
  },

  /** Upload knowledge content for chat forge (sends text content, chunked) */
  async chatForgeKnowledge(sessionId: string, content: string, source?: string) {
    const { data } = await getApiClient().post(
      '/api/persona/forge/chat/knowledge',
      { session_id: sessionId, content, source: source || 'user_upload' },
    );
    return data as { reply?: string; persona_draft?: unknown; progress?: Record<string, number> };
  },

  /** Commit/finalize the persona from chat forge */
  async chatForgeCommit(
    sessionId: string,
    personaName: string,
    opts: { expectedRevision?: number; idempotencyKey?: string } = {},
  ) {
    const { data } = await getApiClient().post('/api/persona/forge/chat/commit', {
      session_id: sessionId,
      persona_name: personaName,
      ...(opts.expectedRevision != null ? { expected_revision: opts.expectedRevision } : {}),
      ...(opts.idempotencyKey ? { idempotency_key: opts.idempotencyKey } : {}),
    });
    return data;
  },

  /** 人工修订草稿（兼容老 parameter_patch 与新版六元 bundle_patch / forged_skills / identity_patch / exemplars）。 */
  async chatForgePatch(
    sessionId: string,
    parameterPatch: Record<string, unknown>,
    expectedRevision?: number,
    extra?: {
      bundle_patch?: Record<string, unknown>;
      forged_skills?: unknown[];
      identity_patch?: Record<string, unknown>;
      exemplars?: unknown[];
    },
  ) {
    const { data } = await getApiClient().patch(
      `/api/persona/forge/chat/sessions/${sessionId}/draft`,
      {
        ...(expectedRevision != null ? { expected_revision: expectedRevision } : {}),
        parameter_patch: parameterPatch,
        ...(extra?.bundle_patch ? { bundle_patch: extra.bundle_patch } : {}),
        ...(extra?.forged_skills ? { forged_skills: extra.forged_skills } : {}),
        ...(extra?.identity_patch ? { identity_patch: extra.identity_patch } : {}),
        ...(extra?.exemplars ? { exemplars: extra.exemplars } : {}),
      },
    );
    return data as { revision?: number; persona_draft?: Record<string, unknown> };
  },

  /** Get a chat forge session's current state */
  async chatForgeState(sessionId: string) {
    const { data } = await getApiClient().get(`/api/persona/forge/chat/state/${sessionId}`);
    return data as Record<string, unknown>;
  },

  // ── PersonaForge (from prompt) ──

  /** Generate persona from description */
  async forgeFromPrompt(description: string, personaId: string, personaName?: string) {
    const { data } = await getApiClient().post('/api/persona/forge/from-prompt', {
      description,
      persona_id: personaId,
      persona_name: personaName ?? '',
    });
    return data;
  },

  // ── PersonaForge (extended modes) ──

  /** Generate persona from a script/口播文本 (POST /from-script) */
  async forgeFromScript(script: string, personaId: string, personaName?: string, scriptFormat = 'txt') {
    const { data } = await getApiClient().post('/api/persona/forge/from-script', {
      script,
      persona_id: personaId,
      persona_name: personaName ?? '',
      script_format: scriptFormat,
    });
    return data;
  },

  /** Dialogue guidance: generate next guiding questions (POST /dialogue/generate-questions) */
  async forgeDialogueQuestions(personaId: string, existingAnswers?: Record<string, unknown>) {
    const { data } = await getApiClient().post('/api/persona/forge/dialogue/generate-questions', {
      persona_id: personaId,
      existing_answers: existingAnswers,
    });
    return data as Array<{ question?: string; category?: string; field?: string }>;
  },

  /** Dialogue guidance: build persona from Q&A answers (POST /dialogue/build) */
  async forgeDialogueBuild(personaId: string, answers: Record<string, unknown>, personaName?: string) {
    const { data } = await getApiClient().post('/api/persona/forge/dialogue/build', {
      persona_id: personaId,
      persona_name: personaName ?? '',
      answers,
    });
    return data;
  },
};
