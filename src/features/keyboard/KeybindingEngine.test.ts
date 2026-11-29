// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { KeybindingEngine } from './KeybindingEngine';

function fireKeyDown(engine: KeybindingEngine, tag: string, key: string, init: KeyboardEventInit = {}): void {
  const el = document.createElement(tag);
  document.body.appendChild(el);
  engine.attach();
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  engine.detach();
  document.body.removeChild(el);
}

function registerShortcut(engine: KeybindingEngine, combo: string): ReturnType<typeof vi.fn> {
  const handler = vi.fn();
  engine.register({ id: `test-${combo}`, combo, label: 'test', category: 'test', handler });
  return handler;
}

describe('KeybindingEngine target guard', () => {
  it("blocks single-key 's' when a BUTTON is focused", () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 's');
    fireKeyDown(engine, 'BUTTON', 's');
    expect(handler).not.toHaveBeenCalled();
  });

  it("blocks single-key 's' when an anchor (A) is focused", () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 's');
    fireKeyDown(engine, 'A', 's');
    expect(handler).not.toHaveBeenCalled();
  });

  it('still fires modifier shortcuts (ctrl+s) when a BUTTON is focused', () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 'ctrl+s');
    fireKeyDown(engine, 'BUTTON', 's', { ctrlKey: true });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("blocks single-key 's' when an INPUT is focused (unchanged)", () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 's');
    fireKeyDown(engine, 'INPUT', 's');
    expect(handler).not.toHaveBeenCalled();
  });

  it("blocks single-key 's' when a TEXTAREA is focused (unchanged)", () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 's');
    fireKeyDown(engine, 'TEXTAREA', 's');
    expect(handler).not.toHaveBeenCalled();
  });

  it("fires single-key 's' on a plain DIV target", () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 's');
    fireKeyDown(engine, 'DIV', 's');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('轮73: blocks alt+s while a TEXTAREA is focused (不再切换吸附)', () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 'alt+s');
    fireKeyDown(engine, 'TEXTAREA', 's', { altKey: true });
    expect(handler).not.toHaveBeenCalled();
  });

  it('轮73: blocks ctrl+alt+arrow while an INPUT is focused', () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 'ctrl+alt+arrowleft');
    fireKeyDown(engine, 'INPUT', 'ArrowLeft', { ctrlKey: true, altKey: true });
    expect(handler).not.toHaveBeenCalled();
  });

  it('轮73: alt+s still fires on a plain DIV target', () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 'alt+s');
    fireKeyDown(engine, 'DIV', 's', { altKey: true });
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

function fireKeyDownEvent(engine: KeybindingEngine, tag: string, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const el = document.createElement(tag);
  document.body.appendChild(el);
  engine.attach();
  const evt = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(evt);
  engine.detach();
  document.body.removeChild(el);
  return evt;
}

describe('KeybindingEngine browser-reserved combos', () => {
  it('ctrl+e fires handler and prevents default (blocks address-bar focus)', () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, 'ctrl+e');
    const evt = fireKeyDownEvent(engine, 'DIV', 'e', { ctrlKey: true });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(evt.defaultPrevented).toBe(true);
  });

  it("'/' (no modifier) fires handler and prevents default", () => {
    const engine = new KeybindingEngine();
    const handler = registerShortcut(engine, '/');
    const evt = fireKeyDownEvent(engine, 'DIV', '/');
    expect(handler).toHaveBeenCalledTimes(1);
    expect(evt.defaultPrevented).toBe(true);
  });
});

describe('M3 defaultBindings 冷启动可见性', () => {
  it('未注册编辑器 handler 时 listAllWithDefaults 仍返回完整默认快捷键表', () => {
    const engine = new KeybindingEngine();
    const list = engine.listAllWithDefaults();
    expect(list.length).toBeGreaterThan(20);
    expect(list.some((b) => b.id === 'play' && b.combo === 'space')).toBe(true);
  });
});

describe('WP-0.1 readOnly narrow viewport guard', () => {
  it('allows Space playback and blocks Delete editing when readOnly=true', () => {
    const engine = new KeybindingEngine();
    const onPlay = registerShortcut(engine, 'space');
    const onDel = registerShortcut(engine, 'delete');
    engine.setReadOnly(true);
    fireKeyDown(engine, 'DIV', ' ');
    fireKeyDown(engine, 'DIV', 'Delete');
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onDel).not.toHaveBeenCalled();
  });
});
