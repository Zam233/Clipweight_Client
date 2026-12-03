import { useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';
import { Z_CLASS } from './zIndex';

export interface AnchoredPortalProps {
  open: boolean;
  onClose: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
  align?: 'left' | 'right';
  width?: number;
  estimatedHeight?: number;
  guardKeybindings?: boolean;
  scrimTestId?: string;
  role?: string;
  ariaLabel?: string;
  testId?: string;
  className?: string;
  children: ReactNode;
}

/**
 * AnchoredPortal — 脱离父容器 overflow 裁切的锚点弹层（WP-0.2）。
 *
 * 解决 `HistoryPanel` 在 `EditorToolbar(overflow-x-auto)` 内被裁切、以及时间线弹层
 * 在 `TimelinePanel(overflow-hidden)` 高度不足时被裁切的问题；自动做视口边缘钳制、
 * 支持 Escape 关闭与单键快捷键锁。
 */
export function AnchoredPortal({
  open,
  onClose,
  anchorRef,
  align = 'left',
  width = 280,
  estimatedHeight = 320,
  guardKeybindings = true,
  scrimTestId,
  role = 'dialog',
  ariaLabel,
  testId,
  className,
  children,
}: AnchoredPortalProps) {
  useModalKeybindingGuard(open && guardKeybindings);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 12, top: 56 });

  useLayoutEffect(() => {
    if (!open) return;
    const compute = () => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const rect = anchorRef?.current?.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0 && rect.top === 0 && rect.left === 0)) {
        setPos({
          left: Math.max(8, Math.min(vw - width - 8, align === 'right' ? vw - width - 16 : 16)),
          top: 56,
        });
        return;
      }
      const rawLeft = align === 'right' ? rect.right - width : rect.left;
      const left = Math.max(8, Math.min(rawLeft, vw - width - 8));
      const spaceBelow = vh - rect.bottom - 8;
      const top = spaceBelow >= Math.min(estimatedHeight, 180) || rect.top < 160
        ? Math.min(rect.bottom + 6, Math.max(8, vh - 120))
        : Math.max(8, rect.top - estimatedHeight - 6);
      setPos({ left, top });
    };
    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open, anchorRef, align, width, estimatedHeight]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div
        className={cn('fixed inset-0', Z_CLASS.popoverScrim)}
        onClick={onClose}
        data-testid={scrimTestId}
      />
      <div
        role={role}
        aria-label={ariaLabel}
        data-testid={testId}
        style={{ left: pos.left, top: pos.top, width }}
        className={cn(
          'fixed bg-surface-container-high border border-outline-variant/50 rounded-cw-md shadow-2xl shadow-black/50 overflow-hidden',
          Z_CLASS.popover,
          className,
        )}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}
