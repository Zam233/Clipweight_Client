/**
 * 任务控制条（路线 C / C4 / Q6）。
 *
 * Q6 已裁定：**逐 Step 确认只用于 dangerous 档**，所以这里的插话框默认收起，
 * 不打断用户。暂停/继续/取消始终可见（长任务里"停一下"是最常见需求）。
 *
 * PRD B11（2026-10-29 / G8）：状态与动作收敛到一张 `STATUS_ACTIONS` 表。
 * 之前是散在 JSX 里的 `status === 'x'` 判断，加一个状态就要改三处，
 * 而且「后端终态（unknown_terminal）」当时没人处理——按钮会出现不该出现的「继续」。
 */
import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { MessageSquarePlus, Pause, Play, X, Eye } from 'lucide-react';

import { Button } from '@/components/ui';
import type { TaskStatus } from '@/types/task';

interface Props {
  status: TaskStatus;
  busy?: boolean;
  onPause?: () => void;
  onResume?: () => void;
  onCancel?: () => void;
  onInject?: (text: string) => void;
  /** 终态时「查看结果」的入口（跳到产物/结论，不重新跑） */
  onViewResult?: () => void;
}

interface StatusAction {
  label: string;
  hint: string;
  pause?: boolean;
  resume?: boolean;
  cancel?: boolean;
  view?: boolean;
  inject?: boolean;
}

/** 单一事实源：每个状态能做什么、旁边那句人话是什么意思。 */
export const STATUS_ACTIONS: Record<TaskStatus, StatusAction> = {
  pending: {
    get label() { return i18nT('feat_task.k_5349eb3e'); }, get hint() { return i18nT('feat_task.k_2c531afa'); },
    resume: true, cancel: true, inject: true,
  },
  planning: {
    get label() { return i18nT('feat_task.k_b5bfd7d1'); }, get hint() { return i18nT('feat_task.k_f1f9e21c'); }, pause: true, cancel: true,
  },
  running: {
    get label() { return i18nT('feat_task.k_1f425b6b'); }, get hint() { return i18nT('feat_task.k_9ac43b57'); }, pause: true, cancel: true, inject: true,
  },
  paused: {
    get label() { return i18nT('feat_task.k_fcbae46b'); }, get hint() { return i18nT('feat_task.k_8d1afdad'); }, resume: true, cancel: true, inject: true,
  },
  waiting_user: {
    get label() { return i18nT('feat_task.k_e17ee89c'); },
    get hint() { return i18nT('feat_task.k_a5ec8df0'); },
    cancel: true,
  },
  done: {
    get label() { return i18nT('admin_learning.k_e99b48a2'); }, get hint() { return i18nT('feat_task.k_f8c87121'); }, view: true,
  },
  failed: {
    get label() { return i18nT('feat_task.k_b61b08ae'); }, get hint() { return i18nT('feat_task.k_3b57b8f6'); }, view: true,
  },
  cancelled: {
    get label() { return i18nT('export.k_a5ffdc95'); },
    get hint() { return i18nT('feat_task.k_0631ada7'); },
    resume: true, view: true,
  },
  // devplan 2026-11-02（用户裁定 3）：撞上限但已交付收尾报告。
  // 按钮只给「查看结果」——不给继续/取消/插话，因为任务已经真的停了；
  // 要接着做必须回需求页说一句，走续跑建新任务（黑板与 Goal 会继承）。
  capped: {
    get label() { return i18nT('feat_task.k_0431e1c0'); },
    hint: '跑满了运行上限，已按要求交付收尾报告；这不是"全部完成"，可以看结果，'
      + '要接着做请在需求对话里说一句（会新建任务并继承上一轮上下文）',
    view: true,
  },
  unknown_terminal: {
    get label() { return i18nT('feat_task.k_457b9511'); }, get hint() { return i18nT('feat_task.k_a8971732'); },
    view: true,
  },
};

export function TaskToolbar({
  status, busy, onPause, onResume, onCancel, onInject, onViewResult,
}: Props) {
  useTranslation();
  const [text, setText] = useState('');
  const action = STATUS_ACTIONS[status] ?? STATUS_ACTIONS.pending;
  const terminal = !action.pause && !action.resume && !action.inject && action.view === true;

  const resumeLabel = status === 'paused' || status === 'cancelled' ? i18nT('feat_supervisor.k_1fc1afc5') : i18nT('feat_task.k_79cc871c');

  return (
    <div className="space-y-2" data-testid="task-toolbar" data-status={status}>
      <div className="flex items-center gap-2">
        <span className="sr-only">{i18nT('feat_task.k_b7d4128d')}</span>
        <span className="text-caption text-on-surface-variant">{action.label}</span>
        {action.pause && (
          <Button size="sm" variant="outline" onClick={onPause} disabled={busy}>
            <Pause className="w-3.5 h-3.5 mr-1" /> {i18nT('admin_mgPreview.k_130448bc')} </Button>
        )}
        {action.resume && (
          <Button size="sm" onClick={onResume} disabled={busy}>
            <Play className="w-3.5 h-3.5 mr-1" /> {resumeLabel}
          </Button>
        )}
        {action.view && onViewResult && (
          <Button size="sm" variant="outline" onClick={onViewResult} disabled={busy}>
            <Eye className="w-3.5 h-3.5 mr-1" /> {i18nT('feat_task.k_0ef38438')} </Button>
        )}
        {action.cancel && (
          <Button size="sm" variant="outline" onClick={onCancel} disabled={busy}>
            <X className="w-3.5 h-3.5 mr-1" /> {i18nT('common.cancel')} </Button>
        )}
        <span className="text-caption text-on-surface-variant" data-testid="task-status-hint">
          {action.hint}
        </span>
      </div>

      {action.inject && !terminal && (
        <div className="flex items-center gap-2">
          <input
            className="flex-1 bg-surface-container rounded-cw-sm px-2.5 py-1.5 text-caption text-on-surface outline-none border border-outline-variant/30 focus:border-primary"
            placeholder={i18nT('feat_task.k_d2267ccd')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={i18nT('feat_task.k_704e534d')}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={!text.trim() || busy}
            onClick={() => {
              if (!text.trim()) return;
              onInject?.(text.trim());
              setText('');
            }}
          >
            <MessageSquarePlus className="w-3.5 h-3.5 mr-1" /> {i18nT('feat_task.k_90de0b5d')} </Button>
        </div>
      )}
    </div>
  );
}
