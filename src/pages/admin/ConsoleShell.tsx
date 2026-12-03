import { useContext } from 'react';
import { cn } from '@/lib/utils';
import { InsideSettingsLayoutContext } from '@/layouts/SettingsLayout';

/**
 * ConsoleShell — 兼容适配层（M1）。
 *
 * 所有控制台子页现由路由级持久外壳 `SettingsLayout` 统一承载：
 * - 在 `SettingsLayout` 内运行时直接透传 `children`（零重复顶栏、零重复侧栏、零重复健康轮询、切页不卸载）；
 * - 独立单测直接 `render(<SomeAdminPage />)` 时提供轻量容器，保证既有测试 100% 兼容。
 */
export function ConsoleShell({ children }: { children: React.ReactNode }) {
  const insideSettings = useContext(InsideSettingsLayoutContext);
  if (insideSettings) {
    return <>{children}</>;
  }
  return (
    <div className="h-full flex flex-col bg-surface overflow-y-auto p-6">
      <div className="max-w-5xl w-full mx-auto">{children}</div>
    </div>
  );
}

/** Shared console section header. */
export function ConsoleHeading({ kicker, title, desc }: { kicker: string; title: string; desc?: string }) {
  return (
    <div className="mb-6">
      <p className="font-mono text-label-sm tracking-[0.22em] text-primary uppercase mb-1">{kicker}</p>
      <h2 className="text-headline font-bold text-on-surface tracking-tight">{title}</h2>
      {desc && <p className="text-body-sm text-on-surface-variant mt-1 max-w-[600px] leading-relaxed">{desc}</p>}
    </div>
  );
}

/** Shared status pill. */
export function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 px-2 py-0.5 rounded-cw-full font-mono text-caption border',
      ok ? 'bg-track-audio/10 text-track-audio border-track-audio/30' : 'bg-error/10 text-error border-error/30')}>
      <i className={cn('w-1.5 h-1.5 rounded-full', ok ? 'bg-track-audio animate-pulse' : 'bg-error')} />
      {label}
    </span>
  );
}
