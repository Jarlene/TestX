import { describe, expect, it } from 'vitest';
import { FIXED_DT_MS } from '../../../src/core/constants';
import { createParticlePool } from '../../../src/render/particlePool';
import type {
  ExplosionSpawnParams,
  Particle,
  ParticlePool,
  ParticleSpawnParams,
  RandomPort,
} from '../../../src/render/particlePool';

class SequenceRandom implements RandomPort {
  public calls = 0;
  private cursor = 0;
  private readonly values: readonly number[];

  constructor(values: readonly number[]) {
    this.values = values.length > 0 ? values : [0];
  }

  next(): number {
    const value = this.values[this.cursor % this.values.length] ?? 0;
    this.cursor += 1;
    this.calls += 1;
    return value;
  }
}

function createPool(random: RandomPort = new SequenceRandom([0])): ParticlePool {
  return createParticlePool(random);
}

function defaultSpawn(overrides: Partial<ParticleSpawnParams> = {}): ParticleSpawnParams {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    maxLifeTicks: 5,
    size: 0.25,
    colorKey: 'spark',
    ...overrides,
  };
}

function defaultExplosion(overrides: Partial<ExplosionSpawnParams> = {}): ExplosionSpawnParams {
  return {
    x: 0,
    y: 0,
    colorKey: 'explosion',
    count: 3,
    speed: 2,
    lifeTicks: 6,
    size: 0.4,
    ...overrides,
  };
}

function spawnMany(
  pool: ParticlePool,
  count: number,
  overrides: Partial<ParticleSpawnParams> = {},
): Particle[] {
  const spawned: Particle[] = [];
  for (let index = 0; index < count; index += 1) {
    spawned.push(pool.spawn(defaultSpawn({ x: index + 1, ...overrides })));
  }
  return spawned;
}

function activeParticles(pool: ParticlePool): Particle[] {
  const active: Particle[] = [];
  pool.forEachActive((particle) => {
    active.push(particle);
  });
  return active;
}

describe('粒子对象池容量与对象复用', () => {
  it('预分配 256 个粒子槽，初始全部不活跃', () => {
    const pool = createPool();

    expect(pool.capacity).toBe(256);
    expect(pool.particles).toHaveLength(256);
    expect(new Set(pool.particles).size).toBe(256);
    expect(pool.particles.every((particle) => particle.active === false)).toBe(true);
    expect(pool.activeCount()).toBe(0);
    expect(activeParticles(pool)).toEqual([]);
  });

  it('活跃数量上限为 200，第 201 个粒子复用最旧粒子槽', () => {
    const pool = createPool();
    const spawned = spawnMany(pool, 200, { maxLifeTicks: 10 });
    expect(pool.activeCount()).toBe(200);

    const oldest = spawned[0];
    const secondOldest = spawned[1];
    expect(oldest).toBeDefined();
    expect(secondOldest).toBeDefined();
    const preallocated = new Set(pool.particles);

    const reused = pool.spawn(defaultSpawn({ x: 201, maxLifeTicks: 10 }));

    expect(pool.activeCount()).toBe(200);
    expect(reused).toBe(oldest);
    expect(reused.active).toBe(true);
    expect(reused.x).toBe(201);
    expect(reused.lifeTicks).toBe(10);
    expect(reused.maxLifeTicks).toBe(10);
    expect(secondOldest?.active).toBe(true);
    expect(preallocated.has(reused)).toBe(true);

    const activeXs = activeParticles(pool).map((particle) => particle.x);
    expect(activeXs).toHaveLength(200);
    expect(activeXs).not.toContain(1);
    expect(activeXs).toContain(2);
    expect(activeXs).toContain(201);
    expect(pool.particles).toHaveLength(256);
  });

  it('反复超限发射不新增对象，所有返回对象都来自预分配槽位', () => {
    const pool = createPool();
    const preallocated = new Set(pool.particles);
    expect(preallocated.size).toBe(256);

    const seen = new Set<Particle>();
    for (let index = 0; index < 700; index += 1) {
      seen.add(pool.spawn(defaultSpawn({ x: index, maxLifeTicks: 100 })));
    }

    expect(pool.particles).toHaveLength(256);
    expect(pool.activeCount()).toBe(200);
    expect(activeParticles(pool)).toHaveLength(200);
    expect(seen.size).toBeLessThanOrEqual(256);
    for (const particle of seen) {
      expect(preallocated.has(particle)).toBe(true);
    }
    for (const particle of pool.particles) {
      expect(preallocated.has(particle)).toBe(true);
    }
  });

  it('clear 清空活跃粒子并保留预分配对象供复用', () => {
    const pool = createPool();
    spawnMany(pool, 12, { maxLifeTicks: 8 });
    expect(pool.activeCount()).toBe(12);

    pool.clear();
    expect(pool.activeCount()).toBe(0);
    expect(activeParticles(pool)).toHaveLength(0);
    expect(pool.particles.every((particle) => particle.active === false)).toBe(true);

    const preallocated = new Set(pool.particles);
    const respawned = pool.spawn(defaultSpawn({ x: 99, maxLifeTicks: 4 }));

    expect(respawned.active).toBe(true);
    expect(respawned.x).toBe(99);
    expect(pool.activeCount()).toBe(1);
    expect(preallocated.has(respawned)).toBe(true);
  });
});

describe('spawn 发射与寿命推进', () => {
  it('spawn 写入粒子全部字段并计入活跃集合', () => {
    const pool = createPool();
    const particle = pool.spawn({
      x: 1.5,
      y: 2.5,
      vx: 3,
      vy: -4,
      maxLifeTicks: 4,
      size: 0.35,
      colorKey: 'block.wood',
    });

    expect(particle.active).toBe(true);
    expect(particle.x).toBe(1.5);
    expect(particle.y).toBe(2.5);
    expect(particle.vx).toBe(3);
    expect(particle.vy).toBe(-4);
    expect(particle.lifeTicks).toBe(4);
    expect(particle.maxLifeTicks).toBe(4);
    expect(particle.size).toBe(0.35);
    expect(particle.colorKey).toBe('block.wood');
    expect(pool.activeCount()).toBe(1);
    expect(activeParticles(pool)).toEqual([particle]);
  });

  it('每推进一个固定 tick 寿命减 1，耗尽后失活', () => {
    const pool = createPool();
    const particle = pool.spawn(defaultSpawn({ x: 1, maxLifeTicks: 2 }));

    pool.update(FIXED_DT_MS, false);
    expect(particle.active).toBe(true);
    expect(particle.lifeTicks).toBeCloseTo(1, 9);
    expect(pool.activeCount()).toBe(1);

    pool.update(FIXED_DT_MS, false);
    expect(particle.lifeTicks).toBeCloseTo(0, 9);
    expect(particle.active).toBe(false);
    expect(pool.activeCount()).toBe(0);
    expect(activeParticles(pool)).toHaveLength(0);
  });

  it('不同粒子寿命独立推进，短寿命先失活', () => {
    const pool = createPool();
    const shortLived = pool.spawn(defaultSpawn({ x: 1, maxLifeTicks: 1 }));
    const longLived = pool.spawn(defaultSpawn({ x: 2, maxLifeTicks: 3 }));

    pool.update(FIXED_DT_MS, false);
    expect(shortLived.active).toBe(false);
    expect(longLived.active).toBe(true);
    expect(longLived.lifeTicks).toBeCloseTo(2, 9);
    expect(pool.activeCount()).toBe(1);

    pool.update(FIXED_DT_MS * 2, false);
    expect(longLived.active).toBe(false);
    expect(longLived.lifeTicks).toBeCloseTo(0, 9);
    expect(pool.activeCount()).toBe(0);
  });

  it('forEachActive 只遍历活跃粒子', () => {
    const pool = createPool();
    pool.spawn(defaultSpawn({ x: 1, maxLifeTicks: 5 }));
    const shortLived = pool.spawn(defaultSpawn({ x: 2, maxLifeTicks: 2 }));
    pool.spawn(defaultSpawn({ x: 3, maxLifeTicks: 5 }));

    pool.update(FIXED_DT_MS * 2, false);

    expect(shortLived.active).toBe(false);
    const xs = activeParticles(pool).map((particle) => particle.x);
    expect(xs).toHaveLength(2);
    expect(xs).toContain(1);
    expect(xs).toContain(3);
    expect(xs).not.toContain(2);
  });

  it('未传 paused 时按运行中推进寿命', () => {
    const pool = createPool();
    const particle = pool.spawn(defaultSpawn({ maxLifeTicks: 3 }));

    pool.update(FIXED_DT_MS);

    expect(particle.lifeTicks).toBeCloseTo(2, 9);
    expect(particle.active).toBe(true);
  });
});

describe('dt 钳制与暂停语义', () => {
  it('超过 50ms 的 dt 被钳制到 50ms', () => {
    const clampedPool = createPool();
    const clamped = clampedPool.spawn(defaultSpawn({ maxLifeTicks: 10 }));
    clampedPool.update(50, false);

    const hugePool = createPool();
    const huge = hugePool.spawn(defaultSpawn({ maxLifeTicks: 10 }));
    hugePool.update(1000, false);

    const overPool = createPool();
    const over = overPool.spawn(defaultSpawn({ maxLifeTicks: 10 }));
    overPool.update(50.0001, false);

    const expected = 10 - 50 / FIXED_DT_MS;
    expect(clamped.lifeTicks).toBeCloseTo(expected, 9);
    expect(clamped.lifeTicks).toBeCloseTo(7, 1);
    expect(clamped.active).toBe(true);
    expect(huge.lifeTicks).toBeCloseTo(clamped.lifeTicks, 12);
    expect(over.lifeTicks).toBeCloseTo(clamped.lifeTicks, 12);
  });

  it('paused=true 时 dt 再大也不推进寿命、不改变活跃状态', () => {
    const pool = createPool();
    const particle = pool.spawn(defaultSpawn({ x: 2, maxLifeTicks: 5 }));
    pool.update(FIXED_DT_MS, false);
    expect(particle.lifeTicks).toBeCloseTo(4, 9);
    const xBeforePause = particle.x;
    const yBeforePause = particle.y;

    pool.update(1000, true);
    expect(particle.lifeTicks).toBeCloseTo(4, 9);
    expect(particle.active).toBe(true);
    expect(particle.x).toBe(xBeforePause);
    expect(particle.y).toBe(yBeforePause);
    expect(pool.activeCount()).toBe(1);

    pool.update(50, true);
    expect(particle.lifeTicks).toBeCloseTo(4, 9);
    expect(particle.active).toBe(true);
    expect(pool.activeCount()).toBe(1);

    pool.update(FIXED_DT_MS, false);
    expect(particle.lifeTicks).toBeCloseTo(3, 9);
  });

  it('暂停时短寿命粒子不会因长时间 dt 失活', () => {
    const pool = createPool();
    const particle = pool.spawn(defaultSpawn({ maxLifeTicks: 1 }));

    pool.update(1000, true);
    expect(particle.active).toBe(true);
    expect(particle.lifeTicks).toBe(1);
    expect(pool.activeCount()).toBe(1);

    pool.update(FIXED_DT_MS, false);
    expect(particle.active).toBe(false);
    expect(pool.activeCount()).toBe(0);
  });
});

describe('spawnExplosion 爆炸发射', () => {
  it('按 count 发射粒子并写入位置、颜色、寿命与速度大小', () => {
    const random = new SequenceRandom([0, 0.25, 0.5]);
    const pool = createPool(random);

    const emitted = pool.spawnExplosion({
      x: 3,
      y: 4,
      colorKey: 'explosion',
      count: 3,
      speed: 4,
      lifeTicks: 6,
      size: 0.4,
    });

    expect(emitted).toBe(3);
    expect(pool.activeCount()).toBe(3);
    expect(random.calls).toBe(3);

    const particles = activeParticles(pool);
    expect(particles).toHaveLength(3);
    for (const particle of particles) {
      expect(particle.active).toBe(true);
      expect(particle.x).toBe(3);
      expect(particle.y).toBe(4);
      expect(particle.colorKey).toBe('explosion');
      expect(particle.lifeTicks).toBe(6);
      expect(particle.maxLifeTicks).toBe(6);
      expect(particle.size).toBe(0.4);
      expect(Math.hypot(particle.vx, particle.vy)).toBeCloseTo(4, 9);
    }

    expect(
      particles.some(
        (particle) => Math.abs(particle.vx - 4) < 1e-9 && Math.abs(particle.vy) < 1e-9,
      ),
    ).toBe(true);
    expect(
      particles.some(
        (particle) => Math.abs(particle.vx) < 1e-9 && Math.abs(particle.vy - 4) < 1e-9,
      ),
    ).toBe(true);
    expect(
      particles.some(
        (particle) => Math.abs(particle.vx + 4) < 1e-9 && Math.abs(particle.vy) < 1e-9,
      ),
    ).toBe(true);
  });

  it('单次爆炸粒子上限 64：count=100 只发射 64 个', () => {
    const pool = createPool(new SequenceRandom([0]));
    const emitted = pool.spawnExplosion(defaultExplosion({ count: 100 }));

    expect(emitted).toBe(64);
    expect(pool.activeCount()).toBe(64);
    expect(activeParticles(pool)).toHaveLength(64);

    const exactPool = createPool(new SequenceRandom([0]));
    expect(exactPool.spawnExplosion(defaultExplosion({ count: 64 }))).toBe(64);
    expect(exactPool.activeCount()).toBe(64);
  });

  it('count 为 0 时不发射粒子', () => {
    const pool = createPool(new SequenceRandom([0]));

    expect(pool.spawnExplosion(defaultExplosion({ count: 0 }))).toBe(0);
    expect(pool.activeCount()).toBe(0);
    expect(activeParticles(pool)).toHaveLength(0);

    expect(pool.spawnExplosion(defaultExplosion({ count: 1 }))).toBe(1);
    expect(pool.activeCount()).toBe(1);
    expect(activeParticles(pool)).toHaveLength(1);
  });

  it('爆炸叠加后活跃数量仍不超过 200 并复用最旧粒子', () => {
    const pool = createPool(new SequenceRandom([0, 0.5]));
    const spawned = spawnMany(pool, 190, { maxLifeTicks: 20 });

    const emitted = pool.spawnExplosion(defaultExplosion({ count: 64, lifeTicks: 20 }));

    expect(emitted).toBe(64);
    expect(pool.activeCount()).toBe(200);
    expect(activeParticles(pool)).toHaveLength(200);
    expect(pool.particles).toHaveLength(256);
    expect(spawned[0]?.active).toBe(false);
    expect(spawned[189]?.active).toBe(true);

    const secondEmitted = pool.spawnExplosion(defaultExplosion({ count: 64, lifeTicks: 20 }));
    expect(secondEmitted).toBe(64);
    expect(pool.activeCount()).toBe(200);
    expect(activeParticles(pool)).toHaveLength(200);
  });
});

describe('RandomPort 仅影响方向', () => {
  it('相同参数不同 RandomPort 只改变速度方向，其余字段一致', () => {
    const poolA = createPool(new SequenceRandom([0, 0, 0]));
    const poolB = createPool(new SequenceRandom([0.25, 0.25, 0.25]));
    const params = defaultExplosion({
      x: 2,
      y: 3,
      count: 3,
      speed: 3,
      lifeTicks: 8,
      size: 0.3,
      colorKey: 'boom',
    });

    expect(poolA.spawnExplosion(params)).toBe(3);
    expect(poolB.spawnExplosion(params)).toBe(3);

    const particlesA = activeParticles(poolA);
    const particlesB = activeParticles(poolB);
    expect(particlesA).toHaveLength(3);
    expect(particlesB).toHaveLength(3);

    for (const particle of particlesA) {
      expect(particle.vx).toBeCloseTo(3, 9);
      expect(particle.vy).toBeCloseTo(0, 9);
    }
    for (const particle of particlesB) {
      expect(particle.vx).toBeCloseTo(0, 9);
      expect(particle.vy).toBeCloseTo(3, 9);
    }

    for (let index = 0; index < 3; index += 1) {
      const a = particlesA[index];
      const b = particlesB[index];
      expect(a?.lifeTicks).toBe(8);
      expect(b?.lifeTicks).toBe(8);
      expect(a?.maxLifeTicks).toBe(8);
      expect(b?.maxLifeTicks).toBe(8);
      expect(a?.size).toBe(b?.size);
      expect(a?.colorKey).toBe(b?.colorKey);
      expect(a?.x).toBe(b?.x);
      expect(a?.y).toBe(b?.y);
      expect(Math.hypot(a?.vx ?? 0, a?.vy ?? 0)).toBeCloseTo(3, 9);
      expect(Math.hypot(b?.vx ?? 0, b?.vy ?? 0)).toBeCloseTo(3, 9);
    }

    poolA.update(FIXED_DT_MS * 2, false);
    poolB.update(FIXED_DT_MS * 2, false);
    const lifeA = activeParticles(poolA).map((particle) => particle.lifeTicks);
    const lifeB = activeParticles(poolB).map((particle) => particle.lifeTicks);
    expect(lifeA).toEqual(lifeB);
    expect(lifeA.every((life) => Math.abs(life - 6) < 1e-9)).toBe(true);
  });

  it('相同 RandomPort 序列产生相同方向，且 spawn/update 不消耗随机数', () => {
    const rngA = new SequenceRandom([0.1, 0.2, 0.3]);
    const rngB = new SequenceRandom([0.1, 0.2, 0.3]);
    const poolA = createPool(rngA);
    const poolB = createPool(rngB);
    const params = defaultExplosion({ count: 3 });

    poolA.spawnExplosion(params);
    poolB.spawnExplosion(params);
    expect(rngA.calls).toBe(3);
    expect(rngB.calls).toBe(3);

    const velocitiesA = activeParticles(poolA).map(({ vx, vy }) => [vx, vy]);
    const velocitiesB = activeParticles(poolB).map(({ vx, vy }) => [vx, vy]);
    expect(velocitiesA).toHaveLength(3);
    for (let index = 0; index < velocitiesA.length; index += 1) {
      expect(velocitiesA[index]?.[0]).toBeCloseTo(velocitiesB[index]?.[0] ?? Number.NaN, 12);
      expect(velocitiesA[index]?.[1]).toBeCloseTo(velocitiesB[index]?.[1] ?? Number.NaN, 12);
    }

    const rngC = new SequenceRandom([0.4]);
    const poolC = createPool(rngC);
    poolC.spawn(defaultSpawn({ x: 1, vx: 2, vy: 3, maxLifeTicks: 5 }));
    poolC.update(FIXED_DT_MS, false);
    expect(rngC.calls).toBe(0);
  });

  it('RandomPort 不影响爆炸粒子的生命周期判定', () => {
    const poolA = createPool(new SequenceRandom([0]));
    const poolB = createPool(new SequenceRandom([0.99]));
    const params = defaultExplosion({ count: 5, lifeTicks: 2 });

    poolA.spawnExplosion(params);
    poolB.spawnExplosion(params);
    expect(poolA.activeCount()).toBe(5);
    expect(poolB.activeCount()).toBe(5);
    poolA.update(FIXED_DT_MS * 2, false);
    poolB.update(FIXED_DT_MS * 2, false);

    expect(poolA.activeCount()).toBe(0);
    expect(poolB.activeCount()).toBe(0);
    expect(activeParticles(poolA)).toHaveLength(0);
    expect(activeParticles(poolB)).toHaveLength(0);
  });
});
