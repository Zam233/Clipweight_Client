/**
 * CollapsibleSection & Row — WP-3.3 可折叠属性卡片（按 sectionKey 持久化折叠态）。
 */
import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

const STORAGE_PREFIX = 'clipwright.propSection.';

function readOpenState(key: string | undefined, defaultOpen: boolean): boolean {
  if (!key || typeof window === 'undefined') return defaultOpen;
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === '0') return false;
    if (raw === '1') return true;
  } catch { /* ignore */ }
  return defaultOpen;
}

function writeOpenState(key: string | undefined, open: boolean): void {
  if (!key || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, open ? '1' : '0');
  } catch { /* ignore */ }
}

export function CollapsibleSection({
  title,
  icon,
  sectionKey,
  defaultOpen = true,
  badge,
  children,
}: {
  title: string;
  icon?: ReactNode;
  sectionKey?: string;
  defaultOpen?: boolean;
  badge?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => readOpenState(sectionKey, defaultOpen));

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      writeOpenState(sectionKey, next);
      return next;
    });
  };

  return (
    <section className="rounded-cw-sm border border-outline-variant/20 bg-surface-container/40 overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="w-full flex items-center gap-1.5 px-2.5 py-2 text-left text-label font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container/80 transition-colors cursor-pointer"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
        {icon && <span className="shrink-0">{icon}</span>}
        <span className="uppercase tracking-wide truncate flex-1">{title}</span>
        {badge && <span className="shrink-0">{badge}</span>}
      </button>
      {open && (
        <div className="space-y-2 px-2.5 pb-2.5 pt-1 border-t border-outline-variant/15">
          {children}
        </div>
      )}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-label text-on-surface-variant whitespace-nowrap">{label}</span>
      <div className="flex items-center gap-1 flex-1 justify-end min-w-0">{children}</div>
    </div>
  );
}
