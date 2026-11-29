/**
 * 任务控制条（路线 C / C4 / Q6 / WP-1.4）。
 *
 * WP-1.4 升级：
 * - 展示 `injectedText` 插话成功回执；
 * - 为暂停/继续/取消/插话接入独立 `actionBusy` 防连点；
 * - 插话输入框支持 `Enter` 提交（忽略中文输入法组词）。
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
  injectedText?: string;
  onPause?: () => void | Promise<void>;
  onResume?: () => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
  onInject?: (text: string) => void | Promise<void>;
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
  capped: {
    get label() { return i18nT('feat_task.k_0431e1c0'); },
    get hint() { return i18nT('residual.cappedHint'); },
    view: true,
  },
  unknown_terminal: {
    get label() { return i18nT('feat_task.k_457b9511'); }, get hint() { return i18nT('feat_task.k_a8971732'); },
    view: true,
  },
};

export function TaskToolbar({
  status, busy, injectedText, onPause, onResume, onCancel, onInject, onViewResult,
}: Props) {
  useTranslation();
  const [text, setText] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const action = STATUS_ACTIONS[status] ?? STATUS_ACTIONS.pending;
  const terminal = !action.pause && !action.resume && !action.inject && action.view === true;
  const disabled = Boolean(busy || actionBusy);

  const resumeLabel = status === 'paused' || status === 'cancelled'
    ? i18nT('feat_supervisor.k_1fc1afc5')
    : i18nT('feat_task.k_79cc871c');

  const runAction = (fn?: () => void | Promise<void>) => {
    if (!fn || disabled) return;
    const res = fn();
    if (res && typeof (res as PromiseLike<unknown>).then === 'function') {
      setActionBusy(true);
      void Promise.resolve(res).finally(() => setActionBusy(false));
    }
  };

  const submitInject = () => {
    const trimmed = text.trim();
    if (!trimmed || disabled || !onInject) return;
    setText('');
    void runAction(() => onInject(trimmed));
  };

  return (
    <div className="space-y-2" data-testid="task-toolbar" data-status={status}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="sr-only">{i18nT('feat_task.k_b7d4128d')}</span>
        <span className="text-caption text-on-surface-variant">{action.label}</span>
        {action.pause && (
          <Button size="sm" variant="outline" onClick={() => void runAction(onPause)} disabled={disabled}>
            <Pause className="w-3.5 h-3.5 mr-1" /> {i18nT('admin_mgPreview.k_130448bc')}
          </Button>
        )}
        {action.resume && (
          <Button size="sm" onClick={() => void runAction(onResume)} disabled={disabled}>
            <Play className="w-3.5 h-3.5 mr-1" /> {resumeLabel}
          </Button>
        )}
        {action.view && onViewResult && (
          <Button size="sm" variant="outline" onClick={onViewResult} disabled={disabled}>
            <Eye className="w-3.5 h-3.5 mr-1" /> {i18nT('feat_task.k_0ef38438')}
          </Button>
        )}
        {action.cancel && (
          <Button size="sm" variant="outline" onClick={() => void runAction(onCancel)} disabled={disabled}>
            <X className="w-3.5 h-3.5 mr-1" /> {i18nT('common.cancel')}
          </Button>
        )}
        <span className="text-caption text-on-surface-variant" data-testid="task-status-hint">
          {action.hint}
        </span>
      </div>

      {action.inject && !terminal && (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <input
              className="flex-1 bg-surface-container rounded-cw-sm px-2.5 py-1.5 text-caption text-on-surface outline-none border border-outline-variant/30 focus:border-primary"
              placeholder={i18nT('feat_task.k_d2267ccd')}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submitInject();
                }
              }}
              aria-label={i18nT('feat_task.k_704e534d')}
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={!text.trim() || disabled}
              onClick={submitInject}
            >
              <MessageSquarePlus className="w-3.5 h-3.5 mr-1" /> {i18nT('feat_task.k_90de0b5d')}
            </Button>
          </div>
          {injectedText && (
            <p className="text-caption text-primary/90 truncate" data-testid="task-injected-receipt">
              {i18nT('feat_task.injectedReceipt', { v0: injectedText })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
