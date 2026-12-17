import { describe, expect, it } from 'vitest';
import {
  clampDpr,
  computeDprBufferSize,
  createViewportTransform,
  screenCssToWorld,
  screenRotationRad,
  worldToScreenCss,
} from '../../../src/render/viewportTransform';
import type { ViewportTransform } from '../../../src/render/viewportTransform';

interface ViewportCase {
  readonly name: string;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

const VIEWPORT_CASES: readonly ViewportCase[] = [
  {
    name: '1280×720 横屏',
    cssWidth: 1280,
    cssHeight: 720,
    scale: 60,
    offsetX: 40,
    offsetY: 0,
  },
  {
    name: '640×360 横屏',
    cssWidth: 640,
    cssHeight: 360,
    scale: 30,
    offsetX: 20,
    offsetY: 0,
  },
  {
    name: '720×1280 竖屏',
    cssWidth: 720,
    cssHeight: 1280,
    scale: 36,
    offsetX: 0,
    offsetY: 424,
  },
  {
    name: '1920×600 超宽',
    cssWidth: 1920,
    cssHeight: 600,
    scale: 50,
    offsetX: 460,
    offsetY: 0,
  },
];

function expectTransform(viewport: ViewportTransform, expected: ViewportCase): void {
  expect(viewport.cssWidth).toBeCloseTo(expected.cssWidth, 12);
  expect(viewport.cssHeight).toBeCloseTo(expected.cssHeight, 12);
  expect(viewport.scale).toBeCloseTo(expected.scale, 12);
  expect(viewport.offsetX).toBeCloseTo(expected.offsetX, 12);
  expect(viewport.offsetY).toBeCloseTo(expected.offsetY, 12);
}

describe('视口变换 createViewportTransform', () => {
  it.each(VIEWPORT_CASES)('$name：scale=min(cssW/20,cssH/12)，黑边偏移居中', (expected) => {
    const viewport = createViewportTransform(expected.cssWidth, expected.cssHeight);
    expectTransform(viewport, expected);
    expect(viewport.offsetX * 2 + 20 * viewport.scale).toBeCloseTo(expected.cssWidth, 9);
    expect(viewport.offsetY * 2 + 12 * viewport.scale).toBeCloseTo(expected.cssHeight, 9);
  });

  it('1280×720 精确值：scale=60、offsetX=40、offsetY=0', () => {
    const viewport = createViewportTransform(1280, 720);
    expect(viewport.scale).toBe(60);
    expect(viewport.offsetX).toBe(40);
    expect(viewport.offsetY).toBe(0);
  });

  it('竖屏 720×1280 精确值：scale=36、offsetX=0、offsetY=424', () => {
    const viewport = createViewportTransform(720, 1280);
    expect(viewport.scale).toBe(36);
    expect(viewport.offsetX).toBe(0);
    expect(viewport.offsetY).toBe(424);
  });

  it('超宽 1920×600 精确值：scale=50、offsetX=460、offsetY=0', () => {
    const viewport = createViewportTransform(1920, 600);
    expect(viewport.scale).toBe(50);
    expect(viewport.offsetX).toBe(460);
    expect(viewport.offsetY).toBe(0);
  });
});

describe('世界→屏幕 CSS 映射 worldToScreenCss', () => {
  it('1280×720 下边界角点 (0,0)→(40,720)、(20,12)→(1240,0)', () => {
    const viewport = createViewportTransform(1280, 720);

    const bottomLeft = worldToScreenCss(viewport, 0, 0);
    expect(bottomLeft.x).toBeCloseTo(40, 9);
    expect(bottomLeft.y).toBeCloseTo(720, 9);

    const topRight = worldToScreenCss(viewport, 20, 12);
    expect(topRight.x).toBeCloseTo(1240, 9);
    expect(topRight.y).toBeCloseTo(0, 9);
  });

  it.each(VIEWPORT_CASES)(
    '$name：公式 sx=offsetX+x×scale、sy=offsetY+(12−y)×scale 对多个世界点成立',
    (expected) => {
      const viewport = createViewportTransform(expected.cssWidth, expected.cssHeight);
      const worldPoints = [
        { x: 0, y: 0 },
        { x: 20, y: 12 },
        { x: 10, y: 6 },
        { x: 2.5, y: 4.5 },
        { x: 17.25, y: 9.75 },
      ];

      for (const point of worldPoints) {
        const screen = worldToScreenCss(viewport, point.x, point.y);
        expect(screen.x).toBeCloseTo(expected.offsetX + point.x * expected.scale, 9);
        expect(screen.y).toBeCloseTo(expected.offsetY + (12 - point.y) * expected.scale, 9);
      }
    },
  );

  it.each(VIEWPORT_CASES)(
    '$name：世界 (0,0) 落在左下黑边内角，(20,12) 落在右上黑边内角',
    (expected) => {
      const viewport = createViewportTransform(expected.cssWidth, expected.cssHeight);

      const bottomLeft = worldToScreenCss(viewport, 0, 0);
      expect(bottomLeft.x).toBeCloseTo(expected.offsetX, 9);
      expect(bottomLeft.y).toBeCloseTo(expected.offsetY + 12 * expected.scale, 9);

      const topRight = worldToScreenCss(viewport, 20, 12);
      expect(topRight.x).toBeCloseTo(expected.offsetX + 20 * expected.scale, 9);
      expect(topRight.y).toBeCloseTo(expected.offsetY, 9);

      const topLeft = worldToScreenCss(viewport, 0, 12);
      expect(topLeft.x).toBeCloseTo(expected.offsetX, 9);
      expect(topLeft.y).toBeCloseTo(expected.offsetY, 9);

      const bottomRight = worldToScreenCss(viewport, 20, 0);
      expect(bottomRight.x).toBeCloseTo(expected.offsetX + 20 * expected.scale, 9);
      expect(bottomRight.y).toBeCloseTo(expected.offsetY + 12 * expected.scale, 9);
    },
  );
});

describe('屏幕 CSS→世界映射与坐标往返', () => {
  it.each(VIEWPORT_CASES)('$name：世界→屏幕→世界误差 < 1e-9', (expected) => {
    const viewport = createViewportTransform(expected.cssWidth, expected.cssHeight);
    const worldPoints = [
      { x: 0, y: 0 },
      { x: 20, y: 12 },
      { x: 10, y: 6 },
      { x: 2.5, y: 4.5 },
      { x: -1.25, y: 13.75 },
      { x: 0.123456789, y: 11.987654321 },
      { x: 19.999999999, y: 0.000000001 },
    ];

    for (const point of worldPoints) {
      const screen = worldToScreenCss(viewport, point.x, point.y);
      const back = screenCssToWorld(viewport, screen.x, screen.y);
      const error = Math.hypot(back.x - point.x, back.y - point.y);
      expect(error).toBeLessThan(1e-9);
    }
  });

  it.each(VIEWPORT_CASES)('$name：屏幕→世界→屏幕误差 < 1e-9', (expected) => {
    const viewport = createViewportTransform(expected.cssWidth, expected.cssHeight);
    const screenPoints = [
      { x: expected.offsetX, y: expected.offsetY },
      {
        x: expected.offsetX + 20 * expected.scale,
        y: expected.offsetY + 12 * expected.scale,
      },
      {
        x: expected.cssWidth / 2,
        y: expected.cssHeight / 2,
      },
      { x: 0.5, y: 0.5 },
      { x: expected.cssWidth - 0.5, y: expected.cssHeight - 0.5 },
    ];

    for (const point of screenPoints) {
      const world = screenCssToWorld(viewport, point.x, point.y);
      const back = worldToScreenCss(viewport, world.x, world.y);
      const error = Math.hypot(back.x - point.x, back.y - point.y);
      expect(error).toBeLessThan(1e-9);
    }
  });

  it('1280×720 中心 (640,360) 对应世界 (10,6)', () => {
    const viewport = createViewportTransform(1280, 720);

    const world = screenCssToWorld(viewport, 640, 360);
    expect(world.x).toBeCloseTo(10, 9);
    expect(world.y).toBeCloseTo(6, 9);

    const screen = worldToScreenCss(viewport, 10, 6);
    expect(screen.x).toBeCloseTo(640, 9);
    expect(screen.y).toBeCloseTo(360, 9);
  });

  it('竖屏 (360,640) 对应世界 (10,6)', () => {
    const viewport = createViewportTransform(720, 1280);

    const world = screenCssToWorld(viewport, 360, 640);
    expect(world.x).toBeCloseTo(10, 9);
    expect(world.y).toBeCloseTo(6, 9);
  });
});

describe('屏幕旋转角 screenRotationRad', () => {
  it.each([0, 0.5, Math.PI / 3, -1.25, Math.PI, Math.PI * 2])(
    'rotationRad=%s 时屏幕旋转角为 -rotationRad',
    (rotationRad) => {
      expect(screenRotationRad(rotationRad)).toBeCloseTo(-rotationRad, 12);
    },
  );

  it('rotationRad=0.75 时屏幕旋转角为 -0.75（反向）', () => {
    expect(screenRotationRad(0.75)).toBeCloseTo(-0.75, 12);
    expect(screenRotationRad(0.75)).toBeLessThan(0);
  });
});

describe('DPR 缓冲尺寸', () => {
  it('clampDpr 上限为 2', () => {
    expect(clampDpr(1)).toBe(1);
    expect(clampDpr(1.5)).toBe(1.5);
    expect(clampDpr(2)).toBe(2);
    expect(clampDpr(2.5)).toBe(2);
    expect(clampDpr(3)).toBe(2);
    expect(clampDpr(4)).toBe(2);
  });

  it('1280×720：dpr=1→1280×720、dpr=1.5→1920×1080、dpr=2→2560×1440', () => {
    expect(computeDprBufferSize(1280, 720, 1)).toEqual({
      width: 1280,
      height: 720,
    });
    expect(computeDprBufferSize(1280, 720, 1.5)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(computeDprBufferSize(1280, 720, 2)).toEqual({
      width: 2560,
      height: 1440,
    });
  });

  it('dpr 超过 2 时按 2 封顶：1280×720、dpr=3→2560×1440', () => {
    expect(computeDprBufferSize(1280, 720, 3)).toEqual({
      width: 2560,
      height: 1440,
    });
    expect(computeDprBufferSize(640, 360, 4)).toEqual({
      width: 1280,
      height: 720,
    });
  });

  it('缓冲尺寸按 round(cssW×min(dpr,2)) 取整', () => {
    expect(computeDprBufferSize(375.5, 200.25, 1.5)).toEqual({
      width: Math.round(375.5 * 1.5),
      height: Math.round(200.25 * 1.5),
    });
    expect(computeDprBufferSize(375.5, 200.25, 3)).toEqual({
      width: Math.round(375.5 * 2),
      height: Math.round(200.25 * 2),
    });
  });

  it('竖屏 720×1280、dpr=2→1440×2560', () => {
    expect(computeDprBufferSize(720, 1280, 2)).toEqual({
      width: 1440,
      height: 2560,
    });
  });
});
