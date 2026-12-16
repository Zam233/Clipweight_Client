/**
 * 任务的对外文案映射（路线 C / C4）。
 *
 * 纪律（与 supervisor 同一套）：界面**不出现内部名**——不写 `run_pipeline`、
 * 不写 `write_local`。用户看到的是「整片生成」「会写入项目目录」。
 */

import type { CapabilityKind, StepStatus, TaskEventType, TaskStatus } from '@/types/task';
import { t as i18nT } from '@/i18n';

export const KIND_CN: Record<CapabilityKind, string> = {
  get tool() { return i18nT('feat_keyboard.k_a72ef18d'); },
  get skill() { return i18nT('feat_copilot.k_53da139b'); },
  get pipeline() { return i18nT('feat_task.k_01ea6caa'); },
  get subagent() { return i18nT('feat_supervisor.k_232d2c85'); },
  get meta() { return i18nT('admin_tools.k_28febba2'); },
};

export const STATUS_CN: Record<TaskStatus, string> = {
  get pending() { return i18nT('feat_task.k_5349eb3e'); },
  get planning() { return i18nT('feat_task.k_b5bfd7d1'); },
  get running() { return i18nT('feat_task.k_1f425b6b'); },
  get paused() { return i18nT('feat_task.k_fcbae46b'); },
  get waiting_user() { return i18nT('feat_task.k_e17ee89c'); },
  get done() { return i18nT('admin_learning.k_e99b48a2'); },
  get failed() { return i18nT('feat_task.k_b61b08ae'); },
  get cancelled() { return i18nT('export.k_a5ffdc95'); },
  // devplan 2026-11-02（用户裁定 3）：撞上限但已交付收尾报告。
  // 文案必须**两边都不靠**：不能读成"完成"，也不能读成"失败"。
  get capped() { return i18nT('feat_task.k_0431e1c0'); },
  // PRD B5：后端给了前端还不认识的终态原因——如实说"后端终态"，不冒充失败
  get unknown_terminal() { return i18nT('feat_task.k_457b9511'); },
};

export const STEP_STATUS_CN: Record<StepStatus, string> = {
  get pending() { return i18nT('feat_task.k_6cf0af74'); },
  get running() { return i18nT('feat_task.k_1f425b6b'); },
  get done() { return i18nT('export.k_33246f6a'); },
  get failed() { return i18nT('export.k_3e3c8068'); },
  get skipped() { return i18nT('feat_sessionTimeline.k_31a98593'); },
};

export const EVENT_CN: Record<TaskEventType, string> = {
  get task_start() { return i18nT('feat_task.k_83628b6c'); },
  get plan() { return i18nT('feat_task.k_c17bb5de'); },
  get replan() { return i18nT('feat_task.k_6d373f14'); },
  get step_start() { return i18nT('feat_task.k_4a1a0057'); },
  get tool_call() { return i18nT('feat_task.k_f1c73d8b'); },
  get tool_result() { return i18nT('feat_task.k_50a3351c'); },
  get approval_request() { return i18nT('feat_task.k_2db983bd'); },
  get approval_result() { return i18nT('feat_task.k_835c3ca9'); },
  get exec_request() { return i18nT('feat_task.k_ee43f701'); },
  get exec_risk() { return i18nT('feat_task.k_b5440667'); },
  get exec_result() { return i18nT('feat_task.k_1b213f40'); },
  get degradation() { return i18nT('feat_sessionTimeline.k_d8518883'); },
  get artifact() { return i18nT('feat_sessionTimeline.k_0fc6c7ff'); },
  get step_end() { return i18nT('feat_task.k_2fa8d167'); },
  get gate_hit() { return i18nT('feat_task.k_08744a1f'); },
  get checkpoint() { return i18nT('feat_task.k_40e191bd'); },
  get task_end() { return i18nT('feat_task.k_57a02a7b'); },
  get inject() { return i18nT('feat_task.k_704e534d'); },
  // PRD §19.4/§19.9
  get narration() { return i18nT('feat_task.k_0e0bdca8'); },
  get intent() { return i18nT('feat_task.k_e77f659a'); },
  get thinking() { return i18nT('feat_sessionTimeline.k_a6c14992'); },
  get report() { return i18nT('feat_task.k_e13a1ced'); },
  get doc_write() { return i18nT('feat_task.k_8f589dbd'); },
  get context_loaded() { return i18nT('feat_task.k_d75ae591'); },
  // M3：统一 AgentRun 事件
  get agent_run_start() { return i18nT('feat_task.k_b631e7fd'); },
  get agent_run_update() { return i18nT('feat_task.k_f54ddff6'); },
  get agent_run_end() { return i18nT('feat_task.k_88c397d8'); },
  get subagent_tool() { return i18nT('feat_task.k_b5f81c1f'); },
  get subagent_progress() { return i18nT('feat_task.k_3fb72b1d'); },
  get subagent_round() { return i18nT('feat_task.k_44be7f9f'); },
  // 反思流 / 主动询问 / 进度播报（2026-10-30）
  get question() { return i18nT('feat_task.k_d7da2ffb'); },
  get answer() { return i18nT('feat_task.k_0d6d4e10'); },
  get progress() { return i18nT('feat_task.k_3f997371'); },
  // 终止机制收口（devplan 2026-11-02 §4）
  get goal_update() { return i18nT('feat_task.k_a1db6753'); },
  get soft_landing() { return i18nT('feat_task.k_88b82f40'); },
  // M1–M4 成熟工作流事件
  get visual_comment_status() { return i18nT('eventLabels.visualCommentStatus'); },
  get subagent_state_change() { return i18nT('eventLabels.subagentStateChange'); },
  get scene_team_init() { return i18nT('eventLabels.sceneTeamInit'); },
  get scene_status_update() { return i18nT('eventLabels.sceneStatusUpdate'); },
  get scene_team_merge() { return i18nT('eventLabels.sceneTeamMerge'); },
  get delivery_summary() { return i18nT('eventLabels.deliverySummary'); },
  get speech_edit_plan_updated() { return i18nT('eventLabels.speechEditPlanUpdated'); },
  get speech_edit_plan_applied() { return i18nT('eventLabels.speechEditPlanApplied'); },
};

/**
 * `finish.reason` → 中文（PRD §6.1 文案表）。
 *
 * 只影响"为什么结束"这句话，**不改任务状态**：状态永远以后端 `status` 为准。
 * 返回空串表示"前端还不认识这个 reason"，调用方要原样展示并标「待适配」。
 */
const FINISH_REASON_CN: Record<string, string> = {
  get tool_loop_completed() { return i18nT('feat_task.k_c02c7213'); },
  get plan_completed() { return i18nT('feat_task.k_4d95a551'); },
  get task_completed() { return i18nT('feat_task.k_765b7fbf'); },
  get dry_run_preview() { return i18nT('feat_task.k_0ab4d39f'); },
  get degradation_unresolved() { return i18nT('feat_task.k_3204df1d'); },
  get cancelled() { return i18nT('feat_task.k_6df9b765'); },
  get cancel() { return i18nT('feat_task.k_6df9b765'); },
  get paused() { return i18nT('feat_task.k_e4f239bc'); },
  get validation_failed() { return i18nT('feat_task.k_5392f985'); },
};

export function finishReasonLabel(reason: string): string {
  const key = String(reason || '').trim();
  if (!key) return i18nT('feat_task.k_87103806');
  if (key.startsWith('gate:')) return i18nT('residual.gateHitReason', { v0: key.slice(5) || i18nT('feat_task.k_ff1e0c47') });
  if (key.startsWith('tool_loop_error')) return i18nT('feat_task.k_e457e026');
  if (key.startsWith('tool_loop_unavailable')) return i18nT('feat_task.k_9c52de03');
  if (key.startsWith('step_failed')) return i18nT('feat_task.k_27992c85');
  return FINISH_REASON_CN[key] ?? '';
}

/** 工具调用的来源（PRD §13：主 agent / 阶段子 agent / 内核补派 / 内部动作） */
export const TOOL_SOURCE_CN: Record<string, string> = {
  get kernel() { return i18nT('feat_task.k_b061ad83'); },
  get internal() { return i18nT('feat_task.k_ef77032f'); },
};

/** `narration` / `progress` 的 kind / trigger：程序与模型各自的"说明"类型 */
export const NARRATION_KIND_CN: Record<string, string> = {
  get preamble() { return i18nT('feat_copilot.k_67b58ce5'); },
  get kernel_recovery() { return i18nT('feat_task.k_81a5bf6b'); },
  get timeline_gate_continue() { return i18nT('feat_task.k_fc7006a3'); },
  get degradation_gate_continue() { return i18nT('feat_task.k_e41f6bd0'); },
  get final_receipt_attempt() { return i18nT('feat_task.k_1d61ebc6'); },
  get question_expired_on_restart() { return i18nT('feat_task.k_b805e8fd'); },
  get budget_half() { return i18nT('feat_task.k_b06a0669'); },
  get stage_start() { return i18nT('feat_task.k_9075e3b3'); },
  get stage_end() { return i18nT('feat_task.k_bb332402'); },
  get wrapup() { return i18nT('feat_task.k_90e1ec87'); },
  get start() { return i18nT('feat_task.k_f86891fa'); },
  get degradation_first() { return i18nT('feat_task.k_92f0d9ab'); },
  get tool_failure_streak() { return i18nT('feat_task.k_e31a7f09'); },
  get decision_required() { return i18nT('feat_task.k_f8b2a983'); },
};

/** `degradation` 事件的处置模式（后端 mode 字段） */
export const RECEIPT_MODE_CN: Record<string, string> = {
  get remediated() { return i18nT('feat_task.k_19be1698'); },
  get accepted() { return i18nT('feat_task.k_50c36fb9'); },
  get replayed_not_fixed() { return i18nT('feat_task.k_ada5b609'); },
  get final_receipt_attempt() { return i18nT('feat_task.k_1dba6828'); },
  get degradation_unresolved() { return i18nT('feat_task.k_83769e4b'); },
};

export function narrationKindLabel(kind: string): string {
  const key = String(kind || '');
  return NARRATION_KIND_CN[key] ?? key;
}

export function eventLabel(type: string): string {
  return EVENT_CN[type as TaskEventType] ?? type;
}

export function statusLabel(status: TaskStatus | string): string {
  return STATUS_CN[status as TaskStatus] ?? String(status || '');
}

export function stepLabel(step: { title?: string; capability: string }): string {
  return step.title || step.capability;
}

/** 金额文案：**未配置单价 ≠ $0**，必须说清差别。 */
export function moneyText(usd: number | null | undefined): string {
  if (usd === null || usd === undefined) return i18nT('feat_task.k_40ab5e3e');
  if (usd <= 0) return i18nT('feat_task.k_e0854154');
  return `$${usd.toFixed(4)}`;
}

export function durationText(sec: number): string {
  if (!sec) return '0s';
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m${s ? ` ${s}s` : ''}`;
}

