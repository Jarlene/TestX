import { describe, expect, it } from 'vitest';
import {
  MAX_LAUNCH_SPEED,
  MAX_STRETCH,
  MIN_LAUNCH_STRETCH,
  SLING_ANCHOR,
  SLING_HIT_RADIUS,
} from '../../../src/core/constants';
import type { Vec2 } from '../../../src/core/types';
import {
  PointerInput,
  computeStretch,
  hitTest,
  shouldLaunch,
  toWorldPoint,
  type CanvasRect,
  type PointerCanvasLike,
  type PointerEventTargetLike,
  type PointerEventListener,
  type PointerInputContext,
  type ViewportSize,
} from '../../../src/input/PointerInput';
import type { InputCommand } from '../../../src/input/types';
import {
  computeDprBufferSize,
  createViewportTransform,
  worldToScreenCss,
} from '../../../src/render/viewportTransform';

interface ViewportCase {
  readonly name: string;
  readonly cssWidth: number;
  readonly cssHeight: number;
}

const VIEWPORT_CASES: readonly ViewportCase[] = [
  { name: '1280×720 横屏', cssWidth: 1280, cssHeight: 720 },
  { name: '640×360 横屏', cssWidth: 640, cssHeight: 360 },
  { name: '1920×600 超宽', cssWidth: 1920, cssHeight: 600 },
  { name: '720×1280 竖屏', cssWidth: 720, cssHeight: 1280 },
];

const DPR_CASES = [1, 2] as const;

const WORLD_POINTS: readonly Vec2[] = [
  { x: 0, y: 0 },
  { x: 20, y: 12 },
  { x: 2.5, y: 4.5 },
  { x: 1.8, y: 5.2 },
  { x: 17.35, y: 8.75 },
  { x: -1.25, y: 13.5 },
];

describe('toWorldPoint 坐标换算', () => {
  const rect: CanvasRect = { left: 0, top: 0, width: 1280, height: 720 };
  const viewport: ViewportSize = { cssWidth: 1280, cssHeight: 720 };

  for (const viewportCase of VIEWPORT_CASES) {
    for (const dpr of DPR_CASES) {
      it(`${viewportCase.name} DPR=${dpr}：世界→客户端→世界往返误差 < 1e-9`, () => {
        const viewportTransform = createViewportTransform(
          viewportCase.cssWidth,
          viewportCase.cssHeight,
        );
        const rectCase: CanvasRect = {
          left: 17.5,
          top: 23.25,
          width: viewportCase.cssWidth,
          height: viewportCase.cssHeight,
        };
        const buffer = computeDprBufferSize(viewportCase.cssWidth, viewportCase.cssHeight, dpr);
        expect(buffer.width).toBe(Math.round(viewportCase.cssWidth * dpr));
        expect(buffer.height).toBe(Math.round(viewportCase.cssHeight * dpr));

        for (const world of WORLD_POINTS) {
          const screen = worldToScreenCss(viewportTransform, world.x, world.y);
          const roundTrip = toWorldPoint(
            rectCase.left + screen.x,
            rectCase.top + screen.y,
            rectCase,
            viewportTransform,
          );
          expect(roundTrip).not.toBeNull();
          if (!roundTrip) return;
          expect(Math.abs(roundTrip.x - world.x)).toBeLessThan(1e-9);
          expect(Math.abs(roundTrip.y - world.y)).toBeLessThan(1e-9);
        }
      });
    }
  }

  it('1280×720 视口下世界坐标与客户端坐标精确映射', () => {
    expect(toWorldPoint(190, 450, rect, viewport)).toEqual({ x: 2.5, y: 4.5 });
    expect(toWorldPoint(40, 720, rect, viewport)).toEqual({ x: 0, y: 0 });
    expect(toWorldPoint(1240, 0, rect, viewport)).toEqual({ x: 20, y: 12 });
  });

  it('世界坐标允许超出 [0,20]×[0,12] 且结果保持有限', () => {
    const outside = toWorldPoint(-100, -50, rect, viewport);
    expect(outside).not.toBeNull();
    if (!outside) return;
    expect(Number.isFinite(outside.x)).toBe(true);
    expect(Number.isFinite(outside.y)).toBe(true);
    expect(outside.x).toBeLessThan(0);
    expect(outside.y).toBeGreaterThan(12);
  });

  it('非有限输入或非法画布尺寸返回 null', () => {
    expect(toWorldPoint(Number.NaN, 450, rect, viewport)).toBeNull();
    expect(toWorldPoint(190, Number.POSITIVE_INFINITY, rect, viewport)).toBeNull();
    expect(toWorldPoint(190, Number.NEGATIVE_INFINITY, rect, viewport)).toBeNull();
    expect(toWorldPoint(190, 450, { ...rect, width: 0 }, viewport)).toBeNull();
    expect(toWorldPoint(190, 450, { ...rect, left: Number.NaN }, viewport)).toBeNull();
    expect(toWorldPoint(190, 450, rect, { cssWidth: 0, cssHeight: 720 })).toBeNull();
    expect(toWorldPoint(190, 450, rect, { cssWidth: 1280, cssHeight: Number.NaN })).toBeNull();
    const huge = toWorldPoint(Number.MAX_VALUE, 450, rect, viewport);
    expect(huge).not.toBeNull();
    if (!huge) return;
    expect(Number.isFinite(huge.x)).toBe(true);
    expect(Number.isFinite(huge.y)).toBe(true);
  });
});

describe('hitTest 命中半径', () => {
  it('≤0.6 命中：锚点、半径内与恰好 0.6 边界', () => {
    expect(SLING_HIT_RADIUS).toBe(0.6);
    expect(hitTest({ ...SLING_ANCHOR }, SLING_ANCHOR)).toBe(true);
    expect(hitTest({ x: SLING_ANCHOR.x - 0.5, y: SLING_ANCHOR.y }, SLING_ANCHOR)).toBe(true);
    expect(hitTest({ x: SLING_ANCHOR.x + 0.6, y: SLING_ANCHOR.y }, SLING_ANCHOR)).toBe(true);
    expect(hitTest({ x: 0.6, y: 0 }, { x: 0, y: 0 })).toBe(true);
    expect(hitTest({ x: 0.36, y: 0.48 }, { x: 0, y: 0 })).toBe(true);
  });

  it('>0.6 不命中', () => {
    expect(hitTest({ x: SLING_ANCHOR.x + 0.61, y: SLING_ANCHOR.y }, SLING_ANCHOR)).toBe(false);
    expect(hitTest({ x: 0.600001, y: 0 }, { x: 0, y: 0 })).toBe(false);
    expect(hitTest({ x: 0.5, y: 0.5 }, { x: 0, y: 0 })).toBe(false);
  });

  it('支持显式半径参数', () => {
    expect(hitTest({ x: 0.4, y: 0 }, { x: 0, y: 0 }, 0.3)).toBe(false);
    expect(hitTest({ x: 0.4, y: 0 }, { x: 0, y: 0 }, 0.4)).toBe(true);
  });

  it('非有限输入不命中', () => {
    expect(hitTest({ x: Number.NaN, y: 0 }, { x: 0, y: 0 })).toBe(false);
    expect(hitTest({ x: 0, y: 0 }, { x: 0, y: Number.POSITIVE_INFINITY })).toBe(false);
    expect(hitTest({ x: 0, y: 0 }, { x: 0, y: 0 }, Number.NaN)).toBe(false);
  });
});

describe('computeStretch 拉伸与初速度', () => {
  it('指针位于锚点：拉伸、方向与速度均为 0', () => {
    const stretch = computeStretch({ ...SLING_ANCHOR });
    expect(stretch).not.toBeNull();
    if (!stretch) return;
    expect(stretch.rawVec).toEqual({ x: 0, y: 0 });
    expect(stretch.stretch).toBe(0);
    expect(stretch.stretchVec).toEqual({ x: 0, y: 0 });
    expect(stretch.birdPosition).toEqual({ x: SLING_ANCHOR.x, y: SLING_ANCHOR.y });
    expect(stretch.launchDirection).toEqual({ x: 0, y: 0 });
    expect(stretch.launchSpeed).toBe(0);
    expect(stretch.launchVelocity).toEqual({ x: 0, y: 0 });
  });

  it('rawVec、stretchVec、鸟位置、发射方向与初速度按公式计算', () => {
    const pointer = { x: SLING_ANCHOR.x + 0.9, y: SLING_ANCHOR.y - 1.2 };
    const stretch = computeStretch(pointer);
    expect(stretch).not.toBeNull();
    if (!stretch) return;
    expect(stretch.pointer.x).toBeCloseTo(pointer.x, 12);
    expect(stretch.pointer.y).toBeCloseTo(pointer.y, 12);
    expect(stretch.rawVec.x).toBeCloseTo(0.9, 12);
    expect(stretch.rawVec.y).toBeCloseTo(-1.2, 12);
    expect(stretch.stretch).toBeCloseTo(1.5, 12);
    expect(stretch.stretchVec.x).toBeCloseTo(0.9, 12);
    expect(stretch.stretchVec.y).toBeCloseTo(-1.2, 12);
    expect(stretch.birdPosition.x).toBeCloseTo(SLING_ANCHOR.x + 0.9, 12);
    expect(stretch.birdPosition.y).toBeCloseTo(SLING_ANCHOR.y - 1.2, 12);
    expect(stretch.launchDirection.x).toBeCloseTo(-0.6, 12);
    expect(stretch.launchDirection.y).toBeCloseTo(0.8, 12);
    expect(stretch.launchSpeed).toBeCloseTo(16.5, 12);
    expect(stretch.launchVelocity.x).toBeCloseTo(-9.9, 12);
    expect(stretch.launchVelocity.y).toBeCloseTo(13.2, 12);
  });

  it('拉伸钳制到 2.0，方向仍为拖拽点指向锚点', () => {
    const pointer = { x: 0, y: 0 };
    const stretch = computeStretch(pointer);
    expect(stretch).not.toBeNull();
    if (!stretch) return;
    expect(stretch.rawVec).toEqual({ x: -2.5, y: -4.5 });
    expect(stretch.stretch).toBe(MAX_STRETCH);
    expect(Math.hypot(stretch.stretchVec.x, stretch.stretchVec.y)).toBeCloseTo(2, 12);
    const rawLength = Math.hypot(2.5, 4.5);
    expect(stretch.stretchVec.x).toBeCloseTo((-2.5 / rawLength) * 2, 12);
    expect(stretch.stretchVec.y).toBeCloseTo((-4.5 / rawLength) * 2, 12);
    expect(stretch.birdPosition.x).toBeCloseTo(SLING_ANCHOR.x + stretch.stretchVec.x, 12);
    expect(stretch.birdPosition.y).toBeCloseTo(SLING_ANCHOR.y + stretch.stretchVec.y, 12);
    expect(stretch.launchSpeed).toBe(MAX_LAUNCH_SPEED);
    expect(Math.hypot(stretch.launchDirection.x, stretch.launchDirection.y)).toBeCloseTo(1, 12);
    expect(stretch.launchDirection.x).toBeCloseTo(-stretch.stretchVec.x / 2, 12);
    expect(stretch.launchDirection.y).toBeCloseTo(-stretch.stretchVec.y / 2, 12);
    expect(stretch.launchVelocity.x).toBeCloseTo(stretch.launchDirection.x * 22, 12);
    expect(stretch.launchVelocity.y).toBeCloseTo(stretch.launchDirection.y * 22, 12);
  });

  it('恰好 2.0 拉伸与超过 2.0 均钳制为 2.0', () => {
    const exact = computeStretch({ x: SLING_ANCHOR.x - 2, y: SLING_ANCHOR.y });
    expect(exact).not.toBeNull();
    if (!exact) return;
    expect(exact.stretch).toBe(2);
    expect(exact.launchSpeed).toBe(22);
    expect(exact.launchDirection).toEqual({ x: 1, y: 0 });
    expect(exact.launchVelocity).toEqual({ x: 22, y: 0 });

    const beyond = computeStretch({ x: SLING_ANCHOR.x - 5, y: SLING_ANCHOR.y });
    expect(beyond).not.toBeNull();
    if (!beyond) return;
    expect(beyond.rawVec).toEqual({ x: -5, y: 0 });
    expect(beyond.stretch).toBe(2);
    expect(beyond.launchSpeed).toBe(22);
    expect(beyond.launchDirection).toEqual({ x: 1, y: 0 });
  });

  it('按下点距锚点 0.4–0.6 时初速度覆盖 4.4–6.6 m/s 且方向指向锚点', () => {
    for (const distance of [0.4, 0.5, 0.6]) {
      const stretch = computeStretch({
        x: SLING_ANCHOR.x - distance,
        y: SLING_ANCHOR.y,
      });
      expect(stretch).not.toBeNull();
      if (!stretch) return;
      expect(stretch.stretch).toBeCloseTo(distance, 12);
      expect(stretch.launchSpeed).toBeCloseTo((distance / 2) * 22, 9);
      expect(stretch.launchDirection.x).toBeCloseTo(1, 12);
      expect(stretch.launchDirection.y).toBeCloseTo(0, 12);
      expect(stretch.birdPosition.x).toBeCloseTo(SLING_ANCHOR.x - distance, 12);
    }
  });

  it('非有限输入返回 null，极大有限输入结果保持有限', () => {
    expect(computeStretch({ x: Number.NaN, y: 0 })).toBeNull();
    expect(computeStretch({ x: 0, y: Number.POSITIVE_INFINITY })).toBeNull();
    expect(computeStretch({ x: 0, y: 0 }, { x: 0, y: Number.NaN })).toBeNull();

    const huge = computeStretch({ x: 1e300, y: -1e300 });
    expect(huge).not.toBeNull();
    if (!huge) return;
    expect(huge.stretch).toBe(MAX_STRETCH);
    expect(Number.isFinite(huge.launchSpeed)).toBe(true);
    expect(Number.isFinite(huge.stretchVec.x)).toBe(true);
    expect(Number.isFinite(huge.stretchVec.y)).toBe(true);
    expect(Number.isFinite(huge.launchDirection.x)).toBe(true);
    expect(Number.isFinite(huge.launchDirection.y)).toBe(true);
  });
});

describe('shouldLaunch 发射阈值', () => {
  it('stretch=0.4 发射，0.39 取消，恰好 0.4 含在发射侧', () => {
    expect(MIN_LAUNCH_STRETCH).toBe(0.4);
    expect(shouldLaunch(0.4)).toBe(true);
    expect(shouldLaunch(MIN_LAUNCH_STRETCH)).toBe(true);
    expect(shouldLaunch(2)).toBe(true);
    expect(shouldLaunch(0.39)).toBe(false);
    expect(shouldLaunch(0.399999)).toBe(false);
    expect(shouldLaunch(0.2)).toBe(false);
    expect(shouldLaunch(0)).toBe(false);
    expect(shouldLaunch(Number.NaN)).toBe(false);
    expect(shouldLaunch(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

interface TestPointerInit {
  readonly pointerId?: number;
  readonly pointerType?: string;
  readonly button?: number;
  readonly clientX?: number;
  readonly clientY?: number;
}

interface TestPointerEvent {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly button: number;
  readonly clientX: number;
  readonly clientY: number;
  defaultPrevented: boolean;
  preventDefault(): void;
}

interface TestPreventableEvent {
  defaultPrevented: boolean;
  preventDefault(): void;
}

function makePointerEvent(init: TestPointerInit = {}): TestPointerEvent {
  return {
    pointerId: init.pointerId ?? 1,
    pointerType: init.pointerType ?? 'mouse',
    button: init.button ?? 0,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    defaultPrevented: false,
    preventDefault(): void {
      this.defaultPrevented = true;
    },
  };
}

function makePreventableEvent(): TestPreventableEvent {
  return {
    defaultPrevented: false,
    preventDefault(): void {
      this.defaultPrevented = true;
    },
  };
}

interface ListenerEntry {
  readonly listener: PointerEventListener;
  readonly options: boolean | AddEventListenerOptions | undefined;
}

function captureFlag(options: boolean | AddEventListenerOptions | undefined): boolean {
  return typeof options === 'object' ? options.capture === true : options === true;
}

class FakeTarget implements PointerEventTargetLike {
  private readonly listeners = new Map<string, ListenerEntry[]>();

  addEventListener(
    type: string,
    listener: PointerEventListener,
    options?: boolean | AddEventListenerOptions,
  ): void {
    const entries = this.listeners.get(type) ?? [];
    entries.push({ listener, options });
    this.listeners.set(type, entries);
  }

  removeEventListener(
    type: string,
    listener: PointerEventListener,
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

class FakeCanvas extends FakeTarget implements PointerCanvasLike {
  readonly style = { touchAction: 'auto', userSelect: 'auto' };
  readonly captureCalls: number[] = [];
  readonly releaseCalls: number[] = [];
  captureFailure: Error | null = null;

  setPointerCapture(pointerId: number): void {
    this.captureCalls.push(pointerId);
    if (this.captureFailure !== null) {
      throw this.captureFailure;
    }
  }

  releasePointerCapture(pointerId: number): void {
    this.releaseCalls.push(pointerId);
  }
}

interface PointerOverrides {
  readonly pointerId?: number;
  readonly pointerType?: string;
  readonly button?: number;
}

interface HarnessOptions {
  readonly context?: Partial<PointerInputContext>;
  readonly rect?: CanvasRect;
  readonly viewport?: ViewportSize;
}

interface PointerHarness {
  readonly canvas: FakeCanvas;
  readonly windowTarget: FakeTarget;
  readonly commands: InputCommand[];
  readonly input: PointerInput;
  readonly eventAt: (world: Vec2, overrides?: PointerOverrides) => TestPointerEvent;
  readonly getContext: () => PointerInputContext;
  readonly setContext: (patch: Partial<PointerInputContext>) => void;
}

function createHarness(options: HarnessOptions = {}): PointerHarness {
  const rect = options.rect ?? { left: 0, top: 0, width: 1280, height: 720 };
  const viewport = options.viewport ?? { cssWidth: rect.width, cssHeight: rect.height };
  const canvas = new FakeCanvas();
  const windowTarget = new FakeTarget();
  const commands: InputCommand[] = [];
  const contextInput = options.context;
  let context: PointerInputContext = {
    topState: contextInput?.topState ?? 'playing',
    phase: contextInput?.phase ?? 'ready',
    aimMode: contextInput?.aimMode === undefined ? null : contextInput.aimMode,
    birdPosition: contextInput?.birdPosition ?? { ...SLING_ANCHOR },
    blocked: contextInput?.blocked ?? false,
  };
  const viewportTransform = createViewportTransform(viewport.cssWidth, viewport.cssHeight);

  const input = new PointerInput({
    canvas,
    windowTarget,
    getLayout: () => ({ rect, viewport }),
    getContext: () => context,
    onCommand: (command) => {
      commands.push(command);
      if (command.type === 'PointerAimStart') {
        context = { ...context, phase: 'aiming', aimMode: 'pointer' };
      } else if (command.type === 'PointerAimEnd') {
        context = { ...context, phase: 'flying', aimMode: null };
      } else if (command.type === 'PointerCancel') {
        context = { ...context, phase: 'ready', aimMode: null };
      }
    },
  });

  return {
    canvas,
    windowTarget,
    commands,
    input,
    eventAt: (world, overrides = {}) => {
      const screen = worldToScreenCss(viewportTransform, world.x, world.y);
      return makePointerEvent({
        pointerId: overrides.pointerId ?? 1,
        pointerType: overrides.pointerType ?? 'mouse',
        button: overrides.button ?? 0,
        clientX: rect.left + screen.x,
        clientY: rect.top + screen.y,
      });
    },
    getContext: () => context,
    setContext: (patch) => {
      context = {
        topState: patch.topState ?? context.topState,
        phase: patch.phase ?? context.phase,
        aimMode: patch.aimMode === undefined ? context.aimMode : patch.aimMode,
        birdPosition: patch.birdPosition ?? context.birdPosition,
        blocked: patch.blocked ?? context.blocked,
      };
    },
  };
}

const HIT_WORLD: Vec2 = { x: SLING_ANCHOR.x - 0.5, y: SLING_ANCHOR.y };

function commandTypes(commands: readonly InputCommand[]): readonly string[] {
  return commands.map((command) => command.type);
}

describe('PointerInput 首指针跟踪与瞄准命令', () => {
  it('ready 命中进入 aiming：发 PointerAimStart、记录 activePointerId 并尝试捕获', () => {
    const h = createHarness();
    const down = h.eventAt(HIT_WORLD, { pointerId: 7 });
    h.canvas.dispatch('pointerdown', down);

    expect(down.defaultPrevented).toBe(true);
    expect(h.commands).toEqual([
      { type: 'PointerAimStart', pointerId: 7, world: { x: 2, y: 4.5 } },
    ]);
    expect(h.input.getActivePointerId()).toBe(7);
    expect(h.canvas.captureCalls).toEqual([7]);
    expect(h.getContext().phase).toBe('aiming');
    expect(h.getContext().aimMode).toBe('pointer');
  });

  it('ready 命中半径边界：≤0.6 命中，>0.6 忽略', () => {
    const hitHarness = createHarness();
    hitHarness.canvas.dispatch(
      'pointerdown',
      hitHarness.eventAt({ x: SLING_ANCHOR.x - 0.6, y: SLING_ANCHOR.y }, { pointerId: 1 }),
    );
    expect(commandTypes(hitHarness.commands)).toEqual(['PointerAimStart']);
    expect(hitHarness.input.getActivePointerId()).toBe(1);

    const missHarness = createHarness();
    const miss = missHarness.eventAt({ x: SLING_ANCHOR.x - 0.61, y: SLING_ANCHOR.y });
    missHarness.canvas.dispatch('pointerdown', miss);
    expect(missHarness.commands).toEqual([]);
    expect(missHarness.input.getActivePointerId()).toBeNull();
    expect(miss.defaultPrevented).toBe(true);
  });

  it('鼠标仅主按钮 button===0 可开始瞄准，右击被忽略', () => {
    const h = createHarness();
    const rightButton = h.eventAt(HIT_WORLD, { pointerId: 1, pointerType: 'mouse', button: 2 });
    h.canvas.dispatch('pointerdown', rightButton);
    expect(h.commands).toEqual([]);
    expect(h.input.getActivePointerId()).toBeNull();
    expect(rightButton.defaultPrevented).toBe(true);

    const primary = h.eventAt(HIT_WORLD, { pointerId: 1, pointerType: 'mouse', button: 0 });
    h.canvas.dispatch('pointerdown', primary);
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart']);
  });

  it('仅 activePointerId===null 接受新 pointerdown，第二指针按下/移动/抬起均被忽略', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 1 }));

    const secondDown = h.eventAt(SLING_ANCHOR, { pointerId: 2 });
    h.canvas.dispatch('pointerdown', secondDown);
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart']);
    expect(h.canvas.captureCalls).toEqual([1]);
    expect(h.input.getActivePointerId()).toBe(1);

    h.windowTarget.dispatch('pointermove', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 2 }));
    h.windowTarget.dispatch('pointerup', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 2 }));
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart']);

    h.windowTarget.dispatch('pointermove', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 1 }));
    expect(h.commands[1]).toEqual({
      type: 'PointerAimMove',
      pointerId: 1,
      world: { x: 1.5, y: 4.5 },
    });
  });

  it('释放后清空 activePointerId，新首指针可再次进入瞄准', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 1 }));
    h.windowTarget.dispatch('pointercancel', makePointerEvent({ pointerId: 1 }));
    expect(h.input.getActivePointerId()).toBeNull();
    expect(h.getContext().phase).toBe('ready');

    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 2 }));
    expect(commandTypes(h.commands)).toEqual([
      'PointerAimStart',
      'PointerCancel',
      'PointerAimStart',
    ]);
    expect(h.commands[h.commands.length - 1]).toEqual({
      type: 'PointerAimStart',
      pointerId: 2,
      world: { x: 2, y: 4.5 },
    });
  });

  it('pointermove 仅匹配首指针并发送 PointerAimMove', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 7 }));
    h.windowTarget.dispatch('pointermove', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 8 }));
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart']);

    h.windowTarget.dispatch('pointermove', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 7 }));
    expect(h.commands[1]).toEqual({
      type: 'PointerAimMove',
      pointerId: 7,
      world: { x: 1.5, y: 4.5 },
    });
    expect(h.input.getActivePointerId()).toBe(7);
  });

  it('pointerup 按松手位置计算拉伸：stretch=1.0 发射方向指向锚点、v0=11', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 7 }));
    h.windowTarget.dispatch('pointermove', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 7 }));
    h.windowTarget.dispatch('pointerup', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 7 }));

    expect(commandTypes(h.commands)).toEqual([
      'PointerAimStart',
      'PointerAimMove',
      'Launch',
      'PointerAimEnd',
    ]);
    const launch = h.commands[2];
    expect(launch).toEqual({
      type: 'Launch',
      source: 'pointer',
      direction: { x: 1, y: 0 },
      speed: 11,
      stretch: 1,
    });
    const end = h.commands[3];
    expect(end).toEqual({
      type: 'PointerAimEnd',
      pointerId: 7,
      world: { x: 1.5, y: 4.5 },
      stretch: 1,
    });
    expect(h.input.getActivePointerId()).toBeNull();
    expect(h.canvas.releaseCalls).toEqual([7]);
    expect(h.getContext().phase).toBe('flying');
  });

  it('stretch=0.4 松手发射（边界含 0.4），方向指向锚点、v0=(0.4/2)×22', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt({ ...SLING_ANCHOR }, { pointerId: 1 }));
    h.windowTarget.dispatch(
      'pointerup',
      h.eventAt({ x: SLING_ANCHOR.x - 0.4, y: SLING_ANCHOR.y }, { pointerId: 1 }),
    );

    expect(commandTypes(h.commands)).toEqual(['PointerAimStart', 'Launch', 'PointerAimEnd']);
    const launch = h.commands[1];
    expect(launch?.type).toBe('Launch');
    if (!launch || launch.type !== 'Launch') return;
    expect(launch.source).toBe('pointer');
    expect(launch.stretch).toBeCloseTo(0.4, 9);
    expect(launch.speed).toBeCloseTo((0.4 / 2) * 22, 9);
    expect(launch.direction.x).toBeCloseTo(1, 9);
    expect(launch.direction.y).toBeCloseTo(0, 9);

    const end = h.commands[2];
    expect(end?.type).toBe('PointerAimEnd');
    if (!end || end.type !== 'PointerAimEnd') return;
    expect(end.pointerId).toBe(1);
    expect(end.stretch).toBeCloseTo(0.4, 9);
    expect(end.world.x).toBeCloseTo(SLING_ANCHOR.x - 0.4, 9);
    expect(end.world.y).toBeCloseTo(SLING_ANCHOR.y, 9);
    expect(h.input.getActivePointerId()).toBeNull();
  });

  it('stretch=0.39 松手取消：发 PointerCancel、回 ready、不发射', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt({ ...SLING_ANCHOR }, { pointerId: 1 }));
    h.windowTarget.dispatch(
      'pointerup',
      h.eventAt({ x: SLING_ANCHOR.x - 0.39, y: SLING_ANCHOR.y }, { pointerId: 1 }),
    );

    expect(commandTypes(h.commands)).toEqual(['PointerAimStart', 'PointerCancel']);
    expect(h.commands[1]).toEqual({ type: 'PointerCancel', pointerId: 1 });
    expect(h.input.getActivePointerId()).toBeNull();
    expect(h.getContext().phase).toBe('ready');
    expect(h.canvas.releaseCalls).toEqual([1]);
  });

  it('按下点距锚点 0.4–0.6 直接松手即发射（v0 4.4–6.6）', () => {
    for (const distance of [0.4, 0.5, 0.6]) {
      const h = createHarness();
      const pressPoint = { x: SLING_ANCHOR.x - distance, y: SLING_ANCHOR.y };
      h.canvas.dispatch('pointerdown', h.eventAt(pressPoint, { pointerId: 1 }));
      expect(commandTypes(h.commands)).toEqual(['PointerAimStart']);

      h.windowTarget.dispatch('pointerup', h.eventAt(pressPoint, { pointerId: 1 }));
      expect(commandTypes(h.commands)).toEqual(['PointerAimStart', 'Launch', 'PointerAimEnd']);
      const launch = h.commands[1];
      if (!launch || launch.type !== 'Launch') throw new Error('expected Launch');
      expect(launch.stretch).toBeCloseTo(distance, 9);
      expect(launch.speed).toBeCloseTo((distance / 2) * 22, 9);
      expect(launch.direction.x).toBeCloseTo(1, 9);
      expect(launch.direction.y).toBeCloseTo(0, 9);
    }
  });

  it('锚点按下直接松手（初始拉伸 0）取消不发射', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt({ ...SLING_ANCHOR }, { pointerId: 1 }));
    h.windowTarget.dispatch('pointerup', h.eventAt({ ...SLING_ANCHOR }, { pointerId: 1 }));
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart', 'PointerCancel']);
    expect(h.getContext().phase).toBe('ready');
  });

  it('按下后拖回距锚点 <0.4 再松手取消', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 1 }));
    const cancelPoint = { x: SLING_ANCHOR.x - 0.2, y: SLING_ANCHOR.y };
    h.windowTarget.dispatch('pointermove', h.eventAt(cancelPoint, { pointerId: 1 }));
    h.windowTarget.dispatch('pointerup', h.eventAt(cancelPoint, { pointerId: 1 }));
    expect(commandTypes(h.commands)).toEqual([
      'PointerAimStart',
      'PointerAimMove',
      'PointerCancel',
    ]);
    expect(h.commands.some((command) => command.type === 'Launch')).toBe(false);
    expect(h.getContext().phase).toBe('ready');
  });

  it('拖拽到世界外仍可从 window 跟踪并按 2.0 钳制发射', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt({ ...SLING_ANCHOR }, { pointerId: 1 }));
    const outside = { x: SLING_ANCHOR.x - 5, y: SLING_ANCHOR.y };
    h.windowTarget.dispatch('pointermove', h.eventAt(outside, { pointerId: 1 }));
    h.windowTarget.dispatch('pointerup', h.eventAt(outside, { pointerId: 1 }));

    expect(commandTypes(h.commands)).toEqual([
      'PointerAimStart',
      'PointerAimMove',
      'Launch',
      'PointerAimEnd',
    ]);
    const launch = h.commands[2];
    if (!launch || launch.type !== 'Launch') throw new Error('expected Launch');
    expect(launch.stretch).toBe(2);
    expect(launch.speed).toBe(22);
    expect(launch.direction.x).toBeCloseTo(1, 12);
    expect(launch.direction.y).toBeCloseTo(0, 12);
  });
});

describe('PointerInput 取消与异常容错', () => {
  it('pointercancel 等价取消瞄准回 ready，不发射且不消耗鸟', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 1 }));
    h.windowTarget.dispatch('pointercancel', makePointerEvent({ pointerId: 1 }));

    expect(commandTypes(h.commands)).toEqual(['PointerAimStart', 'PointerCancel']);
    expect(h.input.getActivePointerId()).toBeNull();
    expect(h.getContext().phase).toBe('ready');
    expect(h.canvas.releaseCalls).toEqual([1]);

    h.windowTarget.dispatch('pointerup', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 1 }));
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart', 'PointerCancel']);
  });

  it('捕获丢失等价取消瞄准回 ready，不发射', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 1 }));
    h.canvas.dispatch('lostpointercapture', makePointerEvent({ pointerId: 1 }));

    expect(commandTypes(h.commands)).toEqual(['PointerAimStart', 'PointerCancel']);
    expect(h.commands[1]).toEqual({ type: 'PointerCancel', pointerId: 1 });
    expect(h.input.getActivePointerId()).toBeNull();
    expect(h.getContext().phase).toBe('ready');

    h.windowTarget.dispatch('pointerup', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 1 }));
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart', 'PointerCancel']);
  });

  it('非首指针的 pointercancel 被忽略', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 1 }));
    h.windowTarget.dispatch('pointercancel', makePointerEvent({ pointerId: 9 }));
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart']);
    expect(h.input.getActivePointerId()).toBe(1);
  });

  it('setPointerCapture 失败时静默降级，瞄准、移动与发射仍可用', () => {
    const h = createHarness();
    h.canvas.captureFailure = new Error('capture denied');
    const down = h.eventAt(HIT_WORLD, { pointerId: 3 });
    expect(() => h.canvas.dispatch('pointerdown', down)).not.toThrow();
    expect(h.canvas.captureCalls).toEqual([3]);
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart']);
    expect(h.input.getActivePointerId()).toBe(3);

    h.windowTarget.dispatch('pointermove', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 3 }));
    h.windowTarget.dispatch('pointerup', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 3 }));
    expect(commandTypes(h.commands)).toEqual([
      'PointerAimStart',
      'PointerAimMove',
      'Launch',
      'PointerAimEnd',
    ]);
    expect(h.canvas.releaseCalls).toEqual([]);
  });

  it('非有限指针坐标被忽略', () => {
    const h = createHarness();
    const nanDown = makePointerEvent({
      pointerId: 1,
      pointerType: 'touch',
      button: 0,
      clientX: Number.NaN,
      clientY: 100,
    });
    h.canvas.dispatch('pointerdown', nanDown);
    expect(h.commands).toEqual([]);
    expect(h.input.getActivePointerId()).toBeNull();

    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 2, pointerType: 'touch' }));
    h.windowTarget.dispatch(
      'pointermove',
      makePointerEvent({
        pointerId: 2,
        pointerType: 'touch',
        button: 0,
        clientX: Number.POSITIVE_INFINITY,
        clientY: 100,
      }),
    );
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart']);

    h.windowTarget.dispatch(
      'pointerup',
      h.eventAt(HIT_WORLD, { pointerId: 2, pointerType: 'touch' }),
    );
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart', 'Launch', 'PointerAimEnd']);
  });
});

describe('PointerInput 默认行为阻止与监听器生命周期', () => {
  it('设置 touch-action:none、user-select:none，并以非 passive touchmove 阻止默认', () => {
    const h = createHarness();
    expect(h.canvas.style.touchAction).toBe('none');
    expect(h.canvas.style.userSelect).toBe('none');

    const touchMoveEntries = h.canvas.listenerEntries('touchmove');
    expect(touchMoveEntries).toHaveLength(1);
    expect(touchMoveEntries[0]?.options).toEqual({ passive: false });
    const touchEvent = makePreventableEvent();
    h.canvas.dispatch('touchmove', touchEvent);
    expect(touchEvent.defaultPrevented).toBe(true);
  });

  it('contextmenu 与画布 pointerdown 均 preventDefault', () => {
    const h = createHarness();
    const contextMenu = makePreventableEvent();
    h.canvas.dispatch('contextmenu', contextMenu);
    expect(contextMenu.defaultPrevented).toBe(true);

    const down = h.eventAt(HIT_WORLD, { pointerId: 1 });
    h.canvas.dispatch('pointerdown', down);
    expect(down.defaultPrevented).toBe(true);
  });

  it('flying 阶段 pointerdown 发 TriggerAbility 且不跟踪拖拽', () => {
    const h = createHarness({ context: { phase: 'flying', aimMode: null } });
    const down = h.eventAt({ x: 10, y: 6 }, { pointerId: 5 });
    h.canvas.dispatch('pointerdown', down);
    expect(down.defaultPrevented).toBe(true);
    expect(h.commands).toEqual([{ type: 'TriggerAbility', source: 'pointer' }]);
    expect(h.input.getActivePointerId()).toBeNull();
    expect(h.canvas.captureCalls).toEqual([]);

    h.windowTarget.dispatch('pointermove', h.eventAt({ x: 11, y: 6 }, { pointerId: 5 }));
    h.windowTarget.dispatch('pointerup', h.eventAt({ x: 11, y: 6 }, { pointerId: 5 }));
    expect(h.commands).toHaveLength(1);

    const rightButton = h.eventAt({ x: 10, y: 6 }, { pointerId: 6, button: 2 });
    h.canvas.dispatch('pointerdown', rightButton);
    expect(h.commands).toHaveLength(1);
  });

  it('非 playing、覆盖层/阻塞、键盘瞄准与其他阶段忽略画布指针', () => {
    const cases: readonly Partial<PointerInputContext>[] = [
      { topState: 'paused' },
      { topState: 'main_menu' },
      { blocked: true },
      { aimMode: 'keyboard' },
      { phase: 'settling' },
      { phase: 'aiming' },
    ];
    for (const context of cases) {
      const h = createHarness({ context });
      const down = h.eventAt(HIT_WORLD, { pointerId: 1 });
      h.canvas.dispatch('pointerdown', down);
      expect(h.commands).toEqual([]);
      expect(h.input.getActivePointerId()).toBeNull();
      expect(down.defaultPrevented).toBe(true);
    }
  });

  it('dispose 解绑全部监听器并恢复画布样式', () => {
    const h = createHarness();
    h.input.dispose();

    expect(h.canvas.listenerCount('pointerdown')).toBe(0);
    expect(h.canvas.listenerCount('lostpointercapture')).toBe(0);
    expect(h.canvas.listenerCount('touchmove')).toBe(0);
    expect(h.canvas.listenerCount('contextmenu')).toBe(0);
    expect(h.windowTarget.listenerCount('pointermove')).toBe(0);
    expect(h.windowTarget.listenerCount('pointerup')).toBe(0);
    expect(h.windowTarget.listenerCount('pointercancel')).toBe(0);
    expect(h.canvas.style.touchAction).toBe('auto');
    expect(h.canvas.style.userSelect).toBe('auto');

    const down = h.eventAt(HIT_WORLD, { pointerId: 1 });
    h.canvas.dispatch('pointerdown', down);
    expect(down.defaultPrevented).toBe(false);
    expect(h.commands).toEqual([]);
  });

  it('reset 清空首指针跟踪并释放捕获', () => {
    const h = createHarness();
    h.canvas.dispatch('pointerdown', h.eventAt(HIT_WORLD, { pointerId: 4 }));
    expect(h.input.getActivePointerId()).toBe(4);
    h.input.reset();
    expect(h.input.getActivePointerId()).toBeNull();
    expect(h.canvas.releaseCalls).toEqual([4]);
    h.windowTarget.dispatch('pointerup', h.eventAt({ x: 1.5, y: 4.5 }, { pointerId: 4 }));
    expect(commandTypes(h.commands)).toEqual(['PointerAimStart']);
  });
});
