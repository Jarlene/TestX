import { describe, expect, it } from 'vitest';
import {
  transitionBirdState,
  transitionEntityState,
  transitionPhase,
  transitionTopState,
} from '../../../src/core/stateMachine';
import type {
  BirdEvent,
  BirdEventContext,
  EntityState,
  PhaseContext,
  PhaseEvent,
  TopStateAction,
  TopStateContext,
  TopStateSideEffects,
  TopStateTransition,
} from '../../../src/core/stateMachine';
import type { BirdState, Phase, TopState } from '../../../src/core/types';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

function sideEffectsOf(result: TopStateTransition): TopStateSideEffects {
  if (!('sideEffects' in result) || result.sideEffects === undefined) {
    throw new Error('expected a legal transition with sideEffects');
  }
  return result.sideEffects;
}

const ALL_TOP_STATES: readonly TopState[] = [
  'loading',
  'main_menu',
  'level_select',
  'playing',
  'paused',
  'level_complete',
  'level_failed',
  'settings',
  'help',
];

const STABLE_TOP_STATES: readonly TopState[] = [
  'main_menu',
  'level_select',
  'playing',
  'paused',
  'level_complete',
  'level_failed',
  'settings',
  'help',
];

const ALL_PHASES: readonly Phase[] = ['ready', 'aiming', 'flying', 'settling'];

interface LegalTopCase {
  readonly current: TopState;
  readonly action: TopStateAction;
  readonly context: TopStateContext;
  readonly expected: TopState;
  readonly sideEffects: TopStateSideEffects;
}

const LEGAL_TOP_TRANSITIONS: readonly LegalTopCase[] = [
  {
    current: 'loading',
    action: 'LOAD_SUCCEEDED',
    context: {},
    expected: 'main_menu',
    sideEffects: { switchBgm: 'menu' },
  },
  {
    current: 'loading',
    action: 'LOAD_FAILED',
    context: {},
    expected: 'loading',
    sideEffects: { errorFreeze: true, showErrorPrompt: true },
  },
  {
    current: 'loading',
    action: 'RETRY_LOADING',
    context: { errorFreeze: true },
    expected: 'loading',
    sideEffects: { retryLoading: true, clearErrorFreeze: true },
  },
  {
    current: 'main_menu',
    action: 'START_GAME',
    context: {},
    expected: 'level_select',
    sideEffects: { switchBgm: 'menu' },
  },
  {
    current: 'main_menu',
    action: 'OPEN_SETTINGS',
    context: {},
    expected: 'settings',
    sideEffects: { returnState: 'main_menu' },
  },
  {
    current: 'main_menu',
    action: 'OPEN_HELP',
    context: {},
    expected: 'help',
    sideEffects: { returnState: 'main_menu' },
  },
  {
    current: 'level_select',
    action: 'SELECT_LEVEL',
    context: { canSelectLevel: true },
    expected: 'playing',
    sideEffects: { initializeLevel: true, targetPhase: 'ready' },
  },
  {
    current: 'level_select',
    action: 'BACK',
    context: {},
    expected: 'main_menu',
    sideEffects: {},
  },
  {
    current: 'level_select',
    action: 'OPEN_SETTINGS',
    context: {},
    expected: 'settings',
    sideEffects: { returnState: 'level_select' },
  },
  {
    current: 'level_select',
    action: 'OPEN_HELP',
    context: {},
    expected: 'help',
    sideEffects: { returnState: 'level_select' },
  },
  {
    current: 'playing',
    action: 'PAUSE',
    context: { phase: 'ready', pauseTrigger: 'p' },
    expected: 'paused',
    sideEffects: { pausedSubState: 'ready', freezePhysics: true, pauseBgm: true },
  },
  {
    current: 'playing',
    action: 'SETTLE_COMPLETE',
    context: {},
    expected: 'level_complete',
    sideEffects: { writeScore: true },
  },
  {
    current: 'playing',
    action: 'SETTLE_FAILED',
    context: {},
    expected: 'level_failed',
    sideEffects: {},
  },
  {
    current: 'paused',
    action: 'RESUME',
    context: { pausedSubState: 'ready' },
    expected: 'playing',
    sideEffects: { resumeLevelBgm: true, restorePausedSubState: 'ready' },
  },
  {
    current: 'paused',
    action: 'CONFIRM_EXIT',
    context: { pausedSubState: 'flying' },
    expected: 'level_select',
    sideEffects: { releaseLevelRuntime: true },
  },
  {
    current: 'paused',
    action: 'REPLAY',
    context: { phase: 'aiming', pausedSubState: 'aiming' },
    expected: 'playing',
    sideEffects: {
      resetLevelRuntime: true,
      targetPhase: 'ready',
      clearPausedState: true,
      clearErrorFreeze: true,
      resumeLevelBgm: true,
    },
  },
  {
    current: 'paused',
    action: 'OPEN_SETTINGS',
    context: { pausedSubState: 'settling' },
    expected: 'settings',
    sideEffects: { returnState: 'paused' },
  },
  {
    current: 'paused',
    action: 'OPEN_HELP',
    context: { pausedSubState: 'settling' },
    expected: 'help',
    sideEffects: { returnState: 'paused' },
  },
  {
    current: 'level_complete',
    action: 'REPLAY',
    context: {},
    expected: 'playing',
    sideEffects: { resetLevelRuntime: true, targetPhase: 'ready' },
  },
  {
    current: 'level_complete',
    action: 'NEXT_LEVEL',
    context: { hasNextLevel: true },
    expected: 'playing',
    sideEffects: { initializeLevel: true, targetPhase: 'ready' },
  },
  {
    current: 'level_complete',
    action: 'BACK_TO_LEVEL_SELECT',
    context: {},
    expected: 'level_select',
    sideEffects: {},
  },
  {
    current: 'level_failed',
    action: 'REPLAY',
    context: {},
    expected: 'playing',
    sideEffects: { resetLevelRuntime: true, targetPhase: 'ready' },
  },
  {
    current: 'level_failed',
    action: 'BACK_TO_LEVEL_SELECT',
    context: {},
    expected: 'level_select',
    sideEffects: {},
  },
  {
    current: 'settings',
    action: 'CLOSE_OVERLAY',
    context: { returnState: 'main_menu' },
    expected: 'main_menu',
    sideEffects: {},
  },
  {
    current: 'settings',
    action: 'CLOSE_OVERLAY',
    context: { returnState: 'level_select' },
    expected: 'level_select',
    sideEffects: {},
  },
  {
    current: 'settings',
    action: 'CLOSE_OVERLAY',
    context: { returnState: 'paused' },
    expected: 'paused',
    sideEffects: {},
  },
  {
    current: 'help',
    action: 'CLOSE_OVERLAY',
    context: { returnState: 'main_menu' },
    expected: 'main_menu',
    sideEffects: {},
  },
  {
    current: 'help',
    action: 'CLOSE_OVERLAY',
    context: { returnState: 'level_select' },
    expected: 'level_select',
    sideEffects: {},
  },
  {
    current: 'help',
    action: 'CLOSE_OVERLAY',
    context: { returnState: 'paused' },
    expected: 'paused',
    sideEffects: {},
  },
  {
    current: 'settings',
    action: 'RESET_PROGRESS',
    context: { returnState: 'paused' },
    expected: 'settings',
    sideEffects: { resetProgress: true },
  },
  {
    current: 'level_select',
    action: 'RESET_PROGRESS',
    context: {},
    expected: 'level_select',
    sideEffects: { resetProgress: true },
  },
];

const ILLEGAL_TOP_TRANSITIONS: readonly {
  readonly current: TopState;
  readonly action: TopStateAction;
  readonly context: TopStateContext;
}[] = [
  { current: 'loading', action: 'START_GAME', context: {} },
  { current: 'loading', action: 'PAUSE', context: {} },
  { current: 'loading', action: 'RESUME', context: {} },
  { current: 'main_menu', action: 'SELECT_LEVEL', context: { canSelectLevel: true } },
  { current: 'main_menu', action: 'PAUSE', context: {} },
  { current: 'main_menu', action: 'RESUME', context: {} },
  { current: 'level_select', action: 'SELECT_LEVEL', context: { canSelectLevel: false } },
  { current: 'level_select', action: 'SELECT_LEVEL', context: {} },
  { current: 'level_select', action: 'PAUSE', context: {} },
  { current: 'playing', action: 'RESUME', context: {} },
  { current: 'playing', action: 'OPEN_SETTINGS', context: {} },
  { current: 'playing', action: 'BACK_TO_LEVEL_SELECT', context: {} },
  { current: 'playing', action: 'PAUSE', context: { phase: 'aiming', pauseTrigger: 'escape' } },
  { current: 'paused', action: 'PAUSE', context: {} },
  { current: 'paused', action: 'SETTLE_COMPLETE', context: {} },
  { current: 'paused', action: 'NEXT_LEVEL', context: { hasNextLevel: true } },
  { current: 'level_complete', action: 'NEXT_LEVEL', context: { hasNextLevel: false } },
  { current: 'level_complete', action: 'NEXT_LEVEL', context: {} },
  { current: 'level_complete', action: 'PAUSE', context: {} },
  { current: 'level_failed', action: 'NEXT_LEVEL', context: { hasNextLevel: true } },
  { current: 'level_failed', action: 'PAUSE', context: {} },
  { current: 'settings', action: 'START_GAME', context: {} },
  { current: 'settings', action: 'BACK', context: {} },
  { current: 'help', action: 'RESET_PROGRESS', context: { returnState: 'main_menu' } },
  { current: 'help', action: 'START_GAME', context: {} },
];

describe('transitionTopState 顶层状态合法转移表', () => {
  it.each(LEGAL_TOP_TRANSITIONS)(
    '$current + $action -> $expected',
    ({ current, action, context, expected, sideEffects }) => {
      expect(transitionTopState(current, action, context)).toEqual({ next: expected, sideEffects });
    },
  );

  it('loading LOAD_SUCCEEDED 携带一次性通知标记时排入通知', () => {
    const result = transitionTopState('loading', 'LOAD_SUCCEEDED', {
      hasOneTimeNotice: true,
    });
    expect(result).toEqual({
      next: 'main_menu',
      sideEffects: { switchBgm: 'menu', queueOneTimeNotice: true },
    });
  });

  it('RESUME 恢复 ready/aiming/flying/settling 四种暂停前子状态', () => {
    for (const phase of ALL_PHASES) {
      expect(transitionTopState('paused', 'RESUME', { pausedSubState: phase })).toEqual({
        next: 'playing',
        sideEffects: { resumeLevelBgm: true, restorePausedSubState: phase },
      });
    }
  });
});

describe('transitionTopState 顶层状态非法转移', () => {
  it.each(ILLEGAL_TOP_TRANSITIONS)(
    '$current + $action 非法时返回 rejected 且保持原状态',
    ({ current, action, context }) => {
      expect(transitionTopState(current, action, context)).toEqual({
        next: current,
        rejected: true,
      });
    },
  );
});

describe('settings/help 覆盖层返回语义', () => {
  it('CLOSE_OVERLAY 回到 returnState：main_menu、level_select、paused', () => {
    for (const state of ['settings', 'help'] as const) {
      for (const returnState of ['main_menu', 'level_select', 'paused'] as const) {
        expect(transitionTopState(state, 'CLOSE_OVERLAY', { returnState })).toEqual({
          next: returnState,
          sideEffects: {},
        });
      }
    }
  });

  it('returnState 缺失（undefined 或 null）时回退 main_menu', () => {
    for (const state of ['settings', 'help'] as const) {
      expect(transitionTopState(state, 'CLOSE_OVERLAY', {})).toEqual({
        next: 'main_menu',
        sideEffects: {},
      });
      expect(transitionTopState(state, 'CLOSE_OVERLAY', { returnState: null })).toEqual({
        next: 'main_menu',
        sideEffects: {},
      });
    }
  });

  it('重置进度不改变 topState 与 returnState，从 paused 打开的设置关闭后仍回 paused', () => {
    const context = deepFreeze({ returnState: 'paused' as const });
    const reset = transitionTopState('settings', 'RESET_PROGRESS', context);
    expect(reset).toEqual({ next: 'settings', sideEffects: { resetProgress: true } });
    expect(sideEffectsOf(reset)).not.toHaveProperty('returnState');
    expect(context.returnState).toBe('paused');

    expect(transitionTopState('settings', 'CLOSE_OVERLAY', context)).toEqual({
      next: 'paused',
      sideEffects: {},
    });
  });
});

describe('paused 下 REPLAY 重玩不写成绩', () => {
  it('paused REPLAY 清除暂停状态并回到 playing:ready，不写成绩', () => {
    const result = transitionTopState('paused', 'REPLAY', {
      phase: 'aiming',
      pausedSubState: 'aiming',
    });
    expect(result).toEqual({
      next: 'playing',
      sideEffects: {
        resetLevelRuntime: true,
        targetPhase: 'ready',
        clearPausedState: true,
        clearErrorFreeze: true,
        resumeLevelBgm: true,
      },
    });
    expect(sideEffectsOf(result).writeScore).toBeUndefined();
    expect(sideEffectsOf(result).resetProgress).toBeUndefined();
  });

  it('level_complete / level_failed REPLAY 同样重置运行时且不写成绩', () => {
    for (const state of ['level_complete', 'level_failed'] as const) {
      const result = transitionTopState(state, 'REPLAY', {});
      expect(result).toEqual({
        next: 'playing',
        sideEffects: { resetLevelRuntime: true, targetPhase: 'ready' },
      });
      expect(sideEffectsOf(result).writeScore).toBeUndefined();
    }
  });
});

describe('暂停与恢复语义', () => {
  it('P 在任意 playing 子状态下均暂停并记录 pausedSubState', () => {
    for (const phase of ALL_PHASES) {
      expect(transitionTopState('playing', 'PAUSE', { phase, pauseTrigger: 'p' })).toEqual({
        next: 'paused',
        sideEffects: { pausedSubState: phase, freezePhysics: true, pauseBgm: true },
      });
    }
  });

  it('Esc 在非 aiming 子状态暂停，aiming 时 Esc 取消瞄准且不暂停', () => {
    for (const phase of ['ready', 'flying', 'settling'] as const) {
      expect(transitionTopState('playing', 'PAUSE', { phase, pauseTrigger: 'escape' })).toEqual({
        next: 'paused',
        sideEffects: { pausedSubState: phase, freezePhysics: true, pauseBgm: true },
      });
    }
    expect(
      transitionTopState('playing', 'PAUSE', { phase: 'aiming', pauseTrigger: 'escape' }),
    ).toEqual({ next: 'playing', rejected: true });
    expect(transitionPhase('aiming', 'ESCAPE', {})).toBe('ready');
  });

  it('暂停按钮、页面隐藏与竖屏触发同样暂停', () => {
    for (const pauseTrigger of ['button', 'hidden', 'portrait'] as const) {
      expect(transitionTopState('playing', 'PAUSE', { phase: 'flying', pauseTrigger })).toEqual({
        next: 'paused',
        sideEffects: { pausedSubState: 'flying', freezePhysics: true, pauseBgm: true },
      });
    }
  });
});

describe('未捕获异常冻结与错误恢复', () => {
  it('任意稳定状态未捕获异常保持当前状态并置 errorFreeze=true', () => {
    for (const state of STABLE_TOP_STATES) {
      expect(transitionTopState(state, 'UNCAUGHT_ERROR', {})).toEqual({
        next: state,
        sideEffects: { errorFreeze: true, showErrorPrompt: true },
      });
    }
  });

  it('paused 错误重试保持 paused 且置 pausedSubState=ready、清空暂停快照与 errorFreeze', () => {
    expect(transitionTopState('paused', 'RETRY_LAST_ACTION', { errorFreeze: true })).toEqual({
      next: 'paused',
      sideEffects: {
        rebuildLevelRuntime: true,
        pausedSubState: 'ready',
        clearPausedSnapshot: true,
        clearErrorFreeze: true,
      },
    });
  });

  it('playing 错误重试重建运行时回到 playing:ready 并清除 errorFreeze', () => {
    expect(transitionTopState('playing', 'RETRY_LAST_ACTION', { errorFreeze: true })).toEqual({
      next: 'playing',
      sideEffects: {
        rebuildLevelRuntime: true,
        targetPhase: 'ready',
        clearErrorFreeze: true,
      },
    });
  });

  it('loading 错误重试等价 retryLoading 并清除 errorFreeze', () => {
    expect(transitionTopState('loading', 'RETRY_LAST_ACTION', { errorFreeze: true })).toEqual({
      next: 'loading',
      sideEffects: { retryLoading: true, clearErrorFreeze: true },
    });
  });

  it('其余状态错误重试保持当前状态、重渲染并清除 errorFreeze', () => {
    for (const state of [
      'main_menu',
      'level_select',
      'level_complete',
      'level_failed',
      'settings',
      'help',
    ] as const) {
      expect(transitionTopState(state, 'RETRY_LAST_ACTION', { errorFreeze: true })).toEqual({
        next: state,
        sideEffects: { rerenderView: true, clearErrorFreeze: true },
      });
    }
  });

  it('返回主菜单在任意状态释放运行时、清除 errorFreeze 并回 main_menu', () => {
    for (const state of ALL_TOP_STATES) {
      expect(transitionTopState(state, 'RETURN_TO_MAIN_MENU', {})).toEqual({
        next: 'main_menu',
        sideEffects: { releaseLevelRuntime: true, clearErrorFreeze: true },
      });
    }
  });
});

describe('transitionTopState 冻结入参无异常', () => {
  it('深度冻结的 context 不抛异常且不被修改', () => {
    const context = deepFreeze({ phase: 'aiming' as const, pauseTrigger: 'p' as const });
    expect(() => transitionTopState('playing', 'PAUSE', context)).not.toThrow();
    expect(transitionTopState('playing', 'PAUSE', context)).toEqual({
      next: 'paused',
      sideEffects: { pausedSubState: 'aiming', freezePhysics: true, pauseBgm: true },
    });
    expect(context).toEqual({ phase: 'aiming', pauseTrigger: 'p' });
  });
});

interface LegalPhaseCase {
  readonly phase: Phase;
  readonly event: PhaseEvent;
  readonly context: PhaseContext;
  readonly expected: string;
}

const LEGAL_PHASE_TRANSITIONS: readonly LegalPhaseCase[] = [
  { phase: 'ready', event: 'POINTER_DOWN', context: { hit: true }, expected: 'aiming' },
  { phase: 'ready', event: 'POINTER_DOWN', context: { hit: false }, expected: 'ready' },
  { phase: 'ready', event: 'KEYBOARD_AIM_START', context: {}, expected: 'aiming' },
  { phase: 'aiming', event: 'RELEASE', context: { stretch: 0.4 }, expected: 'flying' },
  { phase: 'aiming', event: 'RELEASE', context: { stretch: 2 }, expected: 'flying' },
  { phase: 'aiming', event: 'RELEASE', context: { stretch: 0.3999 }, expected: 'ready' },
  { phase: 'aiming', event: 'RELEASE', context: { stretch: 0 }, expected: 'ready' },
  { phase: 'aiming', event: 'ENTER', context: {}, expected: 'flying' },
  { phase: 'aiming', event: 'ESCAPE', context: {}, expected: 'ready' },
  { phase: 'aiming', event: 'BACKSPACE', context: {}, expected: 'ready' },
  { phase: 'aiming', event: 'POINTER_CANCEL', context: {}, expected: 'ready' },
  {
    phase: 'flying',
    event: 'ALL_BIRDS_SPENT',
    context: { allBirdsSpent: true },
    expected: 'settling',
  },
  {
    phase: 'flying',
    event: 'ALL_BIRDS_SPENT',
    context: { allBirdsSpent: false },
    expected: 'flying',
  },
  {
    phase: 'settling',
    event: 'SETTLE_RESULT',
    context: { alivePigs: 0, queuedBirds: 0 },
    expected: 'level_complete',
  },
  {
    phase: 'settling',
    event: 'SETTLE_RESULT',
    context: { alivePigs: 0, queuedBirds: 3 },
    expected: 'level_complete',
  },
  {
    phase: 'settling',
    event: 'SETTLE_RESULT',
    context: { alivePigs: 1, queuedBirds: 1 },
    expected: 'ready',
  },
  {
    phase: 'settling',
    event: 'SETTLE_RESULT',
    context: { alivePigs: 1, queuedBirds: 0 },
    expected: 'level_failed',
  },
  {
    phase: 'settling',
    event: 'SETTLE_RESULT',
    context: { alivePigs: 2, queuedBirds: 0 },
    expected: 'level_failed',
  },
];

describe('transitionPhase 关卡子状态转移表', () => {
  it.each(LEGAL_PHASE_TRANSITIONS)(
    '$phase + $event -> $expected',
    ({ phase, event, context, expected }) => {
      expect(transitionPhase(phase, event, context)).toBe(expected);
    },
  );

  it('非法事件与不满足条件的触发保持原 phase', () => {
    const cases: readonly { phase: Phase; event: PhaseEvent; context?: PhaseContext }[] = [
      { phase: 'ready', event: 'RELEASE', context: { stretch: 1 } },
      { phase: 'ready', event: 'ENTER', context: {} },
      { phase: 'ready', event: 'ALL_BIRDS_SPENT', context: { allBirdsSpent: true } },
      { phase: 'ready', event: 'POINTER_DOWN', context: {} },
      { phase: 'aiming', event: 'POINTER_DOWN', context: { hit: true } },
      { phase: 'aiming', event: 'ALL_BIRDS_SPENT', context: { allBirdsSpent: true } },
      { phase: 'flying', event: 'ENTER', context: {} },
      { phase: 'flying', event: 'ESCAPE', context: {} },
      { phase: 'flying', event: 'RELEASE', context: { stretch: 2 } },
      { phase: 'settling', event: 'POINTER_DOWN', context: { hit: true } },
      { phase: 'settling', event: 'SETTLE_RESULT', context: {} },
    ];
    for (const { phase, event, context } of cases) {
      expect(transitionPhase(phase, event, context)).toBe(phase);
    }
  });

  it('冻结 ctx 下 transitionPhase 不抛异常且不修改入参', () => {
    const context = deepFreeze({ stretch: 0.4 });
    expect(() => transitionPhase('aiming', 'RELEASE', context)).not.toThrow();
    expect(transitionPhase('aiming', 'RELEASE', context)).toBe('flying');
    expect(context).toEqual({ stretch: 0.4 });
  });
});

describe('transitionBirdState 鸟生命周期转移表', () => {
  it('合法转移：装填、瞄准、取消、发射、耗尽与克隆体生成', () => {
    expect(transitionBirdState('queued', 'LOAD', {})).toBe('on_sling');
    expect(transitionBirdState('on_sling', 'AIM_START', {})).toBe('aiming');
    expect(transitionBirdState('aiming', 'CANCEL_AIM', {})).toBe('on_sling');
    expect(transitionBirdState('aiming', 'LAUNCH', {})).toBe('flying');
    expect(transitionBirdState('flying', 'SPEND', {})).toBe('spent');
  });

  it('克隆体生成即为 flying', () => {
    for (const state of ['queued', 'on_sling', 'aiming', 'flying'] as const) {
      expect(transitionBirdState(state, 'SPAWN_CLONE', { isClone: true })).toBe('flying');
    }
  });

  it('spent 为终态，任何事件都保持 spent', () => {
    const events: readonly BirdEvent[] = [
      'LOAD',
      'AIM_START',
      'CANCEL_AIM',
      'LAUNCH',
      'SPEND',
      'SPAWN_CLONE',
    ];
    for (const event of events) {
      expect(transitionBirdState('spent', event, {})).toBe('spent');
      expect(transitionBirdState('spent', event, { isClone: true })).toBe('spent');
    }
  });

  it('非法转移保持原状态', () => {
    const cases: readonly { state: BirdState; event: BirdEvent }[] = [
      { state: 'queued', event: 'AIM_START' },
      { state: 'queued', event: 'CANCEL_AIM' },
      { state: 'queued', event: 'LAUNCH' },
      { state: 'queued', event: 'SPEND' },
      { state: 'on_sling', event: 'LOAD' },
      { state: 'on_sling', event: 'CANCEL_AIM' },
      { state: 'on_sling', event: 'LAUNCH' },
      { state: 'on_sling', event: 'SPEND' },
      { state: 'aiming', event: 'LOAD' },
      { state: 'aiming', event: 'AIM_START' },
      { state: 'aiming', event: 'SPEND' },
      { state: 'flying', event: 'LOAD' },
      { state: 'flying', event: 'AIM_START' },
      { state: 'flying', event: 'CANCEL_AIM' },
      { state: 'flying', event: 'LAUNCH' },
    ];
    for (const { state, event } of cases) {
      expect(transitionBirdState(state, event, {})).toBe(state);
    }
  });

  it('冻结 ctx 下 transitionBirdState 不抛异常', () => {
    const context: BirdEventContext = deepFreeze({ isClone: true });
    expect(() => transitionBirdState('queued', 'SPAWN_CLONE', context)).not.toThrow();
    expect(transitionBirdState('queued', 'SPAWN_CLONE', context)).toBe('flying');
  });
});

describe('transitionEntityState 实体状态转移表', () => {
  it('猪：alive 在 HP<=0 或出界时转 defeated，否则保持 alive', () => {
    expect(transitionEntityState('alive', 100, 100, false)).toBe('alive');
    expect(transitionEntityState('alive', 1, 100, false)).toBe('alive');
    expect(transitionEntityState('alive', 0.0001, 100, false)).toBe('alive');
    expect(transitionEntityState('alive', 0, 100, false)).toBe('defeated');
    expect(transitionEntityState('alive', -1, 100, false)).toBe('defeated');
    expect(transitionEntityState('alive', 100, 100, true)).toBe('defeated');
  });

  it('猪：defeated 为终态不可逆', () => {
    expect(transitionEntityState('defeated', 100, 100, false)).toBe('defeated');
    expect(transitionEntityState('defeated', 0, 100, false)).toBe('defeated');
    expect(transitionEntityState('defeated', 100, 100, true)).toBe('defeated');
  });

  it('方块：intact 按 0<HP<maxHp 转 damaged，HP<=0 或出界转 destroyed', () => {
    expect(transitionEntityState('intact', 100, 100, false)).toBe('intact');
    expect(transitionEntityState('intact', 120, 100, false)).toBe('intact');
    expect(transitionEntityState('intact', 99.9999, 100, false)).toBe('damaged');
    expect(transitionEntityState('intact', 0.0001, 100, false)).toBe('damaged');
    expect(transitionEntityState('intact', 0, 100, false)).toBe('destroyed');
    expect(transitionEntityState('intact', -5, 100, false)).toBe('destroyed');
    expect(transitionEntityState('intact', 100, 100, true)).toBe('destroyed');
  });

  it('方块：damaged 在 HP<=0 或出界时转 destroyed，否则保持 damaged', () => {
    expect(transitionEntityState('damaged', 50, 100, false)).toBe('damaged');
    expect(transitionEntityState('damaged', 100, 100, false)).toBe('damaged');
    expect(transitionEntityState('damaged', 0, 100, false)).toBe('destroyed');
    expect(transitionEntityState('damaged', 0.0001, 100, true)).toBe('destroyed');
  });

  it('方块：destroyed 为终态不可逆', () => {
    expect(transitionEntityState('destroyed', 100, 100, false)).toBe('destroyed');
    expect(transitionEntityState('destroyed', 0, 100, false)).toBe('destroyed');
    expect(transitionEntityState('destroyed', 100, 100, true)).toBe('destroyed');
  });

  it('hp 恰好等于 0 与 outOfBounds 边界判定正确', () => {
    expect(transitionEntityState('alive', 0, 100, false)).toBe('defeated');
    expect(transitionEntityState('intact', 0, 100, false)).toBe('destroyed');
    expect(transitionEntityState('damaged', 0, 100, false)).toBe('destroyed');
    expect(transitionEntityState('alive', 1, 100, true)).toBe('defeated');
    expect(transitionEntityState('intact', 1, 100, true)).toBe('destroyed');
    expect(transitionEntityState('damaged', 1, 100, true)).toBe('destroyed');
  });

  it('冻结入参下 transitionEntityState 不抛异常', () => {
    const hp = Object.freeze(0);
    const maxHp = Object.freeze(100);
    const outOfBounds = Object.freeze(false);
    expect(() => transitionEntityState('alive', hp, maxHp, outOfBounds)).not.toThrow();
    expect(transitionEntityState('alive', hp, maxHp, outOfBounds)).toBe('defeated');
  });
});

describe('状态机类型覆盖', () => {
  it('顶层状态类型覆盖 9 个状态，阶段类型覆盖 4 个子状态', () => {
    const states: readonly TopState[] = ALL_TOP_STATES;
    const phases: readonly Phase[] = ALL_PHASES;
    expect(states).toHaveLength(9);
    expect(phases).toHaveLength(4);
    const entityStates: readonly EntityState[] = [
      'alive',
      'defeated',
      'intact',
      'damaged',
      'destroyed',
    ];
    expect(entityStates).toHaveLength(5);
  });
});
