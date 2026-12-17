import { describe, expect, it } from 'vitest';
import { rotateBoundingBox } from '../../../src/core/geometry';
import type { BirdTypeId, BlockMaterialId, Vec2 } from '../../../src/core/types';
import {
  BIRD_STYLES,
  BLOCK_STYLES,
  COLORS,
  DAMAGED_MARKER,
  PIG_STYLES,
  resolveParticleColor,
} from '../../../src/render/theme';
import { LAYER_INDEX, LAYER_ORDER, runLayers } from '../../../src/render/layers';
import type { LayerHandlers, RenderLayer } from '../../../src/render/layers';
import {
  computeBlockScreenBounds,
  paintBackground,
  paintBird,
  paintBlock,
  paintGround,
  paintParticle,
  paintPig,
  paintScene,
  paintSlingshot,
  paintTrajectory,
} from '../../../src/render/entityPainter';
import type {
  RenderBirdSnapshot,
  RenderBlockSnapshot,
  RenderParticleSnapshot,
  RenderPigSnapshot,
  RenderSceneSnapshot,
  RenderSlingshotSnapshot,
} from '../../../src/render/entityPainter';
import { createViewportTransform, worldToScreenCss } from '../../../src/render/viewportTransform';
import type { ViewportTransform } from '../../../src/render/viewportTransform';

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Matrix {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

interface ArcRecord {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
}

type PaintKind =
  'fill' | 'stroke' | 'fillRect' | 'strokeRect' | 'clearRect' | 'fillText' | 'strokeText';
type StyleValue = string | CanvasGradient | CanvasPattern;

interface PaintOp {
  readonly kind: PaintKind;
  readonly fillStyle: string;
  readonly strokeStyle: string;
  readonly lineWidth: number;
  readonly globalAlpha: number;
  readonly text: string | null;
  readonly points: readonly Point[];
  readonly arcs: readonly ArcRecord[];
  readonly position: Point | null;
}

interface CallRecord {
  readonly name: string;
  readonly args: readonly unknown[];
}

interface SavedState {
  readonly matrix: Matrix;
  readonly fillStyle: StyleValue;
  readonly strokeStyle: StyleValue;
  readonly lineWidth: number;
  readonly globalAlpha: number;
  readonly font: string;
  readonly textAlign: CanvasTextAlign;
  readonly textBaseline: CanvasTextBaseline;
  readonly lineDash: readonly number[];
  readonly lineJoin: CanvasLineJoin;
  readonly lineCap: CanvasLineCap;
}

const IDENTITY_MATRIX: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function styleText(value: StyleValue): string {
  return typeof value === 'string' ? value : '[non-string-style]';
}

class RecordingContext2D {
  public readonly ops: PaintOp[] = [];
  public readonly calls: CallRecord[] = [];
  public fillStyle: StyleValue = '#000000';
  public strokeStyle: StyleValue = '#000000';
  public lineWidth = 1;
  public globalAlpha = 1;
  public font = '10px sans-serif';
  public textAlign: CanvasTextAlign = 'start';
  public textBaseline: CanvasTextBaseline = 'alphabetic';
  public lineJoin: CanvasLineJoin = 'miter';
  public lineCap: CanvasLineCap = 'butt';
  public imageSmoothingEnabled = true;
  public lineDashOffset = 0;
  public shadowBlur = 0;
  public shadowColor = 'rgba(0, 0, 0, 0)';

  private matrix: Matrix = IDENTITY_MATRIX;
  private readonly stack: SavedState[] = [];
  private pathPoints: Point[] = [];
  private pathArcs: ArcRecord[] = [];
  private currentLineDash: number[] = [];

  private record(name: string, args: readonly unknown[]): void {
    this.calls.push({ name, args });
  }

  private toScreen(x: number, y: number): Point {
    const m = this.matrix;
    return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
  }

  private currentScale(): number {
    const m = this.matrix;
    return Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d));
  }

  private rectCorners(x: number, y: number, w: number, h: number): Point[] {
    return [
      this.toScreen(x, y),
      this.toScreen(x + w, y),
      this.toScreen(x + w, y + h),
      this.toScreen(x, y + h),
    ];
  }

  private pushOp(
    kind: PaintKind,
    details: {
      text?: string;
      points?: readonly Point[];
      arcs?: readonly ArcRecord[];
      position?: Point;
    } = {},
  ): void {
    this.ops.push({
      kind,
      fillStyle: styleText(this.fillStyle),
      strokeStyle: styleText(this.strokeStyle),
      lineWidth: this.lineWidth,
      globalAlpha: this.globalAlpha,
      text: details.text ?? null,
      points: details.points ? details.points.map((point) => ({ ...point })) : [],
      arcs: details.arcs ? details.arcs.map((arc) => ({ ...arc })) : [],
      position: details.position ?? null,
    });
  }

  public save(): void {
    this.record('save', []);
    this.stack.push({
      matrix: { ...this.matrix },
      fillStyle: this.fillStyle,
      strokeStyle: this.strokeStyle,
      lineWidth: this.lineWidth,
      globalAlpha: this.globalAlpha,
      font: this.font,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
      lineDash: [...this.currentLineDash],
      lineJoin: this.lineJoin,
      lineCap: this.lineCap,
    });
  }

  public restore(): void {
    this.record('restore', []);
    const state = this.stack.pop();
    if (!state) {
      return;
    }
    this.matrix = state.matrix;
    this.fillStyle = state.fillStyle;
    this.strokeStyle = state.strokeStyle;
    this.lineWidth = state.lineWidth;
    this.globalAlpha = state.globalAlpha;
    this.font = state.font;
    this.textAlign = state.textAlign;
    this.textBaseline = state.textBaseline;
    this.currentLineDash = [...state.lineDash];
    this.lineJoin = state.lineJoin;
    this.lineCap = state.lineCap;
  }

  public translate(x: number, y: number): void {
    this.record('translate', [x, y]);
    const m = this.matrix;
    this.matrix = { ...m, e: m.a * x + m.c * y + m.e, f: m.b * x + m.d * y + m.f };
  }

  public rotate(angle: number): void {
    this.record('rotate', [angle]);
    const m = this.matrix;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    this.matrix = {
      a: m.a * cos + m.c * sin,
      b: m.b * cos + m.d * sin,
      c: -m.a * sin + m.c * cos,
      d: -m.b * sin + m.d * cos,
      e: m.e,
      f: m.f,
    };
  }

  public scale(x: number, y: number): void {
    this.record('scale', [x, y]);
    const m = this.matrix;
    this.matrix = { a: m.a * x, b: m.b * x, c: m.c * y, d: m.d * y, e: m.e, f: m.f };
  }

  public setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.record('setTransform', [a, b, c, d, e, f]);
    this.matrix = { a, b, c, d, e, f };
  }

  public resetTransform(): void {
    this.record('resetTransform', []);
    this.matrix = IDENTITY_MATRIX;
  }

  public transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.record('transform', [a, b, c, d, e, f]);
    const m = this.matrix;
    this.matrix = {
      a: m.a * a + m.c * b,
      b: m.b * a + m.d * b,
      c: m.a * c + m.c * d,
      d: m.b * c + m.d * d,
      e: m.a * e + m.c * f + m.e,
      f: m.b * e + m.d * f + m.f,
    };
  }

  public beginPath(): void {
    this.record('beginPath', []);
    this.pathPoints = [];
    this.pathArcs = [];
  }

  public closePath(): void {
    this.record('closePath', []);
  }

  public moveTo(x: number, y: number): void {
    this.record('moveTo', [x, y]);
    this.pathPoints.push(this.toScreen(x, y));
  }

  public lineTo(x: number, y: number): void {
    this.record('lineTo', [x, y]);
    this.pathPoints.push(this.toScreen(x, y));
  }

  public quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this.record('quadraticCurveTo', [cpx, cpy, x, y]);
    this.pathPoints.push(this.toScreen(cpx, cpy), this.toScreen(x, y));
  }

  public bezierCurveTo(
    cp1x: number,
    cp1y: number,
    cp2x: number,
    cp2y: number,
    x: number,
    y: number,
  ): void {
    this.record('bezierCurveTo', [cp1x, cp1y, cp2x, cp2y, x, y]);
    this.pathPoints.push(this.toScreen(cp1x, cp1y), this.toScreen(cp2x, cp2y), this.toScreen(x, y));
  }

  public rect(x: number, y: number, w: number, h: number): void {
    this.record('rect', [x, y, w, h]);
    this.pathPoints.push(...this.rectCorners(x, y, w, h));
  }

  public roundRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radii?: number | number[] | DOMPointInit | (number | DOMPointInit)[],
  ): void {
    this.record('roundRect', [x, y, w, h, radii]);
    this.pathPoints.push(...this.rectCorners(x, y, w, h));
  }

  public arc(
    x: number,
    y: number,
    r: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean,
  ): void {
    this.record('arc', [x, y, r, startAngle, endAngle, counterclockwise]);
    const center = this.toScreen(x, y);
    this.pathArcs.push({ cx: center.x, cy: center.y, radius: Math.abs(r) * this.currentScale() });
  }

  public arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void {
    this.record('arcTo', [x1, y1, x2, y2, r]);
    this.pathPoints.push(this.toScreen(x1, y1), this.toScreen(x2, y2));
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
    const center = this.toScreen(x, y);
    this.pathArcs.push({
      cx: center.x,
      cy: center.y,
      radius: Math.max(Math.abs(rx), Math.abs(ry)) * this.currentScale(),
    });
  }

  public fill(): void {
    this.record('fill', []);
    this.pushOp('fill', { points: this.pathPoints, arcs: this.pathArcs });
  }

  public stroke(): void {
    this.record('stroke', []);
    this.pushOp('stroke', { points: this.pathPoints, arcs: this.pathArcs });
  }

  public clip(): void {
    this.record('clip', []);
  }

  public fillRect(x: number, y: number, w: number, h: number): void {
    this.record('fillRect', [x, y, w, h]);
    this.pushOp('fillRect', { points: this.rectCorners(x, y, w, h) });
  }

  public strokeRect(x: number, y: number, w: number, h: number): void {
    this.record('strokeRect', [x, y, w, h]);
    this.pushOp('strokeRect', { points: this.rectCorners(x, y, w, h) });
  }

  public clearRect(x: number, y: number, w: number, h: number): void {
    this.record('clearRect', [x, y, w, h]);
    this.pushOp('clearRect', { points: this.rectCorners(x, y, w, h) });
  }

  public fillText(text: string, x: number, y: number): void {
    this.record('fillText', [text, x, y]);
    this.pushOp('fillText', { text, position: this.toScreen(x, y) });
  }

  public strokeText(text: string, x: number, y: number): void {
    this.record('strokeText', [text, x, y]);
    this.pushOp('strokeText', { text, position: this.toScreen(x, y) });
  }

  public measureText(text: string): TextMetrics {
    this.record('measureText', [text]);
    return { width: text.length * 6 } as unknown as TextMetrics;
  }

  public setLineDash(segments: readonly number[]): void {
    this.record('setLineDash', [...segments]);
    this.currentLineDash = [...segments];
  }

  public getLineDash(): number[] {
    return [...this.currentLineDash];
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

  public drawImage(...args: unknown[]): void {
    this.record('drawImage', args);
  }
}

function createMockCanvas(): { ctx: CanvasRenderingContext2D; mock: RecordingContext2D } {
  const mock = new RecordingContext2D();
  const proxy = new Proxy(mock, {
    get(target, prop) {
      if (prop in target) {
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
      if (typeof prop === 'string') {
        return (...args: unknown[]) => {
          target.calls.push({ name: prop, args });
        };
      }
      return undefined;
    },
    set(target, prop, value) {
      if (prop in target) {
        Reflect.set(target, prop, value, target);
        return true;
      }
      if (typeof prop === 'string') {
        (target as unknown as Record<string, unknown>)[prop] = value;
        return true;
      }
      return false;
    },
  });
  return { ctx: proxy as unknown as CanvasRenderingContext2D, mock };
}

const REFERENCE_VIEWPORT = createViewportTransform(1280, 720);

const REQUIRED_LAYERS: readonly RenderLayer[] = [
  'background',
  'ground',
  'slingshot',
  'blocks',
  'pigs',
  'birds',
  'particles',
  'trajectory',
];

function makeBlock(overrides: Partial<RenderBlockSnapshot> = {}): RenderBlockSnapshot {
  return {
    id: 'block-1',
    material: 'wood',
    state: 'intact',
    position: { x: 10, y: 6 },
    width: 2,
    height: 1,
    rotationDeg: 0,
    ...overrides,
  };
}

function makePig(overrides: Partial<RenderPigSnapshot> = {}): RenderPigSnapshot {
  return {
    id: 'pig-1',
    pigType: 'small',
    state: 'alive',
    position: { x: 12, y: 4 },
    radius: 0.35,
    ...overrides,
  };
}

function makeBird(overrides: Partial<RenderBirdSnapshot> = {}): RenderBirdSnapshot {
  return {
    id: 'bird-1',
    birdType: 'red',
    state: 'flying',
    position: { x: 6, y: 8 },
    radius: 0.35,
    rotationRad: 0,
    ...overrides,
  };
}

function makeParticle(overrides: Partial<RenderParticleSnapshot> = {}): RenderParticleSnapshot {
  return {
    active: true,
    x: 15,
    y: 3,
    size: 0.25,
    colorKey: 'explosion',
    ...overrides,
  };
}

function makeSlingshot(overrides: Partial<RenderSlingshotSnapshot> = {}): RenderSlingshotSnapshot {
  return {
    anchor: { x: 2.5, y: 4.5 },
    bandTarget: { x: 3.2, y: 5.1 },
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<RenderSceneSnapshot> = {}): RenderSceneSnapshot {
  return {
    slingshot: makeSlingshot(),
    blocks: [makeBlock()],
    pigs: [makePig()],
    birds: [makeBird()],
    particles: [makeParticle()],
    trajectory: [
      { x: 3, y: 5 },
      { x: 4, y: 6 },
      { x: 5, y: 5 },
    ],
    ...overrides,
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

function opsByStyle(mock: RecordingContext2D, style: string): PaintOp[] {
  return mock.ops.filter((op) => op.fillStyle === style || op.strokeStyle === style);
}

function styleIndex(mock: RecordingContext2D, style: string): number {
  return mock.ops.findIndex((op) => op.fillStyle === style || op.strokeStyle === style);
}

function geometryPoints(ops: readonly PaintOp[]): Point[] {
  const points: Point[] = [];
  for (const op of ops) {
    points.push(...op.points);
    for (const arc of op.arcs) {
      points.push(
        { x: arc.cx - arc.radius, y: arc.cy - arc.radius },
        { x: arc.cx + arc.radius, y: arc.cy + arc.radius },
      );
    }
  }
  return points;
}

interface Bounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

function boundsOfPoints(points: readonly Point[]): Bounds | null {
  if (points.length === 0) {
    return null;
  }
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  return { minX, maxX, minY, maxY };
}

function arcsByStyle(mock: RecordingContext2D, style: string): ArcRecord[] {
  const arcs: ArcRecord[] = [];
  for (const op of opsByStyle(mock, style)) {
    arcs.push(...op.arcs);
  }
  return arcs;
}

function textContent(mock: RecordingContext2D): string[] {
  return mock.ops
    .filter((op) => op.kind === 'fillText' || op.kind === 'strokeText')
    .map((op) => op.text ?? '');
}

function pathPointCount(mock: RecordingContext2D): number {
  let count = 0;
  for (const op of mock.ops) {
    count += op.points.length;
  }
  return count;
}

function paintedCenters(ops: readonly PaintOp[]): Point[] {
  const centers: Point[] = [];
  for (const op of ops) {
    if (
      op.kind !== 'fill' &&
      op.kind !== 'stroke' &&
      op.kind !== 'fillRect' &&
      op.kind !== 'strokeRect'
    ) {
      continue;
    }
    for (const arc of op.arcs) {
      centers.push({ x: arc.cx, y: arc.cy });
    }
    if (op.arcs.length === 0 && op.points.length > 0) {
      const bounds = boundsOfPoints(op.points);
      if (bounds) {
        centers.push({ x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 });
      }
    }
  }
  return centers;
}

function hasArcNear(arcs: readonly ArcRecord[], center: Point, radius: number): boolean {
  return arcs.some(
    (arc) =>
      Math.abs(arc.cx - center.x) < 1 &&
      Math.abs(arc.cy - center.y) < 1 &&
      Math.abs(arc.radius - radius) < 1e-3,
  );
}

describe('渲染主题与基础常量', () => {
  it('颜色、材质/猪/鸟标识与受损标识均为非空值', () => {
    for (const color of Object.values(COLORS)) {
      expect(color.trim().length).toBeGreaterThan(0);
    }
    for (const material of ['glass', 'wood', 'stone'] as const) {
      expect(BLOCK_STYLES[material].fill.trim().length).toBeGreaterThan(0);
      expect(BLOCK_STYLES[material].stroke.trim().length).toBeGreaterThan(0);
      expect(BLOCK_STYLES[material].label.trim().length).toBeGreaterThan(0);
    }
    for (const pigType of ['small', 'big'] as const) {
      expect(PIG_STYLES[pigType].fill.trim().length).toBeGreaterThan(0);
      expect(PIG_STYLES[pigType].stroke.trim().length).toBeGreaterThan(0);
      expect(PIG_STYLES[pigType].label.trim().length).toBeGreaterThan(0);
    }
    for (const birdType of ['red', 'chuck', 'blues', 'bomb'] as const) {
      expect(BIRD_STYLES[birdType].fill.trim().length).toBeGreaterThan(0);
      expect(BIRD_STYLES[birdType].stroke.trim().length).toBeGreaterThan(0);
      expect(BIRD_STYLES[birdType].label.trim().length).toBeGreaterThan(0);
    }
    expect(DAMAGED_MARKER.trim().length).toBeGreaterThan(0);
    expect(resolveParticleColor('spark').trim().length).toBeGreaterThan(0);
    expect(resolveParticleColor('explosion').trim().length).toBeGreaterThan(0);
  });

  it('未知粒子颜色键（含原型链名称）回退为默认粒子颜色', () => {
    expect(resolveParticleColor('unknown-key')).toBe(COLORS.particle);
    expect(resolveParticleColor('toString')).toBe(COLORS.particle);
    expect(resolveParticleColor('constructor')).toBe(COLORS.particle);
  });
});

describe('图层顺序', () => {
  it('LAYER_ORDER 满足设计顺序且 LAYER_INDEX 与之一致', () => {
    expect(LAYER_ORDER).toEqual([
      'clear',
      'background',
      'ground',
      'decorations',
      'slingshot',
      'blocks',
      'pigs',
      'birds',
      'particles',
      'trajectory',
      'debug',
    ]);
    for (const layer of REQUIRED_LAYERS) {
      expect(LAYER_ORDER.indexOf(layer)).toBeGreaterThanOrEqual(0);
      expect(LAYER_INDEX[layer]).toBe(LAYER_ORDER.indexOf(layer));
    }
    for (let index = 1; index < REQUIRED_LAYERS.length; index += 1) {
      const previous = REQUIRED_LAYERS[index - 1];
      const current = REQUIRED_LAYERS[index];
      if (previous !== undefined && current !== undefined) {
        expect(LAYER_INDEX[current]).toBeGreaterThan(LAYER_INDEX[previous]);
      }
    }
  });

  it('runLayers 按图层顺序执行已注册处理器并跳过缺失层', () => {
    const visited: RenderLayer[] = [];
    const handlers: LayerHandlers = {};
    for (const layer of [...REQUIRED_LAYERS].reverse()) {
      handlers[layer] = () => {
        visited.push(layer);
      };
    }
    const executed = runLayers(handlers);
    expect(visited).toEqual(REQUIRED_LAYERS);
    expect(executed).toEqual(REQUIRED_LAYERS);

    const partial: RenderLayer[] = [];
    runLayers({
      trajectory: () => {
        partial.push('trajectory');
      },
      ground: () => {
        partial.push('ground');
      },
    });
    expect(partial).toEqual(['ground', 'trajectory']);
  });

  it('paintScene 的绘制顺序满足 背景<地面<弹弓<方块<猪<鸟<粒子<轨迹', () => {
    const { ctx, mock } = createMockCanvas();
    paintScene(ctx, makeSnapshot(), REFERENCE_VIEWPORT);

    const markers: readonly (readonly [string, string])[] = [
      ['background', COLORS.background],
      ['ground', COLORS.ground],
      ['slingshot', COLORS.slingshot],
      ['blocks', BLOCK_STYLES.wood.fill],
      ['pigs', PIG_STYLES.small.fill],
      ['birds', BIRD_STYLES.red.fill],
      ['particles', resolveParticleColor('explosion')],
      ['trajectory', COLORS.trajectory],
    ];
    for (const [, color] of markers) {
      expect(color.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(markers.map(([, color]) => color)).size).toBe(markers.length);

    const indexes = markers.map(([, color]) => styleIndex(mock, color));
    for (const index of indexes) {
      expect(index).toBeGreaterThanOrEqual(0);
    }
    for (let index = 1; index < indexes.length; index += 1) {
      const previous = indexes[index - 1];
      const current = indexes[index];
      if (previous !== undefined && current !== undefined) {
        expect(current).toBeGreaterThan(previous);
      }
    }
  });
});

describe('正常场景绘制', () => {
  it('paintBackground 填充整个世界矩形', () => {
    const { ctx, mock } = createMockCanvas();
    paintBackground(ctx, REFERENCE_VIEWPORT);

    const bounds = boundsOfPoints(geometryPoints(opsByStyle(mock, COLORS.background)));
    expect(bounds).not.toBeNull();
    if (!bounds) {
      return;
    }
    const topLeft = worldToScreenCss(REFERENCE_VIEWPORT, 0, 12);
    const bottomRight = worldToScreenCss(REFERENCE_VIEWPORT, 20, 0);
    expect(Math.abs(bounds.minX - topLeft.x)).toBeLessThan(1);
    expect(Math.abs(bounds.minY - topLeft.y)).toBeLessThan(1);
    expect(Math.abs(bounds.maxX - bottomRight.x)).toBeLessThan(1);
    expect(Math.abs(bounds.maxY - bottomRight.y)).toBeLessThan(1);
    expect(bounds.minX).toBeCloseTo(40, 6);
    expect(bounds.maxX).toBeCloseTo(1240, 6);
  });

  it('paintGround 绘制地面并接触 y=0 地面线', () => {
    const { ctx, mock } = createMockCanvas();
    paintGround(ctx, REFERENCE_VIEWPORT);

    const ops = opsByStyle(mock, COLORS.ground);
    expect(ops.length).toBeGreaterThan(0);
    const bounds = boundsOfPoints(geometryPoints(ops));
    expect(bounds).not.toBeNull();
    if (!bounds) {
      return;
    }
    const groundLineY = worldToScreenCss(REFERENCE_VIEWPORT, 0, 0).y;
    expect(bounds.minY).toBeLessThanOrEqual(groundLineY + 1);
    expect(bounds.maxY).toBeGreaterThanOrEqual(groundLineY - 1);
  });

  it('paintSlingshot 绘制底座并在瞄准时增加皮筋几何', () => {
    const idle = createMockCanvas();
    paintSlingshot(idle.ctx, makeSlingshot({ bandTarget: null }), REFERENCE_VIEWPORT);
    const idleOps = opsByStyle(idle.mock, COLORS.slingshot);
    expect(idleOps.length).toBeGreaterThan(0);

    const aimed = createMockCanvas();
    paintSlingshot(aimed.ctx, makeSlingshot(), REFERENCE_VIEWPORT);
    const aimedOps = opsByStyle(aimed.mock, COLORS.slingshot);
    expect(aimedOps.length).toBeGreaterThan(0);
    expect(geometryPoints(aimedOps).length).toBeGreaterThan(geometryPoints(idleOps).length);
  });

  it('paintBlock 按世界位置与尺寸绘制方块主体', () => {
    const block = makeBlock({
      material: 'wood',
      position: { x: 10, y: 6 },
      width: 4,
      height: 2,
      rotationDeg: 0,
    });
    const { ctx, mock } = createMockCanvas();
    paintBlock(ctx, block, REFERENCE_VIEWPORT);

    const bounds = boundsOfPoints(geometryPoints(opsByStyle(mock, BLOCK_STYLES.wood.fill)));
    expect(bounds).not.toBeNull();
    if (!bounds) {
      return;
    }
    const center = worldToScreenCss(REFERENCE_VIEWPORT, 10, 6);
    const halfWidth = (4 * REFERENCE_VIEWPORT.scale) / 2;
    const halfHeight = (2 * REFERENCE_VIEWPORT.scale) / 2;
    expect(Math.abs((bounds.minX + bounds.maxX) / 2 - center.x)).toBeLessThan(1);
    expect(Math.abs((bounds.minY + bounds.maxY) / 2 - center.y)).toBeLessThan(1);
    expect(Math.abs((bounds.maxX - bounds.minX) / 2 - halfWidth)).toBeLessThan(1);
    expect(Math.abs((bounds.maxY - bounds.minY) / 2 - halfHeight)).toBeLessThan(1);
    expect(halfWidth).toBeCloseTo(120, 9);
    expect(halfHeight).toBeCloseTo(60, 9);
  });

  it('paintPig 绘制圆形并按半径区分 small 与 big，标识非颜色区分', () => {
    const small = makePig({
      id: 'pig-small',
      pigType: 'small',
      position: { x: 12, y: 4 },
      radius: 0.35,
    });
    const big = makePig({ id: 'pig-big', pigType: 'big', position: { x: 14, y: 4 }, radius: 0.5 });

    const smallCanvas = createMockCanvas();
    paintPig(smallCanvas.ctx, small, REFERENCE_VIEWPORT);
    const bigCanvas = createMockCanvas();
    paintPig(bigCanvas.ctx, big, REFERENCE_VIEWPORT);

    const smallCenter = worldToScreenCss(REFERENCE_VIEWPORT, 12, 4);
    const bigCenter = worldToScreenCss(REFERENCE_VIEWPORT, 14, 4);
    const smallArcs = arcsByStyle(smallCanvas.mock, PIG_STYLES.small.fill);
    const bigArcs = arcsByStyle(bigCanvas.mock, PIG_STYLES.big.fill);

    expect(hasArcNear(smallArcs, smallCenter, 0.35 * REFERENCE_VIEWPORT.scale)).toBe(true);
    expect(hasArcNear(bigArcs, bigCenter, 0.5 * REFERENCE_VIEWPORT.scale)).toBe(true);
    expect(0.5 * REFERENCE_VIEWPORT.scale).toBeGreaterThan(0.35 * REFERENCE_VIEWPORT.scale);

    const smallLabel = textContent(smallCanvas.mock).join('').trim();
    const bigLabel = textContent(bigCanvas.mock).join('').trim();
    expect(smallLabel.length).toBeGreaterThan(0);
    expect(bigLabel.length).toBeGreaterThan(0);
    expect(smallLabel).not.toBe(bigLabel);
  });

  it('paintBird 为四种鸟类型绘制圆形并使用互异的非颜色标识', () => {
    const birdTypes: readonly { readonly birdType: BirdTypeId; readonly radius: number }[] = [
      { birdType: 'red', radius: 0.35 },
      { birdType: 'chuck', radius: 0.35 },
      { birdType: 'blues', radius: 0.3 },
      { birdType: 'bomb', radius: 0.4 },
    ];
    const labels: string[] = [];
    const center = worldToScreenCss(REFERENCE_VIEWPORT, 6, 8);

    for (const { birdType, radius } of birdTypes) {
      const { ctx, mock } = createMockCanvas();
      paintBird(
        ctx,
        makeBird({ birdType, radius, position: { x: 6, y: 8 }, rotationRad: 0.5 }),
        REFERENCE_VIEWPORT,
      );

      const arcs = arcsByStyle(mock, BIRD_STYLES[birdType].fill);
      expect(hasArcNear(arcs, center, radius * REFERENCE_VIEWPORT.scale)).toBe(true);

      const label = textContent(mock).join('').trim();
      expect(label.length).toBeGreaterThan(0);
      labels.push(label);
    }

    expect(labels).toHaveLength(4);
    expect(new Set(labels).size).toBe(4);
  });

  it('paintParticle 使用 colorKey 对应颜色在世界坐标处绘制', () => {
    const { ctx, mock } = createMockCanvas();
    paintParticle(
      ctx,
      makeParticle({ x: 15, y: 3, size: 0.25, colorKey: 'explosion' }),
      REFERENCE_VIEWPORT,
    );

    const particleColor = resolveParticleColor('explosion');
    const ops = opsByStyle(mock, particleColor);
    expect(ops.length).toBeGreaterThan(0);
    const centers = paintedCenters(ops);
    const expected = worldToScreenCss(REFERENCE_VIEWPORT, 15, 3);
    expect(
      centers.some((center) => Math.hypot(center.x - expected.x, center.y - expected.y) < 1),
    ).toBe(true);
  });

  it('paintTrajectory 按顺序绘制每个轨迹点，空数组不绘制', () => {
    const points: readonly Vec2[] = [
      { x: 3, y: 5 },
      { x: 4, y: 6 },
      { x: 5, y: 5 },
    ];
    const { ctx, mock } = createMockCanvas();
    paintTrajectory(ctx, points, REFERENCE_VIEWPORT);

    const ops = opsByStyle(mock, COLORS.trajectory);
    const centers = paintedCenters(ops);
    expect(centers).toHaveLength(points.length);
    points.forEach((point, index) => {
      const expected = worldToScreenCss(REFERENCE_VIEWPORT, point.x, point.y);
      const actual = centers[index];
      expect(actual).toBeDefined();
      if (actual) {
        expect(Math.abs(actual.x - expected.x)).toBeLessThan(1);
        expect(Math.abs(actual.y - expected.y)).toBeLessThan(1);
      }
    });

    const emptyCanvas = createMockCanvas();
    paintTrajectory(emptyCanvas.ctx, [], REFERENCE_VIEWPORT);
    expect(emptyCanvas.mock.ops).toHaveLength(0);
  });
});

describe('非颜色区分与受损表达', () => {
  it('damaged 方块显示受损标识与裂纹，intact 不显示', () => {
    const intactCanvas = createMockCanvas();
    paintBlock(intactCanvas.ctx, makeBlock({ state: 'intact' }), REFERENCE_VIEWPORT);
    const damagedCanvas = createMockCanvas();
    paintBlock(damagedCanvas.ctx, makeBlock({ state: 'damaged' }), REFERENCE_VIEWPORT);

    expect(DAMAGED_MARKER.trim().length).toBeGreaterThan(0);
    const intactText = textContent(intactCanvas.mock).join('');
    const damagedText = textContent(damagedCanvas.mock).join('');
    expect(damagedText).toContain(DAMAGED_MARKER);
    expect(intactText).not.toContain(DAMAGED_MARKER);
    expect(opsByStyle(damagedCanvas.mock, BLOCK_STYLES.wood.fill).length).toBeGreaterThan(0);
    expect(pathPointCount(damagedCanvas.mock)).toBeGreaterThan(pathPointCount(intactCanvas.mock));
  });

  it('三种方块材质具有互异的文字/符号标识', () => {
    const materials: readonly BlockMaterialId[] = ['glass', 'wood', 'stone'];
    const labels = materials.map((material) => {
      const { ctx, mock } = createMockCanvas();
      paintBlock(ctx, makeBlock({ material, state: 'intact' }), REFERENCE_VIEWPORT);
      return textContent(mock).join('|').trim();
    });
    for (const label of labels) {
      expect(label.length).toBeGreaterThan(0);
    }
    expect(new Set(labels).size).toBe(materials.length);
  });
});

describe('终态实体不绘制', () => {
  it('destroyed 方块不产生任何绘制指令', () => {
    const { ctx, mock } = createMockCanvas();
    paintBlock(ctx, makeBlock({ state: 'destroyed' }), REFERENCE_VIEWPORT);
    expect(mock.ops).toHaveLength(0);
  });

  it('defeated 猪不产生任何绘制指令', () => {
    const { ctx, mock } = createMockCanvas();
    paintPig(ctx, makePig({ state: 'defeated' }), REFERENCE_VIEWPORT);
    expect(mock.ops).toHaveLength(0);
  });

  it('spent 鸟不产生任何绘制指令', () => {
    const { ctx, mock } = createMockCanvas();
    paintBird(ctx, makeBird({ state: 'spent' }), REFERENCE_VIEWPORT);
    expect(mock.ops).toHaveLength(0);
  });

  it('混合场景只绘制在场实体，跳过 destroyed / defeated / spent', () => {
    const { ctx, mock } = createMockCanvas();
    const snapshot = makeSnapshot({
      slingshot: null,
      blocks: [
        makeBlock({ id: 'block-intact', material: 'wood', state: 'intact' }),
        makeBlock({ id: 'block-destroyed', material: 'stone', state: 'destroyed' }),
      ],
      pigs: [
        makePig({ id: 'pig-alive', pigType: 'small', state: 'alive' }),
        makePig({ id: 'pig-defeated', pigType: 'big', state: 'defeated' }),
      ],
      birds: [
        makeBird({ id: 'bird-flying', birdType: 'red', state: 'flying' }),
        makeBird({ id: 'bird-spent', birdType: 'chuck', state: 'spent' }),
      ],
      particles: [],
      trajectory: [],
    });
    paintScene(ctx, snapshot, REFERENCE_VIEWPORT);

    expect(opsByStyle(mock, BLOCK_STYLES.wood.fill).length).toBeGreaterThan(0);
    expect(opsByStyle(mock, BLOCK_STYLES.stone.fill)).toHaveLength(0);
    expect(opsByStyle(mock, PIG_STYLES.small.fill).length).toBeGreaterThan(0);
    expect(opsByStyle(mock, PIG_STYLES.big.fill)).toHaveLength(0);
    expect(opsByStyle(mock, BIRD_STYLES.red.fill).length).toBeGreaterThan(0);
    expect(opsByStyle(mock, BIRD_STYLES.chuck.fill)).toHaveLength(0);
  });
});

describe('方块旋转包围盒', () => {
  interface RotationCase {
    readonly name: string;
    readonly viewport: ViewportTransform;
    readonly position: Vec2;
    readonly width: number;
    readonly height: number;
    readonly rotationDeg: number;
  }

  const cases: readonly RotationCase[] = [
    {
      name: '1280×720 未旋转',
      viewport: REFERENCE_VIEWPORT,
      position: { x: 10, y: 6 },
      width: 4,
      height: 2,
      rotationDeg: 0,
    },
    {
      name: '1280×720 旋转 30°',
      viewport: REFERENCE_VIEWPORT,
      position: { x: 10, y: 6 },
      width: 4,
      height: 2,
      rotationDeg: 30,
    },
    {
      name: '1280×720 旋转 45°',
      viewport: REFERENCE_VIEWPORT,
      position: { x: 8, y: 5 },
      width: 3,
      height: 1,
      rotationDeg: 45,
    },
    {
      name: '1280×720 旋转 90°',
      viewport: REFERENCE_VIEWPORT,
      position: { x: 12, y: 7 },
      width: 2,
      height: 3,
      rotationDeg: 90,
    },
    {
      name: '1280×720 旋转 -60°',
      viewport: REFERENCE_VIEWPORT,
      position: { x: 6, y: 4 },
      width: 1.5,
      height: 0.5,
      rotationDeg: -60,
    },
    {
      name: '720×1280 竖屏旋转 45°',
      viewport: createViewportTransform(720, 1280),
      position: { x: 5, y: 8 },
      width: 4,
      height: 2,
      rotationDeg: 45,
    },
  ];

  it.each(cases)(
    '$name：包围盒与 core/geometry.rotateBoundingBox 一致（误差 <1 px）',
    (testCase) => {
      const block = makeBlock({
        position: testCase.position,
        width: testCase.width,
        height: testCase.height,
        rotationDeg: testCase.rotationDeg,
      });
      const rotated = rotateBoundingBox(testCase.width, testCase.height, testCase.rotationDeg);
      const center = worldToScreenCss(testCase.viewport, testCase.position.x, testCase.position.y);
      const expectedHalfWidth = rotated.halfWidth * testCase.viewport.scale;
      const expectedHalfHeight = rotated.halfHeight * testCase.viewport.scale;
      const bounds = computeBlockScreenBounds(block, testCase.viewport);

      expect(Math.abs(bounds.center.x - center.x)).toBeLessThan(1);
      expect(Math.abs(bounds.center.y - center.y)).toBeLessThan(1);
      expect(Math.abs(bounds.halfWidth - expectedHalfWidth)).toBeLessThan(1);
      expect(Math.abs(bounds.halfHeight - expectedHalfHeight)).toBeLessThan(1);
      expect(Math.abs(bounds.left - (center.x - expectedHalfWidth))).toBeLessThan(1);
      expect(Math.abs(bounds.top - (center.y - expectedHalfHeight))).toBeLessThan(1);
      expect(Math.abs(bounds.right - (center.x + expectedHalfWidth))).toBeLessThan(1);
      expect(Math.abs(bounds.bottom - (center.y + expectedHalfHeight))).toBeLessThan(1);
    },
  );

  it('旋转 45° 方块在参考视口的具体半宽/半高精度', () => {
    const block = makeBlock({ position: { x: 10, y: 6 }, width: 4, height: 2, rotationDeg: 45 });
    const expected = ((4 + 2) * Math.SQRT2) / 4;
    const bounds = computeBlockScreenBounds(block, REFERENCE_VIEWPORT);

    expect(bounds.center.x).toBeCloseTo(640, 6);
    expect(bounds.center.y).toBeCloseTo(360, 6);
    expect(Math.abs(bounds.halfWidth - expected * 60)).toBeLessThan(1);
    expect(Math.abs(bounds.halfHeight - expected * 60)).toBeLessThan(1);
  });

  it('paintBlock 使用与 rotateBoundingBox 一致的屏幕平移与旋转角', () => {
    const block = makeBlock({ position: { x: 10, y: 6 }, width: 4, height: 2, rotationDeg: 45 });
    const { ctx, mock } = createMockCanvas();
    paintBlock(ctx, block, REFERENCE_VIEWPORT);

    const center = worldToScreenCss(REFERENCE_VIEWPORT, 10, 6);
    const hasCenterTranslate = mock.calls.some((call) => {
      if (call.name !== 'translate') {
        return false;
      }
      const x = Number(call.args[0]);
      const y = Number(call.args[1]);
      return Math.abs(x - center.x) < 1e-6 && Math.abs(y - center.y) < 1e-6;
    });
    expect(hasCenterTranslate).toBe(true);

    const expectedRotation = (-45 * Math.PI) / 180;
    const hasCancelRotation = mock.calls.some(
      (call) => call.name === 'rotate' && Math.abs(Number(call.args[0]) - expectedRotation) < 1e-6,
    );
    expect(hasCancelRotation).toBe(true);
  });
});

describe('不修改快照入参', () => {
  it('冻结快照下 paintScene 与单实体绘制不抛错且入参内容不变', () => {
    const snapshot = deepFreeze(makeSnapshot());
    const snapshotBefore = JSON.stringify(snapshot);
    const { ctx } = createMockCanvas();

    expect(() => paintScene(ctx, snapshot, REFERENCE_VIEWPORT)).not.toThrow();
    expect(JSON.stringify(snapshot)).toBe(snapshotBefore);

    const block = deepFreeze(makeBlock());
    const blockBefore = JSON.stringify(block);
    expect(() => computeBlockScreenBounds(block, REFERENCE_VIEWPORT)).not.toThrow();
    expect(() => paintBlock(createMockCanvas().ctx, block, REFERENCE_VIEWPORT)).not.toThrow();
    expect(JSON.stringify(block)).toBe(blockBefore);

    const frozenPig: RenderPigSnapshot = deepFreeze(makePig());
    const frozenBird: RenderBirdSnapshot = deepFreeze(makeBird());
    const frozenParticle: RenderParticleSnapshot = deepFreeze(makeParticle());
    const frozenTrajectory: readonly Vec2[] = deepFreeze([
      { x: 3, y: 5 },
      { x: 4, y: 6 },
    ]);
    const frozenSlingshot: RenderSlingshotSnapshot = deepFreeze(makeSlingshot());

    expect(() => paintPig(createMockCanvas().ctx, frozenPig, REFERENCE_VIEWPORT)).not.toThrow();
    expect(() => paintBird(createMockCanvas().ctx, frozenBird, REFERENCE_VIEWPORT)).not.toThrow();
    expect(() =>
      paintParticle(createMockCanvas().ctx, frozenParticle, REFERENCE_VIEWPORT),
    ).not.toThrow();
    expect(() =>
      paintTrajectory(createMockCanvas().ctx, frozenTrajectory, REFERENCE_VIEWPORT),
    ).not.toThrow();
    expect(() =>
      paintSlingshot(createMockCanvas().ctx, frozenSlingshot, REFERENCE_VIEWPORT),
    ).not.toThrow();
  });
});
