/**
 * KeybindingEngine — a centralized shortcut system.
 *
 * WP-2.3 升级：
 * - 统一走 `normalizeCombo`；
 * - 修复 `Shift+[` / `Shift+]`（匹配浏览器上报的 `{`/`}` 与 `BracketLeft`/`BracketRight`）；
 * - 支持 `allowRepeat?: boolean`（步进/缩放/微调允许长按连续触发，其余默认防连击）。
 */
import { normalizeCombo, useKeybindingStore } from './keybindingStore';
import { DEFAULT_KEYBINDINGS, type KeybindingMeta } from './defaultBindings';

export interface KeyBinding {
  id: string;
  /** Combo like "ctrl+z", "space", "shift+delete", "arrowleft" */
  combo: string;
  label: string;
  category: string;
  handler: () => void;
  /** Optional guard — binding only fires when this returns true */
  when?: () => boolean;
  /** WP-2.3: 是否允许长按重复触发（默认 false；步进/缩放/微调开放为 true） */
  allowRepeat?: boolean;
}

/** Parse a combo string into a normalized matcher. */
function parseCombo(combo: string) {
  const norm = normalizeCombo(combo);
  const parts = norm.split('+').filter(Boolean);
  return {
    ctrl: parts.includes('ctrl'),
    shift: parts.includes('shift'),
    alt: parts.includes('alt'),
    key: parts.filter((p) => !['ctrl', 'shift', 'alt'].includes(p))[0] ?? '',
  };
}

/** Normalize a KeyboardEvent key name to match combo keys (fixes Shift+[ -> { and Shift+] -> }). */
export function normalizeKey(e: KeyboardEvent): string {
  // Shift+[ / Shift+] 在美式键盘上 e.key 为 '{' / '}'，统一归一为 '[' / ']' 以便匹配 shift+[ / shift+]
  if (e.code === 'BracketLeft' || e.key === '{') return '[';
  if (e.code === 'BracketRight' || e.key === '}') return ']';
  const k = e.key.toLowerCase();
  const map: Record<string, string> = {
    ' ': 'space', spacebar: 'space',
    esc: 'escape',
    arrowup: 'arrowup', arrowdown: 'arrowdown', arrowleft: 'arrowleft', arrowright: 'arrowright',
  };
  return map[k] ?? k;
}

function isTypingTarget(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function isInteractiveControl(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'BUTTON' || tag === 'A';
}

export class KeybindingEngine {
  private bindings: KeyBinding[] = [];
  private attached = false;
  private readOnly = false;
  private modalDepth = 0;

  setReadOnly(flag: boolean): void {
    this.readOnly = flag;
  }

  setModalOpen(open: boolean): void {
    this.modalDepth = Math.max(0, this.modalDepth + (open ? 1 : -1));
  }

  register(binding: KeyBinding): () => void {
    this.bindings.push(binding);
    return () => this.unregister(binding.id);
  }

  registerMany(bindings: KeyBinding[]): () => void {
    bindings.forEach((b) => this.bindings.push(b));
    return () => bindings.forEach((b) => this.unregister(b.id));
  }

  unregister(id: string): void {
    this.bindings = this.bindings.filter((b) => b.id !== id);
  }

  effectiveCombo(binding: Pick<KeyBinding, 'id' | 'combo'>): string {
    return useKeybindingStore.getState().getCombo(binding.id, binding.combo);
  }

  list(): KeyBinding[] {
    return [...this.bindings];
  }

  listAllWithDefaults(): KeybindingMeta[] {
    const map = new Map<string, KeybindingMeta>();
    for (const item of DEFAULT_KEYBINDINGS) {
      map.set(item.id, item);
    }
    for (const active of this.bindings) {
      map.set(active.id, {
        id: active.id,
        combo: active.combo,
        label: active.label,
        category: active.category,
      });
    }
    return Array.from(map.values());
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const combo = this.match(e);
    if (!combo) return;
    if (this.readOnly) {
      const key = normalizeKey(e);
      const noMod = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      const ctrlOnly = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      const safePlayback = noMod && ['space', 'arrowleft', 'arrowright', 'home', 'end'].includes(key);
      const safeCtrl = ctrlOnly && ['c', '/'].includes(key);
      if (!safePlayback && !safeCtrl) return;
    }
    if (this.modalDepth > 0 && !(e.ctrlKey || e.metaKey || e.altKey)) return;
    const hasModifier = e.ctrlKey || e.metaKey || e.altKey;
    if (isTypingTarget(e) && !hasModifier) return;
    if (isTypingTarget(e) && hasModifier) {
      const rawKey = normalizeKey(e);
      const inUndoScope = !!(e.target as HTMLElement).closest?.('[data-app-undo]');
      if ((e.ctrlKey || e.metaKey) && ['z', 'y', 'c', 'v', 'x', 'a', 's'].includes(rawKey)) {
        if (inUndoScope && (rawKey === 'z' || rawKey === 'y')) {
          // fall through to app binding
        } else {
          return;
        }
      }
    }
    if (isTypingTarget(e) && e.altKey) return;
    if (isInteractiveControl(e) && !hasModifier) return;

    const binding = this.bindings.find((b) => {
      const m = parseCombo(this.effectiveCombo(b));
      if (m.key !== combo.key) return false;
      if (m.ctrl !== (e.ctrlKey || e.metaKey)) return false;
      if (m.shift !== e.shiftKey) return false;
      if (m.alt !== e.altKey) return false;
      if (b.when && !b.when()) return false;
      return true;
    });

    if (binding) {
      if (e.repeat && !binding.allowRepeat) return;
      e.preventDefault();
      e.stopPropagation();
      binding.handler();
    }
  };

  private match(e: KeyboardEvent): { key: string } | null {
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
    return { key: normalizeKey(e) };
  }

  attach(): void {
    if (this.attached) return;
    window.addEventListener('keydown', this.onKeyDown, true);
    this.attached = true;
  }

  detach(): void {
    window.removeEventListener('keydown', this.onKeyDown, true);
    this.attached = false;
  }
}

export const keybindingEngine = new KeybindingEngine();
