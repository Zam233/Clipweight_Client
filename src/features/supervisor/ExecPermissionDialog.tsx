/**
 * 授权弹窗（F7 / v1.5 两级确认）。
 *
 * 三条硬要求（PRD §7.6 / 计划 §13.4）：
 * 1. 说清危险程度：等级 + 会动到什么 + 可能后果；
 * 2. **默认焦点在「拒绝」**（手滑不该等于放行）；
 * 3. `high` 需勾选「我已了解风险」；`critical`（含命中硬底线）**再过一道再次确认窗口**。
 *
 * 为什么两级：一级确认挡不住「连点两下」——第二道窗口要把命令重新摆一遍，
 * 并让用户再勾一次，中间没有任何「默认继续」的路径。
 */

import { useEffect, useId, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';

import { createPortal } from 'react-dom';
import { Button } from '@/components/ui';
import { Z_CLASS } from '@/components/ui/zIndex';
import { cn } from '@/lib/utils';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';
import type { PendingExecApproval } from '@/types/supervisor';

import { ExecLevelBadge } from './ExecLevelBadge';

interface Props {
  approval: PendingExecApproval | null;
  onApprove?: (confirmHighRisk: boolean, secondConfirm: boolean) => void;
  onReject?: () => void;
  busy?: boolean;
  className?: string;
}

export function ExecPermissionDialog({ approval, onApprove, onReject, busy, className }: Props) {
  useTranslation();
  const [confirmed, setConfirmed] = useState(false);
  const [stage, setStage] = useState<1 | 2>(1);
  const [finalConfirmed, setFinalConfirmed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const checkId = useId();
  const finalId = useId();
  // P2-19：授权弹层打开时停用单键快捷键（Space 会误触播放/时间线操作）
  useModalKeybindingGuard(Boolean(approval));

  // 换一条待授权命令就回到第一级（否则上一轮的勾选会污染这一轮）
  useEffect(() => {
    setStage(1);
    setConfirmed(false);
    setFinalConfirmed(false);
  }, [approval?.id]);

  useEffect(() => {
    if (!approval?.expiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [approval?.expiresAt]);

  const expiresMs = approval?.expiresAt
    ? new Date(approval.expiresAt).getTime() - now : null;
  const expiresText = expiresMs == null
    ? ''
    : expiresMs > 0
      ? i18nT('feat_supervisor.k_cab8fca2', { v0: Math.ceil(expiresMs / 1000) })
      : i18nT('feat_supervisor.k_1354374f');

  const expired = expiresMs != null && expiresMs <= 0;

  if (!approval) return null;

  const needsConfirm = approval.riskLevel === 'high' || approval.riskLevel === 'critical';
  const needsDouble = Boolean(approval.needsDoubleConfirm);

  const firstStep = () => {
    if (needsDouble) {
      setStage(2);
      return;
    }
    onApprove?.(needsConfirm && confirmed, false);
  };

  const dialogNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={stage === 2 ? i18nT('feat_supervisor.k_3249e825') : i18nT('feat_supervisor.k_92cab386')}
      className={cn(
        'fixed inset-0 flex items-center justify-center bg-black/50',
        Z_CLASS.security,
        className,
      )}
    >
      <div className="w-[520px] max-w-[92vw] rounded-cw-md bg-surface-container border border-outline-variant/40 p-4 space-y-3">
        <header className="flex items-center gap-2">
          <ExecLevelBadge level={approval.riskLevel} />
          <h3 className="text-body-sm font-semibold text-on-surface">
            {stage === 2 ? i18nT('feat_supervisor.k_c5bb7893') : i18nT('feat_supervisor.k_79c00151')}
          </h3>
          {stage === 2 && (
            <span className="text-caption text-warning">{i18nT('feat_supervisor.k_ecda7f90')}</span>
          )}
        </header>

        {approval.hardFloor && (
          <p className="text-caption text-error">
            {i18nT('feat_supervisor.k_66d9f3b9')} </p>
        )}

        <p className="text-caption text-on-surface">
          {approval.dangerExplanation || approval.riskReasons.join('；') || i18nT('feat_supervisor.k_3a8288c3')}
        </p>

        {approval.riskReasons.length > 0 && (
          <ul className="text-caption text-on-surface-variant space-y-0.5">
            {approval.riskReasons.map((r, i) => (
              <li key={`${r}-${i}`}>· {r}</li>
            ))}
          </ul>
        )}

        <pre className="text-caption text-on-surface whitespace-pre-wrap break-all bg-surface-container-low rounded-cw-sm p-2">
          {approval.command}
        </pre>

        <div className="text-caption text-on-surface-variant space-y-0.5">
          {approval.cwd && <p>cwd：<code>{approval.cwd}</code></p>}
          {approval.exec_request_id && <p>request：<code>{approval.exec_request_id}</code></p>}
          {approval.expiresAt && (
            <p>{i18nT('feat_supervisor.k_85f8d1e3')}{approval.expiresAt}{expiresText ? `（${expiresText}）` : ''}</p>
          )}
        </div>

        {approval.history && approval.history.length > 0 && (
          <details className="text-caption text-on-surface-variant" open={approval.history.length <= 3}>
            <summary className="cursor-pointer">{i18nT('feat_supervisor.k_1e185994')}{approval.history.length}）</summary>
            <ul className="mt-1 space-y-0.5">
              {approval.history.slice(-8).map((h) => (
                <li key={h.exec_request_id}>
                  <code>{h.text.slice(0, 80)}</code>
                  {h.cwd ? ` · ${h.cwd}` : ''}
                  {h.exit_code != null ? ` · exit=${h.exit_code}` : ''}
                  {h.risk ? ` · ${h.risk}` : ''}
                </li>
              ))}
            </ul>
          </details>
        )}

        {approval.riskReport?.affected_paths && approval.riskReport.affected_paths.length > 0 && (
          <p className="text-caption text-on-surface-variant">
            {i18nT('feat_supervisor.k_dbc90b00')}{approval.riskReport.affected_paths.join('；')}
          </p>
        )}

        {stage === 1 && needsConfirm && (
          <label htmlFor={checkId} className="flex items-center gap-2 text-caption text-warning">
            <input
              id={checkId}
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {i18nT('feat_supervisor.k_015ce98b')} </label>
        )}

        {stage === 2 && (
          <>
            <p className="text-caption text-on-surface">
              {i18nT('feat_supervisor.k_ebe2c71e')} </p>
            <label htmlFor={finalId} className="flex items-center gap-2 text-caption text-error">
              <input
                id={finalId}
                type="checkbox"
                checked={finalConfirmed}
                onChange={(e) => setFinalConfirmed(e.target.checked)}
              />
              {i18nT('feat_supervisor.k_ad89db37')} </label>
          </>
        )}

        <footer className="flex justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={stage === 2 ? () => setStage(1) : onReject}
            disabled={busy}
            autoFocus
          >
            {stage === 2 ? i18nT('feat_supervisor.k_376ed2ef') : i18nT('feat_copilot.k_03e210a6')}
          </Button>
          {stage === 1 ? (
            <Button size="sm" onClick={firstStep} disabled={busy || expired || (needsConfirm && !confirmed)}>
              {needsDouble ? i18nT('feat_supervisor.k_1fc1afc5') : i18nT('feat_supervisor.k_d5fde612')}
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => onApprove?.(needsConfirm, true)}
              disabled={busy || expired || !finalConfirmed}
            >
              {i18nT('feat_agent.k_ae1109f3')} </Button>
          )}
        </footer>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(dialogNode, document.body) : dialogNode;
}
