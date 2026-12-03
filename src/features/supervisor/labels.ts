/**
 * 调度中枢的对外文案映射（PRD §2.2 术语表）。
 *
 * 纪律：界面上**不出现** structure/material/edit 这类内部名，也不出现 S1/S2 这种
 * 策略代号——用户看到的是「选材」「剪辑」「换模型再试」。
 */

import type { Strategy } from '@/types/supervisor';
import { t as i18nT } from '@/i18n';

export const STAGE_CN: Record<string, string> = {
  get structure() { return i18nT('feat_supervisor.k_c9a4640d'); },
  get material() { return i18nT('feat_supervisor.k_9bb1ec0e'); },
  get edit() { return i18nT('feat_agent.k_801f1d23'); },
  get animation() { return i18nT('export.k_135f634f'); },
  get audio() { return i18nT('feat_supervisor.k_7f10af4c'); },
  get quality() { return i18nT('feat_agent.k_ba360761'); },
  get postprocess() { return i18nT('feat_supervisor.k_2116ab48'); },
};

export function stageLabel(stage: string): string {
  return STAGE_CN[stage] ?? (stage || i18nT('feat_supervisor.k_e3a8fac9'));
}

export const STRATEGY_CN: Record<string, string> = {
  get S1_same() { return i18nT('feat_supervisor.k_0b7870ec'); },
  get S2_model() { return i18nT('feat_supervisor.k_f5bb20e0'); },
  get S3_upstream() { return i18nT('feat_supervisor.k_ea152f9d'); },
  get S4_accept_degraded() { return i18nT('feat_supervisor.k_d8bdd4b5'); },
  get S5_new_path() { return i18nT('feat_supervisor.k_5d068c15'); },
  get S6_abort() { return i18nT('feat_supervisor.k_d7c752bd'); },
  /** 人工改派单（用户手填工单，不是调度器选的策略） */
  get manual() { return i18nT('feat_supervisor.k_28b98918'); },
};

export function strategyLabel(strategy: Strategy | string): string {
  return STRATEGY_CN[strategy] ?? String(strategy || i18nT('feat_supervisor.k_ddd110f4'));
}

export const RISK_CN: Record<string, string> = {
  get low() { return i18nT('persona.k_b9ee259b'); },
  get med() { return i18nT('persona.k_0869071c'); },
  get high() { return i18nT('persona.k_b096b3f5'); },
  get critical() { return i18nT('persona.k_c34687da'); },
};

export function riskLabel(level: string): string {
  return RISK_CN[level] ?? String(level || i18nT('common.unknown'));
}

export const DECISION_CN: Record<string, string> = {
  get pass() { return i18nT('feat_supervisor.k_dcc42332'); },
  get fail() { return i18nT('export.k_3e3c8068'); },
  get cancelled() { return i18nT('export.k_a5ffdc95'); },
  get skipped() { return i18nT('feat_supervisor.k_9f38afd4'); },
};

export function decisionLabel(decision: string): string {
  return DECISION_CN[decision] ?? String(decision || '');
}
