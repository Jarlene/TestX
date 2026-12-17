import { describe, expect, it } from 'vitest';
import {
  DOMAIN_EVENT_NAMES,
  EventDispatcher,
  type ContactStartEvent,
  type DomainEventMap,
  type DomainEventName,
} from '../../../src/app/events';
import {
  GameSession,
  type OverlayState,
  type PausedAimSnapshot,
  type SaveData,
  type Settings,
  type TutorialState,
} from '../../../src/app/GameSession';

const DEFAULT_SETTINGS: Settings = {
  masterVolume: 80,
  musicVolume: 60,
  sfxVolume: 80,
  muted: false,
  trajectoryPreview: true,
};

function makeSave(overrides: Partial<SaveData> = {}): SaveData {
  return {
    schemaVersion: 1,
    unlockedLevelId: '1-2',
    levels: {
      '1-1': {
        stars: 2,
        bestScore: 12345,
        clearedAt: '2026-12-17T08:00:00.000Z',
      },
    },
    settings: DEFAULT_SETTINGS,
    tutorial: { introSeen: true, abilityTipsSeen: ['chuck'] },
    ...overrides,
  };
}

const SAMPLE_CONTACT: ContactStartEvent = {
  stepIndex: 3,
  substepIndex: 1,
  pairKey: 'bird_b1|block_b1',
  a: { entityId: 'bird_b1', category: 'bird' },
  b: { entityId: 'block_b1', category: 'block' },
  vRel: 10,
  normal: { x: 1, y: 0 },
  point: { x: 13, y: 1 },
};

const SAMPLE_PAYLOADS: DomainEventMap = {
  LoadingProgress: { phase: 'chapter1', loaded: 2, total: 4, percent: 50 },
  LoadingFailed: {
    phase: 'chapter1',
    resourceKey: 'img.bird.red',
    message: 'decode failed',
  },
  TopStateChanged: { from: 'loading', to: 'main_menu' },
  PhaseChanged: { from: 'ready', to: 'aiming' },
  BirdLoaded: { birdId: 'bird_1', birdType: 'red', queueRemaining: 2 },
  BirdLaunched: {
    birdId: 'bird_1',
    birdType: 'red',
    speed: 11,
    direction: { x: 1, y: 0 },
  },
  AbilityTriggered: { birdId: 'bird_2', birdType: 'chuck', ability: 'sprint' },
  ContactDamageSettled: { events: [SAMPLE_CONTACT] },
  EntityDamaged: {
    entityId: 'block_b1',
    kind: 'block',
    hp: 16,
    maxHp: 100,
    state: 'damaged',
  },
  EntityDestroyed: { entityId: 'block_b1', material: 'wood' },
  EntityDefeated: { entityId: 'pig_p1', pigType: 'small' },
  ScoreChanged: {
    score: 5500,
    breakdown: {
      pigScore: 5000,
      blockScore: 500,
      remainingBirdScore: 0,
      finalScore: 5500,
    },
  },
  BirdSpent: { birdId: 'bird_1', reason: 'out_of_bounds' },
  RoundSettlingStarted: {},
  LevelCompleted: {
    levelId: '1-1',
    finalScore: 18000,
    details: {
      pigScore: 5000,
      blockScore: 3000,
      remainingBirdScore: 10000,
      finalScore: 18000,
    },
    stars: 3,
    newRecord: true,
    unlockedLevelId: '1-2',
  },
  LevelFailed: { levelId: '1-1' },
  SettingsChanged: { settings: DEFAULT_SETTINGS },
  SaveStateChanged: { mode: 'readonly', readonly: true, degraded: false },
  NoticeRaised: { key: 'notice.versionIncompatible' },
  TutorialShown: { kind: 'intro' },
  TutorialSeen: { kind: 'abilityTip', birdType: 'chuck' },
};

const EXPECTED_EVENT_NAMES: readonly DomainEventName[] = [
  'LoadingProgress',
  'LoadingFailed',
  'TopStateChanged',
  'PhaseChanged',
  'BirdLoaded',
  'BirdLaunched',
  'AbilityTriggered',
  'ContactDamageSettled',
  'EntityDamaged',
  'EntityDestroyed',
  'EntityDefeated',
  'ScoreChanged',
  'BirdSpent',
  'RoundSettlingStarted',
  'LevelCompleted',
  'LevelFailed',
  'SettingsChanged',
  'SaveStateChanged',
  'NoticeRaised',
  'TutorialShown',
  'TutorialSeen',
];

describe('EventDispatcher 领域事件类型', () => {
  it('DOMAIN_EVENT_NAMES 与设计 §3.7.3 的全部 21 个事件一一对应', () => {
    expect([...DOMAIN_EVENT_NAMES]).toEqual([...EXPECTED_EVENT_NAMES]);
    expect(DOMAIN_EVENT_NAMES).toHaveLength(21);
  });

  it('全部 21 种事件均可订阅并派发完整载荷', () => {
    const dispatcher = new EventDispatcher();
    const received: Array<{ readonly name: DomainEventName; readonly payload: unknown }> = [];

    for (const name of DOMAIN_EVENT_NAMES) {
      dispatcher.subscribe(name, (payload) => {
        received.push({ name, payload });
      });
    }
    for (const name of DOMAIN_EVENT_NAMES) {
      dispatcher.dispatch(name, SAMPLE_PAYLOADS[name]);
    }

    expect(received).toHaveLength(EXPECTED_EVENT_NAMES.length);
    for (const [index, name] of DOMAIN_EVENT_NAMES.entries()) {
      expect(received[index]?.name).toBe(name);
      expect(received[index]?.payload).toBe(SAMPLE_PAYLOADS[name]);
    }
  });

  it('每个事件只通知订阅该事件的监听者', () => {
    const dispatcher = new EventDispatcher();
    const launched: unknown[] = [];
    const loaded: unknown[] = [];
    dispatcher.subscribe('BirdLaunched', (payload) => launched.push(payload));
    dispatcher.subscribe('BirdLoaded', (payload) => loaded.push(payload));

    dispatcher.dispatch('BirdLaunched', SAMPLE_PAYLOADS.BirdLaunched);

    expect(launched).toEqual([SAMPLE_PAYLOADS.BirdLaunched]);
    expect(loaded).toEqual([]);
  });
});

describe('EventDispatcher 正常订阅与派发', () => {
  it('单个监听者收到与派发时相同的载荷对象', () => {
    const dispatcher = new EventDispatcher();
    const received: unknown[] = [];
    dispatcher.subscribe('ScoreChanged', (payload) => received.push(payload));

    dispatcher.dispatch('ScoreChanged', SAMPLE_PAYLOADS.ScoreChanged);

    expect(received).toHaveLength(1);
    expect(received[0]).toBe(SAMPLE_PAYLOADS.ScoreChanged);
  });

  it('多个监听者按订阅顺序依次收到载荷', () => {
    const dispatcher = new EventDispatcher();
    const order: string[] = [];
    dispatcher.subscribe('PhaseChanged', () => order.push('first'));
    dispatcher.subscribe('PhaseChanged', () => order.push('second'));
    dispatcher.subscribe('PhaseChanged', () => order.push('third'));

    dispatcher.dispatch('PhaseChanged', { from: 'aiming', to: 'flying' });

    expect(order).toEqual(['first', 'second', 'third']);
  });
});

describe('EventDispatcher 取消订阅', () => {
  it('调用 subscribe 返回的取消函数后不再收到后续事件', () => {
    const dispatcher = new EventDispatcher();
    const received: unknown[] = [];
    const unsubscribe = dispatcher.subscribe('BirdLaunched', (payload) => received.push(payload));

    dispatcher.dispatch('BirdLaunched', SAMPLE_PAYLOADS.BirdLaunched);
    unsubscribe();
    dispatcher.dispatch('BirdLaunched', SAMPLE_PAYLOADS.BirdLaunched);

    expect(received).toHaveLength(1);
  });

  it('unsubscribe 首次返回 true、重复取消返回 false 且不影响其他监听者', () => {
    const dispatcher = new EventDispatcher();
    const first: unknown[] = [];
    const second: unknown[] = [];
    const firstListener = (payload: DomainEventMap['EntityDestroyed']): void => {
      first.push(payload);
    };
    const secondListener = (payload: DomainEventMap['EntityDestroyed']): void => {
      second.push(payload);
    };
    dispatcher.subscribe('EntityDestroyed', firstListener);
    dispatcher.subscribe('EntityDestroyed', secondListener);

    expect(dispatcher.unsubscribe('EntityDestroyed', firstListener)).toBe(true);
    expect(dispatcher.unsubscribe('EntityDestroyed', firstListener)).toBe(false);

    dispatcher.dispatch('EntityDestroyed', SAMPLE_PAYLOADS.EntityDestroyed);

    expect(first).toEqual([]);
    expect(second).toEqual([SAMPLE_PAYLOADS.EntityDestroyed]);
  });

  it('取消函数重复调用不抛错，且只移除对应监听者', () => {
    const dispatcher = new EventDispatcher();
    const first: unknown[] = [];
    const second: unknown[] = [];
    const unsubscribeFirst = dispatcher.subscribe('NoticeRaised', (payload) => first.push(payload));
    dispatcher.subscribe('NoticeRaised', (payload) => second.push(payload));

    unsubscribeFirst();
    expect(() => unsubscribeFirst()).not.toThrow();
    dispatcher.dispatch('NoticeRaised', SAMPLE_PAYLOADS.NoticeRaised);

    expect(first).toEqual([]);
    expect(second).toEqual([SAMPLE_PAYLOADS.NoticeRaised]);
  });
});

describe('EventDispatcher 边界情况', () => {
  it('没有任何监听者时派发不抛错', () => {
    const dispatcher = new EventDispatcher();

    expect(() =>
      dispatcher.dispatch('RoundSettlingStarted', SAMPLE_PAYLOADS.RoundSettlingStarted),
    ).not.toThrow();
  });

  it('全部监听者取消后派发不抛错也不调用已取消的监听者', () => {
    const dispatcher = new EventDispatcher();
    const calls: unknown[] = [];
    const unsubscribeA = dispatcher.subscribe('LevelFailed', (payload) => calls.push(payload));
    const unsubscribeB = dispatcher.subscribe('LevelFailed', (payload) => calls.push(payload));

    unsubscribeA();
    unsubscribeB();
    expect(() => dispatcher.dispatch('LevelFailed', SAMPLE_PAYLOADS.LevelFailed)).not.toThrow();
    expect(calls).toEqual([]);
  });

  it('未订阅的事件取消返回 false，不抛错', () => {
    const dispatcher = new EventDispatcher();
    const listener = (): void => {};

    expect(dispatcher.unsubscribe('BirdLoaded', listener)).toBe(false);
    expect(dispatcher.unsubscribe('TutorialSeen', listener)).toBe(false);
  });
});

describe('EventDispatcher 监听异常隔离', () => {
  it('单个监听者抛错不影响其他监听者，且异常不向派发方抛出', () => {
    const dispatcher = new EventDispatcher();
    const calls: string[] = [];
    dispatcher.subscribe('ScoreChanged', () => {
      calls.push('first-throws');
      throw new Error('listener failed');
    });
    dispatcher.subscribe('ScoreChanged', (payload) => {
      calls.push(`second:${payload.score}`);
    });
    dispatcher.subscribe('ScoreChanged', () => {
      calls.push('third');
    });

    expect(() => dispatcher.dispatch('ScoreChanged', SAMPLE_PAYLOADS.ScoreChanged)).not.toThrow();

    expect(calls).toEqual(['first-throws', 'second:5500', 'third']);
  });

  it('异常隔离后派发器仍可继续派发其他事件', () => {
    const dispatcher = new EventDispatcher();
    const received: unknown[] = [];
    dispatcher.subscribe('LoadingProgress', () => {
      throw new Error('listener failed');
    });
    dispatcher.subscribe('LoadingFailed', (payload) => received.push(payload));

    expect(() =>
      dispatcher.dispatch('LoadingProgress', SAMPLE_PAYLOADS.LoadingProgress),
    ).not.toThrow();
    dispatcher.dispatch('LoadingFailed', SAMPLE_PAYLOADS.LoadingFailed);

    expect(received).toEqual([SAMPLE_PAYLOADS.LoadingFailed]);
  });
});

describe('GameSession 初始状态与存档同步', () => {
  it('初始字段固定为 loading/null/false，并从存档同步 settings、tutorial、levels、unlockedLevelId', () => {
    const save = makeSave();
    const session = new GameSession({ mode: 'normal', save });

    expect(session.getState()).toEqual({
      topState: 'loading',
      returnState: null,
      pausedSubState: null,
      pausedSnapshot: null,
      currentLevelId: null,
      settings: save.settings,
      tutorial: save.tutorial,
      levels: save.levels,
      unlockedLevelId: '1-2',
      saveMode: 'normal',
      overlays: { dialog: null, portrait: false, notice: null, errorPrompt: false },
      errorFreeze: false,
    });
    expect(session.topState).toBe('loading');
    expect(session.returnState).toBeNull();
    expect(session.pausedSubState).toBeNull();
    expect(session.pausedSnapshot).toBeNull();
    expect(session.currentLevelId).toBeNull();
    expect(session.errorFreeze).toBe(false);
    expect(session.settings).toEqual(DEFAULT_SETTINGS);
    expect(session.tutorial).toEqual(save.tutorial);
    expect(session.levels).toEqual(save.levels);
    expect(session.unlockedLevelId).toBe('1-2');
    expect(session.saveMode).toBe('normal');
  });

  it('按 SaveLoadResult.mode 初始化只读与降级存档模式', () => {
    const readonly = new GameSession({ mode: 'readonly', save: makeSave() });
    const degraded = new GameSession({ mode: 'degraded', save: makeSave() });

    expect(readonly.saveMode).toBe('readonly');
    expect(degraded.saveMode).toBe('degraded');
    expect(readonly.topState).toBe('loading');
    expect(degraded.topState).toBe('loading');
  });

  it('损坏存档模式降级为 degraded，但仍同步存档字段', () => {
    const save = makeSave();
    const session = new GameSession({ mode: 'corrupt', save, repaired: true });

    expect(session.saveMode).toBe('degraded');
    expect(session.topState).toBe('loading');
    expect(session.unlockedLevelId).toBe('1-2');
    expect(session.toSaveData()).toEqual(save);
  });

  it('syncSave 更新存档同步字段但保留顶层与暂停等瞬时状态', () => {
    const initial = makeSave();
    const session = new GameSession({ mode: 'normal', save: initial });
    session.update({
      topState: 'paused',
      returnState: 'main_menu',
      pausedSubState: 'aiming',
      currentLevelId: '1-1',
      errorFreeze: true,
    });
    const nextSettings: Settings = { ...DEFAULT_SETTINGS, masterVolume: 100, muted: true };
    const nextTutorial: TutorialState = { introSeen: true, abilityTipsSeen: ['chuck', 'blues'] };
    const nextSave = makeSave({
      unlockedLevelId: '2-1',
      settings: nextSettings,
      tutorial: nextTutorial,
      levels: {
        '1-1': { stars: 3, bestScore: 18000, clearedAt: '2026-12-17T09:00:00.000Z' },
        '1-2': { stars: 1, bestScore: 13000, clearedAt: '2026-12-17T09:10:00.000Z' },
      },
    });

    session.syncSave(nextSave);

    const state = session.getState();
    expect(state.topState).toBe('paused');
    expect(state.returnState).toBe('main_menu');
    expect(state.pausedSubState).toBe('aiming');
    expect(state.currentLevelId).toBe('1-1');
    expect(state.errorFreeze).toBe(true);
    expect(state.unlockedLevelId).toBe('2-1');
    expect(state.settings).toEqual(nextSettings);
    expect(state.tutorial).toEqual(nextTutorial);
    expect(state.levels).toEqual(nextSave.levels);
  });

  it('toSaveData 组装当前内存中的完整存档字段', () => {
    const session = new GameSession({ mode: 'normal', save: makeSave() });
    const nextTutorial: TutorialState = { introSeen: false, abilityTipsSeen: [] };
    const nextSettings: Settings = { ...DEFAULT_SETTINGS, trajectoryPreview: false };

    session.update({
      unlockedLevelId: '1-3',
      settings: nextSettings,
      tutorial: nextTutorial,
      levels: {},
    });

    expect(session.toSaveData()).toEqual({
      schemaVersion: 1,
      unlockedLevelId: '1-3',
      settings: nextSettings,
      tutorial: nextTutorial,
      levels: {},
    });
  });
});

describe('GameSession 受控更新与状态访问', () => {
  it('update 写入顶层、暂停快照、覆盖层与错误冻结字段', () => {
    const session = new GameSession({ mode: 'normal', save: makeSave() });
    const pointerSnapshot: PausedAimSnapshot = {
      mode: 'pointer',
      stretch: 2,
      stretchVec: { x: 2, y: 0 },
    };
    const overlays: OverlayState = {
      dialog: { kind: 'exitLevel' },
      portrait: true,
      notice: { key: 'notice.storageUnavailable', params: { reason: 'write-failed' } },
      errorPrompt: true,
    };

    session.update({
      topState: 'playing',
      returnState: 'level_select',
      pausedSubState: 'aiming',
      pausedSnapshot: pointerSnapshot,
      currentLevelId: '1-1',
      overlays,
      errorFreeze: true,
      saveMode: 'degraded',
    });

    const state = session.getState();
    expect(state.topState).toBe('playing');
    expect(state.returnState).toBe('level_select');
    expect(state.pausedSubState).toBe('aiming');
    expect(state.pausedSnapshot).toEqual(pointerSnapshot);
    expect(state.currentLevelId).toBe('1-1');
    expect(state.overlays).toEqual(overlays);
    expect(state.errorFreeze).toBe(true);
    expect(state.saveMode).toBe('degraded');
    expect(session.pausedSnapshot).not.toHaveProperty('angleDeg');
    expect(session.pausedSnapshot).not.toHaveProperty('power');
  });

  it('键盘瞄准快照保留 angleDeg 与 power', () => {
    const session = new GameSession({ mode: 'normal', save: makeSave() });
    const keyboardSnapshot: PausedAimSnapshot = {
      mode: 'keyboard',
      stretch: 1.4,
      stretchVec: { x: 0, y: -1.4 },
      angleDeg: 45,
      power: 70,
    };

    session.update({ pausedSubState: 'aiming', pausedSnapshot: keyboardSnapshot });

    expect(session.pausedSnapshot).toEqual(keyboardSnapshot);
    expect(session.getState().pausedSnapshot?.angleDeg).toBe(45);
    expect(session.getState().pausedSnapshot?.power).toBe(70);
  });

  it('update 可将可空字段重置为 null、errorFreeze 重置为 false', () => {
    const session = new GameSession({ mode: 'normal', save: makeSave() });
    session.update({
      topState: 'paused',
      returnState: 'paused',
      pausedSubState: 'flying',
      pausedSnapshot: { mode: 'pointer', stretch: 1, stretchVec: { x: 1, y: 0 } },
      currentLevelId: '1-2',
      errorFreeze: true,
    });

    session.update({
      topState: 'main_menu',
      returnState: null,
      pausedSubState: null,
      pausedSnapshot: null,
      currentLevelId: null,
      errorFreeze: false,
    });

    const state = session.getState();
    expect(state.topState).toBe('main_menu');
    expect(state.returnState).toBeNull();
    expect(state.pausedSubState).toBeNull();
    expect(state.pausedSnapshot).toBeNull();
    expect(state.currentLevelId).toBeNull();
    expect(state.errorFreeze).toBe(false);
  });

  it('getState 返回冻结快照，旧快照不随更新变化', () => {
    const session = new GameSession({ mode: 'normal', save: makeSave() });
    session.update({ topState: 'playing' });
    const before = session.getState();

    expect(Object.isFrozen(before)).toBe(true);
    expect(() => {
      (before as unknown as { topState: string }).topState = 'main_menu';
    }).toThrow();

    session.update({ topState: 'paused' });
    expect(before.topState).toBe('playing');
    expect(session.getState().topState).toBe('paused');
  });
});

describe('GameSession 不执行规则公式与 I/O', () => {
  it('对存档字段原样同步，不做钳制、归一化或补齐', () => {
    const session = new GameSession({ mode: 'normal', save: makeSave() });
    const rawSettings: Settings = {
      masterVolume: 37,
      musicVolume: -5,
      sfxVolume: 150,
      muted: true,
      trajectoryPreview: false,
    };
    const rawTutorial: TutorialState = {
      introSeen: false,
      abilityTipsSeen: ['bomb', 'chuck', 'chuck'],
    };
    const rawSave = makeSave({
      unlockedLevelId: '3-4',
      settings: rawSettings,
      tutorial: rawTutorial,
      levels: {
        '3-4': { stars: 9, bestScore: 999999, clearedAt: 'not-a-date' },
      },
    });

    session.syncSave(rawSave);

    const state = session.getState();
    expect(state.unlockedLevelId).toBe('3-4');
    expect(state.settings).toEqual(rawSettings);
    expect(state.tutorial).toEqual(rawTutorial);
    expect(state.levels).toEqual(rawSave.levels);
    expect(session.toSaveData()).toEqual(rawSave);
  });

  it('初始化、同步与更新均不访问 localStorage', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('localStorage must not be accessed by GameSession');
      },
    });
    try {
      const session = new GameSession({ mode: 'normal', save: makeSave() });
      session.syncSave(makeSave({ unlockedLevelId: '1-3' }));
      session.update({ topState: 'main_menu' });

      expect(session.unlockedLevelId).toBe('1-3');
      expect(session.topState).toBe('main_menu');
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'localStorage', descriptor);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });
});
