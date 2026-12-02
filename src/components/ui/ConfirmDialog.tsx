/**
 * ConfirmDialog — 统一应用内安全确认弹窗（替代阻塞式原生 window.confirm）。
 *
 * - 挂载于 Z_SECURITY 层级；
 * - 接入 useModalKeybindingGuard 防止穿透编辑器快捷键；
 * - 支持 Escape 键与遮罩点击取消；
 * - 具备完整 ARIA 角色（role="dialog" / aria-modal="true"）。
 */
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Z_SECURITY } from './zIndex';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  detail?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  secondaryLabel?: string;
  variant?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onSecondary?: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  detail,
  confirmLabel,
  cancelLabel,
  secondaryLabel,
  variant = 'primary',
  busy = false,
  onConfirm,
  onSecondary,
  onCancel,
}: ConfirmDialogProps) {
  useTranslation();
  useModalKeybindingGuard(open);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const content = (
    <div
      className="fixed inset-0 flex items-center justify-center bg-black/60 backdrop-blur-[1px] p-4"
      style={{ zIndex: Z_SECURITY }}
      onClick={() => { if (!busy) onCancel(); }}
      data-testid="confirm-dialog-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        onClick={(e) => e.stopPropagation()}
        data-testid="confirm-dialog"
        className="w-full max-w-md rounded-cw-md border border-outline-variant/40 bg-surface-container-high shadow-2xl overflow-hidden"
      >
        <div className="flex items-start gap-2.5 px-4 pt-4 pb-2">
          {variant === 'danger' && (
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-cw-full bg-error/15 text-error">
              <AlertTriangle className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h3 id="confirm-dialog-title" className="text-body font-semibold text-on-surface">
              {title}
            </h3>
            {description && (
              <div className="mt-1 text-body-sm text-on-surface-variant leading-relaxed">
                {description}
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={i18nT('common.cancel')}
            className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {detail && (
          <div className="mx-4 mt-2 rounded-cw-xs border border-outline-variant/30 bg-surface px-3 py-2 text-caption font-mono text-on-surface-variant break-all">
            {detail}
          </div>
        )}

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-outline-variant/25 bg-surface-container/60 px-4 py-3">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-testid="confirm-dialog-cancel">
            {cancelLabel ?? i18nT('common.cancel')}
          </Button>
          {secondaryLabel && onSecondary && (
            <Button size="sm" variant="outline" disabled={busy} onClick={onSecondary}>
              {secondaryLabel}
            </Button>
          )}
          <Button
            size="sm"
            variant={variant === 'danger' ? 'destructive' : 'default'}
            disabled={busy}
            onClick={onConfirm}
            className={cn(variant === 'danger' && 'bg-error text-white hover:bg-error/90')}
            data-testid="confirm-dialog-confirm"
          >
            {confirmLabel ?? i18nT('common.confirm')}
          </Button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}
