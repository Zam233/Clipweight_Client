/**
 * 会话时间线视图（session-timeline PRD §6，2026-10-31）。
 *
 * 一条流承载一轮会话里的**所有**东西：思考、正文、工具/技能/子 agent、简报、规划书、
 * 提问/回答、产物、降级、阶段进度。
 *
 * 渲染侧只有三件职责：
 * 1. **按 seq 顺序**铺开（顺序来自服务端，组件绝不排序）；
 * 2. **窗口化**（首屏最近 N 条 + 滚到顶自动加载更早）；
 * 3. **条目级折叠**（只有仍在流式中的思考默认展开，历史默认折叠且尊重手动展开）。
 *
 * 正文气泡与简报/规划书卡片由调用方注入（`renderContent` / `renderReport` / `renderPlan`），
 * 否则 Markdown、简报卡、规划书卡、时间戳这些"本来就有的东西"会被新面板悄悄丢掉。
 */

import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Wrench } from 'lucide-react';

import { cn } from '@/lib/utils';
import { asText, textList } from '@/lib/render';
import { handleArtifactClick } from '@/features/copilot/artifactOpen';
import { ExecPermissionDialog } from '@/features/supervisor/ExecPermissionDialog';
import { LiveStreamBanner } from '@/features/copilot/LiveStreamBanner';
import { DeliverySummaryCard, type DeliverySummaryData } from '@/features/copilot/DeliverySummaryCard';
import { usePreviewStore } from '@/stores/previewStore';
import { useVisualCommentStore } from '@/stores/visualCommentStore';
import { groupConsecutiveToolItems } from './groupToolItems';
import type { PendingExecApproval } from '@/types/supervisor';
import {
  EMPTY_BUCKET,
  itemsOf,
  useSessionTimelineStore,
  type SessionLinkState,
} from '@/stores/sessionTimelineStore';
import {
  isBriefItem,
  itemObject,
  itemText,
  MAX_ITEMS_PER_SESSION,
  type SessionTimelineItem,
} from '@/features/sessionTimeline/types';
import {
  loadEarlier,
  useRetrySessionTimeline,
  useSessionTimeline,
} from '@/features/sessionTimeline/useSessionTimeline';

const WINDOW = 120;

const ORIGIN_CN: Record<string, string> = {
  get main() { return i18nT('feat_copilot.k_bbc3017f'); }, get subagent() { return i18nT('feat_copilot.k_e1492a39'); }, get skill() { return i18nT('feat_copilot.k_53da139b'); }, get internal() { return i18nT('feat_sessionTimeline.k_d162da4e'); },
};

// T-04：中文界面里不直接吐内部枚举。原始值留进 title，便于排查而不干扰阅读。
const STATUS_CN: Record<string, string> = {
  get pending() { return i18nT('feat_sessionTimeline.k_59a9eb4e'); }, get approved() { return i18nT('feat_copilot.k_284cc0ba'); }, get rejected() { return i18nT('feat_copilot.k_4c7c52c7'); }, get denied() { return i18nT('feat_copilot.k_4c7c52c7'); },
  get ok() { return i18nT('feat_sessionTimeline.k_51991a5d'); }, get done() { return i18nT('export.k_33246f6a'); }, get success() { return i18nT('feat_sessionTimeline.k_51991a5d'); }, get error() { return i18nT('feat_sessionTimeline.k_d66349f6'); }, get failed() { return i18nT('export.k_3e3c8068'); },
  get dry_run() { return i18nT('feat_sessionTimeline.k_2d0d3fe9'); }, get running() { return i18nT('export.k_6f1972e4'); }, get streaming() { return i18nT('export.k_6f1972e4'); }, get interrupted() { return i18nT('feat_sessionTimeline.k_44e681a3'); },
  get skipped() { return i18nT('feat_sessionTimeline.k_31a98593'); }, get cancelled() { return i18nT('export.k_a5ffdc95'); }, get timeout() { return i18nT('feat_sessionTimeline.k_ff06c243'); },
};
const RISK_CN: Record<string, string> = {
  get low() { return i18nT('feat_sessionTimeline.k_117a4348'); }, get medium() { return i18nT('feat_sessionTimeline.k_83a55f12'); }, get high() { return i18nT('feat_sessionTimeline.k_7a83b6c0'); }, get critical() { return i18nT('feat_sessionTimeline.k_c39001c9'); },
};
const TYPE_CN: Record<string, string> = {
  get thinking() { return i18nT('feat_sessionTimeline.k_a6c14992'); }, get content() { return i18nT('feat_sessionTimeline.k_a0d95bc3'); }, get tool() { return i18nT('feat_keyboard.k_a72ef18d'); }, get skill() { return i18nT('feat_copilot.k_53da139b'); },
  get subagent() { return i18nT('feat_copilot.k_e1492a39'); }, get report() { return i18nT('feat_sessionTimeline.k_07db9105'); }, get plan() { return i18nT('feat_sessionTimeline.k_a9f4339a'); }, get question() { return i18nT('feat_sessionTimeline.k_cea7163a'); },
  get answer() { return i18nT('feat_sessionTimeline.k_065b4570'); }, get approval() { return i18nT('feat_copilot.k_3a6e607f'); }, get degradation() { return i18nT('feat_sessionTimeline.k_d8518883'); }, get stage() { return i18nT('feat_copilot.k_4ca39faa'); }, get artifact() { return i18nT('feat_sessionTimeline.k_0fc6c7ff'); },
};

/** 统一状态映射：未知值显示「其他」，title 里保留原始枚举值。 */
function enumLabel(raw: unknown, table: Record<string, string>): { label: string; raw: string } {
  const original = asText(raw);
  const known = Object.prototype.hasOwnProperty.call(table, original);
  return { label: known ? table[original] : i18nT('feat_sessionTimeline.k_1a26edf9'), raw: original };
}

function StateBadge({ item }: { item: SessionTimelineItem }) {
  useTranslation();
  if (item.state === 'streaming') {
    return <span className="text-caption text-on-surface-variant/70">{i18nT('feat_sessionTimeline.k_b36d6dd2')}</span>;
  }
  if (item.state === 'failed') {
    return <span className="text-caption text-error">{i18nT('export.k_3e3c8068')}</span>;
  }
  if (item.state === 'interrupted') {
    return (
      <span className="text-caption text-warning" title={i18nT('feat_sessionTimeline.k_8fcf0e45')}>
        {i18nT('feat_sessionTimeline.k_44e681a3')} </span>
    );
  }
  return null;
}

const ThinkingRow = React.memo(function ThinkingRow({ item }: { item: SessionTimelineItem }) {
  useTranslation();
  const [manual, setManual] = React.useState<boolean | null>(null);
  const open = manual ?? (item.state === 'streaming');
  const text = itemText(item);
  const truncated = !!(item.meta?.truncated || item.state === 'interrupted');
  const preRef = React.useRef<HTMLPreElement | null>(null);
  const followPre = React.useRef(true);

  React.useEffect(() => {
    const el = preRef.current;
    if (!el || !open || item.state !== 'streaming' || !followPre.current) return;
    el.scrollTop = el.scrollHeight;
  }, [text.length, open, item.state]);

  return (
    <div className="px-2 py-1" data-testid="session-item-thinking" data-seq={item.seq}>
      <button
        type="button"
        className="flex items-center gap-1 text-caption text-on-surface-variant hover:text-on-surface cursor-pointer"
        onClick={() => setManual((v) => !(v ?? (item.state === 'streaming')))}
        aria-expanded={open}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {i18nT('feat_sessionTimeline.k_e83344b9')}{text.length.toLocaleString()} {i18nT('persona.k_83442815')} {item.state === 'streaming' ? i18nT('feat_sessionTimeline.k_a9e306e2') : ''}
      </button>
      {open && (
        <pre
          ref={preRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            followPre.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 24;
          }}
          className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded-cw-sm bg-surface-container p-2 text-caption text-on-surface-variant"
        >
          {text}
        </pre>
      )}
      {truncated && (
        <div className="mt-0.5 text-caption text-warning/80">
          {item.state === 'interrupted'
            ? i18nT('feat_sessionTimeline.k_de7383c0')
            : i18nT('feat_sessionTimeline.k_8bd08b43', { v0: Number(item.meta?.chars_full ?? 0).toLocaleString() })}
        </div>
      )}
    </div>
  );
});

// T-03：按条目 id 记提交结果（组件内 state，切会话不串），提交成功即撤掉整组按钮。
type SubmittedMap = Record<string, string>;
type OnSubmitted = (id: string, note: string) => void;

const RESOLVED_APPROVAL_STATUSES = new Set([
  'approved', 'rejected', 'denied', 'ok', 'done', 'error', 'expired', 'failed', 'cancelled',
]);

function _buildExecApproval(item: SessionTimelineItem, approvalId: string, riskRaw: string, tool: string): PendingExecApproval {
  const m = (item.meta ?? {}) as Record<string, unknown>;
  const risk = (['low', 'medium', 'high', 'critical'].includes(riskRaw)
    ? riskRaw
    : 'medium') as PendingExecApproval['riskLevel'];
  const report = m.risk_report as { reasons?: unknown } | undefined;
  const reported = Array.isArray(m.risk_reasons)
    ? m.risk_reasons.map(String)
    : Array.isArray(report?.reasons) ? report.reasons.map(String) : [];
  const command = asText(m.command) || asText(m.cmd) || tool || itemText(item);
  return {
    id: approvalId,
    command,
    riskLevel: risk,
    riskReasons: reported,
    dangerExplanation: asText(m.danger_explanation) || asText(m.reason) || itemText(item),
    requestedBy: asText(m.requested_by) || 'kernel',
    expiresAt: typeof m.expires_at === 'string' ? m.expires_at : '',
    exec_request_id: typeof m.exec_request_id === 'string' ? m.exec_request_id : undefined,
    cwd: typeof m.cwd === 'string' ? m.cwd : undefined,
    history: Array.isArray(m.history) ? (m.history as PendingExecApproval['history']) : undefined,
    riskReport: m.risk_report as PendingExecApproval['riskReport'],
    needsDoubleConfirm: Boolean(m.needs_double_confirm) || risk === 'critical',
    hardFloor: Boolean(m.hard_floor),
  };
}

function ApprovalRow({ item, submittedNote, onSubmitted }: {
  item: SessionTimelineItem;
  submittedNote?: string;
  onSubmitted: OnSubmitted;
}) {
  useTranslation();
  const taskId = typeof item.meta?.task_id === 'string' ? item.meta.task_id : '';
  const rawStatus = asText(item.meta?.status ?? (item.state === 'streaming' ? 'pending' : '')).toLowerCase();
  const status = enumLabel(
    item.meta?.status ?? (item.state === 'streaming' ? 'pending' : 'done'), STATUS_CN);
  const tool = asText(item.meta?.tool);
  const riskRaw = asText(item.meta?.risk);
  const risk = enumLabel(riskRaw, RISK_CN);
  const approvalId = typeof item.meta?.approval_id === 'string' ? item.meta.approval_id : '';
  const serverResolved = RESOLVED_APPROVAL_STATUSES.has(rawStatus) || Boolean(item.meta?.result);
  const locked = !!submittedNote || serverResolved;
  return (
    <div className="flex flex-wrap items-baseline gap-2 px-2 py-0.5 text-caption"
      data-testid="session-item-approval" data-seq={item.seq}>
      <span className="text-warning">{i18nT('feat_copilot.k_3a6e607f')}</span>
      <span className="text-on-surface-variant">{tool}</span>
      <span className="text-on-surface-variant/80" title={status.raw}>{status.label}</span>
      {riskRaw && <span className="text-on-surface-variant/60" title={riskRaw}>{risk.label}</span>}
      {locked
        ? (submittedNote ? <span className="text-on-surface-variant/80">{submittedNote}</span> : null)
        : (approvalId && taskId &&
          <ApprovalButtons
            item={item}
            taskId={taskId}
            approvalId={approvalId}
            risk={riskRaw}
            tool={tool}
            onSubmitted={(note) => onSubmitted(`approval:${approvalId}`, note)}
          />)}
    </div>
  );
}

function ApprovalButtons({ item, taskId, approvalId, risk, tool, onSubmitted }: {
  item: SessionTimelineItem;
  taskId: string;
  approvalId: string;
  risk: string;
  tool: string;
  onSubmitted: (note: string) => void;
}) {
  useTranslation();
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState('');
  const [dialog, setDialog] = React.useState<PendingExecApproval | null>(null);
  const highRisk = risk === 'high' || risk === 'critical';

  const submit = async (approve: boolean, confirmHigh = false, secondConfirm = false) => {
    if (busy) return;
    if (approve && highRisk && !confirmHigh) {
      setDialog(_buildExecApproval(item, approvalId, risk, tool));
      return;
    }
    setBusy(true);
    try {
      const { supervisorApi } = await import('@/services/api');
      if (approve) {
        await supervisorApi.approveExec(
          taskId,
          approvalId,
          confirmHigh || !highRisk,
          secondConfirm || risk === 'critical',
        );
      } else {
        await supervisorApi.rejectExec(taskId, approvalId);
      }
      setDialog(null);
      // 提交成功即锁定该条目的所有按钮，只留结果（T-03）
      onSubmitted(approve ? i18nT('feat_copilot.k_284cc0ba') : i18nT('feat_copilot.k_4c7c52c7'));
      return;
    } catch (e) {
      setNote(i18nT('residual.submitFailed', { v0: (e as Error)?.message || i18nT('export.k_5f76edc5') }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" disabled={busy}
        data-approval-detail={approvalId}
        className="rounded-cw-xs border border-outline-variant/40 px-1.5 text-on-surface-variant hover:border-primary disabled:opacity-50"
        onClick={() => setDialog(_buildExecApproval(item, approvalId, risk, tool))}>
        {i18nT('admin_preprocess.k_4f55ee1e')}
      </button>
      <button type="button" disabled={busy}
        data-approval-approve={approvalId}
        className="rounded-cw-xs border border-primary/40 px-1.5 text-primary hover:bg-primary/10 disabled:opacity-50"
        onClick={() => void submit(true)}>
        {i18nT('feat_copilot.k_3a6e607f')}
      </button>
      <button type="button" disabled={busy}
        data-approval-reject={approvalId}
        className="rounded-cw-xs border border-error/40 px-1.5 text-error hover:bg-error/10 disabled:opacity-50"
        onClick={() => void submit(false)}>
        {i18nT('feat_copilot.k_03e210a6')}
      </button>
      {note && <span className="text-on-surface-variant/80">{note}</span>}
      <ExecPermissionDialog
        approval={dialog}
        busy={busy}
        onApprove={(confirm, second) => { void submit(true, confirm, second); }}
        onReject={() => {
          setDialog(null);
          void submit(false);
        }}
      />
    </>
  );
}

/** 问题条目上的作答入口（选项 + 可选自由文本）。提交走 requirementsApi.answer。 */
function _fmtQuestionLeft(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function QuestionActions({
  questionId, options, allowFreeText, defaultOptionId, deadlineAt, onAnswer, submittedNote, onSubmitted,
}: {
  questionId: string;
  options: { id?: string; label?: string; detail?: string }[];
  allowFreeText: boolean;
  defaultOptionId?: string | null;
  deadlineAt?: number | null;
  onAnswer?: (a: { questionId: string; optionId?: string | null; text?: string | null }) => Promise<void>;
  submittedNote?: string;
  onSubmitted: OnSubmitted;
}) {
  useTranslation();
  const [busy, setBusy] = React.useState(false);
  const [freeText, setFreeText] = React.useState('');
  const [note, setNote] = React.useState('');
  const [now, setNow] = React.useState(() => Date.now());
  // 提交结果按条目 id 存在父组件：本组件重挂载（窗口化 / 折叠）也仍锁定
  const done = !!submittedNote;
  const leftMs = deadlineAt ? deadlineAt * 1000 - now : 0;
  const expired = Boolean(deadlineAt) && leftMs <= 0;

  React.useEffect(() => {
    if (!deadlineAt || done || expired) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadlineAt, done, expired]);

  if (!onAnswer || !questionId) return null;

  const submit = async (optionId?: string | null, text?: string | null) => {
    if (busy || done || expired) return;
    setBusy(true);
    try {
      await onAnswer({ questionId, optionId: optionId ?? null, text: text ?? null });
      // 提交成功即锁定整组按钮，只留结果（T-03）
      onSubmitted(`question:${questionId}`, i18nT('feat_sessionTimeline.k_61215789'));
      return;
    } catch (e) {
      setNote(i18nT('residual.submitFailed', { v0: (e as Error)?.message || i18nT('export.k_5f76edc5') }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5"
      data-testid="session-question-actions">
      {done
        ? <span className="text-on-surface-variant/80">{submittedNote}</span>
        : <>
      {options.map((opt) => {
        const id = asText(opt.id);
        return (
          <button
            key={id || asText(opt.label)}
            type="button"
            disabled={busy || expired}
            data-question-option={id}
            title={asText(opt.detail)}
            className="rounded-cw-xs border border-primary/40 px-2 py-0.5 text-primary hover:bg-primary/10 disabled:opacity-50"
            onClick={() => void submit(id, null)}
          >
            {asText(opt.label) || id}
            {defaultOptionId && defaultOptionId === id && (
              <span className="ml-1 text-on-surface-variant/60">{i18nT('feat_task.k_87ec3379')}</span>
            )}
          </button>
        );
      })}
      {allowFreeText && (
        <>
          <input
            value={freeText}
            onChange={(e) => setFreeText(e.target.value)}
            placeholder={i18nT('feat_sessionTimeline.k_0cf27ac2')}
            data-testid="session-question-free-text"
            className="w-40 rounded-cw-xs border border-outline-variant/40 bg-surface-container px-2 py-0.5 text-caption text-on-surface outline-none focus:border-primary"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && freeText.trim()) {
                void submit(null, freeText.trim());
              }
            }}
          />
          <button
            type="button"
            disabled={busy || expired || !freeText.trim()}
            data-testid="session-question-submit"
            className="rounded-cw-xs border border-outline-variant/40 px-2 py-0.5 text-on-surface-variant hover:bg-surface-container disabled:opacity-50"
            onClick={() => void submit(null, freeText.trim())}
          >
            {i18nT('feat_sessionTimeline.k_09cbc97a')} </button>
        </>
      )}
      {deadlineAt ? (
        <span data-question-countdown={questionId} className="text-on-surface-variant/60" aria-live="polite">
          {expired ? i18nT('feat_task.k_45fd4550') : i18nT('feat_task.k_b56d4690', { v0: _fmtQuestionLeft(leftMs) })}
        </span>
      ) : null}
      </>}
      {note && !done && <span className="text-on-surface-variant/80">{note}</span>}
    </div>
  );
}

function ToolGroupRow({
  group,
  answeredQids,
  onAnswer,
  submitted,
  onSubmitted,
}: {
  group: Extract<ReturnType<typeof groupConsecutiveToolItems>[number], { kind: 'tool-group' }>;
  answeredQids: Set<string>;
  onAnswer?: (a: { questionId: string; optionId?: string | null; text?: string | null }) => Promise<void>;
  submitted: SubmittedMap;
  onSubmitted: OnSubmitted;
}) {
  const [expanded, setExpanded] = React.useState(false);
  return (
    <div
      className="my-1 rounded-cw-xs border border-outline-variant/30 bg-surface-container/60"
      data-testid="session-tool-group"
      data-count={group.items.length}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-1.5 px-2 py-1 text-caption text-on-surface-variant hover:text-on-surface cursor-pointer"
      >
        {expanded ? <ChevronDown className="w-3 h-3 shrink-0" /> : <ChevronRight className="w-3 h-3 shrink-0" />}
        <Wrench className="w-3 h-3 shrink-0 text-on-surface-variant/70" />
        <span className="truncate">
          {i18nT('toolGroup.summary', {
            v0: group.items.length,
            v1: group.toolCount,
            v2: group.subagentCount,
            v3: group.skillCount,
          })}
        </span>
        {group.hasRunning && (
          <span className="ml-auto px-1.5 rounded-cw-full bg-primary/15 text-primary text-[10px] shrink-0">
            {i18nT('toolGroup.running')}
          </span>
        )}
      </button>
      {expanded && (
        <div className="border-t border-outline-variant/20 py-0.5">
          {group.items.map((it) => (
            <Row
              key={it.seq}
              item={it}
              answeredQids={answeredQids}
              onAnswer={onAnswer}
              submitted={submitted}
              onSubmitted={onSubmitted}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Row({
  item, answeredQids, onAnswer, submitted, onSubmitted,
}: {
  item: SessionTimelineItem;
  answeredQids: Set<string>;
  onAnswer?: (a: { questionId: string; optionId?: string | null; text?: string | null }) => Promise<void>;
  submitted: SubmittedMap;
  onSubmitted: OnSubmitted;
}) {
  useTranslation();
  switch (item.type) {
    case 'thinking':
      return <ThinkingRow item={item} />;
    case 'tool':
    case 'skill':
    case 'subagent': {
      const originRaw = asText(item.meta?.event_type);
      const isSkill = item.type === 'skill' || asText(item.meta?.kind) === 'skill';
      const origin = isSkill ? 'skill'
        : item.type === 'subagent' ? 'subagent'
          : originRaw === 'subagent_tool' ? 'subagent' : 'main';
      const label = (asText(item.meta?.skill)
        || asText(item.meta?.tool ?? item.meta?.agent)
        || itemText(item)).replace(/^skill:/, '');
      const status = enumLabel(item.meta?.status ?? item.state, STATUS_CN);
      const ms = typeof item.meta?.duration_ms === 'number' ? item.meta.duration_ms : undefined;
      const errText = asText(item.meta?.error);
      return (
        <div className="flex items-baseline gap-2 px-2 py-0.5 text-caption"
          data-testid="session-item-tool" data-seq={item.seq} data-origin={origin}>
          <Wrench className="h-3 w-3 shrink-0 text-on-surface-variant/60" />
          {isSkill && <span className="shrink-0 rounded-cw-xs bg-primary/15 px-1 text-primary">{i18nT('residual.badgeSkill')}</span>}
          <span className="w-14 shrink-0 text-on-surface-variant/60">
            {ORIGIN_CN[origin] ?? origin}
          </span>
          <span className="w-40 shrink-0 truncate font-mono text-on-surface-variant">{label}</span>
          <span className={item.state === 'failed' ? 'text-error' : 'text-primary'}
            title={status.raw}>{status.label}</span>
          {typeof ms === 'number' && <span className="text-on-surface-variant/60">{ms}ms</span>}
          {errText && <span className="truncate text-error/80">{errText}</span>}
        </div>
      );
    }
    case 'stage':
    case 'degradation': {
      const label = asText(item.meta?.stage ?? item.meta?.kind ?? item.meta?.event_type
        ?? item.type);
      const summary = itemText(item) || asText(item.meta?.message);
      const status = enumLabel(item.meta?.status ?? item.state, STATUS_CN);
      return (
        <div className="flex items-baseline gap-2 px-2 py-0.5 text-caption"
          data-testid="session-item-stage" data-seq={item.seq}>
          <span className={cn(
            'rounded-cw-xs px-1',
            item.type === 'degradation'
              ? 'bg-warning/15 text-warning'
              : 'bg-surface-container text-on-surface-variant',
          )}>
            {item.type === 'degradation' ? '降级' : label}
          </span>
          <span className="text-on-surface-variant/80" title={status.raw}>{status.label}</span>
          {summary && <span className="truncate text-on-surface-variant/70">{summary}</span>}
        </div>
      );
    }
    case 'approval':
      return <ApprovalRow item={item}
        submittedNote={submitted[`approval:${asText(item.meta?.approval_id)}`]}
        onSubmitted={onSubmitted} />;
    case 'question': {
      const obj = itemObject(item);
      const qid = asText(item.meta?.question_id ?? obj.question_id);
      const question = asText(item.meta?.question ?? obj.question) || itemText(item);
      const submittedNote = submitted[`question:${qid}`];
      // 本地提交由 QuestionActions 自己按 id 锁定并留「已提交」；服务端 answer 到达后
      // answeredQids 继续兜底（整组入口让位给「已答」）。
      const answered = qid ? answeredQids.has(qid) : false;
      const options = Array.isArray(obj.options) ? obj.options : [];
      const allowFreeText = obj.allow_free_text === true
        || item.meta?.allow_free_text === true;
      const defaultOptionId = typeof obj.default_option_id === 'string'
        ? obj.default_option_id
        : (typeof item.meta?.default_option_id === 'string' ? item.meta.default_option_id : null);
      const deadlineAt = typeof obj.deadline_at === 'number'
        ? obj.deadline_at
        : (typeof item.meta?.deadline_at === 'number' ? item.meta.deadline_at : null);
      return (
        <div className="px-2 py-1 text-caption" data-testid="session-item-question"
          data-seq={item.seq} data-answered={answered ? '1' : '0'}>
          <div>
            <span className="mr-1 text-warning">{answered ? '已答' : '待答'}</span>
            <span className="text-on-surface">{question}</span>
          </div>
          {/* 条目上直接能拍板：不再逼用户去面板下方的旧问题卡（T3.3） */}
          {!answered && (
            <QuestionActions
              questionId={qid}
              options={options}
              allowFreeText={allowFreeText}
              defaultOptionId={defaultOptionId}
              deadlineAt={deadlineAt}
              onAnswer={onAnswer}
              submittedNote={submittedNote}
              onSubmitted={onSubmitted}
            />
          )}
        </div>
      );
    }
    case 'answer': {
      const text = itemText(item);
      return (
        <div className="px-2 py-0.5 text-caption" data-testid="session-item-answer"
          data-seq={item.seq}>
          <span className="mr-1 text-primary">{i18nT('residual.badgeAnswered')}</span>
          <span className="text-on-surface-variant/80">{text}</span>
        </div>
      );
    }
    case 'artifact': {
      const path = typeof item.meta?.path === 'string' ? item.meta.path : '';
      const label = asText(item.meta?.title ?? item.meta?.artifact) || itemText(item);
      // v2（F05）：doc_write 投影带 run_id/seq 时给出归属，便于按 run 回查报告
      const runId = typeof item.meta?.run_id === 'string' ? item.meta.run_id : '';
      const reportSeq = typeof item.meta?.seq === 'number' ? item.meta.seq : undefined;
      return (
        <div className="flex items-baseline gap-2 px-2 py-0.5 text-caption"
          data-testid="session-item-artifact" data-seq={item.seq}>
          <span className="rounded-cw-xs bg-surface-container px-1 text-on-surface-variant">{i18nT('residual.badgeArtifact')}</span>
          {path ? (
            // 直接点击 → 应用内新开标签；Ctrl/⌘+点击 → 系统默认程序打开
            <button type="button"
              title="点击在应用内打开；Ctrl/⌘+点击用系统默认程序打开"
              data-artifact-path={path}
              className="max-w-full truncate text-on-surface underline decoration-dotted hover:text-primary"
              onClick={(e) => { void handleArtifactClick(e, path); }}>
              {label || path.split(/[\\/]/).pop()}
            </button>
          ) : <span className="text-on-surface">{label}</span>}
          {path && (
            <span className="max-w-[45%] truncate font-mono text-caption text-on-surface-variant/50"
              title={path}>
              {path.split(/[\\/]/).slice(-2).join('/')}
            </span>
          )}
          {(runId || reportSeq) && (
            <span className="shrink-0 text-caption text-on-surface-variant/50" data-testid="artifact-run">
              {reportSeq ? `#${reportSeq}` : ''}
              {runId ? ` · run ${runId.slice(0, 8)}` : ''}
            </span>
          )}
        </div>
      );
    }
    default: {
      // M1-FE-3：预览框选批注状态/回执卡（支持点击一键跳帧核验）
      const evType = asText(item.meta?.event_type) || item.type;
      if (evType === 'visual_comment_status' || evType === 'comment_receipt') {
        const cid = asText(item.meta?.comment_id);
        const statusRaw = asText(item.meta?.status) || 'resolving';
        const sceneId = asText(item.meta?.scene_id);
        const tc = asText(item.meta?.timecode);
        const timeSec = typeof item.meta?.time_sec === 'number' ? item.meta.time_sec : null;
        const note = asText(item.meta?.resolution_note) || itemText(item);
        const commentTxt = asText(item.meta?.comment);
        const badgeCls = statusRaw === 'resolved'
          ? 'bg-primary/15 text-primary'
          : statusRaw === 'needs_user_input'
            ? 'bg-warning/15 text-warning'
            : 'bg-surface-container-high text-on-surface-variant';
        return (
          <div
            className="mx-2 my-1 rounded-cw-sm border border-outline-variant/30 bg-surface-container px-2.5 py-1.5 text-caption space-y-1"
            data-testid="session-item-comment-receipt"
            data-seq={item.seq}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={cn('rounded-cw-xs px-1.5 py-0.5 text-[10px] font-medium', badgeCls)}>
                {statusRaw === 'resolved'
                  ? i18nT('visualComment.statusResolved')
                  : statusRaw === 'needs_user_input'
                    ? i18nT('visualComment.statusNeedsInput')
                    : i18nT('visualComment.statusResolving')}
              </span>
              {sceneId && (
                <span className="rounded bg-primary/10 px-1 font-mono text-[10px] text-primary">
                  {sceneId}
                </span>
              )}
              {timeSec !== null && (
                <button
                  type="button"
                  onClick={() => {
                    usePreviewStore.getState().setPlaying(false);
                    usePreviewStore.getState().setCurrentTime(timeSec);
                    if (cid) useVisualCommentStore.getState().setHighlightedCommentId(cid);
                  }}
                  className="font-mono text-[10px] text-primary underline decoration-dotted hover:opacity-80 cursor-pointer"
                >
                  {tc || `${timeSec.toFixed(1)}s`}
                </button>
              )}
            </div>
            {commentTxt && <p className="text-on-surface break-words">{commentTxt}</p>}
            {note && <p className="text-on-surface-variant break-words">{note}</p>}
          </div>
        );
      }

      // M3-FE-2 / M4-FE-1：成片交付摘要卡（挂载到聊天流）
      const summaryRaw = item.meta?.delivery_summary ?? (evType === 'delivery_summary' ? itemObject(item) : null);
      if (summaryRaw && typeof summaryRaw === 'object' && Array.isArray((summaryRaw as DeliverySummaryData).scenes)) {
        return (
          <div className="mx-2 my-1" data-testid="session-item-delivery-summary" data-seq={item.seq}>
            <DeliverySummaryCard data={summaryRaw as DeliverySummaryData} />
          </div>
        );
      }

      // content / report / plan 之外的兜底：宁可平铺，也不要"条目消失"
      const text = itemText(item);
      const type = enumLabel(item.type, TYPE_CN);
      return (
        <div className="px-2 py-0.5 text-caption text-on-surface-variant/70"
          data-testid="session-item-log" data-seq={item.seq} data-type={item.type}>
          <span className="mr-1 font-mono" title={type.raw}>{type.label}</span>
          {text}
        </div>
      );
    }
  }
}

const LINK_CN: Record<SessionLinkState, string> = {
  idle: '',
  get loading() { return i18nT('feat_sessionTimeline.k_915d375a'); },
  live: '',
  get retry() { return i18nT('feat_sessionTimeline.k_90fd6882'); },
  get stalled() { return i18nT('feat_sessionTimeline.linkStalled'); },
  get down() { return i18nT('feat_sessionTimeline.k_f7745630'); },
};

/** 四支空态：把"同步中 / 旧会话已迁移 / 真没记录 / 接口坏了"分开说（T2） */
function EmptyState({
  link, error, backfilled, onRetry,
}: {
  link: SessionLinkState; error: string; backfilled: number; onRetry: () => void;
}) {
  useTranslation();
  // 1) 还在同步 / 重连中：绝不能落到"这个会话还没有记录"（T-06）
  if (link === 'retry') {
    return <span data-empty="retry">{i18nT('feat_sessionTimeline.k_e61ce5d8')}</span>;
  }
  if (link === 'stalled') {
    return (
      <span data-empty="stalled">
        {i18nT('feat_sessionTimeline.emptyStalled')}
        <button type="button" className="ml-1 text-primary underline cursor-pointer"
          data-testid="session-timeline-retry" onClick={onRetry}>
          {i18nT('common.retry')}
        </button>
      </span>
    );
  }
  if (link === 'loading' || link === 'idle') {
    return <span data-empty="loading">{i18nT('feat_sessionTimeline.k_3bfd112e')}</span>;
  }
  // 2) 接口/实时流坏了——必须说清楚，不能说是"没有内容"
  if (link === 'down') {
    return (
      <span data-empty="error">
        {i18nT('feat_sessionTimeline.k_6c9cdd96')}{error ? `（${error}）` : ''}，
        <button type="button" className="ml-1 text-primary underline"
          data-testid="session-timeline-retry" onClick={onRetry}>
          {i18nT('common.retry')} </button>
      </span>
    );
  }
  // 3) 旧会话刚被迁移：说出"迁了多少、更早的为什么没有"
  if (backfilled > 0) {
    return (
      <span data-empty="backfilled">
        {i18nT('feat_sessionTimeline.k_e61cc902')} {backfilled} {i18nT('feat_sessionTimeline.k_98e3b3ef')} </span>
    );
  }
  // 4) 真没记录
  return <span data-empty="empty">{i18nT('feat_sessionTimeline.k_83028dff')}</span>;
}

export interface SessionTimelineProps {
  sessionId: string;
  className?: string;
  /** 正文条目（`content`）的渲染：用户气泡/助手 Markdown 都由调用方决定 */
  renderContent?: (item: SessionTimelineItem) => React.ReactNode;
  /** 创意简报卡（`report`） */
  renderReport?: (item: SessionTimelineItem) => React.ReactNode;
  /** 规划书卡（`plan`） */
  renderPlan?: (item: SessionTimelineItem) => React.ReactNode;
  /** 本轮是否在跑（决定是否显示忙碌行） */
  busy?: boolean;
  /** 忙碌行文案（"正在思考…"/"正在生成制作规划书…"） */
  busyLabel?: string;
  /** 思考能力说明（模型不提供 / 流式回退）：只在没有 thinking 条目时显示 */
  reasoningNote?: string;
  /** 问题条目上的作答回调 */
  onAnswerQuestion?: (
    a: { questionId: string; optionId?: string | null; text?: string | null },
  ) => Promise<void>;
  /** WP-0.3 (D4)：本地失败/中止条目上的「重试」回调 */
  onRetryMessage?: (message: string) => void;
}

export function SessionTimeline({
  sessionId, className, renderContent, renderReport, renderPlan,
  busy, busyLabel, reasoningNote, onAnswerQuestion, onRetryMessage,
}: SessionTimelineProps) {
  useTranslation();
  useSessionTimeline(sessionId);
  const retry = useRetrySessionTimeline(sessionId);
  const bucket = useSessionTimelineStore((s) => s.bySession[sessionId] ?? EMPTY_BUCKET);
  const orderedSeqs = useSessionTimelineStore((s) => s.orderedSeqs?.[sessionId]);
  const link = useSessionTimelineStore((s) => s.link[sessionId] ?? 'idle');
  const retryCount = useSessionTimelineStore((s) => s.retryCount?.[sessionId] ?? 0);
  const error = useSessionTimelineStore((s) => s.lastError[sessionId] ?? '');
  const backfilled = useSessionTimelineStore((s) => s.backfilled[sessionId] ?? 0);
  const hasMore = useSessionTimelineStore((s) => s.hasMore[sessionId] ?? false);
  const localNotices = useSessionTimelineStore((s) => s.localNotices?.[sessionId]);
  const dismissLocalNotice = useSessionTimelineStore((s) => s.dismissLocalNotice);
  const noticeList = localNotices ?? [];
  const items = React.useMemo(() => itemsOf(bucket, orderedSeqs), [bucket, orderedSeqs]);
  // 哪些问题已经被答过：看有没有同 question_id 的 answer 条目（服务端写的，不靠本地状态）
  const answeredQids = React.useMemo(() => {
    const set = new Set<string>();
    for (const i of items) {
      if (i.type !== 'answer') continue;
      const qid = asText(i.meta?.question_id);
      if (qid) set.add(qid);
    }
    return set;
  }, [items]);

  // T-02：同一条流式条目（thinking delta 合并）长度不变，但内容会一直长；
  // 用最后一条的"seq + 状态 + 长度 + 文本尾段"做指纹，内容变化也触发跟随。
  const lastFingerprint = React.useMemo(() => {
    const last = items[items.length - 1];
    if (!last) return '';
    const text = itemText(last);
    return `${last.seq}:${last.state}:${text.length}:${text.slice(-64)}`;
  }, [items]);

  const [visible, setVisible] = React.useState(WINDOW);
  const [loadingOlder, setLoadingOlder] = React.useState(false);
  // T-03：按条目 id 记提交结果，成功后立即锁定；服务端 answer 到达由 answeredQids 兜底
  const [submitted, setSubmitted] = React.useState<SubmittedMap>({});
  const onSubmitted = React.useCallback<OnSubmitted>((id, note) => {
    setSubmitted((prev) => (prev[id] ? prev : { ...prev, [id]: note }));
  }, []);
  const scrollerRef = React.useRef<HTMLDivElement | null>(null);
  const stickBottom = React.useRef(true);
  const [showJumpBottom, setShowJumpBottom] = React.useState(false);
  // T-01：同步 in-flight ref（state 的 loadingOlder 是异步的，挡不住同一批 scroll 事件）
  const earlierInFlight = React.useRef(false);
  const prependAnchor = React.useRef<{ height: number; top: number; headSeq: number } | null>(null);

  const shown = React.useMemo(
    () => items.slice(Math.max(0, items.length - visible)),
    [items, visible],
  );
  const hidden = items.length - shown.length;
  // S13：锚定当前可见窗口的首条 seq（而非全桶首条），确保展开本地隐藏项与拉取远端历史都能准确补偿 scrollTop
  const shownHeadSeq = shown.length ? shown[0].seq : 0;
  const atCap = items.length >= MAX_ITEMS_PER_SESSION;

  // 跟随最新：用户本来就在底部（或首屏）时滚到底；主动上滑看历史时不打扰
  React.useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !stickBottom.current) return;
    el.scrollTop = el.scrollHeight;
  }, [items.length, visible, lastFingerprint]);

  // T-01 + S13：历史记录插到顶部（无论来自本地展开还是远端分页）后，用 scrollHeight 差值把 scrollTop 补回去
  React.useLayoutEffect(() => {
    const anchor = prependAnchor.current;
    if (!anchor || shownHeadSeq === anchor.headSeq) return;
    const el = scrollerRef.current;
    prependAnchor.current = null;
    if (!el) return;
    const delta = el.scrollHeight - anchor.height;
    if (delta > 0) el.scrollTop = anchor.top + delta;
  }, [shownHeadSeq, visible, items.length]);

  const requestEarlier = React.useCallback(() => {
    // S13：已达本地缓存上限时停止继续网络分页，避免「拉回最老 → capBucket 立即淘汰」死循环
    if (earlierInFlight.current || !hasMore || atCap) return;
    earlierInFlight.current = true;
    const el = scrollerRef.current;
    if (el) {
      prependAnchor.current = {
        height: el.scrollHeight, top: el.scrollTop, headSeq: shownHeadSeq,
      };
    }
    setLoadingOlder(true);
    void loadEarlier(sessionId)
      .then((added) => {
        // 服务端没有更早记录（或全是重复条目）时别把锚点留到下一次无关的追加
        if (!added) prependAnchor.current = null;
      })
      .finally(() => {
        earlierInFlight.current = false;
        setLoadingOlder(false);
      });
  }, [hasMore, atCap, shownHeadSeq, sessionId]);

  const onScroll = React.useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distFromBottom <= 32;
    stickBottom.current = atBottom;
    setShowJumpBottom(!atBottom && el.scrollHeight > el.clientHeight + 80);
    if (el.scrollTop > 24) return;
    // 优先展开本地窗口；本地全部展示完毕后再向网络请求 loadEarlier
    if (visible < items.length) {
      prependAnchor.current = { height: el.scrollHeight, top: el.scrollTop, headSeq: shownHeadSeq };
      setVisible((v) => (v < 4000 ? v + WINDOW : v));
      return;
    }
    requestEarlier();
  }, [requestEarlier, visible, items.length, shownHeadSeq]);

  if (!items.length && noticeList.length === 0) {
    return (
      <div className={cn('px-3 py-6 text-center text-caption text-on-surface-variant/60', className)}
        data-testid="session-timeline-empty">
        <EmptyState link={link} error={error} backfilled={backfilled} onRetry={retry} />
      </div>
    );
  }

  const jumpToBottom = () => {
    const el = scrollerRef.current;
    stickBottom.current = true;
    setShowJumpBottom(false);
    if (el) el.scrollTop = el.scrollHeight;
  };

  return (
    <div className={cn('relative h-full min-h-0 flex flex-col', className)}>
      <LiveStreamBanner
        link={link}
        running={Boolean(busy)}
        retryCount={retryCount}
        error={error}
        onReconnect={retry}
      />
      <div
        ref={scrollerRef}
        onScroll={onScroll}
        className="h-full min-h-0 flex-1 overflow-y-auto text-body-sm"
        data-testid="session-timeline"
        data-total={items.length}
        data-rendered={shown.length}
        data-latest-seq={items[items.length - 1]?.seq ?? 0}
      >
        {LINK_CN[link] && (
          <div className="sr-only" data-testid="session-timeline-link">{LINK_CN[link]}</div>
        )}
      {(hidden > 0 || (hasMore && !atCap)) && (
        <button
          type="button"
          data-testid="session-load-earlier"
          className="mb-1 px-2 text-caption text-primary hover:underline cursor-pointer"
          onClick={() => {
            if (hidden > 0) {
              const el = scrollerRef.current;
              if (el) {
                prependAnchor.current = { height: el.scrollHeight, top: el.scrollTop, headSeq: shownHeadSeq };
              }
              setVisible((v) => v + WINDOW);
              return;
            }
            requestEarlier();
          }}
        >
          {loadingOlder ? i18nT('common.loading')
            : hidden <= 0 ? i18nT('feat_sessionTimeline.k_6b97a808')
              : i18nT('residual.loadEarlierHidden', { v0: hidden, v1: hasMore ? i18nT('feat_sessionTimeline.k_402f4f6c') : '' })}
        </button>
      )}
      {groupConsecutiveToolItems(shown, 3).map((entry) => {
        if (entry.kind === 'tool-group') {
          return (
            <ToolGroupRow
              key={`${sessionId}:${entry.id}`}
              group={entry}
              answeredQids={answeredQids}
              onAnswer={onAnswerQuestion}
              submitted={submitted}
              onSubmitted={onSubmitted}
            />
          );
        }
        const item = entry.item;
        const key = `${sessionId}:${item.seq}`;
        if (item.type === 'content' && renderContent) {
          return <React.Fragment key={key}>{renderContent(item)}</React.Fragment>;
        }
        // 调用方可能对同类型条目"认不出来"（例如内核汇报卡 vs 创意简报）→ 返回空，
        // 这时必须落回默认渲染，不能把条目吞掉。
        if (item.type === 'report' && renderReport) {
          const custom = renderReport(item);
          if (custom) return <React.Fragment key={key}>{custom}</React.Fragment>;
        }
        if (item.type === 'plan' && renderPlan) {
          const custom = renderPlan(item);
          if (custom) return <React.Fragment key={key}>{custom}</React.Fragment>;
        }
        if (item.type === 'report' || item.type === 'plan') {
          // 默认视图：简报/规划书给摘要卡，内核汇报给 bullets —— 绝不静默丢失
          const obj = itemObject(item);
          const title = asText(item.meta?.title ?? obj.title);
          const bullets = textList(obj.bullets ?? item.meta?.bullets);
          return (
            <div key={key} className="px-2 py-1" data-testid={`session-item-${item.type}`}
              data-seq={item.seq}>
              <div className="text-caption text-on-surface-variant/70">
                {item.type === 'report'
                  ? (isBriefItem(item) ? i18nT('feat_agent.k_64d2e094') : i18nT('feat_sessionTimeline.k_fed60f91'))
                  : i18nT('feat_sessionTimeline.k_a9f4339a')}
                {item.type === 'plan' && typeof item.meta?.scene_count === 'number'
                  ? i18nT('feat_sessionTimeline.k_4df649c2', { v0: item.meta.scene_count }) : ''}
              </div>
              {title && <div className="text-body-sm text-on-surface">{title}</div>}
              {bullets.length > 0 && (
                <ul className="mt-0.5 list-disc pl-4 text-caption text-on-surface-variant">
                  {bullets.map((b, i) => <li key={`${item.seq}-b${i}`}>{b}</li>)}
                </ul>
              )}
            </div>
          );
        }
        return (
          <div key={key}>
            <Row item={item} answeredQids={answeredQids} onAnswer={onAnswerQuestion}
              submitted={submitted} onSubmitted={onSubmitted} />
            <StateBadge item={item} />
          </div>
        );
      })}
      {/* 忙碌行：用户发出去到首个条目到达之间不能毫无反应（T3.1）。
          只在"本轮还没有流式条目"时出现，避免和真实的思考/正文条目重复。 */}
      {/* WP-0.3 (S1/D4)：统一时间线模式下呈现客户端错误、停止提示、编辑与上传回执 */}
      {noticeList.length > 0 && (
        <div className="space-y-1.5 px-2 py-1" data-testid="session-local-notices">
          {noticeList.map((n) => (
            <div
              key={n.id}
              data-testid="session-local-notice"
              data-notice-kind={n.kind}
              className={cn(
                "flex items-start gap-2 rounded-cw-sm border px-2.5 py-2 text-caption leading-relaxed",
                n.kind === "error"
                  ? "border-error/40 bg-error/10 text-error"
                  : n.kind === "stopped"
                    ? "border-warning/40 bg-warning/10 text-warning"
                    : "border-outline-variant/40 bg-surface-container text-on-surface",
              )}
            >
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{asText(n.text)}</span>
              {n.retryMessage && onRetryMessage && (
                <button
                  type="button"
                  onClick={() => {
                    dismissLocalNotice(sessionId, n.id);
                    onRetryMessage(n.retryMessage!);
                  }}
                  className="shrink-0 rounded-cw-xs border border-current/40 px-1.5 py-0.5 text-[11px] hover:bg-current/10 cursor-pointer"
                >
                  {i18nT("common.retry")}
                </button>
              )}
              <button
                type="button"
                aria-label={i18nT("common.close")}
                onClick={() => dismissLocalNotice(sessionId, n.id)}
                className="shrink-0 opacity-60 hover:opacity-100 cursor-pointer"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      {busy && !items.some((i) => i.state === 'streaming') && (
        <div className="flex items-center gap-2 px-2 py-1 text-caption text-on-surface-variant"
          data-testid="session-busy-row">
          <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-primary" />
          <span>{busyLabel || i18nT('feat_sessionTimeline.k_ce9fd54c')}</span>
          {reasoningNote && (
            <span className="text-on-surface-variant/60"
              data-testid="session-reasoning-note">· {reasoningNote}</span>
          )}
        </div>
      )}
      </div>
      {showJumpBottom && (
        <button
          type="button"
          data-testid="session-jump-bottom"
          onClick={jumpToBottom}
          className="absolute bottom-3 right-3 z-10 rounded-full border border-primary/40 bg-surface-container-high/95 px-2.5 py-1 text-caption text-primary shadow-md hover:bg-primary hover:text-on-primary cursor-pointer"
        >
          {i18nT('feat_sessionTimeline.jumpToBottom')}
        </button>
      )}
    </div>
  );
}





