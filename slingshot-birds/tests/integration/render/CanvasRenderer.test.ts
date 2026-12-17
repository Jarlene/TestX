import { describe, expect, it, vi } from 'vitest';
import { TRAJECTORY_SAMPLE_COUNT } from '../../../src/core/constants';
import type { Phase, Vec2 } from '../../../src/core/types';
import { CanvasRenderer } from '../../../src/render/CanvasRenderer';
import type { RenderState } from '../../../src/render/CanvasRenderer';
import {
  BLOCK_STYLES,
  COLORS,
  PIG_STYLES,
  BIRD_STYLES,
  resolveParticleColor,
} from '../../../src/render/theme';

interface RecordedCall {
  readonly name: string;
  readonly args: readonly unknown[];
  readonly fillStyle: string;
  readonly strokeStyle: string;
}

interface SavedState {
  readonly fillStyle: unknown;
  readonly strokeStyle: unknown;
  readonly lineWidth: number;
  readonly textAlign: string;
  readonly textBaseline: string;
}

const DRAW_CALLS = new Set([
  'clearRect',
  'fillRect',
  'strokeRect',
  'fill',
  'stroke',
  'fillText',
  'strokeText',
  'drawImage',
]);

class Mock2DContext {
  public readonly calls: RecordedCall[] = [];
  public fillStyle: unknown = '#000000';
  public strokeStyle: unknown = '#000000';
  public lineWidth = 1;
  public globalAlpha = 1;
  public font = '10px sans-serif';
  public textAlign = 'start';
  public textBaseline = 'alphabetic';
  public lineJoin = 'miter';
  public lineCap = 'butt';

  private readonly stack: SavedState[] = [];

  private record(name: string, args: readonly unknown[]): void {
    this.calls.push({
      name,
      args: [...args],
      fillStyle: typeof this.fillStyle === 'string' ? this.fillStyle : '[non-string-style]',
      strokeStyle: typeof this.strokeStyle === 'string' ? this.strokeStyle : '[non-string-style]',
    });
  }

  public save(): void {
    this.stack.push({
      fillStyle: this.fillStyle,
      strokeStyle: this.strokeStyle,
      lineWidth: this.lineWidth,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
    });
    this.record('save', []);
  }

  public restore(): void {
    const state = this.stack.pop();
    if (state) {
      this.fillStyle = state.fillStyle;
      this.strokeStyle = state.strokeStyle;
      this.lineWidth = state.lineWidth;
      this.textAlign = state.textAlign;
      this.textBaseline = state.textBaseline;
    }
    this.record('restore', []);
  }

  public setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.record('setTransform', [a, b, c, d, e, f]);
  }

  public resetTransform(): void {
    this.record('resetTransform', []);
  }

  public translate(x: number, y: number): void {
    this.record('translate', [x, y]);
  }

  public rotate(angle: number): void {
    this.record('rotate', [angle]);
  }

  public scale(x: number, y: number): void {
    this.record('scale', [x, y]);
  }

  public clearRect(x: number, y: number, w: number, h: number): void {
    this.record('clearRect', [x, y, w, h]);
  }

  public fillRect(x: number, y: number, w: number, h: number): void {
    this.record('fillRect', [x, y, w, h]);
  }

  public strokeRect(x: number, y: number, w: number, h: number): void {
    this.record('strokeRect', [x, y, w, h]);
  }

  public beginPath(): void {
    this.record('beginPath', []);
  }

  public closePath(): void {
    this.record('closePath', []);
  }

  public moveTo(x: number, y: number): void {
    this.record('moveTo', [x, y]);
  }

  public lineTo(x: number, y: number): void {
    this.record('lineTo', [x, y]);
  }

  public arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean,
  ): void {
    this.record('arc', [x, y, radius, startAngle, endAngle, counterclockwise]);
  }

  public ellipse(
    x: number,
    y: number,
    rx: number,
    ry: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean,
  ): void {
    this.record('ellipse', [x, y, rx, ry, rotation, startAngle, endAngle, counterclockwise]);
  }

  public rect(x: number, y: number, w: number, h: number): void {
    this.record('rect', [x, y, w, h]);
  }

  public fill(): void {
    this.record('fill', []);
  }

  public stroke(): void {
    this.record('stroke', []);
  }

  public fillText(text: string, x: number, y: number): void {
    this.record('fillText', [text, x, y]);
  }

  public strokeText(text: string, x: number, y: number): void {
    this.record('strokeText', [text, x, y]);
  }

  public clip(): void {
    this.record('clip', []);
  }

  public drawImage(...args: unknown[]): void {
    this.record('drawImage', args);
  }

  public measureText(text: string): TextMetrics {
    this.record('measureText', [text]);
    return { width: text.length * 6 } as unknown as TextMetrics;
  }

  public setLineDash(segments: readonly number[]): void {
    this.record('setLineDash', [...segments]);
  }

  public getLineDash(): number[] {
    return [];
  }

  public createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient {
    this.record('createLinearGradient', [x0, y0, x1, y1]);
    return { addColorStop: () => undefined } as unknown as CanvasGradient;
  }

  public createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): CanvasGradient {
    this.record('createRadialGradient', [x0, y0, r0, x1, y1, r1]);
    return { addColorStop: () => undefined } as unknown as CanvasGradient;
  }

  public createPattern(): CanvasPattern | null {
    return null;
  }
}

function createMockCanvas(): {
  canvas: {
    width: number;
    height: number;
    getContext: ReturnType<typeof vi.fn<(contextId: '2d') => CanvasRenderingContext2D | null>>;
  };
  ctx: Mock2DContext;
} {
  const ctx = new Mock2DContext();
  const canvas = {
    width: 300,
    height: 150,
    getContext: vi.fn<(contextId: '2d') => CanvasRenderingContext2D | null>(
      () => ctx as unknown as CanvasRenderingContext2D,
    ),
  };
  return { canvas, ctx };
}

const REFERENCE_WIDTH = 1280;
const REFERENCE_HEIGHT = 720;

function makeTrajectory(count: number): Vec2[] {
  return Array.from({ length: count }, (_, index) => ({
    x: 3 + index * 0.25,
    y: 5 + index * 0.1,
  }));
}

function makeState(overrides: Partial<RenderState> = {}): RenderState {
  return {
    phase: 'aiming',
    settings: { trajectoryPreview: true, debugOverlay: true },
    scene: {
      slingshot: { anchor: { x: 2.5, y: 4.5 }, bandTarget: { x: 3.2, y: 5.1 } },
      blocks: [
        {
          id: 'block-1',
          material: 'wood',
          state: 'intact',
          position: { x: 10, y: 6 },
          width: 2,
          height: 1,
          rotationDeg: 0,
        },
      ],
      pigs: [
        {
          id: 'pig-1',
          pigType: 'small',
          state: 'alive',
          position: { x: 12, y: 4 },
          radius: 0.35,
        },
      ],
      birds: [
        {
          id: 'bird-1',
          birdType: 'red',
          state: 'flying',
          position: { x: 6, y: 8 },
          radius: 0.35,
          rotationRad: 0,
        },
      ],
      particles: [{ active: true, x: 15, y: 3, size: 0.25, colorKey: 'explosion' }],
      trajectory: makeTrajectory(TRAJECTORY_SAMPLE_COUNT),
    },
    decorations: [{ id: 'decor-1', x: 5, y: 9, radius: 1, color: '#0a0b0c' }],
    debug: { labels: [{ x: 1, y: 11, text: 'DEBUG_LABEL' }] },
    ...overrides,
  };
}

function emptyState(): RenderState {
  return {
    phase: 'ready',
    settings: { trajectoryPreview: false },
    scene: {
      slingshot: null,
      blocks: [],
      pigs: [],
      birds: [],
      particles: [],
      trajectory: [],
    },
    decorations: [],
    debug: null,
  };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      deepFreeze(record[key]);
    }
  }
  return value;
}

function setTransformCalls(ctx: Mock2DContext): readonly (readonly unknown[])[] {
  return ctx.calls.filter((call) => call.name === 'setTransform').map((call) => call.args);
}

function drawStyleIndex(ctx: Mock2DContext, color: string): number {
  return ctx.calls.findIndex(
    (call) => DRAW_CALLS.has(call.name) && (call.fillStyle === color || call.strokeStyle === color),
  );
}

function countTrajectoryDots(ctx: Mock2DContext): number {
  const arcCalls = ctx.calls.filter(
    (call) =>
      call.name === 'arc' &&
      (call.fillStyle === COLORS.trajectory || call.strokeStyle === COLORS.trajectory),
  );
  const fillCalls = ctx.calls.filter(
    (call) =>
      call.name === 'fill' &&
      (call.fillStyle === COLORS.trajectory || call.strokeStyle === COLORS.trajectory),
  );
  const rectCalls = ctx.calls.filter(
    (call) => call.name === 'fillRect' && call.fillStyle === COLORS.trajectory,
  );
  return Math.max(arcCalls.length, fillCalls.length, rectCalls.length);
}

function renderWith(state: RenderState): {
  ctx: Mock2DContext;
  canvas: { width: number; height: number };
} {
  const { canvas, ctx } = createMockCanvas();
  const renderer = new CanvasRenderer(canvas);
  renderer.resize(REFERENCE_WIDTH, REFERENCE_HEIGHT, 1);
  ctx.calls.length = 0;
  renderer.renderFrame(state);
  return { ctx, canvas };
}

describe('CanvasRenderer DPR 缩放与缓冲尺寸', () => {
  it('构造时取得 2d 上下文，resize DPR=1 时缓冲为 CSS 尺寸并设置恒等变换', () => {
    const { canvas, ctx } = createMockCanvas();
    const renderer = new CanvasRenderer(canvas);
    expect(canvas.getContext).toHaveBeenCalledWith('2d');

    renderer.resize(800, 600, 1);

    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(600);
    expect(setTransformCalls(ctx)).toEqual([[1, 0, 0, 1, 0, 0]]);
  });

  it('resize DPR=2 时缓冲尺寸翻倍且 setTransform(2,0,0,2,0,0)', () => {
    const { canvas, ctx } = createMockCanvas();
    const renderer = new CanvasRenderer(canvas);

    renderer.resize(800, 600, 2);

    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(1200);
    expect(setTransformCalls(ctx)).toEqual([[2, 0, 0, 2, 0, 0]]);
  });

  it('resize DPR=1.5 时缓冲按 1.5 倍取整且 setTransform(1.5,0,0,1.5,0,0)', () => {
    const { canvas, ctx } = createMockCanvas();
    const renderer = new CanvasRenderer(canvas);

    renderer.resize(801, 601, 1.5);

    expect(canvas.width).toBe(1202);
    expect(canvas.height).toBe(902);
    expect(setTransformCalls(ctx)).toEqual([[1.5, 0, 0, 1.5, 0, 0]]);
  });

  it('拿不到 2d 上下文时 resize 仍更新缓冲尺寸，renderFrame 不抛错且不调用变换', () => {
    const ctx = new Mock2DContext();
    const canvas = {
      width: 300,
      height: 150,
      getContext: vi.fn<(contextId: '2d') => CanvasRenderingContext2D | null>(() => null),
    };
    const renderer = new CanvasRenderer(canvas);

    renderer.resize(800, 600, 2);
    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(1200);
    expect(setTransformCalls(ctx)).toEqual([]);
    expect(() => renderer.renderFrame(makeState())).not.toThrow();
  });

  it('DPR 超过上限时被截断到 2，缓冲尺寸与变换均按 2 计算', () => {
    const { canvas, ctx } = createMockCanvas();
    const renderer = new CanvasRenderer(canvas);

    renderer.resize(800, 600, 3);

    expect(canvas.width).toBe(1600);
    expect(canvas.height).toBe(1200);
    expect(setTransformCalls(ctx)).toEqual([[2, 0, 0, 2, 0, 0]]);
  });

  it('多次 resize 会按最新 CSS 尺寸与 DPR 更新缓冲和变换', () => {
    const { canvas, ctx } = createMockCanvas();
    const renderer = new CanvasRenderer(canvas);

    renderer.resize(800, 600, 3);
    renderer.resize(640, 360, 1);

    expect(canvas.width).toBe(640);
    expect(canvas.height).toBe(360);
    expect(setTransformCalls(ctx)).toEqual([
      [2, 0, 0, 2, 0, 0],
      [1, 0, 0, 1, 0, 0],
    ]);
  });
});

describe('CanvasRenderer renderFrame 图层绘制顺序', () => {
  it('按 清屏<背景<地面<装饰<弹弓<方块<猪<鸟<粒子<轨迹<调试 的顺序绘制', () => {
    const { ctx } = renderWith(makeState());

    const clearIndex = ctx.calls.findIndex(
      (call) =>
        (call.name === 'clearRect' || call.name === 'fillRect') &&
        call.args.length === 4 &&
        Number(call.args[0]) === 0 &&
        Number(call.args[1]) === 0 &&
        Number(call.args[2]) === REFERENCE_WIDTH &&
        Number(call.args[3]) === REFERENCE_HEIGHT,
    );
    const debugIndex = ctx.calls.findIndex(
      (call) =>
        (call.name === 'fillText' || call.name === 'strokeText') && call.args[0] === 'DEBUG_LABEL',
    );

    const markers: readonly (readonly [string, number])[] = [
      ['clear', clearIndex],
      ['background', drawStyleIndex(ctx, COLORS.background)],
      ['ground', drawStyleIndex(ctx, COLORS.ground)],
      ['decorations', drawStyleIndex(ctx, '#0a0b0c')],
      ['slingshot', drawStyleIndex(ctx, COLORS.slingshot)],
      ['blocks', drawStyleIndex(ctx, BLOCK_STYLES.wood.fill)],
      ['pigs', drawStyleIndex(ctx, PIG_STYLES.small.fill)],
      ['birds', drawStyleIndex(ctx, BIRD_STYLES.red.fill)],
      ['particles', drawStyleIndex(ctx, resolveParticleColor('explosion'))],
      ['trajectory', drawStyleIndex(ctx, COLORS.trajectory)],
      ['debug', debugIndex],
    ];

    for (const [layer, index] of markers) {
      expect(index, `${layer} 图层未产生绘制调用`).toBeGreaterThanOrEqual(0);
    }

    for (let index = 1; index < markers.length; index += 1) {
      const previous = markers[index - 1];
      const current = markers[index];
      if (previous !== undefined && current !== undefined) {
        expect(current[1], `${current[0]} 应晚于 ${previous[0]}`).toBeGreaterThan(previous[1]);
      }
    }
  });

  it('清屏层先用黑色（COLORS.clear）铺满整个视口', () => {
    const { ctx } = renderWith(makeState());

    const blackFill = ctx.calls.find(
      (call) =>
        call.name === 'fillRect' &&
        call.fillStyle === COLORS.clear &&
        call.args[0] === 0 &&
        call.args[1] === 0 &&
        call.args[2] === REFERENCE_WIDTH &&
        call.args[3] === REFERENCE_HEIGHT,
    );
    expect(blackFill).toBeDefined();
  });

  it('调试叠加关闭或缺少 debug 数据时不绘制调试文字', () => {
    const disabled = renderWith(
      makeState({ settings: { trajectoryPreview: true, debugOverlay: false } }),
    );
    expect(
      disabled.ctx.calls.some(
        (call) =>
          (call.name === 'fillText' || call.name === 'strokeText') &&
          call.args[0] === 'DEBUG_LABEL',
      ),
    ).toBe(false);

    const missing = renderWith(
      makeState({ settings: { trajectoryPreview: true, debugOverlay: true }, debug: null }),
    );
    expect(
      missing.ctx.calls.some(
        (call) =>
          (call.name === 'fillText' || call.name === 'strokeText') &&
          call.args[0] === 'DEBUG_LABEL',
      ),
    ).toBe(false);
  });

  it('只读取 RenderState：深冻结入参下正常渲染且不抛错', () => {
    const state = deepFreeze(makeState());
    const before = JSON.stringify(state);
    const { ctx } = renderWith(state);

    expect(ctx.calls.length).toBeGreaterThan(0);
    expect(JSON.stringify(state)).toBe(before);
  });

  it('空场景（无弹弓/实体/轨迹/调试）渲染不抛错', () => {
    const state = deepFreeze(emptyState());
    const { ctx } = renderWith(state);

    expect(ctx.calls.some((call) => call.name === 'clearRect' || call.name === 'fillRect')).toBe(
      true,
    );
    expect(JSON.stringify(state)).toBe(JSON.stringify(emptyState()));
  });

  it('运行期间不发起外部请求、不访问存储', () => {
    const fetchSpy = vi.fn();
    const xhrSpy = vi.fn();
    const localStorageSpy = {
      getItem: vi.fn(),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
      key: vi.fn(),
      length: 0,
    };
    const sessionStorageSpy = {
      getItem: vi.fn(),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
      key: vi.fn(),
      length: 0,
    };

    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('XMLHttpRequest', xhrSpy);
    vi.stubGlobal('localStorage', localStorageSpy);
    vi.stubGlobal('sessionStorage', sessionStorageSpy);

    try {
      const { canvas } = createMockCanvas();
      const renderer = new CanvasRenderer(canvas);
      renderer.resize(REFERENCE_WIDTH, REFERENCE_HEIGHT, 1);
      renderer.renderFrame(makeState());
    } finally {
      vi.unstubAllGlobals();
    }

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrSpy).not.toHaveBeenCalled();
    for (const storage of [localStorageSpy, sessionStorageSpy]) {
      expect(storage.getItem).not.toHaveBeenCalled();
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(storage.removeItem).not.toHaveBeenCalled();
      expect(storage.clear).not.toHaveBeenCalled();
      expect(storage.key).not.toHaveBeenCalled();
    }
  });
});

describe('CanvasRenderer 轨迹点显示边界', () => {
  it.each([
    ['aiming', true, TRAJECTORY_SAMPLE_COUNT],
    ['aiming', false, 0],
    ['ready', true, 0],
    ['flying', true, 0],
    ['settling', true, 0],
  ] as const)(
    'phase=%s、trajectoryPreview=%s 时绘制 %i 个轨迹点',
    (phase: Phase, trajectoryPreview: boolean, expected: number) => {
      const state = makeState({
        phase,
        settings: { trajectoryPreview, debugOverlay: false },
        debug: null,
        decorations: [],
      });
      const { ctx } = renderWith(state);

      expect(countTrajectoryDots(ctx)).toBe(expected);
    },
  );

  it('轨迹关闭或非瞄准阶段时，即使轨迹数据含 24 点也不绘制任何轨迹点', () => {
    const state = makeState({
      phase: 'flying',
      settings: { trajectoryPreview: false },
      debug: null,
      decorations: [],
    });
    expect(state.scene.trajectory).toHaveLength(TRAJECTORY_SAMPLE_COUNT);

    const { ctx } = renderWith(state);
    expect(countTrajectoryDots(ctx)).toBe(0);
  });

  it('瞄准且开启预览时，轨迹数据超过 24 点也只绘制前 24 点', () => {
    const extraTrajectory = makeTrajectory(TRAJECTORY_SAMPLE_COUNT + 8);
    const state = makeState({
      phase: 'aiming',
      settings: { trajectoryPreview: true, debugOverlay: false },
      debug: null,
      decorations: [],
      scene: { ...makeState().scene, trajectory: extraTrajectory },
    });

    const { ctx } = renderWith(state);
    expect(countTrajectoryDots(ctx)).toBe(TRAJECTORY_SAMPLE_COUNT);
  });

  it('瞄准且开启预览但轨迹为空时绘制 0 点且不抛错', () => {
    const state = makeState({
      phase: 'aiming',
      settings: { trajectoryPreview: true, debugOverlay: false },
      debug: null,
      decorations: [],
      scene: { ...makeState().scene, trajectory: [] },
    });

    const { ctx } = renderWith(state);
    expect(countTrajectoryDots(ctx)).toBe(0);
  });
});
