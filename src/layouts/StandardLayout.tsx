import React, { useContext } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { cn } from '@/lib/utils';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { InsideAppShellContext } from './AppShellLayout';

interface StandardLayoutProps {
  title?: string;
  children: React.ReactNode;
  className?: string;
  /** 可选的页内子导航条（渲染在标题栏之下、内容区之上） */
  nav?: React.ReactNode;
  /** 返回按钮目标路由（默认 `/`；使用 SPA 导航绝不硬刷新） */
  backTo?: string;
}

/** StandardLayout — for non-editor pages (export, detail pages, plugin pages, etc.) */
export function StandardLayout({ title, children, className, nav, backTo = '/' }: StandardLayoutProps) {
  useTranslation();
  const insideAppShell = useContext(InsideAppShellContext);
  const navigate = useNavigate();

  return (
    <div className="flex flex-col h-full w-full bg-surface">
      {title && (
        <header className="flex items-center gap-3 px-6 py-4 border-b border-outline-variant/25 shrink-0">
          {!insideAppShell && (
            <button
              type="button"
              onClick={() => void navigate({ to: backTo as never })}
              aria-label={i18nT('commonExtra.k_11d02415')}
              className="p-1.5 -ml-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
          )}
          <h1 className="text-title font-semibold text-on-surface tracking-tight">{title}</h1>
        </header>
      )}
      {nav && (
        <nav className="flex items-center gap-1 px-6 py-2 border-b border-outline-variant/25 shrink-0 overflow-x-auto">
          {nav}
        </nav>
      )}
      <main className={cn('flex-1 overflow-auto p-6', className)}>
        {/* 页面内容局部兜底：一页崩了不要变成白屏，标题栏/返回入口仍然可用 */}
        <ErrorBoundary region={title || i18nT('commonExtra.k_9471a20e')}>
          {children}
        </ErrorBoundary>
      </main>
    </div>
  );
}
