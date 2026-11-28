/**
 * 待审 worker 队列（F8）。
 *
 * 两级门的第二级：展示**独立 LLM** 给出的风险等级与理由 + 完整 prompt / 工具集，
 * 由人工批准。`risk=high` 时批准需勾选二次确认（禁止一键通过）。
 */

import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';

import { Badge, Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { PendingWorkerReview } from '@/types/supervisor';

import { riskLabel } from './labels';

interface Props {
  items: PendingWorkerReview[];
  onReview?: (workerId: string, approve: boolean, confirmHighRisk: boolean) => void;
  busyId?: string;
  className?: string;
}

export function WorkerReviewQueue({ items, onReview, busyId, className }: Props) {
  useTranslation();
  if (items.length === 0) {
    return (
      <p className={cn('text-caption text-on-surface-variant py-4', className)}>
        {i18nT('feat_supervisor.k_609e6490')} </p>
    );
  }
  return (
    <ul className={cn('space-y-2', className)} aria-label={i18nT('feat_supervisor.k_04866193')}>
      {items.map((item) => (
        <WorkerReviewCard
          key={item.id}
          item={item}
          busy={busyId === item.id}
          onReview={onReview}
        />
      ))}
    </ul>
  );
}

export function WorkerReviewCard({
  item,
  busy,
  onReview,
}: {
  item: PendingWorkerReview;
  busy?: boolean;
  onReview?: (workerId: string, approve: boolean, confirmHighRisk: boolean) => void;
}) {
  useTranslation();
  const [confirmed, setConfirmed] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const needsConfirm = item.risk.level === 'high';

  return (
    <li className="rounded-cw-sm border border-outline-variant/30 bg-surface-container/40 p-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-body-sm text-on-surface">{item.role}</span>
        <Badge variant={item.risk.level === 'high' ? 'error' : item.risk.level === 'med' ? 'warning' : 'success'}>
          {i18nT('feat_supervisor.k_52a2ee0d')}{riskLabel(item.risk.level)}
        </Badge>
        {item.hasExecPermission && <Badge variant="info">{i18nT('feat_supervisor.k_83308279')}</Badge>}
      </div>

      <p className="text-caption text-on-surface-variant">
        {i18nT('feat_supervisor.k_ac5389dc')}{item.risk.reasons.join('；') || i18nT('feat_supervisor.k_26058deb')}
      </p>
      <p className="text-caption text-on-surface-variant/80">
        {i18nT('feat_supervisor.k_fe493aa3')} </p>

      <div className="text-caption text-on-surface-variant">
        {i18nT('feat_supervisor.k_5faf4304')}{item.toolAllowlist.length ? item.toolAllowlist.join('、') : i18nT('settingsPanels.k_6238bf9a')}
      </div>

      <button
        type="button"
        className="text-caption text-primary underline"
        onClick={() => setShowPrompt((v) => !v)}
        aria-expanded={showPrompt}
      >
        {showPrompt ? i18nT('feat_supervisor.k_7c7c5800') : i18nT('feat_supervisor.k_b82f2858')}
      </button>
      {showPrompt && (
        <pre className="text-caption text-on-surface-variant whitespace-pre-wrap break-all bg-surface-container-low rounded-cw-sm p-2 max-h-40 overflow-auto">
          {item.systemPrompt || i18nT('feat_supervisor.k_cd427acf')}
        </pre>
      )}

      {needsConfirm && (
        <label className="flex items-center gap-2 text-caption text-warning">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          {i18nT('feat_supervisor.k_ff0c282b')} </label>
      )}

      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onReview?.(item.id, false, false)}>
          {i18nT('feat_copilot.k_03e210a6')} </Button>
        <Button
          size="sm"
          disabled={busy || (needsConfirm && !confirmed)}
          onClick={() => onReview?.(item.id, true, needsConfirm && confirmed)}
        >
          {i18nT('feat_supervisor.k_62e26d21')} </Button>
      </div>
    </li>
  );
}
