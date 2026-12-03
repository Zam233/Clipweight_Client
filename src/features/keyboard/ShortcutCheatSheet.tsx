import { useEffect, useMemo } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { keybindingEngine } from './KeybindingEngine';
import { findKeybindingConflicts, useKeybindingStore } from './keybindingStore';
import { useModalKeybindingGuard } from './useModalKeybindingGuard';
import { Keyboard, X } from 'lucide-react';
import { Z_COMMAND } from '@/components/ui/zIndex';

/**
 * ShortcutCheatSheet — WP-2.3 修复重复 key、补齐 backspace 键帽显示、语言与改键联动。
 */
export function ShortcutCheatSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { i18n } = useTranslation();
  const overrides = useKeybindingStore((s) => s.overrides);
  useModalKeybindingGuard(open);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, onClose]);

  const grouped = useMemo(() => {
    const map = new Map<string, { id: string; combo: string; label: string; isCustom: boolean }[]>();
    const entries: Array<{ id: string; combo: string }> = [];
    const list = keybindingEngine.list().length > 0
      ? keybindingEngine.list()
      : keybindingEngine.listAllWithDefaults();
    for (const b of list) {
      const combo = keybindingEngine.effectiveCombo(b);
      entries.push({ id: b.id, combo });
      if (!map.has(b.category)) map.set(b.category, []);
      map.get(b.category)!.push({ id: b.id, combo, label: b.label, isCustom: combo !== b.combo });
    }
    return { groups: [...map.entries()], conflicts: findKeybindingConflicts(entries) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, i18n.language, overrides]);

  const conflicts = grouped.conflicts;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
      style={{ zIndex: Z_COMMAND }}
      onClick={onClose}
    >
      <div
        className="relative w-[560px] max-w-[92vw] max-h-[80vh] bg-surface-container-high border border-outline-variant/50
          rounded-cw-lg shadow-2xl shadow-black/60 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-outline-variant/30 bg-surface-container">
          <span className="w-9 h-9 rounded-cw-sm bg-primary-container flex items-center justify-center">
            <Keyboard className="w-4.5 h-4.5 text-on-primary-container" />
          </span>
          <div className="flex-1">
            <h2 className="text-title-sm font-bold text-on-surface">{i18nT('shortcuts.cheatSheet')}</h2>
            <p className="font-mono text-caption text-on-surface-variant">CLIPWRIGHT · KEYBOARD REFERENCE</p>
          </div>
          <span className="font-mono text-caption text-on-surface-variant border border-outline-variant/40 rounded-cw-xs px-1.5 py-0.5">Ctrl /</span>
          <button onClick={onClose} className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {conflicts.length > 0 && (
            <div className="rounded-cw-sm border border-warn/40 bg-warn/10 px-3 py-2" data-testid="keybinding-conflicts">
              <p className="text-label-sm text-warn">
                {conflicts.length} {i18nT('feat_keyboard.k_861e1a17')}
              </p>
              {conflicts.slice(0, 5).map((c) => (
                <p key={c.combo} className="text-caption text-on-surface-variant font-mono">
                  {c.combo} → {c.ids.join(' / ')}
                </p>
              ))}
            </div>
          )}
          {grouped.groups.map(([category, items]) => (
            <div key={category}>
              <p className="font-mono text-label-sm tracking-[0.2em] text-primary uppercase mb-2.5">{category}</p>
              <div className="space-y-1.5">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between px-3 py-2 rounded-cw-sm bg-surface-container
                      border border-outline-variant/20 hover:border-outline/50 transition-colors duration-short3"
                  >
                    <span className="text-body-sm text-on-surface">
                      {item.label}
                      {item.isCustom && <span className="ml-2 text-caption text-primary">{i18nT('settingsPanels.k_c493338e')}</span>}
                    </span>
                    <span className="flex items-center gap-1">
                      {item.combo.split('+').map((part, i) => (
                        <span key={`${item.id}-${i}`} className="flex items-center gap-1">
                          {i > 0 && <span className="text-caption text-on-surface-variant/50">+</span>}
                          <kbd className="inline-flex items-center justify-center min-w-[28px] h-[26px] px-2
                            bg-surface-container-high border border-outline-variant/50 border-b-2 rounded-cw-xs
                            font-mono text-label-sm text-on-surface shadow-sm">
                            {keyLabel(part)}
                          </kbd>
                        </span>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function keyLabel(part: string): string {
  const map: Record<string, string> = {
    ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt', space: '␣',
    arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓',
    home: 'Home', end: 'End', delete: 'Del', backspace: '⌫', escape: 'Esc', '/': '/',
  };
  return map[part.toLowerCase()] ?? part.toUpperCase();
}
