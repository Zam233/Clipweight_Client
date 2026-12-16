/**
 * 任务类型（路线 C / C4）—— 对齐后端 `clipwright/schema/task.py`。
 *
 * 与管线类型的根本区别：**没有"阶段"**。用户看到的最小单位是 Step（一步能力调用），
 * 而 `phase` 这种"当前在哪个 Agent"的概念在这里不存在——它是管线时代的产物。
 */

export type TaskStatus =
  | 'pending'
  | 'planning'
  | 'running'
  | 'paused'
  /** PRD §15：主 agent 提了问题、正在等回答 */
  | 'waiting_user'
  | 'done'
  | 'failed'
  | 'cancelled'
  /**
   * devplan 2026-11-02（用户裁定 3）：撞结构上限后完成了收口交付。
   * **既不算 done 也不算 failed**，不计入成功率；UI 不能说"完成"，也不能说"失败"。
   * 后端 `agent_capped_status_v1=true` 时才会出现这个值。
   */
  | 'capped'
  /**
   * PRD B5（2026-10-29 / G10）：后端 `task_end.reason` 出现前端不认识的值时用这个状态，
   * 而不是一律塞进 `failed`。UI 显示「后端终态：<reason>」，用户能区分"真的失败"
   * 与"前端还没适配的新终态"。
   */
  | 'unknown_terminal';

/** 任务终态的唯一机器原因（对齐后端 `schema/task.py:TerminalReason`）。 */
export type TerminalReason =
  | 'achieved'
  | 'plan_only_completed'
  | 'capped'
  | 'blocked'
  | 'user_cancelled'
  | 'externally_interrupted'
  | 'model_error'
  | 'invalid_completion'
  | 'dry_run_completed';

export type GoalStatus = 'active' | 'achieved' | 'capped' | 'blocked' | 'paused';

/**
 * 任务的「完成约束」。撞上限 ≠ 做完了，这两件事必须能分开查询。
 * 后端 `schema/task.py:Goal`；旧任务没有这个字段（`null`）。
 */
export interface Goal {
  id: string;
  title: string;
  completion_criteria: string[];
  max_rounds: number;
  rounds_used: number;
  status: GoalStatus;
  blocked_reason: string;
  blocker_fingerprint: string;
  blocker_streak: number;
  blocked_after_consecutive_rounds: number;
  closeout_required: boolean;
  created_at?: string;
}

/** 收口模式（软着陆）状态；`mode: 'soft_landing'` 表示已在只读+写报告模式。 */
export interface Closeout {
  mode: 'normal' | 'soft_landing';
  trigger: string;
  trigger_round: number;
  max_rounds: number;
  max_tool_calls: number;
  max_wall_sec: number;
  rounds_used: number;
  tool_calls_used: number;
  deliverable_status: '' | 'delivered' | 'partial';
  report_path: string;
  started_at?: string | null;
}

export type EscrowState = 'disabled' | 'frozen' | 'in_use' | 'settled' | 'released';

/** 质量 agent 的预算托管（后端 `BudgetEscrow`）。`disabled` = 未配置金额上限。 */
export interface BudgetEscrow {
  state: EscrowState;
  reserve_usd: number;
  main_budget_usd: number | null;
  main_spent_usd: number;
  quality_spent_usd: number;
  released_usd: number;
  ratio: number;
  floor_usd: number;
  cap_usd: number;
  quality_remaining_usd: number;
  frozen_at?: string | null;
}

export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export type CapabilityKind = 'tool' | 'skill' | 'pipeline' | 'subagent' | 'meta';

export type TaskEventType =
  | 'task_start'
  | 'plan'
  | 'replan'
  | 'step_start'
  | 'tool_call'
  | 'tool_result'
  | 'approval_request'
  | 'approval_result'
  | 'exec_request'
  | 'exec_risk'
  | 'exec_result'
  | 'degradation'
  | 'artifact'
  | 'step_end'
  | 'gate_hit'
  | 'checkpoint'
  | 'task_end'
  | 'inject'
  // PRD §19.4/§19.9：叙述 / 意图 / 思考 / 汇报 / 文档写入 / 上下文装载
  | 'narration'
  | 'intent'
  | 'thinking'
  | 'report'
  | 'doc_write'
  | 'context_loaded'
  // M3：统一 AgentRun 事件（阶段与调研同一组）
  | 'agent_run_start'
  | 'agent_run_update'
  | 'agent_run_end'
  // 子 agent 透明化（后端 2026-10-29）
  | 'subagent_tool'
  | 'subagent_progress'
  | 'subagent_round'
  // 反思流 / 主动询问 / 进度播报（后端 2026-10-30，PRD §13/§14/§15）
  | 'question'
  | 'answer'
  | 'progress'
  // 终止机制收口（devplan 2026-11-02 §4）
  | 'goal_update'
  | 'soft_landing'
  // M1–M4 成熟工作流事件（2026-12-04 PRD，与后端 EVENT_TYPES 同步）
  | 'visual_comment_status'
  | 'subagent_state_change'
  | 'scene_team_init'
  | 'scene_status_update'
  | 'scene_team_merge'
  | 'delivery_summary'
  // #13 Harness 化创作入口：口播剪辑决策事件（与后端同步）
  | 'speech_edit_plan_updated'
  | 'speech_edit_plan_applied';

export interface PlanStep {
  id: string;
  title: string;
  capability: string;
  kind: CapabilityKind;
  args: Record<string, unknown>;
  why: string;
  est_cost_usd: number | null;
  status: StepStatus;
  attempt: number;
  result_brief: string;
  error: string | null;
  duration_ms: number;
}

export interface Plan {
  steps: PlanStep[];
  version: number;
  rationale: string;
  est_total_cost_usd: number | null;
  created_at: string;
  /**
   * 主 agent 化之后 Plan 只是「初始假设」：真实执行由 tool_loop 按现场决定，
   * 步骤状态可能永远停在 pending。UI 必须按假设展示，不能当成执行进度条
   * （2026-10-28 PRD B10 / 缺口 N2）。后端默认 true。
   */
  hypothesis_only?: boolean;
}

export interface TaskLimits {
  max_turns: number;
  max_tool_calls: number;
  max_wall_sec: number;
  /** null = 未配置预算（无上限，只记账） */
  budget_usd: number | null;
}

export interface TaskUsage {
  turns: number;
  tool_calls: number;
  tokens: number;
  cost_usd: number;
  wall_sec: number;
  /**
   * PRD B7（2026-10-29 / G11）：后端 `TaskUsage.unknown_cost_calls`（`schema/task.py:157`）——
   * 「成本未知」的调用次数。这些调用**没被计入 `cost_usd`**，所以 UI 不能只显示金额，
   * 否则用户会把"未知"读成 0。
   */
  unknown_cost_calls?: number;
}

export interface SceneStatusItem {
  scene_id: string;
  title?: string;
  status?: string;
  state?: string;
  done?: boolean;
  cached?: boolean;
  reason?: string;
  subagent_id?: string;
  attempts?: number;
}

export interface TaskFinish {
  conclusion: string;
  completed: string[];
  unfinished: string[];
  reason: string;
  /** devplan 2026-11-02：终态机器原因；旧任务可能没有（读 `reason` 回退） */
  terminal_reason?: TerminalReason | null;
  /** R1-FE-1：收口报告中的分幕状态快照，用于呈现已完成/待续跑幕与一键续跑 */
  scene_status?: SceneStatusItem[];
}

export interface TaskRequestView {
  topic: string;
  persona_id: string;
  category_plugin_id: string;
  duration_sec: number;
  plan_only: boolean;
  extra: Record<string, unknown>;
}

export interface Task {
  id: string;
  session_id?: string;
  status: TaskStatus;
  mode: string;
  request: TaskRequestView;
  plan: Plan | null;
  limits: TaskLimits;
  usage: TaskUsage;
  finish: TaskFinish | null;
  context_digest: Array<Record<string, unknown>>;
  // ── 终止机制（devplan 2026-11-02 §3；纯新增，缺失时按旧契约读）──
  goal?: Goal | null;
  terminal_reason?: TerminalReason | null;
  blocker_code?: string;
  closeout?: Closeout;
  escrow?: BudgetEscrow | null;
  created_at: string;
  updated_at: string;
}

export interface TaskEvent {
  seq: number;
  type: TaskEventType;
  ts: string;
  message: string;
  detail: Record<string, unknown>;
  /** trace 信封（B12）：结果事件用 causation_id 指回它对应的调用事件 `seq:<n>` */
  causation_id?: string;
  trace_id?: string;
  run_id?: string;
  span?: string;
}

export interface CreateTaskBody {
  topic: string;
  session_id?: string;
  persona_id?: string;
  category_plugin_id?: string;
  duration_sec?: number;
  /** Q3：默认 true —— 先出计划给用户看，不偷偷开跑 */
  plan_only?: boolean;
  extra?: Record<string, unknown>;
}

export interface TaskListItem {
  id: string;
  status: TaskStatus;
  topic: string;
  updated_at: string;
  steps: number;
}

/**
 * 一次工具调用（全量轨迹里的一行，PRD modern-agent-review M3）。
 *
 * `source === 'internal'` 表示这是后端**内部操作**（MG 生成、素材检索、技能调用等），
 * 不是 LLM 主动发的工具调用——以前这类动作在 UI 上是黑区，现在照样落在轨迹里。
 */
export interface TaskToolCall {
  tool: string;
  capability?: string;
  /** 工具 or 技能（2026-11-14：skill 插件化后事件带 kind） */
  kind?: string;
  /** 干净技能名（不含 `skill:` 前缀） */
  skill?: string;
  status?: string;
  duration_ms?: number;
  args_brief?: string;
  output_brief?: string;
  error?: string;
  source?: string;
  [key: string]: unknown;
}

/** `GET /api/task/{id}/tool-calls` 的响应：某阶段某次尝试的完整轨迹（分页）。 */
export interface TaskToolCalls {
  task_id: string;
  stage: string;
  attempt: number;
  path: string;
  total: number;
  offset: number;
  limit: number;
  count: number;
  /** 内部操作条数（source=internal） */
  internal: number;
  /** 失败条数（status 非 success/ok/空） */
  failed: number;
  items: TaskToolCall[];
  /** 磁盘上可看的 `<stage>-<attempt>` 列表 */
  available: string[];
  /** v2：按 run 寻址时的 run_id 与轨迹状态 */
  run_id?: string;
  trace_state?: string;
}


export interface SubagentQuota {
  max_rounds?: number;
  max_calls?: number;
  budget_usd?: number | null;
}

/** 一个子 agent run 的摘要（`GET /api/task/{id}/runs`）。 */
export interface TaskRunSummary {
  run_id: string;
  kind: string;
  stage: string;
  role: string;
  status: string;
  attempt: number;
  duration_ms: number;
  cost_usd: number | null;
  degradations: number;
  tool_calls: number;
  tool_calls_path: string;
  report_path: string;
  summary: string;
  replayed: boolean;
  // R1-FE-1：父子血缘与配额明细
  parent_run_id?: string;
  team_id?: string;
  scene_id?: string;
  quota?: SubagentQuota;
  needs_list?: Array<{ field?: string; why?: string; [key: string]: unknown }>;
  // v2（B10）：终态/报告/轨迹事实
  schema_version?: number;
  mode?: string;
  terminal_reason?: string;
  needs?: number;
  tool_calls_total?: number;
  trace_state?: string;
  report_state?: string;
  handoff_summary?: string;
  cost_unknown?: boolean;
  replay_of?: string;
  live?: boolean;
}

/** 一次派发里的单条降级（run 详情用） */
export interface TaskRunDegradation {
  kind?: string;
  scope?: string;
  detail?: string;
  impact?: string;
  [key: string]: unknown;
}

/** `GET /api/task/{id}/runs/{run_id}` 里的 AgentResult（只声明前端要读的字段） */
export interface TaskRunIssue {
  severity?: string;
  category?: string;
  clip_id?: string;
  anim_id?: string;
  anim_name?: string;
  reason?: string;
  retry?: {
    stage?: string;
    clip_id?: string;
    inputs?: Record<string, unknown>;
  };
  [key: string]: unknown;
}

export interface TaskRunDetail {
  run_id?: string;
  kind?: string;
  stage?: string;
  role?: string;
  status?: string;
  attempt?: number;
  task_id?: string;
  summary?: string;
  brief?: string;
  outputs?: Record<string, unknown>;
  writes?: string[];
  needs?: Array<Record<string, unknown>>;
  failure?: Record<string, unknown> | null;
  issues?: TaskRunIssue[];
  redo_agent?: string;
  redo_hint?: string;
  details?: Record<string, unknown>;
  degradations?: TaskRunDegradation[];
  tool_calls?: Array<Record<string, unknown>>;
  tool_calls_path?: string;
  duration_ms?: number;
  cost_usd?: number | null;
  provider?: string;
  model?: string;
  replayed?: boolean;
  // v2（B10）
  schema_version?: number;
  mode?: string;
  terminal_reason?: string;
  report_path?: string;
  report_seq?: number;
  report_state?: string;
  handoff_summary?: string;
  tool_calls_total?: number;
  trace_state?: string;
  cost_unknown?: boolean;
  replay_of?: string;
  redo_request?: Record<string, unknown> | null;
  [key: string]: unknown;
}

/** M3-BE-1：批量多题澄清中的单道子题 */
export interface TaskSubQuestion {
  id: string;
  question: string;
  options?: Array<{ id: string; label: string; detail?: string }>;
  multi_select?: boolean;
  allow_free_text?: boolean;
}

/** `GET /api/task/{id}/questions` 的一条（后端 question 公开结构） */
export interface TaskQuestionItem {
  question_id: string;
  owner_type?: string;
  owner_id?: string;
  question: string;
  options?: Array<{ id: string; label: string; detail?: string }>;
  allow_free_text?: boolean;
  default_option_id?: string | null;
  timeout_sec?: number;
  deadline_at?: number;
  context_refs?: string[];
  multi_select?: boolean;
  questions?: TaskSubQuestion[];
  status?: string;
  created_at?: number;
  answer?: Record<string, unknown> | null;
}

/**
 * `GET /api/task/{id}/events` 的分页响应（M3）。
 *
 * `has_more` / `oldest_available_seq` / `latest_seq` 是恢复元数据：前端据此区分
 * 「已经到头」与「服务端这段读不到」，缺口要显式说出来而不是假装完整。
 */
export interface TaskEventPage {
  task_id: string;
  since_seq?: number;
  before_seq?: number;
  limit?: number;
  count: number;
  items: TaskEvent[];
  has_more?: boolean;
  oldest_available_seq?: number;
  latest_seq?: number;
  spilled_max_seq?: number;
}

