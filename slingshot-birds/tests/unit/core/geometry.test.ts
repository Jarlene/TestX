import { describe, expect, it } from 'vitest';
import {
  add,
  distance,
  length,
  normalize,
  rotate,
  rotateBoundingBox,
  scale,
  subtract,
} from '../../../src/core/geometry';
import type { Vec2 } from '../../../src/core/types';

function frozenVec(x: number, y: number): Vec2 {
  return Object.freeze({ x, y });
}

describe('向量基础运算', () => {
  it('add / subtract / scale 返回精确结果', () => {
    expect(add({ x: 1, y: 2 }, { x: 3, y: 4 })).toEqual({ x: 4, y: 6 });
    expect(subtract({ x: 5, y: 7 }, { x: 2, y: 3 })).toEqual({ x: 3, y: 4 });
    expect(scale({ x: 2, y: -3 }, 2.5)).toEqual({ x: 5, y: -7.5 });
    expect(scale({ x: 2, y: -3 }, 0)).toEqual({ x: 0, y: 0 });
  });

  it('length / distance 返回精确长度', () => {
    expect(length({ x: 3, y: 4 })).toBe(5);
    expect(length({ x: 0, y: 0 })).toBe(0);
    expect(distance({ x: 1, y: 2 }, { x: 4, y: 6 })).toBe(5);
    expect(distance({ x: 2, y: 2 }, { x: 2, y: 2 })).toBe(0);
  });

  it('add / subtract / scale / rotate / normalize 返回新对象且不修改入参', () => {
    const a: Vec2 = { x: 1, y: 2 };
    const b: Vec2 = { x: 3, y: 4 };
    const sum = add(a, b);
    expect(sum).not.toBe(a);
    expect(sum).not.toBe(b);
    expect(subtract(a, b)).not.toBe(a);
    expect(scale(a, 2)).not.toBe(a);
    expect(rotate(a, Math.PI / 3)).not.toBe(a);
    expect(normalize(a)).not.toBe(a);
    expect(a).toEqual({ x: 1, y: 2 });
    expect(b).toEqual({ x: 3, y: 4 });
  });
});

describe('向量旋转与归一化', () => {
  it('rotate 按逆时针弧度旋转 0 / 90 / 180 度', () => {
    const zero = rotate({ x: 1, y: 0 }, 0);
    expect(zero.x).toBeCloseTo(1, 12);
    expect(zero.y).toBeCloseTo(0, 12);

    const ninety = rotate({ x: 1, y: 0 }, Math.PI / 2);
    expect(ninety.x).toBeCloseTo(0, 12);
    expect(ninety.y).toBeCloseTo(1, 12);

    const oneEighty = rotate({ x: 1, y: 0 }, Math.PI);
    expect(oneEighty.x).toBeCloseTo(-1, 12);
    expect(oneEighty.y).toBeCloseTo(0, 12);

    const negativeNinety = rotate({ x: 1, y: 0 }, -Math.PI / 2);
    expect(negativeNinety.x).toBeCloseTo(0, 12);
    expect(negativeNinety.y).toBeCloseTo(-1, 12);
  });

  it('normalize 返回单位向量并保留方向', () => {
    const normalized = normalize({ x: 3, y: 4 });
    expect(normalized.x).toBeCloseTo(0.6, 12);
    expect(normalized.y).toBeCloseTo(0.8, 12);

    const negative = normalize({ x: -3, y: -4 });
    expect(negative.x).toBeCloseTo(-0.6, 12);
    expect(negative.y).toBeCloseTo(-0.8, 12);

    const unit = normalize({ x: 1, y: 0 });
    expect(unit.x).toBeCloseTo(1, 12);
    expect(unit.y).toBeCloseTo(0, 12);
  });

  it('normalize 对零长度向量安全返回 (0, 0) 且不产生 NaN', () => {
    const zero = normalize({ x: 0, y: 0 });
    expect(zero).toEqual({ x: 0, y: 0 });
    expect(Number.isNaN(zero.x)).toBe(false);
    expect(Number.isNaN(zero.y)).toBe(false);
  });
});

describe('旋转包围盒', () => {
  it('0 / 90 / 180 度旋转返回正确半宽与半高', () => {
    const atZero = rotateBoundingBox(4, 2, 0);
    expect(atZero.halfWidth).toBeCloseTo(2, 12);
    expect(atZero.halfHeight).toBeCloseTo(1, 12);

    const atNinety = rotateBoundingBox(4, 2, 90);
    expect(atNinety.halfWidth).toBeCloseTo(1, 12);
    expect(atNinety.halfHeight).toBeCloseTo(2, 12);

    const atOneEighty = rotateBoundingBox(4, 2, 180);
    expect(atOneEighty.halfWidth).toBeCloseTo(2, 12);
    expect(atOneEighty.halfHeight).toBeCloseTo(1, 12);
  });

  it('按公式 hw=(|w cosθ|+|h sinθ|)/2、hh=(|w sinθ|+|h cosθ|)/2 计算任意角度', () => {
    const width = 4;
    const height = 2;
    const degrees = 45;
    const box = rotateBoundingBox(width, height, degrees);
    const expected = ((width + height) * Math.SQRT2) / 4;
    expect(box.halfWidth).toBeCloseTo(expected, 12);
    expect(box.halfHeight).toBeCloseTo(expected, 12);

    const angle = 30;
    const theta = (angle * Math.PI) / 180;
    const boxAt30 = rotateBoundingBox(3, 1, angle);
    const expectedHw = (Math.abs(3 * Math.cos(theta)) + Math.abs(1 * Math.sin(theta))) / 2;
    const expectedHh = (Math.abs(3 * Math.sin(theta)) + Math.abs(1 * Math.cos(theta))) / 2;
    expect(boxAt30.halfWidth).toBeCloseTo(expectedHw, 12);
    expect(boxAt30.halfHeight).toBeCloseTo(expectedHh, 12);
  });

  it('负角度、超 360 度角度与负尺寸输入仍按绝对值公式计算', () => {
    const atMinusNinety = rotateBoundingBox(4, 2, -90);
    expect(atMinusNinety.halfWidth).toBeCloseTo(1, 12);
    expect(atMinusNinety.halfHeight).toBeCloseTo(2, 12);

    const atFourFifty = rotateBoundingBox(4, 2, 450);
    expect(atFourFifty.halfWidth).toBeCloseTo(1, 12);
    expect(atFourFifty.halfHeight).toBeCloseTo(2, 12);

    const negativeSize = rotateBoundingBox(-4, -2, 0);
    expect(negativeSize.halfWidth).toBeCloseTo(2, 12);
    expect(negativeSize.halfHeight).toBeCloseTo(1, 12);
  });
});

describe('冻结入参与无副作用', () => {
  it('Object.freeze 入参下所有几何函数调用无异常且不修改入参', () => {
    const a = frozenVec(3, 4);
    const b = frozenVec(1, 2);

    expect(() => add(a, b)).not.toThrow();
    expect(() => subtract(a, b)).not.toThrow();
    expect(() => scale(a, 2)).not.toThrow();
    expect(() => length(a)).not.toThrow();
    expect(() => rotate(a, Math.PI / 2)).not.toThrow();
    expect(() => normalize(a)).not.toThrow();
    expect(() => distance(a, b)).not.toThrow();

    expect(add(a, b)).toEqual(add(a, b));
    expect(subtract(a, b)).toEqual(subtract(a, b));
    expect(scale(a, 2)).toEqual(scale(a, 2));
    expect(length(a)).toBe(length(a));
    expect(distance(a, b)).toBe(distance(a, b));
    expect(a).toEqual({ x: 3, y: 4 });
    expect(b).toEqual({ x: 1, y: 2 });
  });
});
