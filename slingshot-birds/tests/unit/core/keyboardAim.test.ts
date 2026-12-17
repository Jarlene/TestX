import { describe, expect, it } from 'vitest';
import {
  clampKeyboardAngle,
  clampKeyboardPower,
  computeKeyboardAim,
  createDefaultKeyboardAim,
  DEFAULT_KEYBOARD_AIM,
  stepKeyboardAngle,
  stepKeyboardPower,
  stretchFromPower,
} from '../../../src/core/keyboardAim';
import type { Vec2 } from '../../../src/core/types';

function expectVecClose(actual: Vec2, expected: Vec2, digits = 9): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

function degreesToRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

describe('TC-024 键盘瞄准默认值与钳制', () => {
  it('默认瞄准为 { angleDeg: 45, power: 70 }，每次调用返回新的可变副本', () => {
    expect(DEFAULT_KEYBOARD_AIM).toEqual({ angleDeg: 45, power: 70 });

    const first = createDefaultKeyboardAim();
    const second = createDefaultKeyboardAim();
    expect(first).toEqual({ angleDeg: 45, power: 70 });
    expect(second).toEqual({ angleDeg: 45, power: 70 });
    expect(first).not.toBe(second);
    expect(first).not.toBe(DEFAULT_KEYBOARD_AIM);
    expect(DEFAULT_KEYBOARD_AIM).toEqual({ angleDeg: 45, power: 70 });
  });

  it('角度钳制到 5–85：低于 5 取 5，高于 85 取 85，端点保持不变', () => {
    expect(clampKeyboardAngle(-100)).toBe(5);
    expect(clampKeyboardAngle(0)).toBe(5);
    expect(clampKeyboardAngle(4)).toBe(5);
    expect(clampKeyboardAngle(5)).toBe(5);
    expect(clampKeyboardAngle(45)).toBe(45);
    expect(clampKeyboardAngle(85)).toBe(85);
    expect(clampKeyboardAngle(86)).toBe(85);
    expect(clampKeyboardAngle(360)).toBe(85);
  });

  it('力度钳制到 40–100：低于 40 取 40，高于 100 取 100，端点保持不变', () => {
    expect(clampKeyboardPower(-10)).toBe(40);
    expect(clampKeyboardPower(0)).toBe(40);
    expect(clampKeyboardPower(39)).toBe(40);
    expect(clampKeyboardPower(40)).toBe(40);
    expect(clampKeyboardPower(70)).toBe(70);
    expect(clampKeyboardPower(100)).toBe(100);
    expect(clampKeyboardPower(101)).toBe(100);
    expect(clampKeyboardPower(999)).toBe(100);
  });

  it('角度按步长 1 调整、力度按步长 5 调整，并在端点处钳制', () => {
    expect(stepKeyboardAngle(45, 1)).toBe(46);
    expect(stepKeyboardAngle(45, -1)).toBe(44);
    expect(stepKeyboardAngle(45, 10)).toBe(55);
    expect(stepKeyboardAngle(45, 0)).toBe(45);
    expect(stepKeyboardAngle(84, 1)).toBe(85);
    expect(stepKeyboardAngle(84, 2)).toBe(85);
    expect(stepKeyboardAngle(85, 1)).toBe(85);
    expect(stepKeyboardAngle(6, -1)).toBe(5);
    expect(stepKeyboardAngle(6, -2)).toBe(5);
    expect(stepKeyboardAngle(5, -1)).toBe(5);
    expect(stepKeyboardAngle(45, 100)).toBe(85);
    expect(stepKeyboardAngle(45, -100)).toBe(5);

    expect(stepKeyboardPower(70, 1)).toBe(75);
    expect(stepKeyboardPower(70, -1)).toBe(65);
    expect(stepKeyboardPower(70, 2)).toBe(80);
    expect(stepKeyboardPower(70, 0)).toBe(70);
    expect(stepKeyboardPower(95, 1)).toBe(100);
    expect(stepKeyboardPower(95, 2)).toBe(100);
    expect(stepKeyboardPower(100, 1)).toBe(100);
    expect(stepKeyboardPower(45, -1)).toBe(40);
    expect(stepKeyboardPower(45, -2)).toBe(40);
    expect(stepKeyboardPower(40, -1)).toBe(40);
    expect(stepKeyboardPower(70, 100)).toBe(100);
    expect(stepKeyboardPower(70, -100)).toBe(40);
  });
});

describe('TC-024 stretchFromPower 力度-拉伸映射', () => {
  it('stretch = 0.4 + (power − 40) / 60 × 1.6：40→0.4、70→1.2、100→2.0', () => {
    expect(stretchFromPower(40)).toBeCloseTo(0.4, 12);
    expect(stretchFromPower(55)).toBeCloseTo(0.8, 12);
    expect(stretchFromPower(70)).toBeCloseTo(1.2, 12);
    expect(stretchFromPower(85)).toBeCloseTo(1.6, 12);
    expect(stretchFromPower(100)).toBeCloseTo(2.0, 12);
  });

  it('按公式逐点计算，并对越界力度先钳制再映射', () => {
    for (const power of [40, 50, 55, 70, 85, 95, 100]) {
      expect(stretchFromPower(power)).toBeCloseTo(0.4 + ((power - 40) / 60) * 1.6, 12);
    }
    expect(stretchFromPower(0)).toBeCloseTo(0.4, 12);
    expect(stretchFromPower(39)).toBeCloseTo(0.4, 12);
    expect(stretchFromPower(140)).toBeCloseTo(2.0, 12);
  });
});

describe('AC-04 键盘瞄准几何计算 computeKeyboardAim', () => {
  it('默认瞄准使用锚点 (2.5, 4.5)：方向 (cos45°, sin45°)，位置 anchor − dir × 1.2，初速度大小 13.2', () => {
    const anchor: Vec2 = { x: 2.5, y: 4.5 };
    const aim = computeKeyboardAim(createDefaultKeyboardAim());
    const theta = degreesToRadians(45);
    const dir: Vec2 = { x: Math.cos(theta), y: Math.sin(theta) };
    const stretch = 1.2;
    const speed = (stretch / 2) * 22;

    expect(aim.angleDeg).toBe(45);
    expect(aim.power).toBe(70);
    expect(aim.stretch).toBeCloseTo(1.2, 12);
    expectVecClose(aim.direction, dir, 12);
    expectVecClose(
      aim.position,
      { x: anchor.x - dir.x * stretch, y: anchor.y - dir.y * stretch },
      12,
    );
    expect(aim.speed).toBeCloseTo(13.2, 12);
    expectVecClose(aim.velocity, { x: dir.x * speed, y: dir.y * speed }, 12);

    expect(aim.position.x).toBeCloseTo(1.651471862576143, 9);
    expect(aim.position.y).toBeCloseTo(3.651471862576143, 9);
    expect(aim.velocity.x).toBeCloseTo(9.333809511662429, 9);
    expect(aim.velocity.y).toBeCloseTo(9.333809511662429, 9);
  });

  it('自定义角度 30、力度 85：stretch=1.6、speed=17.6、方向向上为正（sin30°=0.5）', () => {
    const anchor: Vec2 = { x: 10, y: 5 };
    const aim = computeKeyboardAim({ angleDeg: 30, power: 85 }, anchor);
    const theta = degreesToRadians(30);
    const dir: Vec2 = { x: Math.cos(theta), y: Math.sin(theta) };

    expect(aim.angleDeg).toBe(30);
    expect(aim.power).toBe(85);
    expect(aim.stretch).toBeCloseTo(1.6, 12);
    expectVecClose(aim.direction, dir, 12);
    expect(aim.direction.y).toBeCloseTo(0.5, 12);
    expect(aim.direction.y).toBeGreaterThan(0);
    expectVecClose(aim.position, { x: anchor.x - dir.x * 1.6, y: anchor.y - dir.y * 1.6 }, 12);
    expect(aim.position.x).toBeCloseTo(8.614359353944899, 9);
    expect(aim.position.y).toBeCloseTo(4.2, 12);
    expect(aim.speed).toBeCloseTo(17.6, 12);
    expectVecClose(aim.velocity, { x: dir.x * 17.6, y: dir.y * 17.6 }, 12);
    expect(aim.velocity.x).toBeCloseTo(15.242047106606122, 9);
    expect(aim.velocity.y).toBeCloseTo(8.8, 12);
    expect(Math.hypot(aim.velocity.x, aim.velocity.y)).toBeCloseTo(17.6, 12);
  });

  it('越界输入被钳制后再计算：(-50, 999)→(5°, 100)、stretch=2.0、speed=22', () => {
    const anchor: Vec2 = { x: 2.5, y: 4.5 };
    const aim = computeKeyboardAim({ angleDeg: -50, power: 999 }, anchor);
    const theta = degreesToRadians(5);
    const dir: Vec2 = { x: Math.cos(theta), y: Math.sin(theta) };

    expect(aim.angleDeg).toBe(5);
    expect(aim.power).toBe(100);
    expect(aim.stretch).toBeCloseTo(2.0, 12);
    expectVecClose(aim.direction, dir, 12);
    expectVecClose(aim.position, { x: anchor.x - dir.x * 2.0, y: anchor.y - dir.y * 2.0 }, 12);
    expect(aim.speed).toBeCloseTo(22, 12);
    expectVecClose(aim.velocity, { x: dir.x * 22, y: dir.y * 22 }, 12);
  });

  it('越界输入被钳制后再计算：(200, -10)→(85°, 40)、stretch=0.4、speed=4.4', () => {
    const anchor: Vec2 = { x: 2.5, y: 4.5 };
    const aim = computeKeyboardAim({ angleDeg: 200, power: -10 }, anchor);
    const theta = degreesToRadians(85);
    const dir: Vec2 = { x: Math.cos(theta), y: Math.sin(theta) };

    expect(aim.angleDeg).toBe(85);
    expect(aim.power).toBe(40);
    expect(aim.stretch).toBeCloseTo(0.4, 12);
    expectVecClose(aim.direction, dir, 12);
    expectVecClose(aim.position, { x: anchor.x - dir.x * 0.4, y: anchor.y - dir.y * 0.4 }, 12);
    expect(aim.speed).toBeCloseTo(4.4, 12);
    expectVecClose(aim.velocity, { x: dir.x * 4.4, y: dir.y * 4.4 }, 12);
    expect(Math.hypot(aim.velocity.x, aim.velocity.y)).toBeCloseTo(4.4, 12);
  });

  it('边界端点 (5, 40) 与 (85, 100) 保持原值不钳制', () => {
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

  it('入参冻结时调用无异常、不修改入参，返回结果均为新对象', () => {
    const state = Object.freeze({ angleDeg: 45, power: 70 });
    const anchor: Vec2 = Object.freeze({ x: 2.5, y: 4.5 });

    let first: ReturnType<typeof computeKeyboardAim> | undefined;
    expect(() => {
      first = computeKeyboardAim(state, anchor);
    }).not.toThrow();

    const second = computeKeyboardAim(state, anchor);
    expect(state).toEqual({ angleDeg: 45, power: 70 });
    expect(anchor).toEqual({ x: 2.5, y: 4.5 });
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(first!.direction).not.toBe(second.direction);
    expect(first!.position).not.toBe(anchor);
    expect(first!.position).not.toBe(second.position);
    expect(first!.velocity).not.toBe(second.velocity);
    expect(first!.position.x).toBeCloseTo(1.651471862576143, 9);
    expect(first!.position.y).toBeCloseTo(3.651471862576143, 9);
  });

  it('冻结入参越界时先钳制再计算，且不修改冻结的入参', () => {
    const state = Object.freeze({ angleDeg: -30, power: 500 });
    const anchor: Vec2 = Object.freeze({ x: 2.5, y: 4.5 });

    let aim: ReturnType<typeof computeKeyboardAim> | undefined;
    expect(() => {
      aim = computeKeyboardAim(state, anchor);
    }).not.toThrow();

    expect(aim!.angleDeg).toBe(5);
    expect(aim!.power).toBe(100);
    expect(aim!.stretch).toBeCloseTo(2.0, 12);
    expect(aim!.speed).toBeCloseTo(22, 12);
    expect(state).toEqual({ angleDeg: -30, power: 500 });
    expect(anchor).toEqual({ x: 2.5, y: 4.5 });
  });
});
