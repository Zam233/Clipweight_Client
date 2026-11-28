/**
 * 成本条（前端 F3）。
 *
 * 两种形态（PRD F6）：
 * - 未配置预算：只显示已花金额，**不显示进度、不冻结任何操作**；
 * - 已配置：显示「已花 / 预算」，≥70% 黄、≥100% 红并提示重试已冻结。
 */

import { cn } from '@/lib/utils';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import type { BudgetSnapshot } from '@/types/supervisor';

interface Props {
  budget: BudgetSnapshot | null;
  className?: string;
}

export function BudgetBar({ budget, className }: Props) {
  useTranslation();
  if (!budget) {
    return (
      <p className={cn('text-caption text-on-surface-variant', className)}>
        {i18nT('feat_supervisor.k_fb6c12b7')} </p>
    );
  }

  const subagentLine = (budget.subagentSpentUsd ?? 0) > 0 && (
    <p className="text-caption text-on-surface-variant mt-1">
      {i18nT('feat_supervisor.k_3828e043')}{(budget.subagentSpentUsd ?? 0).toFixed(4)}
    </p>
  );

  if (!budget.budgetEnabled || budget.level === 'unlimited') {
    return (
      <div className={cn('space-y-1', className)}>
        <p className="text-body-sm text-on-surface">
          {i18nT('feat_supervisor.k_5a98b9a9')}{budget.spent_usd.toFixed(4)}
          <span className="text-caption text-on-surface-variant ml-2">
            {i18nT('feat_supervisor.k_d2759829')} </span>
        </p>
        {subagentLine}
      </div>
    );
  }

  const ratio = budget.ratio ?? 0;
  const pct = Math.min(100, Math.round(ratio * 100));
  const barColor =
    budget.level === 'blocked'
      ? 'bg-error'
      : budget.level === 'warn'
        ? 'bg-warning'
        : 'bg-primary';

  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between text-caption text-on-surface-variant">
        <span>
          {i18nT('feat_supervisor.k_5a98b9a9')}{budget.spent_usd.toFixed(4)}
          {budget.budget_usd != null ? ` / $${budget.budget_usd.toFixed(2)}` : ''}
        </span>
        <span>{pct}%</span>
      </div>
      <div className="h-2 rounded-cw-full bg-surface-container overflow-hidden">
        <div className={cn('h-full transition-all duration-300', barColor)} style={{ width: `${pct}%` }} />
      </div>
      {budget.level === 'blocked' && (
        <p className="text-caption text-error">{i18nT('feat_supervisor.k_c79655fa')}</p>
      )}
      {budget.level === 'warn' && (
        <p className="text-caption text-warning">{i18nT('feat_supervisor.k_a442b6cf')}</p>
      )}
      {subagentLine}
    </div>
  );
}
