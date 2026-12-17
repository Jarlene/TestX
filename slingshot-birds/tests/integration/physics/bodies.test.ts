import { describe, expect, it } from 'vitest';
import type { BirdTypeId, BlockMaterialId, PigTypeId } from '../../../src/core/types';
import {
  createBirdBody,
  createBlockBody,
  createGroundBody,
  createPigBody,
} from '../../../src/physics/bodies';

const BIRD_FILTER = { group: -1, category: 0x0002, mask: 0xffffffff };
const DEFAULT_FILTER = { group: 0, category: 0x0001, mask: 0xffffffff };

describe('地面刚体 createGroundBody', () => {
  it('创建静态矩形地面并设置摩擦、弹性与默认碰撞分组', () => {
    const body = createGroundBody();

    expect(body.isStatic).toBe(true);
    expect(body.position.x).toBeCloseTo(10, 12);
    expect(body.position.y).toBeCloseTo(-0.5, 12);
    expect(body.bounds.max.x - body.bounds.min.x).toBeCloseTo(24, 10);
    expect(body.bounds.max.y - body.bounds.min.y).toBeCloseTo(1, 10);
    expect(body.friction).toBe(0.6);
    expect(body.frictionStatic).toBe(1.0);
    expect(body.frictionAir).toBe(0);
    expect(body.restitution).toBe(0);
    expect(body.collisionFilter).toEqual(DEFAULT_FILTER);
    expect(body.plugin).toEqual({ kind: 'ground' });
  });
});

describe('鸟刚体 createBirdBody', () => {
  it('红鸟使用规定摩擦、弹性、碰撞分组与插件元数据', () => {
    const body = createBirdBody({
      entityId: 'bird-red',
      birdTypeId: 'red',
      position: { x: 5, y: 4 },
    });

    expect(body.isStatic).toBe(false);
    expect(body.position.x).toBeCloseTo(5, 12);
    expect(body.position.y).toBeCloseTo(4, 12);
    expect(body.friction).toBe(0.4);
    expect(body.frictionStatic).toBe(0.6);
    expect(body.frictionAir).toBe(0);
    expect(body.restitution).toBe(0.1);
    expect(body.collisionFilter).toEqual(BIRD_FILTER);
    expect(body.plugin).toEqual({ entityId: 'bird-red', kind: 'bird' });
  });

  it.each([
    { birdTypeId: 'red', radius: 0.35, mass: 1.0 },
    { birdTypeId: 'chuck', radius: 0.35, mass: 0.8 },
    { birdTypeId: 'blues', radius: 0.3, mass: 0.5 },
    { birdTypeId: 'bomb', radius: 0.4, mass: 1.5 },
  ] as const)('$birdTypeId 的半径与质量来自注册表', ({ birdTypeId, radius, mass }) => {
    const body = createBirdBody({
      entityId: `bird-${birdTypeId}`,
      birdTypeId,
      position: { x: 3, y: 5 },
    });

    expect(body.circleRadius).toBeCloseTo(radius, 12);
    expect(body.mass).toBeCloseTo(mass, 12);
    expect(body.collisionFilter).toEqual(BIRD_FILTER);
    expect(body.plugin).toEqual({ entityId: `bird-${birdTypeId}`, kind: 'bird' });
  });

  it('拒绝未知鸟类型并抛出明确错误', () => {
    expect(() =>
      createBirdBody({
        entityId: 'bird-unknown',
        birdTypeId: 'eagle' as BirdTypeId,
        position: { x: 5, y: 4 },
      }),
    ).toThrow('Unknown bird type: eagle');
  });

  it('拒绝非有限坐标的鸟规格', () => {
    expect(() =>
      createBirdBody({
        entityId: 'bird-nan',
        birdTypeId: 'red',
        position: { x: Number.NaN, y: 4 },
      }),
    ).toThrow('Position coordinates must be finite numbers');
  });
});

describe('方块刚体 createBlockBody', () => {
  it('木质方块质量等于 宽×高×密度 且使用规定摩擦、弹性和默认分组', () => {
    const body = createBlockBody({
      entityId: 'block-wood-1',
      material: 'wood',
      position: { x: 10, y: 2.5 },
      width: 2,
      height: 3,
      rotation: 0,
    });

    expect(body.isStatic).toBe(false);
    expect(body.position.x).toBeCloseTo(10, 12);
    expect(body.position.y).toBeCloseTo(2.5, 12);
    expect(body.mass).toBeCloseTo(2 * 3 * 1.0, 12);
    expect(body.friction).toBe(0.5);
    expect(body.frictionStatic).toBe(0.9);
    expect(body.frictionAir).toBe(0);
    expect(body.restitution).toBe(0);
    expect(body.collisionFilter).toEqual(DEFAULT_FILTER);
    expect(body.plugin).toEqual({ entityId: 'block-wood-1', kind: 'block' });
    expect(body.bounds.max.x - body.bounds.min.x).toBeCloseTo(2, 10);
    expect(body.bounds.max.y - body.bounds.min.y).toBeCloseTo(3, 10);
  });

  it.each([
    { material: 'glass', density: 0.6 },
    { material: 'wood', density: 1.0 },
    { material: 'stone', density: 2.0 },
  ] as const)('$material 方块按 width × height × density 计算质量', ({ material, density }) => {
    const body = createBlockBody({
      entityId: `block-${material}`,
      material,
      position: { x: 8, y: 1 },
      width: 1.5,
      height: 0.8,
      rotation: 0,
    });

    expect(body.mass).toBeCloseTo(1.5 * 0.8 * density, 12);
    expect(body.collisionFilter).toEqual(DEFAULT_FILTER);
  });

  it('rotation=90 时 body.angle 为 -π/2', () => {
    const body = createBlockBody({
      entityId: 'block-rotated',
      material: 'stone',
      position: { x: 12, y: 3 },
      width: 2,
      height: 1,
      rotation: 90,
    });

    expect(body.angle).toBeCloseTo(-Math.PI / 2, 12);
  });

  it('负角度旋转按逆时针为正换算', () => {
    const body = createBlockBody({
      entityId: 'block-rotated-neg',
      material: 'glass',
      position: { x: 12, y: 3 },
      width: 1,
      height: 1,
      rotation: -45,
    });

    expect(body.angle).toBeCloseTo(Math.PI / 4, 12);
  });

  it('拒绝未知材质并抛出明确错误', () => {
    expect(() =>
      createBlockBody({
        entityId: 'block-metal',
        material: 'metal' as BlockMaterialId,
        position: { x: 8, y: 1 },
        width: 1,
        height: 1,
        rotation: 0,
      }),
    ).toThrow('Unknown block material: metal');
  });

  it.each([
    { label: 'width=0', width: 0, height: 1 },
    { label: 'width<0', width: -1, height: 1 },
    { label: 'height=0', width: 1, height: 0 },
    { label: 'height<0', width: 1, height: -2 },
    { label: 'width=NaN', width: Number.NaN, height: 1 },
    { label: 'height=Infinity', width: 1, height: Number.POSITIVE_INFINITY },
  ])('拒绝非法尺寸（$label）', ({ width, height }) => {
    expect(() =>
      createBlockBody({
        entityId: 'block-bad-size',
        material: 'wood',
        position: { x: 8, y: 1 },
        width,
        height,
        rotation: 0,
      }),
    ).toThrow('Block width and height must be positive finite numbers');
  });

  it('拒绝非有限旋转角', () => {
    expect(() =>
      createBlockBody({
        entityId: 'block-bad-rotation',
        material: 'wood',
        position: { x: 8, y: 1 },
        width: 1,
        height: 1,
        rotation: Number.NaN,
      }),
    ).toThrow('Block rotation must be a finite number');

    expect(() =>
      createBlockBody({
        entityId: 'block-bad-rotation-inf',
        material: 'wood',
        position: { x: 8, y: 1 },
        width: 1,
        height: 1,
        rotation: Number.POSITIVE_INFINITY,
      }),
    ).toThrow('Block rotation must be a finite number');
  });

  it('拒绝非有限坐标的方块规格', () => {
    expect(() =>
      createBlockBody({
        entityId: 'block-nan-position',
        material: 'wood',
        position: { x: 8, y: Number.NaN },
        width: 1,
        height: 1,
        rotation: 0,
      }),
    ).toThrow('Position coordinates must be finite numbers');
  });
});

describe('猪刚体 createPigBody', () => {
  it('small 猪为 1.0 kg、半径 0.35 且使用规定摩擦、弹性和默认分组', () => {
    const body = createPigBody({
      entityId: 'pig-small-1',
      pigTypeId: 'small',
      position: { x: 14, y: 0.35 },
    });

    expect(body.isStatic).toBe(false);
    expect(body.position.x).toBeCloseTo(14, 12);
    expect(body.position.y).toBeCloseTo(0.35, 12);
    expect(body.mass).toBeCloseTo(1.0, 12);
    expect(body.circleRadius).toBeCloseTo(0.35, 12);
    expect(body.friction).toBe(0.5);
    expect(body.frictionStatic).toBe(0.9);
    expect(body.frictionAir).toBe(0);
    expect(body.restitution).toBe(0);
    expect(body.collisionFilter).toEqual(DEFAULT_FILTER);
    expect(body.plugin).toEqual({ entityId: 'pig-small-1', kind: 'pig' });
  });

  it('big 猪为 1.5 kg、半径 0.50', () => {
    const body = createPigBody({
      entityId: 'pig-big-1',
      pigTypeId: 'big',
      position: { x: 16, y: 0.5 },
    });

    expect(body.mass).toBeCloseTo(1.5, 12);
    expect(body.circleRadius).toBeCloseTo(0.5, 12);
    expect(body.friction).toBe(0.5);
    expect(body.frictionStatic).toBe(0.9);
    expect(body.frictionAir).toBe(0);
    expect(body.restitution).toBe(0);
    expect(body.collisionFilter).toEqual(DEFAULT_FILTER);
    expect(body.plugin).toEqual({ entityId: 'pig-big-1', kind: 'pig' });
  });

  it('拒绝未知猪类型并抛出明确错误', () => {
    expect(() =>
      createPigBody({
        entityId: 'pig-unknown',
        pigTypeId: 'huge' as PigTypeId,
        position: { x: 14, y: 0.35 },
      }),
    ).toThrow('Unknown pig type: huge');
  });

  it('拒绝非有限坐标的猪规格', () => {
    expect(() =>
      createPigBody({
        entityId: 'pig-nan',
        pigTypeId: 'small',
        position: { x: Number.NaN, y: 0.35 },
      }),
    ).toThrow('Position coordinates must be finite numbers');
  });
});
