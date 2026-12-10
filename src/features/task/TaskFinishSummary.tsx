/**
 * 任务终态的"为什么结束"（PRD §5 P1-3 / 文案表 §6.1）。
 *
 * 旧界面只渲染 `finish.conclusion`（一句人话），用户看不到 `reason`
 * ——于是 `gate:回合数达到上限 160`、`degradation_unresolved`、
 * `dry_run_preview` 这些**完全不同的结束原因**在 UI 上长得一样。
 *
 * 三条纪律：
 * 1. `reason` 只影响文案，**不改状态**（状态永远以后端 `status` 为准）；
 * 2. 不认识的 reason 原样显示并标注「待适配」，不冒充失败；
 * 3. 老任务没有 finish → 明说"没有保存收尾详情"，不空转。
 */

import { cn } from '@/lib/utils';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { asText } from '@/lib/render';
import type { BudgetEscrow, Closeout, SceneStatusItem, TaskFinish, TaskStatus, TerminalReason } from '@/types/task';

import { finishReasonLabel } from './labels';

interface Props {
  status: TaskStatus;
  finish: TaskFinish | null;
  className?: string;
  /* ── 终止机制（devplan 2026-11-02 §4）：全部可选，旧调用点不传照常工作 ── */
  terminalReason?: TerminalReason | null;
  blockerCode?: string;
  closeout?: Closeout | null;
  escrow?: BudgetEscrow | null;
  /** R1-FE-1：分幕完成快照与一键续跑回调（缺省时自动读 finish.scene_status） */
  sceneStatus?: SceneStatusItem[];
  onResumeRemainingScenes?: (pendingSceneIds: string[]) => void;
}

export function TaskFinishSummary({
  status, finish, className, terminalReason, blockerCode, closeout, escrow,
  sceneStatus, onResumeRemainingScenes,
}: Props) {
  useTranslation();
  const reason = asText(finish?.reason);
  const completed = Array.isArray(finish?.completed) ? finish.completed : [];
  const unfinished = Array.isArray(finish?.unfinished) ? finish.unfinished : [];
  const scenes = Array.isArray(sceneStatus)
    ? sceneStatus
    : (Array.isArray(finish?.scene_status) ? finish.scene_status : []);
  const completedScenes = scenes.filter((s) =>
    Boolean(s.done) || ['done', 'idle', 'ok', 'ready'].includes(String(s.state ?? s.status ?? '').toLowerCase()),
  );
  const pendingScenes = scenes.filter((s) => !completedScenes.includes(s));
  const canResumeScenes = ['capped', 'failed', 'cancelled'].includes(status) && pendingScenes.length > 0;
  const reasonEnum = terminalReason ?? finish?.terminal_reason ?? null;
  const closeoutMode = closeout?.mode === 'soft_landing';
  const fmtUsd = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(4) : '0.0000');

  if (!finish) {
    const terminal = ['done', 'failed', 'cancelled', 'capped', 'unknown_terminal'].includes(status);
    if (!terminal) return null;
    return (
      <div
        className={cn('border-b border-outline-variant/20 px-3 py-2', className)}
        data-testid="task-finish-summary"
      >
        <p className="text-caption text-on-surface-variant/70">
          {i18nT('feat_task.k_77d6e2f0')} </p>
      </div>
    );
  }

  const known = finishReasonLabel(reason);
  const bad = reason.startsWith('gate:') || reason === 'degradation_unresolved'
    || status === 'failed';

  return (
    <div
      className={cn('border-b border-outline-variant/20 px-3 py-2', className)}
      data-testid="task-finish-summary"
      data-reason={reason}
    >
      <p className="mb-1 flex flex-wrap items-baseline gap-2 text-label-sm">
        <span className={bad ? 'text-error' : 'text-on-surface'}>{i18nT('feat_task.k_23b3518f')}</span>
        <span
          className={cn('font-medium', bad ? 'text-error' : 'text-on-surface')}
          data-testid="finish-reason"
        >
          {known}
        </span>
        {!known && reason ? (
          <span className="text-caption text-on-surface-variant/60">
            {i18nT('feat_task.k_54e00ed5')}{reason}
          </span>
        ) : null}
      </p>

      {closeoutMode && (
        <p className="mb-1 text-caption text-on-surface-variant/80"
          data-testid="finish-closeout">
          {i18nT('feat_task.k_38f62fa9')} {closeout?.trigger_round ?? 0} {i18nT('feat_task.k_b055b868')} {closeout?.deliverable_status === 'delivered'
            ? i18nT('feat_task.k_be2d9177')
            : closeout?.deliverable_status === 'partial'
              ? i18nT('feat_task.k_eab3436c')
              : i18nT('feat_task.k_67fbb1d1')}。
          {closeout?.report_path ? i18nT('feat_task.k_d09128d5', { v0: asText(closeout.report_path) }) : ''}
        </p>
      )}

      {escrow && escrow.state !== 'disabled' && (
        <p className="mb-1 text-caption text-on-surface-variant/80"
          data-testid="finish-escrow">
          {i18nT('feat_task.k_2056b858')}{fmtUsd(escrow.reserve_usd)}{i18nT('feat_task.k_135fb408')}{fmtUsd(escrow.main_spent_usd)}{i18nT('feat_task.k_c3650dda')}{fmtUsd(escrow.quality_spent_usd)}{i18nT('feat_task.k_4564756e')}{fmtUsd(escrow.released_usd)}{i18nT('feat_task.k_3e13d069')} </p>
      )}

      {reasonEnum && reasonEnum !== 'achieved' && (
        <p className="mb-1 text-caption text-on-surface-variant/60"
          data-testid="finish-terminal-reason">
          {i18nT('feat_task.k_6967133a')}{asText(reasonEnum)}
          {blockerCode ? i18nT('feat_task.k_96766df9', { v0: asText(blockerCode) }) : ''}
        </p>
      )}

      {finish.conclusion && (
        <p className="mb-1 whitespace-pre-wrap break-words text-caption text-on-surface-variant"
          data-testid="finish-conclusion">
          {asText(finish.conclusion)}
        </p>
      )}

      {completed.length > 0 && (
        <div className="mt-1">
          <p className="text-caption text-on-surface-variant/70">{i18nT('feat_task.k_b9d18907')}{completed.length}）</p>
          <ul className="mt-0.5 space-y-0.5" data-testid="finish-completed">
            {completed.map((item, i) => (
              <li key={`${asText(item)}-${i}`} className="text-caption text-primary">· {asText(item)}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-1">
        <p className="text-caption text-on-surface-variant/70">
          {i18nT('feat_task.k_45a1af04')}{unfinished.length}）
        </p>
        {unfinished.length > 0 ? (
          <ul className="mt-0.5 space-y-0.5" data-testid="finish-unfinished">
            {unfinished.map((item, i) => (
              <li key={`${asText(item)}-${i}`} className="text-caption text-error/90">· {asText(item)}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-0.5 text-caption text-on-surface-variant/60"
            data-testid="finish-unfinished-empty">
            {i18nT('feat_task.k_b4ca2803')} </p>
        )}
      </div>

      {scenes.length > 0 && (
        <div
          className="mt-2 rounded-cw-sm border border-outline-variant/30 bg-surface-container/60 p-2"
          data-testid="finish-scene-resume"
        >
          {completedScenes.length > 0 && (
            <div className="mb-1.5">
              <p className="text-caption text-on-surface-variant/80">
                {i18nT('closeoutR1.completedScenesLabel', { v0: completedScenes.length })}
              </p>
              <div className="mt-1 flex flex-wrap gap-1" data-testid="finish-scenes-completed">
                {completedScenes.map((sc) => (
                  <span
                    key={asText(sc.scene_id)}
                    className="rounded-full bg-primary/15 px-2 py-0.5 font-mono text-[11px] text-primary"
                  >
                    {asText(sc.scene_id)}{sc.title ? ` · ${asText(sc.title)}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}
          {pendingScenes.length > 0 && (
            <div>
              <p className="text-caption text-on-surface-variant/80">
                {i18nT('closeoutR1.pendingScenesLabel', { v0: pendingScenes.length })}
              </p>
              <div className="mt-1 flex flex-wrap gap-1" data-testid="finish-scenes-pending">
                {pendingScenes.map((sc) => (
                  <span
                    key={asText(sc.scene_id)}
                    className="rounded-full bg-warning/15 px-2 py-0.5 font-mono text-[11px] text-warning"
                  >
                    {asText(sc.scene_id)}{sc.title ? ` · ${asText(sc.title)}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}
          {canResumeScenes && (
            <div className="mt-2">
              <button
                type="button"
                data-testid="resume-remaining-scenes-btn"
                onClick={() => onResumeRemainingScenes?.(pendingScenes.map((s) => asText(s.scene_id)))}
                className="rounded-cw-xs bg-primary px-2.5 py-1 text-caption font-medium text-on-primary hover:opacity-90"
              >
                {i18nT('closeoutR1.resumeRemainingBtn', { v0: pendingScenes.length })}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
