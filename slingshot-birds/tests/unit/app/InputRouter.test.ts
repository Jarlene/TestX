import { describe, expect, it, vi } from 'vitest';
import {
  InputRouter,
  type ActiveBirdInputState,
  type InputActionHandlers,
  type InputIgnoreReason,
  type InputRouteResult,
} from '../../../src/app/InputRouter';
import { GameSession, type OverlayState } from '../../../src/app/GameSession';
import type { Phase, TopState } from '../../../src/core/types';
import type {
  KeyboardAimAdjustCommand,
  KeyboardAimCancelCommand,
  KeyboardAimConfirmCommand,
  KeyboardAimStartCommand,
  LaunchCommand,
  PauseToggleCommand,
  PointerAimEndCommand,
  PointerAimMoveCommand,
  PointerAimStartCommand,
  PointerCancelCommand,
  TriggerAbilityCommand,
} from '../../../src/input/types';

const POINTER_START: PointerAimStartCommand = {
  type: 'PointerAimStart',
  pointerId: 7,
  world: { x: 2.5, y: 4.5 },
};

const POINTER_MOVE: PointerAimMoveCommand = {
  type: 'PointerAimMove',
  pointerId: 7,
  world: { x: 1.8, y: 5.2 },
};

const POINTER_END: PointerAimEndCommand = {
  type: 'PointerAimEnd',
  pointerId: 7,
  world: { x: 1.8, y: 5.2 },
  stretch: 1.1,
};

const POINTER_CANCEL: PointerCancelCommand = {
  type: 'PointerCancel',
  pointerId: 7,
};

const LAUNCH_POINTER: LaunchCommand = {
  type: 'Launch',
  source: 'pointer',
  direction: { x: 0.6, y: 0.8 },
  speed: 12.1,
  stretch: 1.1,
};

const LAUNCH_KEYBOARD: LaunchCommand = {
  type: 'Launch',
  source: 'keyboard',
  direction: { x: 0.7071067811865476, y: 0.7071067811865476 },
  speed: 13.2,
  stretch: 1.2,
};

const KEY_START: KeyboardAimStartCommand = { type: 'KeyboardAimStart' };

const KEY_ANGLE_PLUS: KeyboardAimAdjustCommand = {
  type: 'KeyboardAimAdjust',
  axis: 'angle',
  delta: 1,
};

const KEY_POWER_PLUS: KeyboardAimAdjustCommand = {
  type: 'KeyboardAimAdjust',
  axis: 'power',
  delta: 5,
};

const KEY_CONFIRM: KeyboardAimConfirmCommand = { type: 'KeyboardAimConfirm' };

const KEY_CANCEL: KeyboardAimCancelCommand = { type: 'KeyboardAimCancel' };

const ABILITY_POINTER: TriggerAbilityCommand = { type: 'TriggerAbility', source: 'pointer' };

const ABILITY_KEYBOARD: TriggerAbilityCommand = { type: 'TriggerAbility', source: 'keyboard' };

const PAUSE_P: PauseToggleCommand = { type: 'PauseToggle', trigger: 'p' };

const PAUSE_ESC: PauseToggleCommand = { type: 'PauseToggle', trigger: 'escape' };

const CHUCK_FLYING: ActiveBirdInputState = {
  birdId: 'bird_chuck',
  birdType: 'chuck',
  state: 'flying',
  abilityUsed: false,
  isClone: false,
};

const RED_FLYING: ActiveBirdInputState = {
  birdId: 'bird_red',
  birdType: 'red',
  state: 'flying',
  abilityUsed: false,
  isClone: false,
};

interface SessionSetup {
  readonly topState: TopState;
  readonly dialog?: OverlayState['dialog'];
  readonly portraitOverlay?: boolean;
  readonly notice?: OverlayState['notice'];
  readonly errorPrompt?: boolean;
  readonly errorFreeze?: boolean;
}

interface HarnessOptions extends SessionSetup {
  readonly phase?: Phase;
  readonly isPortrait?: boolean;
  readonly activeBird?: ActiveBirdInputState | null;
}

type ActionSpies = {
  readonly [K in keyof InputActionHandlers]: ReturnType<typeof vi.fn>;
};

function createActionSpies(): ActionSpies {
  return {
    pointerAimStart: vi.fn(),
    pointerAimMove: vi.fn(),
    pointerAimEnd: vi.fn(),
    pointerCancel: vi.fn(),
    keyboardAimStart: vi.fn(),
    keyboardAimAdjust: vi.fn(),
    keyboardAimConfirm: vi.fn(),
    keyboardAimCancel: vi.fn(),
    pauseGame: vi.fn(),
    resumeGame: vi.fn(),
    closeOverlay: vi.fn(),
  };
}

function makeSession(setup: SessionSetup): GameSession {
  const session = new GameSession({
    mode: 'normal',
    save: {
      schemaVersion: 1,
      unlockedLevelId: '1-1',
      levels: {},
      settings: {
        masterVolume: 80,
        musicVolume: 60,
        sfxVolume: 80,
        muted: false,
        trajectoryPreview: true,
      },
      tutorial: { introSeen: false, abilityTipsSeen: [] },
    },
  });
  const overlays: OverlayState = {
    dialog: setup.dialog ?? null,
    portrait: setup.portraitOverlay ?? false,
    notice: setup.notice ?? null,
    errorPrompt: setup.errorPrompt ?? false,
  };
  session.update({
    topState: setup.topState,
    overlays,
    errorFreeze: setup.errorFreeze ?? false,
  });
  return session;
}

function createHarness(options: HarnessOptions) {
  const session = makeSession(options);
  let runtime: {
    phase: Phase;
    isPortrait: boolean;
    activeBird: ActiveBirdInputState | null;
  } = {
    phase: options.phase ?? 'ready',
    isPortrait: options.isPortrait ?? false,
    activeBird: options.activeBird ?? null,
  };
  const actions = createActionSpies();
  const router = new InputRouter({
    session,
    getRuntime: () => runtime,
    actions: actions as unknown as InputActionHandlers,
  });

  return {
    session,
    router,
    actions,
    setPhase(phase: Phase): void {
      runtime = { ...runtime, phase };
    },
    setActiveBird(activeBird: ActiveBirdInputState | null): void {
      runtime = { ...runtime, activeBird };
    },
    setIsPortrait(isPortrait: boolean): void {
      runtime = { ...runtime, isPortrait };
    },
  };
}

function expectAccepted(result: InputRouteResult): void {
  expect(result).toEqual({ accepted: true });
}

function expectIgnored(result: InputRouteResult, reason: InputIgnoreReason): void {
  expect(result).toEqual({ accepted: false, reason });
}

function expectNoActions(actions: ActionSpies): void {
  for (const spy of Object.values(actions)) {
    expect(spy).not.toHaveBeenCalled();
  }
}

describe('InputRouter 初始状态与结果契约', () => {
  it('初始无瞄准模式、待执行命令队列为空', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });

    expect(h.router.getAimMode()).toBeNull();
    expect(h.router.consumePendingCommands()).toEqual([]);
  });
});

describe('playing 各阶段接受/忽略矩阵', () => {
  it('ready：PointerAimStart 与 KeyboardAimStart 均被接受并更新瞄准模式', () => {
    const pointerHarness = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(pointerHarness.router.route(POINTER_START));
    expect(pointerHarness.router.getAimMode()).toBe('pointer');
    expect(pointerHarness.actions.pointerAimStart).toHaveBeenCalledTimes(1);
    expect(pointerHarness.actions.pointerAimStart).toHaveBeenCalledWith(POINTER_START);

    const keyboardHarness = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(keyboardHarness.router.route(KEY_START));
    expect(keyboardHarness.router.getAimMode()).toBe('keyboard');
    expect(keyboardHarness.actions.keyboardAimStart).toHaveBeenCalledTimes(1);
    expect(keyboardHarness.actions.keyboardAimStart).toHaveBeenCalledWith(KEY_START);
  });

  it('ready：移动、结束、取消、调整、确认、技能与发射命令均被忽略', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });

    expectIgnored(h.router.route(POINTER_MOVE), 'phase');
    expectIgnored(h.router.route(POINTER_END), 'phase');
    expectIgnored(h.router.route(POINTER_CANCEL), 'phase');
    expectIgnored(h.router.route(KEY_ANGLE_PLUS), 'phase');
    expectIgnored(h.router.route(KEY_CONFIRM), 'phase');
    expectIgnored(h.router.route(KEY_CANCEL), 'phase');
    expectIgnored(h.router.route(ABILITY_POINTER), 'phase');
    expectIgnored(h.router.route(LAUNCH_POINTER), 'phase');

    expectNoActions(h.actions);
    expect(h.router.consumePendingCommands()).toEqual([]);
  });

  it('aiming（指针模式）：接受 PointerAimMove / PointerAimEnd 与 Launch，并释放瞄准模式', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(h.router.route(POINTER_START));
    h.setPhase('aiming');

    expectAccepted(h.router.route(POINTER_MOVE));
    expect(h.actions.pointerAimMove).toHaveBeenCalledWith(POINTER_MOVE);

    expectIgnored(h.router.route(ABILITY_POINTER), 'phase');

    expectAccepted(h.router.route(LAUNCH_POINTER));
    expectAccepted(h.router.route(POINTER_END));
    expect(h.actions.pointerAimEnd).toHaveBeenCalledTimes(1);
    expect(h.actions.pointerAimEnd).toHaveBeenCalledWith(POINTER_END);
    expect(h.router.getAimMode()).toBeNull();
    expect(h.router.consumePendingCommands()).toEqual([LAUNCH_POINTER]);
  });

  it('aiming（指针模式）：PointerCancel 被接受并清空瞄准模式', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(h.router.route(POINTER_START));
    h.setPhase('aiming');

    expectAccepted(h.router.route(POINTER_CANCEL));
    expect(h.actions.pointerCancel).toHaveBeenCalledTimes(1);
    expect(h.actions.pointerCancel).toHaveBeenCalledWith(POINTER_CANCEL);
    expect(h.router.getAimMode()).toBeNull();
  });

  it('aiming（键盘模式）：接受 KeyboardAimAdjust 与 KeyboardAimConfirm，并释放瞄准模式', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(h.router.route(KEY_START));
    h.setPhase('aiming');

    expectAccepted(h.router.route(KEY_ANGLE_PLUS));
    expect(h.actions.keyboardAimAdjust).toHaveBeenCalledWith(KEY_ANGLE_PLUS);
    expectAccepted(h.router.route(KEY_POWER_PLUS));
    expect(h.actions.keyboardAimAdjust).toHaveBeenCalledTimes(2);
    expect(h.actions.keyboardAimAdjust).toHaveBeenLastCalledWith(KEY_POWER_PLUS);

    expectIgnored(h.router.route(POINTER_MOVE), 'aim_mutex');
    expectIgnored(h.router.route(ABILITY_POINTER), 'phase');

    expectAccepted(h.router.route(KEY_CONFIRM));
    expect(h.actions.keyboardAimConfirm).toHaveBeenCalledTimes(1);
    expect(h.actions.keyboardAimConfirm).toHaveBeenCalledWith(KEY_CONFIRM);
    expect(h.router.getAimMode()).toBeNull();
  });

  it('aiming（键盘模式）：KeyboardAimCancel 被接受并清空瞄准模式', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(h.router.route(KEY_START));
    h.setPhase('aiming');

    expectAccepted(h.router.route(KEY_CANCEL));
    expect(h.actions.keyboardAimCancel).toHaveBeenCalledTimes(1);
    expect(h.actions.keyboardAimCancel).toHaveBeenCalledWith(KEY_CANCEL);
    expect(h.router.getAimMode()).toBeNull();
  });

  it('flying：仅接受 TriggerAbility，忽略瞄准与 Launch 命令', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'flying',
      activeBird: CHUCK_FLYING,
    });

    expectIgnored(h.router.route(POINTER_START), 'phase');
    expectIgnored(h.router.route(POINTER_MOVE), 'phase');
    expectIgnored(h.router.route(POINTER_END), 'phase');
    expectIgnored(h.router.route(POINTER_CANCEL), 'phase');
    expectIgnored(h.router.route(KEY_START), 'phase');
    expectIgnored(h.router.route(KEY_ANGLE_PLUS), 'phase');
    expectIgnored(h.router.route(KEY_CONFIRM), 'phase');
    expectIgnored(h.router.route(LAUNCH_POINTER), 'phase');

    expectAccepted(h.router.route(ABILITY_POINTER));
    expect(h.router.consumePendingCommands()).toEqual([
      {
        type: 'TriggerAbility',
        source: 'pointer',
        birdId: 'bird_chuck',
        birdType: 'chuck',
        abilityHint: 'trigger',
      },
    ]);
  });

  it('settling：忽略全部瞄准与技能/发射命令，仅接受暂停', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'settling',
      activeBird: RED_FLYING,
    });

    expectIgnored(h.router.route(POINTER_START), 'phase');
    expectIgnored(h.router.route(POINTER_MOVE), 'phase');
    expectIgnored(h.router.route(KEY_START), 'phase');
    expectIgnored(h.router.route(ABILITY_POINTER), 'phase');
    expectIgnored(h.router.route(LAUNCH_POINTER), 'phase');

    expectAccepted(h.router.route(PAUSE_P));
    expect(h.actions.pauseGame).toHaveBeenCalledTimes(1);
    expect(h.router.consumePendingCommands()).toEqual([]);
  });
});

describe('TriggerAbility 入队规则（含红鸟与同帧合并）', () => {
  it('playing:flying 下红鸟 TriggerAbility 仍入队并标注 red_noop', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'flying',
      activeBird: RED_FLYING,
    });

    expectAccepted(h.router.route(ABILITY_KEYBOARD));
    expect(h.router.consumePendingCommands()).toEqual([
      {
        type: 'TriggerAbility',
        source: 'keyboard',
        birdId: 'bird_red',
        birdType: 'red',
        abilityHint: 'red_noop',
      },
    ]);
  });

  it('playing:flying 下非红鸟 TriggerAbility 入队并标注 trigger', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'flying',
      activeBird: CHUCK_FLYING,
    });

    expectAccepted(h.router.route(ABILITY_POINTER));
    expect(h.router.consumePendingCommands()).toEqual([
      {
        type: 'TriggerAbility',
        source: 'pointer',
        birdId: 'bird_chuck',
        birdType: 'chuck',
        abilityHint: 'trigger',
      },
    ]);
  });

  it('playing:flying 下缺少活跃鸟信息时 TriggerAbility 仍入队', () => {
    const h = createHarness({ topState: 'playing', phase: 'flying', activeBird: null });

    expectAccepted(h.router.route(ABILITY_POINTER));
    expect(h.router.consumePendingCommands()).toEqual([
      {
        type: 'TriggerAbility',
        source: 'pointer',
        birdId: null,
        birdType: null,
        abilityHint: 'trigger',
      },
    ]);
  });

  it('非 flying 鸟、已用技能或克隆体的 TriggerAbility 被忽略', () => {
    const ineligibleBirds: ReadonlyArray<{
      readonly label: string;
      readonly bird: ActiveBirdInputState;
    }> = [
      {
        label: '鸟不在 flying',
        bird: { ...CHUCK_FLYING, state: 'on_sling' },
      },
      {
        label: '技能已使用',
        bird: { ...CHUCK_FLYING, abilityUsed: true },
      },
      {
        label: '克隆体',
        bird: { ...CHUCK_FLYING, isClone: true },
      },
    ];

    for (const { label, bird } of ineligibleBirds) {
      const h = createHarness({ topState: 'playing', phase: 'flying', activeBird: bird });
      expectIgnored(h.router.route(ABILITY_POINTER), 'ability_state');
      expect(h.router.consumePendingCommands()).toEqual([]);
      void label;
    }
  });

  it('同帧多次 TriggerAbility 仅保留首条，被固定步消费后下一帧可再次入队', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'flying',
      activeBird: CHUCK_FLYING,
    });

    expectAccepted(h.router.route(ABILITY_POINTER));
    expectIgnored(h.router.route(ABILITY_POINTER), 'duplicate');
    expectIgnored(h.router.route(ABILITY_KEYBOARD), 'duplicate');

    expect(h.router.consumePendingCommands()).toEqual([
      {
        type: 'TriggerAbility',
        source: 'pointer',
        birdId: 'bird_chuck',
        birdType: 'chuck',
        abilityHint: 'trigger',
      },
    ]);
    expect(h.router.consumePendingCommands()).toEqual([]);

    expectAccepted(h.router.route(ABILITY_KEYBOARD));
    expect(h.router.consumePendingCommands()).toEqual([
      {
        type: 'TriggerAbility',
        source: 'keyboard',
        birdId: 'bird_chuck',
        birdType: 'chuck',
        abilityHint: 'trigger',
      },
    ]);
  });

  it('paused 状态下 TriggerAbility 被忽略且不入队', () => {
    const h = createHarness({
      topState: 'paused',
      phase: 'flying',
      activeBird: CHUCK_FLYING,
    });

    expectIgnored(h.router.route(ABILITY_POINTER), 'top_state');
    expect(h.router.consumePendingCommands()).toEqual([]);
  });
});

describe('Launch 命令入队', () => {
  it('playing:aiming 下 Launch 命令进入待执行队列', () => {
    const pointerHarness = createHarness({ topState: 'playing', phase: 'aiming' });
    expectAccepted(pointerHarness.router.route(LAUNCH_POINTER));
    expect(pointerHarness.router.consumePendingCommands()).toEqual([LAUNCH_POINTER]);
    expect(pointerHarness.router.consumePendingCommands()).toEqual([]);

    const keyboardHarness = createHarness({ topState: 'playing', phase: 'aiming' });
    expectAccepted(keyboardHarness.router.route(LAUNCH_KEYBOARD));
    expect(keyboardHarness.router.consumePendingCommands()).toEqual([LAUNCH_KEYBOARD]);
  });

  it('非 aiming 阶段 Launch 命令被忽略', () => {
    for (const phase of ['ready', 'flying', 'settling'] as const) {
      const h = createHarness({ topState: 'playing', phase });
      expectIgnored(h.router.route(LAUNCH_POINTER), 'phase');
      expect(h.router.consumePendingCommands()).toEqual([]);
    }
  });
});

describe('各 topState 接受/忽略矩阵', () => {
  const NON_PLAYING_STATES: readonly TopState[] = [
    'loading',
    'main_menu',
    'level_select',
    'level_complete',
    'level_failed',
  ];

  for (const topState of NON_PLAYING_STATES) {
    it(`${topState}：忽略全部画布与游戏按键输入`, () => {
      const h = createHarness({ topState, phase: 'ready' });
      const commands = [
        POINTER_START,
        POINTER_MOVE,
        KEY_START,
        KEY_ANGLE_PLUS,
        ABILITY_POINTER,
        LAUNCH_POINTER,
        PAUSE_P,
        PAUSE_ESC,
      ];

      for (const command of commands) {
        expectIgnored(h.router.route(command), 'top_state');
      }
      expectNoActions(h.actions);
      expect(h.router.consumePendingCommands()).toEqual([]);
    });
  }

  it('paused：忽略游戏输入，P 与 Esc 恢复游戏', () => {
    const h = createHarness({ topState: 'paused', phase: 'ready' });

    for (const command of [
      POINTER_START,
      POINTER_MOVE,
      KEY_START,
      ABILITY_POINTER,
      LAUNCH_POINTER,
    ]) {
      expectIgnored(h.router.route(command), 'top_state');
    }
    expect(h.actions.pauseGame).not.toHaveBeenCalled();

    expectAccepted(h.router.route(PAUSE_P));
    expectAccepted(h.router.route(PAUSE_ESC));
    expect(h.actions.resumeGame).toHaveBeenCalledTimes(2);
    expect(h.actions.pauseGame).not.toHaveBeenCalled();
    expect(h.router.consumePendingCommands()).toEqual([]);
  });

  it('settings / help：Esc 关闭覆盖层，其余输入忽略', () => {
    for (const topState of ['settings', 'help'] as const) {
      const h = createHarness({ topState, phase: 'ready' });

      expectIgnored(h.router.route(POINTER_START), 'top_state');
      expectIgnored(h.router.route(KEY_START), 'top_state');
      expectIgnored(h.router.route(ABILITY_POINTER), 'top_state');
      expectIgnored(h.router.route(PAUSE_P), 'top_state');

      expectAccepted(h.router.route(PAUSE_ESC));
      expect(h.actions.closeOverlay).toHaveBeenCalledTimes(1);
      expect(h.actions.pauseGame).not.toHaveBeenCalled();
      expect(h.actions.resumeGame).not.toHaveBeenCalled();
    }
  });
});

describe('暂停与 Esc 语义', () => {
  it('playing:aiming（指针模式）按 Esc 取消瞄准而非暂停', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(h.router.route(POINTER_START));
    h.setPhase('aiming');

    expectAccepted(h.router.route(PAUSE_ESC));

    expect(h.actions.pointerCancel).toHaveBeenCalledTimes(1);
    expect(h.actions.pointerCancel).toHaveBeenCalledWith({
      type: 'PointerCancel',
      pointerId: 7,
    });
    expect(h.actions.pauseGame).not.toHaveBeenCalled();
    expect(h.router.getAimMode()).toBeNull();
  });

  it('playing:aiming（键盘模式）按 Esc 取消键盘瞄准而非暂停', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(h.router.route(KEY_START));
    h.setPhase('aiming');

    expectAccepted(h.router.route(PAUSE_ESC));

    expect(h.actions.keyboardAimCancel).toHaveBeenCalledTimes(1);
    expect(h.actions.keyboardAimCancel).toHaveBeenCalledWith(KEY_CANCEL);
    expect(h.actions.pauseGame).not.toHaveBeenCalled();
    expect(h.router.getAimMode()).toBeNull();
  });

  it('playing 非 aiming（ready/flying/settling）按 Esc 进入暂停', () => {
    for (const phase of ['ready', 'flying', 'settling'] as const) {
      const h = createHarness({ topState: 'playing', phase });

      expectAccepted(h.router.route(PAUSE_ESC));

      expect(h.actions.pauseGame).toHaveBeenCalledTimes(1);
      expect(h.actions.pointerCancel).not.toHaveBeenCalled();
      expect(h.actions.keyboardAimCancel).not.toHaveBeenCalled();
    }
  });

  it('playing 任意阶段按 P 均进入暂停', () => {
    for (const phase of ['ready', 'aiming', 'flying', 'settling'] as const) {
      const h = createHarness({ topState: 'playing', phase });

      expectAccepted(h.router.route(PAUSE_P));

      expect(h.actions.pauseGame).toHaveBeenCalledTimes(1);
    }
  });
});

describe('指针与键盘瞄准互斥', () => {
  it('指针瞄准进行中忽略键盘进入/调整/确认/取消，取消后可切换键盘', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(h.router.route(POINTER_START));
    expect(h.router.getAimMode()).toBe('pointer');

    expectIgnored(h.router.route(KEY_START), 'aim_mutex');
    h.setPhase('aiming');
    expectIgnored(h.router.route(KEY_ANGLE_PLUS), 'aim_mutex');
    expectIgnored(h.router.route(KEY_CONFIRM), 'aim_mutex');
    expectIgnored(h.router.route(KEY_CANCEL), 'aim_mutex');
    expectAccepted(h.router.route(POINTER_MOVE));

    expect(h.actions.keyboardAimStart).not.toHaveBeenCalled();
    expect(h.actions.keyboardAimAdjust).not.toHaveBeenCalled();
    expect(h.actions.keyboardAimConfirm).not.toHaveBeenCalled();
    expect(h.actions.keyboardAimCancel).not.toHaveBeenCalled();

    expectAccepted(h.router.route(POINTER_CANCEL));
    expect(h.router.getAimMode()).toBeNull();
    h.setPhase('ready');

    expectAccepted(h.router.route(KEY_START));
    expect(h.router.getAimMode()).toBe('keyboard');
  });

  it('键盘瞄准进行中忽略画布指针进入/移动/结束/取消，取消后可切换指针', () => {
    const h = createHarness({ topState: 'playing', phase: 'ready' });
    expectAccepted(h.router.route(KEY_START));
    expect(h.router.getAimMode()).toBe('keyboard');

    expectIgnored(h.router.route(POINTER_START), 'aim_mutex');
    h.setPhase('aiming');
    expectIgnored(h.router.route(POINTER_MOVE), 'aim_mutex');
    expectIgnored(h.router.route(POINTER_END), 'aim_mutex');
    expectIgnored(h.router.route(POINTER_CANCEL), 'aim_mutex');
    expectAccepted(h.router.route(KEY_ANGLE_PLUS));

    expect(h.actions.pointerAimStart).not.toHaveBeenCalled();
    expect(h.actions.pointerAimMove).not.toHaveBeenCalled();
    expect(h.actions.pointerAimEnd).not.toHaveBeenCalled();
    expect(h.actions.pointerCancel).not.toHaveBeenCalled();

    expectAccepted(h.router.route(KEY_CANCEL));
    expect(h.router.getAimMode()).toBeNull();
    h.setPhase('ready');

    expectAccepted(h.router.route(POINTER_START));
    expect(h.router.getAimMode()).toBe('pointer');
  });
});

describe('覆盖层、竖屏与 errorFreeze 拦截', () => {
  const BLOCKED_COMMANDS = [
    POINTER_START,
    POINTER_MOVE,
    KEY_START,
    KEY_ANGLE_PLUS,
    ABILITY_POINTER,
    LAUNCH_POINTER,
    PAUSE_P,
    PAUSE_ESC,
  ];

  it('模态确认对话框存在时拦截全部游戏输入', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'flying',
      activeBird: RED_FLYING,
      dialog: { kind: 'exitLevel' },
    });

    for (const command of BLOCKED_COMMANDS) {
      expectIgnored(h.router.route(command), 'overlay');
    }
    expectNoActions(h.actions);
    expect(h.router.consumePendingCommands()).toEqual([]);
  });

  it('可恢复错误提示覆盖层存在时拦截全部游戏输入', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'ready',
      errorPrompt: true,
    });

    for (const command of BLOCKED_COMMANDS) {
      expectIgnored(h.router.route(command), 'overlay');
    }
    expectNoActions(h.actions);
    expect(h.router.consumePendingCommands()).toEqual([]);
  });

  it('overlays.portrait 为 true 时拦截全部游戏输入', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'flying',
      activeBird: RED_FLYING,
      portraitOverlay: true,
    });

    for (const command of BLOCKED_COMMANDS) {
      expectIgnored(h.router.route(command), 'portrait');
    }
    expectNoActions(h.actions);
    expect(h.router.consumePendingCommands()).toEqual([]);
  });

  it('运行时 isPortrait 为 true 时拦截全部游戏输入', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'ready',
      isPortrait: true,
    });

    for (const command of BLOCKED_COMMANDS) {
      expectIgnored(h.router.route(command), 'portrait');
    }
    expectNoActions(h.actions);
    expect(h.router.consumePendingCommands()).toEqual([]);
  });

  it('errorFreeze 为 true 时拦截全部游戏输入（含技能与暂停键）', () => {
    const h = createHarness({
      topState: 'playing',
      phase: 'flying',
      activeBird: RED_FLYING,
      errorFreeze: true,
    });

    for (const command of BLOCKED_COMMANDS) {
      expectIgnored(h.router.route(command), 'error_freeze');
    }
    expectNoActions(h.actions);
    expect(h.router.consumePendingCommands()).toEqual([]);
  });

  it('paused 且 errorFreeze 为 true 时拦截恢复按键', () => {
    const h = createHarness({
      topState: 'paused',
      phase: 'ready',
      errorFreeze: true,
    });

    expectIgnored(h.router.route(PAUSE_P), 'error_freeze');
    expectIgnored(h.router.route(PAUSE_ESC), 'error_freeze');
    expect(h.actions.resumeGame).not.toHaveBeenCalled();
  });
});
