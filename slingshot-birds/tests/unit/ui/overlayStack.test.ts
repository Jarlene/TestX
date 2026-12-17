import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  createOverlayStackState,
  getActiveOverlay,
  isInputBlocked,
  isModalOverlay,
  overlayPriority,
  reduceOverlayStack,
  TOP_LEVEL_VIEW_PRIORITY,
} from '../../../src/ui/OverlayHost';
import type { OverlayEntry, OverlayKind, OverlayStackState } from '../../../src/ui/OverlayHost';
import { appendChildren, createEl, off, on, setText } from '../../../src/ui/dom';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function entry(id: string, kind: OverlayKind): OverlayEntry {
  return Object.freeze({ id, kind });
}

function push(
  state: OverlayStackState,
  overlay: OverlayEntry,
  currentFocus?: string,
): OverlayStackState {
  if (currentFocus === undefined) {
    return reduceOverlayStack(state, { type: 'push', overlay });
  }
  return reduceOverlayStack(state, { type: 'push', overlay, currentFocus });
}

describe('覆盖层优先级', () => {
  it('模态确认对话框与可恢复错误提示处于最高优先级（3）', () => {
    expect(overlayPriority('dialog')).toBe(3);
    expect(overlayPriority('errorPrompt')).toBe(3);
    expect(isModalOverlay('dialog')).toBe(true);
    expect(isModalOverlay('errorPrompt')).toBe(true);
  });

  it('竖屏提示与通知处于中优先级（2）', () => {
    expect(overlayPriority('portrait')).toBe(2);
    expect(overlayPriority('notice')).toBe(2);
    expect(isModalOverlay('portrait')).toBe(false);
    expect(isModalOverlay('notice')).toBe(false);
  });

  it('引导与技能提示处于低优先级（1），且全部高于顶层状态视图（0）', () => {
    expect(overlayPriority('tutorial')).toBe(1);
    expect(overlayPriority('skillTip')).toBe(1);
    expect(isModalOverlay('tutorial')).toBe(false);
    expect(isModalOverlay('skillTip')).toBe(false);
    expect(overlayPriority('tutorial')).toBeGreaterThan(TOP_LEVEL_VIEW_PRIORITY);
    expect(overlayPriority('portrait')).toBeGreaterThan(overlayPriority('tutorial'));
    expect(overlayPriority('dialog')).toBeGreaterThan(overlayPriority('portrait'));
  });
});

describe('空栈与边界', () => {
  it('初始状态为空栈且无焦点归还目标', () => {
    const state = createOverlayStackState();
    expect(state.entries).toEqual([]);
    expect(state.activeId).toBeNull();
    expect(state.focusReturnTarget).toBeNull();
    expect(state.blocksInput).toBe(false);
    expect(getActiveOverlay(state)).toBeNull();
    expect(isInputBlocked(state)).toBe(false);
  });

  it('对空栈执行 pop 保持状态不变', () => {
    const empty = createOverlayStackState();
    expect(reduceOverlayStack(empty, { type: 'pop' })).toEqual(empty);
    expect(reduceOverlayStack(empty, { type: 'pop', id: 'missing' })).toEqual(empty);
    expect(getActiveOverlay(empty)).toBeNull();
  });

  it('对空栈执行 clear 保持空栈', () => {
    const empty = createOverlayStackState();
    expect(reduceOverlayStack(empty, { type: 'clear' })).toEqual(empty);
  });
});

describe('正常入栈与出栈', () => {
  it('入栈引导提示后成为活动覆盖层并记录当前焦点', () => {
    const state = push(createOverlayStackState(), entry('tutorial-1', 'tutorial'), 'aim-button');
    expect(state.entries).toEqual([entry('tutorial-1', 'tutorial')]);
    expect(state.activeId).toBe('tutorial-1');
    expect(state.focusReturnTarget).toBe('aim-button');
    expect(state.blocksInput).toBe(false);
    expect(getActiveOverlay(state)).toEqual(entry('tutorial-1', 'tutorial'));
  });

  it('按优先级降序排列，后入栈的高优先级覆盖层成为活动层', () => {
    const withTutorial = push(
      createOverlayStackState(),
      entry('tutorial-1', 'tutorial'),
      'aim-button',
    );
    const withDialog = push(withTutorial, entry('dialog-exit', 'dialog'));
    expect(withDialog.entries).toEqual([
      entry('dialog-exit', 'dialog'),
      entry('tutorial-1', 'tutorial'),
    ]);
    expect(withDialog.activeId).toBe('dialog-exit');
    expect(withDialog.blocksInput).toBe(true);
    expect(withDialog.focusReturnTarget).toBe('aim-button');
  });

  it('先入栈高优先级后再入栈低优先级，活动层保持高优先级', () => {
    const withDialog = push(createOverlayStackState(), entry('dialog-exit', 'dialog'), 'pause-btn');
    const withTutorial = push(withDialog, entry('skill-tip', 'skillTip'));
    expect(withTutorial.entries).toEqual([
      entry('dialog-exit', 'dialog'),
      entry('skill-tip', 'skillTip'),
    ]);
    expect(withTutorial.activeId).toBe('dialog-exit');
    expect(withTutorial.blocksInput).toBe(true);
    expect(withTutorial.focusReturnTarget).toBe('pause-btn');
  });

  it('pop 默认移除当前活动覆盖层并回落到次高优先级', () => {
    const withTutorial = push(
      createOverlayStackState(),
      entry('tutorial-1', 'tutorial'),
      'aim-button',
    );
    const withDialog = push(withTutorial, entry('dialog-exit', 'dialog'));
    const afterDialog = reduceOverlayStack(withDialog, { type: 'pop' });
    expect(afterDialog.entries).toEqual([entry('tutorial-1', 'tutorial')]);
    expect(afterDialog.activeId).toBe('tutorial-1');
    expect(afterDialog.blocksInput).toBe(false);
    expect(afterDialog.focusReturnTarget).toBe('aim-button');
  });

  it('pop 指定 id 只移除目标覆盖层，未知 id 保持状态不变', () => {
    const withTutorial = push(createOverlayStackState(), entry('tutorial-1', 'tutorial'));
    const withDialog = push(withTutorial, entry('dialog-exit', 'dialog'));
    const afterTutorial = reduceOverlayStack(withDialog, { type: 'pop', id: 'tutorial-1' });
    expect(afterTutorial.entries).toEqual([entry('dialog-exit', 'dialog')]);
    expect(afterTutorial.activeId).toBe('dialog-exit');
    expect(afterTutorial.blocksInput).toBe(true);

    expect(reduceOverlayStack(withDialog, { type: 'pop', id: 'unknown' })).toEqual(withDialog);
  });

  it('pop 最后一个覆盖层后回到空栈且 activeId 置空', () => {
    const withTutorial = push(
      createOverlayStackState(),
      entry('tutorial-1', 'tutorial'),
      'aim-button',
    );
    const afterPop = reduceOverlayStack(withTutorial, { type: 'pop', id: 'tutorial-1' });
    expect(afterPop.entries).toEqual([]);
    expect(afterPop.activeId).toBeNull();
    expect(afterPop.blocksInput).toBe(false);
    expect(afterPop.focusReturnTarget).toBe('aim-button');
    expect(getActiveOverlay(afterPop)).toBeNull();
  });

  it('clear 清空全部覆盖层并重置焦点归还目标', () => {
    const withDialog = push(
      push(createOverlayStackState(), entry('tutorial-1', 'tutorial'), 'aim-button'),
      entry('dialog-exit', 'dialog'),
    );
    const cleared = reduceOverlayStack(withDialog, { type: 'clear' });
    expect(cleared.entries).toEqual([]);
    expect(cleared.activeId).toBeNull();
    expect(cleared.blocksInput).toBe(false);
    expect(cleared.focusReturnTarget).toBeNull();
  });

  it('reduceOverlayStack 不修改入参状态', () => {
    const initial = Object.freeze(createOverlayStackState());
    const next = push(initial, entry('notice-1', 'notice'), 'menu-btn');
    expect(initial.entries).toEqual([]);
    expect(initial.activeId).toBeNull();
    expect(initial.focusReturnTarget).toBeNull();
    expect(next.entries).toEqual([entry('notice-1', 'notice')]);
  });
});

describe('同层互斥', () => {
  it('同层通知互斥，后入栈通知替换前一个', () => {
    const first = push(createOverlayStackState(), entry('notice-save', 'notice'), 'menu-btn');
    const second = push(first, entry('notice-version', 'notice'));
    expect(second.entries).toEqual([entry('notice-version', 'notice')]);
    expect(second.activeId).toBe('notice-version');
    expect(second.focusReturnTarget).toBe('menu-btn');
  });

  it('竖屏提示与通知同属第二层互斥', () => {
    const portrait = push(createOverlayStackState(), entry('portrait', 'portrait'));
    const notice = push(portrait, entry('notice-save', 'notice'));
    expect(notice.entries).toEqual([entry('notice-save', 'notice')]);
    expect(notice.activeId).toBe('notice-save');
  });

  it('引导与技能提示同属第一层互斥', () => {
    const tutorial = push(createOverlayStackState(), entry('tutorial-1', 'tutorial'));
    const skillTip = push(tutorial, entry('skill-tip', 'skillTip'));
    expect(skillTip.entries).toEqual([entry('skill-tip', 'skillTip')]);
    expect(skillTip.activeId).toBe('skill-tip');
  });

  it('确认对话框与可恢复错误提示同属最高层互斥', () => {
    const dialog = push(createOverlayStackState(), entry('dialog-reset', 'dialog'));
    const errorPrompt = push(dialog, entry('error-runtime', 'errorPrompt'));
    expect(errorPrompt.entries).toEqual([entry('error-runtime', 'errorPrompt')]);
    expect(errorPrompt.activeId).toBe('error-runtime');
    expect(errorPrompt.blocksInput).toBe(true);
  });
});

describe('模态阻塞', () => {
  it('可恢复错误提示入栈时阻塞输入，出栈后解除阻塞', () => {
    const withNotice = push(createOverlayStackState(), entry('notice-save', 'notice'));
    expect(withNotice.blocksInput).toBe(false);
    const withError = push(withNotice, entry('error-runtime', 'errorPrompt'));
    expect(withError.blocksInput).toBe(true);
    expect(isInputBlocked(withError)).toBe(true);
    expect(isInputBlocked(reduceOverlayStack(withError, { type: 'pop' }))).toBe(false);
  });

  it('模态覆盖层存在时即使移除低层非模态覆盖层仍保持阻塞', () => {
    const withTutorial = push(createOverlayStackState(), entry('tutorial-1', 'tutorial'));
    const withNotice = push(withTutorial, entry('notice-save', 'notice'));
    const withDialog = push(withNotice, entry('dialog-exit', 'dialog'));
    expect(withDialog.blocksInput).toBe(true);
    const afterTutorialPop = reduceOverlayStack(withDialog, { type: 'pop', id: 'tutorial-1' });
    expect(afterTutorialPop.blocksInput).toBe(true);
    expect(afterTutorialPop.activeId).toBe('dialog-exit');
  });

  it('移除模态覆盖层后若仍有非模态覆盖层则解除阻塞', () => {
    const withTutorial = push(createOverlayStackState(), entry('tutorial-1', 'tutorial'));
    const withDialog = push(withTutorial, entry('dialog-exit', 'dialog'));
    const afterDialog = reduceOverlayStack(withDialog, { type: 'pop', id: 'dialog-exit' });
    expect(afterDialog.entries).toEqual([entry('tutorial-1', 'tutorial')]);
    expect(afterDialog.activeId).toBe('tutorial-1');
    expect(afterDialog.blocksInput).toBe(false);
    expect(isInputBlocked(afterDialog)).toBe(false);
  });
});

describe('焦点归还目标追踪', () => {
  it('首次入栈记录当前焦点，嵌套入栈不覆盖', () => {
    const first = push(createOverlayStackState(), entry('tutorial-1', 'tutorial'), 'aim-button');
    expect(first.focusReturnTarget).toBe('aim-button');
    const second = push(first, entry('notice-save', 'notice'), 'other-button');
    expect(second.focusReturnTarget).toBe('aim-button');
    const third = push(second, entry('dialog-exit', 'dialog'), 'confirm-button');
    expect(third.focusReturnTarget).toBe('aim-button');
  });

  it('逐层出栈直到清空期间保留原始焦点归还目标', () => {
    const withTutorial = push(
      createOverlayStackState(),
      entry('tutorial-1', 'tutorial'),
      'aim-button',
    );
    const withDialog = push(withTutorial, entry('dialog-exit', 'dialog'));
    const afterDialog = reduceOverlayStack(withDialog, { type: 'pop' });
    expect(afterDialog.focusReturnTarget).toBe('aim-button');
    const afterTutorial = reduceOverlayStack(afterDialog, { type: 'pop' });
    expect(afterTutorial.entries).toEqual([]);
    expect(afterTutorial.focusReturnTarget).toBe('aim-button');
  });

  it('同层替换保持原始焦点归还目标', () => {
    const first = push(createOverlayStackState(), entry('notice-save', 'notice'), 'menu-btn');
    const replaced = push(first, entry('notice-version', 'notice'), 'toast-close');
    expect(replaced.entries).toEqual([entry('notice-version', 'notice')]);
    expect(replaced.focusReturnTarget).toBe('menu-btn');
  });

  it('空栈后新的入栈重新记录当前焦点', () => {
    const withNotice = push(createOverlayStackState(), entry('notice-save', 'notice'), 'menu-btn');
    const afterPop = reduceOverlayStack(withNotice, { type: 'pop' });
    expect(afterPop.focusReturnTarget).toBe('menu-btn');
    const next = push(afterPop, entry('dialog-reset', 'dialog'), 'settings-reset-btn');
    expect(next.focusReturnTarget).toBe('settings-reset-btn');
  });

  it('入栈时未提供当前焦点则归还目标为空', () => {
    const state = push(createOverlayStackState(), entry('notice-save', 'notice'));
    expect(state.focusReturnTarget).toBeNull();
  });
});

class FakeElement {
  readonly tagName: string;
  textContent: string | null = null;
  className = '';
  readonly children: unknown[] = [];
  readonly listeners: Array<{ type: string; listener: unknown }> = [];

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  appendChild(child: unknown): unknown {
    this.children.push(child);
    return child;
  }

  addEventListener(type: string, listener: unknown): void {
    this.listeners.push({ type, listener });
  }

  removeEventListener(type: string, listener: unknown): void {
    const index = this.listeners.findIndex(
      (item) => item.type === type && item.listener === listener,
    );
    if (index >= 0) {
      this.listeners.splice(index, 1);
    }
  }
}

function createFakeDocument(): Document {
  return {
    createElement: (tagName: string) => new FakeElement(tagName),
  } as unknown as Document;
}

describe('安全 DOM 工具', () => {
  it('createEl 通过 createElement 创建元素并设置文本、类名与子节点', () => {
    const doc = createFakeDocument();
    const child = new FakeElement('span');
    const element = createEl(doc, 'button', {
      className: 'primary-action',
      text: '<script>alert(1)</script> & "quoted"',
      children: [child as unknown as Node],
    });
    const fake = element as unknown as FakeElement;
    expect(fake.tagName).toBe('button');
    expect(fake.textContent).toBe('<script>alert(1)</script> & "quoted"');
    expect(fake.className).toBe('primary-action');
    expect(fake.children).toEqual([child]);
  });

  it('createEl 无选项时返回空文本与空子节点元素', () => {
    const doc = createFakeDocument();
    const element = createEl(doc, 'div');
    const fake = element as unknown as FakeElement;
    expect(fake.tagName).toBe('div');
    expect(fake.textContent).toBeNull();
    expect(fake.className).toBe('');
    expect(fake.children).toEqual([]);
  });

  it('setText 逐字写入文本内容', () => {
    const target = new FakeElement('p');
    setText(target as unknown as Element, '第一段 <b>文本</b>');
    expect(target.textContent).toBe('第一段 <b>文本</b>');
    setText(target as unknown as Element, '替换后的文本');
    expect(target.textContent).toBe('替换后的文本');
  });

  it('appendChildren 按顺序挂载子节点', () => {
    const parent = new FakeElement('div');
    const first = new FakeElement('span');
    const second = new FakeElement('span');
    appendChildren(parent as unknown as Element, [
      first as unknown as Node,
      second as unknown as Node,
    ]);
    expect(parent.children).toEqual([first, second]);
  });

  it('on 注册监听并返回可移除同一监听的取消函数', () => {
    const target = new FakeElement('button');
    const handler = (): void => {};
    const dispose = on(target as unknown as EventTarget, 'click', handler);
    expect(target.listeners).toEqual([{ type: 'click', listener: handler }]);
    dispose();
    expect(target.listeners).toEqual([]);
  });

  it('off 移除同类型同引用的监听器', () => {
    const target = new FakeElement('button');
    const handler = (): void => {};
    const otherHandler = (): void => {};
    on(target as unknown as EventTarget, 'click', handler);
    on(target as unknown as EventTarget, 'click', otherHandler);
    off(target as unknown as EventTarget, 'click', handler);
    expect(target.listeners).toEqual([{ type: 'click', listener: otherHandler }]);
  });
});

describe('dom.ts 静态安全扫描', () => {
  const domSource = readFileSync(resolve(projectRoot, 'src/ui/dom.ts'), 'utf8');

  it('仅使用允许的 DOM API', () => {
    expect(domSource).toContain('createElement');
    expect(domSource).toContain('textContent');
    expect(domSource).toContain('addEventListener');
    expect(domSource).toContain('removeEventListener');
  });

  it('禁用 API 与内联 style 均未出现', () => {
    expect(domSource).not.toMatch(/\binnerHTML\b/);
    expect(domSource).not.toMatch(/\bouterHTML\b/);
    expect(domSource).not.toMatch(/\binsertAdjacentHTML\b/);
    expect(domSource).not.toMatch(/\.style\b/);
    expect(domSource).not.toMatch(/\bstyle\s*=/);
    expect(domSource).not.toMatch(/setAttribute\s*\(\s*['"]style['"]/);
  });
});
