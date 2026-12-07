/**
 * 副驾驶容器（PRD §19.2 / 需求 8 / WP-1.3）。
 *
 * WP-1.3 升级：
 * - 两个固定标签 `requirements`（需求对话）与 `trace`（轨迹）采用 CSS `hidden` 保活，
 *   切 Tab 零状态丢失、零滚屏重置、零重复 SSE 订阅；
 * - 其余动态标签（workspace / docs / subagent / stage / artifact）按当前激活挂载，
 *   并兜底读取 `useProjectStore.projectId`。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { RequirementsPane } from '@/features/agent/AgentPanel';
import { WorkspaceMaterialsPanel } from '@/features/workspace/WorkspaceMaterialsPanel';
import { CopilotTabBar } from './CopilotTabBar';
import { CopilotTaskRunTab } from './CopilotTaskRunTab';
import { CopilotDocsTab } from './CopilotDocsTab';
import { CopilotArtifactTab } from './CopilotArtifactTab';
import { CopilotStageTab } from './CopilotStageTab';
import { CopilotSubagentTab } from './CopilotSubagentTab';
import { REQUIREMENTS_TAB, TRACE_TAB, useCopilotStore } from '@/stores/copilotStore';
import { useProjectStore } from '@/stores/projectStore';
import { useTaskStore } from '@/stores/taskStore';
import { BudgetBar } from '@/features/supervisor/BudgetBar';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import type { BudgetSnapshot } from '@/types/supervisor';

function Placeholder({ title, hint }: { title: string; hint: string }) {
  useTranslation();
  return (
    <div className="p-3 text-caption text-on-surface-variant">
      <p className="mb-1 text-label-sm text-on-surface">{title}</p>
      <p>{hint}</p>
    </div>
  );
}

export function CopilotDock() {
  useTranslation();
  const tabs = useCopilotStore((s) => s.tabs);
  const activeId = useCopilotStore((s) => s.activeId);
  const currentProjectId = useProjectStore((s) => s.projectId);
  const activeTask = useTaskStore((s) => s.task);
  const active = tabs.find((t) => t.id === activeId) ?? tabs[0];
  const resolvedProjectId = active?.payload?.projectId || currentProjectId || '';

  // M3-FE-2：仅当任务设置了金额上限或已触发警戒时在顶栏下方挂载轻量 BudgetBar
  const budgetSnap: BudgetSnapshot | null = (() => {
    const cap = activeTask?.limits?.budget_usd;
    if (cap == null || cap <= 0) return null;
    const spent = Number(activeTask?.usage?.cost_usd ?? 0);
    const ratio = cap > 0 ? spent / cap : 0;
    const level: BudgetSnapshot['level'] = ratio >= 1 ? 'blocked' : ratio >= 0.8 ? 'warn' : 'ok';
    return {
      budgetEnabled: true,
      budget_usd: cap,
      spent_usd: spent,
      ratio,
      level,
    };
  })();

  const isReqActive = active?.id === REQUIREMENTS_TAB.id || active?.kind === 'requirements';
  const isTraceActive = active?.id === TRACE_TAB.id || active?.kind === 'task-run';
  const traceTaskId = active?.kind === 'task-run' ? String(active.payload?.taskId || '') : '';

  const dynamicBody = (() => {
    if (isReqActive || isTraceActive) return null;
    switch (active?.kind) {
      case 'workspace':
        return resolvedProjectId ? (
          <WorkspaceMaterialsPanel projectId={resolvedProjectId} compact />
        ) : (
          <Placeholder title="工作区" hint="尚未绑定项目：从「新建制作 → 04 工作区」进入，或打开一个项目。" />
        );
      case 'subagent':
        return (
          <CopilotSubagentTab
            taskId={active.payload?.taskId}
            subagentId={active.payload?.subagentId}
          />
        );
      case 'stage':
        return (
          <CopilotStageTab
            projectId={resolvedProjectId || undefined}
            stage={active.payload?.stage}
          />
        );
      case 'docs':
        return <CopilotDocsTab projectId={resolvedProjectId} />;
      case 'artifact':
        return <CopilotArtifactTab path={String(active.payload?.path || '')} />;
      default:
        return <Placeholder title={active?.title ?? i18nT('feat_copilot.k_53e2db70')} hint={i18nT('feat_copilot.k_8509f2bd')} />;
    }
  })();

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="copilot-dock">
      <CopilotTabBar />
      {budgetSnap && (
        <div
          data-testid="copilot-budget-strip"
          className="border-b border-outline-variant/20 bg-surface-container-low px-3 py-1.5 shrink-0"
        >
          <BudgetBar budget={budgetSnap} />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto relative" data-testid="copilot-body">
        <div
          data-testid="copilot-pane-requirements"
          className={isReqActive ? 'h-full' : 'hidden'}
        >
          <ErrorBoundary region={REQUIREMENTS_TAB.title}>
            <RequirementsPane />
          </ErrorBoundary>
        </div>

        <div
          data-testid="copilot-pane-trace"
          className={isTraceActive ? 'h-full' : 'hidden'}
        >
          <ErrorBoundary region={TRACE_TAB.title}>
            <CopilotTaskRunTab taskId={traceTaskId} />
          </ErrorBoundary>
        </div>

        {dynamicBody && (
          <div className="h-full" data-testid={`copilot-pane-${active?.kind ?? 'other'}`}>
            <ErrorBoundary key={active?.id ?? 'none'} region={active?.title ?? i18nT('feat_copilot.k_01ca44a1')}>
              {dynamicBody}
            </ErrorBoundary>
          </div>
        )}
      </div>
    </div>
  );
}
