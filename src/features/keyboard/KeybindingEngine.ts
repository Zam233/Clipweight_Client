/**
 * KeybindingEngine — a centralized shortcut system.
 *
 * Bindings declare a combo string ("ctrl+z", "space", "shift+delete", "s"),
 * a human-readable label (for the cheat sheet), and an optional `when`
 * guard. The engine normalizes keydown events and dispatches to handlers.
 *
 * C4: 支持快捷键自定义 — 匹配时通过 keybindingStore 解析「生效 combo」
 * （用户覆盖优先，否则用注册时的默认 combo）。
 */
import { useKeybindingStore } from './keybindingStore';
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
}

/** Parse a combo string into a normalized matcher. */
function parseCombo(combo: string) {
  const parts = combo.toLowerCase().split('+').map((p) => p.trim());
  return {
    ctrl: parts.includes('ctrl') || parts.includes('mod') || parts.includes('meta'),
    shift: parts.includes('shift'),
    alt: parts.includes('alt'),
    key: parts.filter((p) => !['ctrl', 'mod', 'meta', 'shift', 'alt'].includes(p))[0] ?? '',
  };
}

/** Normalize a KeyboardEvent key name to match combo keys. */
function normalizeKey(e: KeyboardEvent): string {
  const k = e.key.toLowerCase();
  const map: Record<string, string> = {
    ' ': 'space', spacebar: 'space',
    esc: 'escape',
    arrowup: 'arrowup', arrowdown: 'arrowdown', arrowleft: 'arrowleft', arrowright: 'arrowright',
  };
  return map[k] ?? k;
}

function isTypingTarget(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/** Interactive controls (buttons/links) — single-key shortcuts should not fire while focused. */
function isInteractiveControl(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement;
  const tag = el.tagName;
  return tag === 'BUTTON' || tag === 'A';
}

export class KeybindingEngine {
  private bindings: KeyBinding[] = [];
  private attached = false;
  /** P2-45: 只读模式（<768px 窄屏）——编辑类快捷键整体停用 */
  private readOnly = false;
  /** P2-19: 模态打开计数——弹层存在时单键快捷键不触发 */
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

  /** 生效 combo：用户覆盖（C4）优先，否则注册默认值。 */
  effectiveCombo(binding: Pick<KeyBinding, 'id' | 'combo'>): string {
    return useKeybindingStore.getState().getCombo(binding.id, binding.combo);
  }

  /** All registered bindings (for the cheat sheet). */
  list(): KeyBinding[] {
    return [...this.bindings];
  }

  /**
   * 合并默认快捷键元数据表与当前运行时动态注册项（含插件快捷键）：
   * 设置页冷启动未打开编辑器时也能浏览、搜索与自定义全部快捷键。
   */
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
    // Don't hijack typing in form fields (unless combo uses a modifier)
    const combo = this.match(e);
    if (!combo) return;
    // P2-45 & WP-0.1: 只读模式（<768px）放行播放/导航/复制/速查表等非编辑动作；
    // 粘贴/删除/撤销/分割等修改时间线的动作保持停用。
    if (this.readOnly) {
      const key = normalizeKey(e);
      const noMod = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      const ctrlOnly = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      const safePlayback = noMod && ['space', 'arrowleft', 'arrowright', 'home', 'end'].includes(key);
      const safeCtrl = ctrlOnly && ['c', '/'].includes(key);
      if (!safePlayback && !safeCtrl) return;
    }
    // P2-19: 模态打开时单键快捷键不触发（与其交互冲突）
    if (this.modalDepth > 0 && !(e.ctrlKey || e.metaKey || e.altKey)) return;
    const hasModifier = e.ctrlKey || e.metaKey || e.altKey;
    if (isTypingTarget(e) && !hasModifier) return;
    // In text inputs, let native browser shortcuts (cut/copy/paste/undo/redo/save) pass through
    if (isTypingTarget(e) && hasModifier) {
      const rawKey = normalizeKey(e);
      const inUndoScope = !!(e.target as HTMLElement).closest?.('[data-app-undo]');
      if ((e.ctrlKey || e.metaKey) && ['z', 'c', 'v', 'x', 'a', 's'].includes(rawKey)) {
        // 属性面板里的 Ctrl/Cmd+Z 必须撤销应用时间线，而不是只撤销输入框文字；
        // 文本内容编辑（textarea）仍交给浏览器原生撤销。
        if (inUndoScope && rawKey === 'z') {
          // fall through to app binding
        } else {
          return;
        }
      }
    }
    // 轮73：输入中 Alt 组合一律不触发（Alt+S 切换吸附、Alt+←/→ slip、Ctrl+Alt+←/→ slide）
    // ——此前只拦「无修饰键」组合，导致在聊天输入框里按 Alt+S 会切换吸附并 preventDefault
    if (isTypingTarget(e) && e.altKey) return;
    // Don't fire single-key shortcuts while a button/link is focused (Space would re-click it),
    // but keep modifier combos (Ctrl/Cmd/Alt) working — e.g. Ctrl+S with a button focused.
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
      // 长按不重复触发（避免 Space 反复播放/暂停、s 重复切分、历史栈被刷屏）
      if (e.repeat) return;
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

/** Singleton engine for the app. */
export const keybindingEngine = new KeybindingEngine();
