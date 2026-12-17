import { describe, expect, it } from 'vitest';
import {
  DEFAULT_KEYBOARD_AIM,
  clampKeyboardAngle,
  clampKeyboardPower,
  computeKeyboardAim,
  createDefaultKeyboardAim,
  stepKeyboardAngle,
  stepKeyboardPower,
} from '../../../src/core/keyboardAim';
import { KEYBOARD_ANGLE_STEP, KEYBOARD_POWER_STEP } from '../../../src/core/constants';
import {
  KeyboardInput,
  mapKeyAction,
  type KeyboardEventListener,
  type KeyboardEventTargetLike,
  type KeyboardInputContext,
} from '../../../src/input/KeyboardInput';
import type { InputCommand } from '../../../src/input/types';

interface TestKeyEvent {
  readonly key: string;
  readonly target: unknown;
  defaultPrevented: boolean;
  preventDefault(): void;
}

function makeKeyEvent(key: string, target: unknown = null): TestKeyEvent {
  return {
    key,
    target,
    defaultPrevented: false,
    preventDefault(): void {
      this.defaultPrevented = true;
    },
  };
}

function makeContext(patch: Partial<KeyboardInputContext> = {}): KeyboardInputContext {
  return {
    topState: 'playing',
    phase: 'ready',
    aimMode: null,
    ...patch,
  };
}

function expectIgnored(context: KeyboardInputContext, key: string, target?: unknown): void {
  const event = makeKeyEvent(key, target);
  const result = mapKeyAction(context, event);
  expect(result).toEqual({ command: null, preventDefault: false });
  expect(event.defaultPrevented).toBe(false);
}

function expectCommand(
  context: KeyboardInputContext,
  key: string,
  command: InputCommand,
  target?: unknown,
): TestKeyEvent {
  const event = makeKeyEvent(key, target);
  const result = mapKeyAction(context, event);
  expect(result).toEqual({ command, preventDefault: true });
  expect(event.defaultPrevented).toBe(false);
  return event;
}

const READY_CONTEXT = makeContext();
const KEYBOARD_AIM_CONTEXT = makeContext({ phase: 'aiming', aimMode: 'keyboard' });
const POINTER_AIM_CONTEXT = makeContext({ phase: 'aiming', aimMode: 'pointer' });
const FLYING_CONTEXT = makeContext({ phase: 'flying', aimMode: null });

describe('TC-024 默认瞄准与进入键盘瞄准', () => {
  it('默认瞄准为 { angleDeg: 45, power: 70 }，并给出默认 stretch=1.2、v0=13.2', () => {
    expect(DEFAULT_KEYBOARD_AIM).toEqual({ angleDeg: 45, power: 70 });
    expect(createDefaultKeyboardAim()).toEqual({ angleDeg: 45, power: 70 });

    const aim = computeKeyboardAim(createDefaultKeyboardAim());
    expect(aim.angleDeg).toBe(45);
    expect(aim.power).toBe(70);
    expect(aim.stretch).toBeCloseTo(1.2, 12);
    expect(aim.speed).toBeCloseTo(13.2, 12);
  });

  it('playing+ready 任一方向键进入键盘瞄准（KeyboardAimStart，preventDefault=true）', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      expectCommand(READY_CONTEXT, key, { type: 'KeyboardAimStart' });
    }
  });

  it('指针瞄准进行中忽略方向键进入与调整（指针/键盘互斥）', () => {
    expectIgnored(POINTER_AIM_CONTEXT, 'ArrowLeft');
    expectIgnored(POINTER_AIM_CONTEXT, 'ArrowRight');
    expectIgnored(POINTER_AIM_CONTEXT, 'ArrowUp');
    expectIgnored(POINTER_AIM_CONTEXT, 'ArrowDown');
    expectIgnored(makeContext({ phase: 'ready', aimMode: 'pointer' }), 'ArrowUp');
  });

  it('非 playing 状态的 ready 方向键被忽略且不阻止默认', () => {
    for (const topState of ['paused', 'main_menu', 'level_select', 'settings', 'help'] as const) {
      expectIgnored(makeContext({ topState }), 'ArrowLeft');
    }
  });
});

describe('TC-024 playing+aiming 键盘模式角度与力度调整', () => {
  it('←/→ 调整角度 -1/+1，↑/↓ 调整力度 +5/-5，均阻止默认', () => {
    expect(KEYBOARD_ANGLE_STEP).toBe(1);
    expect(KEYBOARD_POWER_STEP).toBe(5);

    expectCommand(KEYBOARD_AIM_CONTEXT, 'ArrowLeft', {
      type: 'KeyboardAimAdjust',
      axis: 'angle',
      delta: -1,
    });
    expectCommand(KEYBOARD_AIM_CONTEXT, 'ArrowRight', {
      type: 'KeyboardAimAdjust',
      axis: 'angle',
      delta: 1,
    });
    expectCommand(KEYBOARD_AIM_CONTEXT, 'ArrowUp', {
      type: 'KeyboardAimAdjust',
      axis: 'power',
      delta: 5,
    });
    expectCommand(KEYBOARD_AIM_CONTEXT, 'ArrowDown', {
      type: 'KeyboardAimAdjust',
      axis: 'power',
      delta: -5,
    });
  });

  it('角度步进 1 并在 5/85 端点钳制', () => {
    let angle = DEFAULT_KEYBOARD_AIM.angleDeg;
    for (let i = 0; i < 60; i += 1) {
      const result = mapKeyAction(KEYBOARD_AIM_CONTEXT, makeKeyEvent('ArrowRight'));
      expect(result.command).toEqual({ type: 'KeyboardAimAdjust', axis: 'angle', delta: 1 });
      if (result.command?.type === 'KeyboardAimAdjust') {
        angle = stepKeyboardAngle(angle, result.command.delta);
      }
    }
    expect(angle).toBe(85);
    expect(clampKeyboardAngle(86)).toBe(85);
    expect(stepKeyboardAngle(85, 1)).toBe(85);
    expect(stepKeyboardAngle(84, 1)).toBe(85);

    for (let i = 0; i < 100; i += 1) {
      const result = mapKeyAction(KEYBOARD_AIM_CONTEXT, makeKeyEvent('ArrowLeft'));
      expect(result.command).toEqual({ type: 'KeyboardAimAdjust', axis: 'angle', delta: -1 });
      if (result.command?.type === 'KeyboardAimAdjust') {
        angle = stepKeyboardAngle(angle, result.command.delta);
      }
    }
    expect(angle).toBe(5);
    expect(clampKeyboardAngle(4)).toBe(5);
    expect(stepKeyboardAngle(5, -1)).toBe(5);
    expect(stepKeyboardAngle(6, -1)).toBe(5);
  });

  it('力度步进 5 并在 40/100 端点钳制', () => {
    let power = DEFAULT_KEYBOARD_AIM.power;
    for (let i = 0; i < 20; i += 1) {
      const result = mapKeyAction(KEYBOARD_AIM_CONTEXT, makeKeyEvent('ArrowUp'));
      expect(result.command).toEqual({ type: 'KeyboardAimAdjust', axis: 'power', delta: 5 });
      if (result.command?.type === 'KeyboardAimAdjust') {
        power = stepKeyboardPower(power, result.command.delta);
      }
    }
    expect(power).toBe(100);
    expect(clampKeyboardPower(101)).toBe(100);
    expect(stepKeyboardPower(100, 5)).toBe(100);
    expect(stepKeyboardPower(95, 5)).toBe(100);

    for (let i = 0; i < 30; i += 1) {
      const result = mapKeyAction(KEYBOARD_AIM_CONTEXT, makeKeyEvent('ArrowDown'));
      expect(result.command).toEqual({ type: 'KeyboardAimAdjust', axis: 'power', delta: -5 });
      if (result.command?.type === 'KeyboardAimAdjust') {
        power = stepKeyboardPower(power, result.command.delta);
      }
    }
    expect(power).toBe(40);
    expect(clampKeyboardPower(39)).toBe(40);
    expect(stepKeyboardPower(40, -5)).toBe(40);
    expect(stepKeyboardPower(45, -5)).toBe(40);
  });

  it('端点瞄准 (5°,40%) 与 (85°,100%) 映射到 stretch 0.4/2.0、v0 4.4/22', () => {
    const low = computeKeyboardAim({ angleDeg: 5, power: 40 });
    expect(low.angleDeg).toBe(5);
    expect(low.power).toBe(40);
    expect(low.stretch).toBeCloseTo(0.4, 12);
    expect(low.speed).toBeCloseTo(4.4, 12);

    const high = computeKeyboardAim({ angleDeg: 85, power: 100 });
    expect(high.angleDeg).toBe(85);
    expect(high.power).toBe(100);
    expect(high.stretch).toBeCloseTo(2.0, 12);
    expect(high.speed).toBeCloseTo(22, 12);
  });
});

describe('TC-024 Enter 确认发射', () => {
  it('playing+aiming 键盘模式 Enter 发出 KeyboardAimConfirm 并阻止默认', () => {
    expectCommand(KEYBOARD_AIM_CONTEXT, 'Enter', { type: 'KeyboardAimConfirm' });
  });

  it('指针模式、非 aiming 或非 playing 时 Enter 被忽略且不阻止默认', () => {
    expectIgnored(POINTER_AIM_CONTEXT, 'Enter');
    expectIgnored(READY_CONTEXT, 'Enter');
    expectIgnored(FLYING_CONTEXT, 'Enter');
    expectIgnored(makeContext({ phase: 'settling' }), 'Enter');
    expectIgnored(makeContext({ topState: 'paused' }), 'Enter');
    expectIgnored(makeContext({ topState: 'settings' }), 'Enter');
  });
});

describe('TC-024 Esc / Backspace 取消与暂停语义', () => {
  it('键盘瞄准时 Esc 发 escape 触发（InputRouter 取消不暂停），Backspace 发 KeyboardAimCancel', () => {
    expectCommand(KEYBOARD_AIM_CONTEXT, 'Escape', {
      type: 'PauseToggle',
      trigger: 'escape',
    });
    expectCommand(KEYBOARD_AIM_CONTEXT, 'Backspace', { type: 'KeyboardAimCancel' });
  });

  it('指针瞄准时 Esc 取消瞄准（escape 触发），Backspace 未定义被忽略', () => {
    expectCommand(POINTER_AIM_CONTEXT, 'Escape', {
      type: 'PauseToggle',
      trigger: 'escape',
    });
    expectIgnored(POINTER_AIM_CONTEXT, 'Backspace');
  });

  it('playing 非 aiming 阶段 Esc 进入暂停，Backspace 被忽略', () => {
    for (const phase of ['ready', 'flying', 'settling'] as const) {
      const context = makeContext({ phase });
      expectCommand(context, 'Escape', {
        type: 'PauseToggle',
        trigger: 'escape',
      });
      expectIgnored(context, 'Backspace');
    }
  });

  it('paused 无覆盖层时 P 或 Esc 继续游戏', () => {
    const context = makeContext({ topState: 'paused', phase: 'aiming', aimMode: 'keyboard' });
    expectCommand(context, 'P', { type: 'PauseToggle', trigger: 'p' });
    expectCommand(context, 'p', { type: 'PauseToggle', trigger: 'p' });
    expectCommand(context, 'Escape', { type: 'PauseToggle', trigger: 'escape' });
  });

  it('settings / help 仅 Esc 关闭覆盖层，其余按键忽略', () => {
    for (const topState of ['settings', 'help'] as const) {
      const context = makeContext({ topState });
      expectCommand(context, 'Escape', {
        type: 'PauseToggle',
        trigger: 'escape',
      });
      expectIgnored(context, 'P');
      expectIgnored(context, 'Backspace');
      expectIgnored(context, 'ArrowLeft');
      expectIgnored(context, ' ');
      expectIgnored(context, 'Enter');
    }
  });

  it('其他顶层状态（含 level_complete / level_failed / main_menu）Esc 被忽略', () => {
    for (const topState of [
      'loading',
      'main_menu',
      'level_select',
      'level_complete',
      'level_failed',
    ] as const) {
      expectIgnored(makeContext({ topState }), 'Escape');
      expectIgnored(makeContext({ topState }), 'P');
    }
  });
});

describe('TC-024 Space 仅飞行中触发技能', () => {
  it('playing+flying Space 发出 TriggerAbility(source=keyboard) 并阻止默认', () => {
    expectCommand(FLYING_CONTEXT, ' ', { type: 'TriggerAbility', source: 'keyboard' });
  });

  it('非 flying 的 Space 被忽略且不阻止默认', () => {
    expectIgnored(READY_CONTEXT, ' ');
    expectIgnored(KEYBOARD_AIM_CONTEXT, ' ');
    expectIgnored(POINTER_AIM_CONTEXT, ' ');
    expectIgnored(makeContext({ phase: 'settling' }), ' ');
    expectIgnored(makeContext({ topState: 'paused', phase: 'flying' }), ' ');
    expectIgnored(makeContext({ topState: 'settings' }), ' ');
  });
});

describe('TC-024 P 任意 playing 子状态暂停', () => {
  it('playing 任意 phase 按 p/P 发出 PauseToggle(trigger=p) 并阻止默认', () => {
    const cases: readonly Partial<KeyboardInputContext>[] = [
      { phase: 'ready', aimMode: null },
      { phase: 'aiming', aimMode: 'keyboard' },
      { phase: 'aiming', aimMode: 'pointer' },
      { phase: 'flying', aimMode: null },
      { phase: 'settling', aimMode: null },
    ];
    for (const patch of cases) {
      const context = makeContext(patch);
      expectCommand(context, 'p', { type: 'PauseToggle', trigger: 'p' });
      expectCommand(context, 'P', { type: 'PauseToggle', trigger: 'p' });
    }
  });

  it('settings / help 下 P 不触发暂停', () => {
    expectIgnored(makeContext({ topState: 'settings' }), 'p');
    expectIgnored(makeContext({ topState: 'help' }), 'P');
  });
});

describe('键盘映射异常与未定义按键', () => {
  it('未定义按键忽略且 preventDefault=false，事件默认行为未修改', () => {
    const contexts = [READY_CONTEXT, KEYBOARD_AIM_CONTEXT, FLYING_CONTEXT];
    for (const context of contexts) {
      for (const key of ['a', 'q', 'Tab', 'Shift', 'F1', '1', '.', 'Space']) {
        expectIgnored(context, key);
      }
    }
  });

  it('方向键在 flying / settling 阶段忽略且不阻止默认', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      expectIgnored(FLYING_CONTEXT, key);
      expectIgnored(makeContext({ phase: 'settling' }), key);
    }
  });

  it('表单控件焦点（input/button/select/textarea）不拦截任何游戏按键', () => {
    const tags = ['input', 'INPUT', 'button', 'select', 'textarea'];
    for (const tagName of tags) {
      const target = { tagName };
      expectIgnored(READY_CONTEXT, 'ArrowUp', target);
      expectIgnored(KEYBOARD_AIM_CONTEXT, 'ArrowRight', target);
      expectIgnored(KEYBOARD_AIM_CONTEXT, 'Enter', target);
      expectIgnored(KEYBOARD_AIM_CONTEXT, 'Backspace', target);
      expectIgnored(KEYBOARD_AIM_CONTEXT, 'Escape', target);
      expectIgnored(FLYING_CONTEXT, ' ', target);
      expectIgnored(READY_CONTEXT, 'p', target);
    }
  });

  it('位于打开对话框内的目标焦点不拦截', () => {
    const dialogChild = {
      tagName: 'DIV',
      closest: (selector: string) => (selector.includes('dialog') ? { tagName: 'DIALOG' } : null),
    };
    expectIgnored(READY_CONTEXT, 'ArrowUp', dialogChild);
    expectIgnored(KEYBOARD_AIM_CONTEXT, 'Enter', dialogChild);
    expectIgnored(KEYBOARD_AIM_CONTEXT, 'Escape', dialogChild);
    expectIgnored(FLYING_CONTEXT, ' ', dialogChild);
    expectIgnored(READY_CONTEXT, 'p', dialogChild);
  });

  it('contenteditable 目标焦点不拦截', () => {
    const editable = { tagName: 'DIV', isContentEditable: true };
    expectIgnored(READY_CONTEXT, 'ArrowDown', editable);
    expectIgnored(KEYBOARD_AIM_CONTEXT, 'Enter', editable);
  });

  it('普通画布/非交互目标仍正常映射', () => {
    const canvasTarget = { tagName: 'CANVAS', closest: () => null };
    expectCommand(READY_CONTEXT, 'ArrowRight', { type: 'KeyboardAimStart' }, canvasTarget);
    expectCommand(
      KEYBOARD_AIM_CONTEXT,
      'ArrowLeft',
      {
        type: 'KeyboardAimAdjust',
        axis: 'angle',
        delta: -1,
      },
      canvasTarget,
    );
    expectCommand(READY_CONTEXT, 'p', { type: 'PauseToggle', trigger: 'p' }, {});
  });

  it('上下文 blocked（覆盖层/竖屏/冻结）时不拦截且不产生命令', () => {
    const blocked = makeContext({ blocked: true });
    for (const key of ['ArrowUp', 'ArrowLeft', 'Enter', 'Escape', 'Backspace', ' ', 'p']) {
      expectIgnored(blocked, key);
    }
    const blockedFlying = makeContext({ phase: 'flying', blocked: true });
    expectIgnored(blockedFlying, ' ');
  });
});

interface ListenerEntry {
  readonly listener: KeyboardEventListener;
  readonly options: boolean | AddEventListenerOptions | undefined;
}

function captureFlag(options: boolean | AddEventListenerOptions | undefined): boolean {
  return typeof options === 'object' ? options.capture === true : options === true;
}

class FakeWindowTarget implements KeyboardEventTargetLike {
  private readonly listeners = new Map<string, ListenerEntry[]>();

  addEventListener(
    type: string,
    listener: KeyboardEventListener,
    options?: boolean | AddEventListenerOptions,
  ): void {
    const entries = this.listeners.get(type) ?? [];
    entries.push({ listener, options });
    this.listeners.set(type, entries);
  }

  removeEventListener(
    type: string,
    listener: KeyboardEventListener,
    options?: boolean | AddEventListenerOptions,
  ): void {
    const entries = this.listeners.get(type);
    if (!entries) return;
    const capture = captureFlag(options);
    const index = entries.findIndex(
      (entry) => entry.listener === listener && captureFlag(entry.options) === capture,
    );
    if (index >= 0) entries.splice(index, 1);
  }

  dispatch(type: string, event: unknown): void {
    for (const entry of [...(this.listeners.get(type) ?? [])]) {
      entry.listener(event);
    }
  }

  listenerEntries(type: string): readonly ListenerEntry[] {
    return [...(this.listeners.get(type) ?? [])];
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.length ?? 0;
  }
}

interface KeyboardHarness {
  readonly target: FakeWindowTarget;
  readonly commands: InputCommand[];
  readonly input: KeyboardInput;
  readonly setContext: (patch: Partial<KeyboardInputContext>) => void;
  readonly dispatch: (key: string, target?: unknown) => TestKeyEvent;
}

function createHarness(initial: Partial<KeyboardInputContext> = {}): KeyboardHarness {
  const target = new FakeWindowTarget();
  const commands: InputCommand[] = [];
  let context = makeContext(initial);
  const input = new KeyboardInput({
    windowTarget: target,
    getContext: () => context,
    onCommand: (command) => {
      commands.push(command);
    },
  });
  return {
    target,
    commands,
    input,
    setContext: (patch) => {
      context = { ...context, ...patch };
    },
    dispatch: (key, eventTarget) => {
      const event = makeKeyEvent(key, eventTarget);
      target.dispatch('keydown', event);
      return event;
    },
  };
}

describe('KeyboardInput 适配器与监听器生命周期', () => {
  it('在 window 捕获阶段监听 keydown，并将映射按键转为命令与 preventDefault', () => {
    const h = createHarness();
    const entries = h.target.listenerEntries('keydown');
    expect(entries).toHaveLength(1);
    expect(captureFlag(entries[0]?.options)).toBe(true);

    const start = h.dispatch('ArrowUp');
    expect(start.defaultPrevented).toBe(true);
    expect(h.commands).toEqual([{ type: 'KeyboardAimStart' }]);

    h.setContext({ phase: 'aiming', aimMode: 'keyboard' });
    const adjust = h.dispatch('ArrowRight');
    expect(adjust.defaultPrevented).toBe(true);
    const confirm = h.dispatch('Enter');
    expect(confirm.defaultPrevented).toBe(true);
    const cancel = h.dispatch('Backspace');
    expect(cancel.defaultPrevented).toBe(true);
    expect(h.commands).toEqual([
      { type: 'KeyboardAimStart' },
      { type: 'KeyboardAimAdjust', axis: 'angle', delta: 1 },
      { type: 'KeyboardAimConfirm' },
      { type: 'KeyboardAimCancel' },
    ]);
  });

  it('未定义按键与表单焦点不 preventDefault 且不发命令', () => {
    const h = createHarness({ phase: 'aiming', aimMode: 'keyboard' });
    const undefinedKey = h.dispatch('q');
    expect(undefinedKey.defaultPrevented).toBe(false);

    const focusEvent = h.dispatch('Enter', { tagName: 'INPUT' });
    expect(focusEvent.defaultPrevented).toBe(false);
    expect(h.commands).toEqual([]);
  });

  it('dispose 解绑 keydown 监听器，之后事件不再被阻止或产生命令', () => {
    const h = createHarness();
    expect(h.target.listenerCount('keydown')).toBe(1);
    h.input.dispose();
    expect(h.target.listenerCount('keydown')).toBe(0);

    const event = h.dispatch('ArrowUp');
    expect(event.defaultPrevented).toBe(false);
    expect(h.commands).toEqual([]);

    h.input.dispose();
    expect(h.target.listenerCount('keydown')).toBe(0);
  });

  it('异常事件对象被安全忽略', () => {
    const target = new FakeWindowTarget();
    const commands: InputCommand[] = [];
    const input = new KeyboardInput({
      windowTarget: target,
      getContext: () => makeContext(),
      onCommand: (command) => {
        commands.push(command);
      },
    });
    expect(() => target.dispatch('keydown', null)).not.toThrow();
    expect(() => target.dispatch('keydown', {})).not.toThrow();
    expect(commands).toEqual([]);
    input.dispose();
  });
});
