/**
 * Fixed-capacity particle pool and lifetime progression (pure render-layer utility).
 */

import { FIXED_DT_MS } from '../core/constants';

export interface RandomPort {
  next(): number;
}

export const PARTICLE_POOL_CAPACITY = 256;
export const PARTICLE_ACTIVE_LIMIT = 200;
export const PARTICLE_EXPLOSION_MAX_COUNT = 64;
export const PARTICLE_MAX_DT_MS = 50;

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  lifeTicks: number;
  maxLifeTicks: number;
  size: number;
  colorKey: string;
}

export interface ParticleSpawnParams {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly maxLifeTicks: number;
  readonly size: number;
  readonly colorKey: string;
}

export interface ExplosionSpawnParams {
  readonly x: number;
  readonly y: number;
  readonly colorKey: string;
  readonly count: number;
  readonly speed: number;
  readonly lifeTicks: number;
  readonly size: number;
}

export interface ParticlePool {
  readonly capacity: number;
  readonly particles: readonly Particle[];
  spawn(params: ParticleSpawnParams): Particle;
  spawnExplosion(params: ExplosionSpawnParams): number;
  update(dtMs: number, paused?: boolean): void;
  clear(): void;
  activeCount(): number;
  forEachActive(visitor: (particle: Particle) => void): void;
}

function createEmptyParticle(): Particle {
  return {
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    lifeTicks: 0,
    maxLifeTicks: 0,
    size: 0,
    colorKey: '',
  };
}

export function createParticlePool(random: RandomPort): ParticlePool {
  const particles: Particle[] = Array.from({ length: PARTICLE_POOL_CAPACITY }, () =>
    createEmptyParticle(),
  );
  const activeOrder: number[] = [];
  let nextSearchIndex = 0;

  function findFreeSlot(): number {
    for (let offset = 0; offset < particles.length; offset += 1) {
      const index = (nextSearchIndex + offset) % particles.length;
      if (!particles[index]!.active) {
        nextSearchIndex = (index + 1) % particles.length;
        return index;
      }
    }
    return -1;
  }

  function writeParticle(slot: number, params: ParticleSpawnParams): Particle {
    const particle = particles[slot]!;
    particle.active = true;
    particle.x = params.x;
    particle.y = params.y;
    particle.vx = params.vx;
    particle.vy = params.vy;
    particle.lifeTicks = params.maxLifeTicks;
    particle.maxLifeTicks = params.maxLifeTicks;
    particle.size = params.size;
    particle.colorKey = params.colorKey;
    return particle;
  }

  function spawn(params: ParticleSpawnParams): Particle {
    if (activeOrder.length >= PARTICLE_ACTIVE_LIMIT) {
      const oldest = activeOrder.shift() as number;
      const particle = writeParticle(oldest, params);
      activeOrder.push(oldest);
      return particle;
    }
    const slot = findFreeSlot();
    const particle = writeParticle(slot, params);
    activeOrder.push(slot);
    return particle;
  }

  function update(dtMs: number, paused = false): void {
    if (paused) {
      return;
    }
    const clampedDtMs = Math.min(Math.max(dtMs, 0), PARTICLE_MAX_DT_MS);
    if (!Number.isFinite(clampedDtMs) || clampedDtMs <= 0) {
      return;
    }
    const dtSeconds = clampedDtMs / 1000;
    const dtTicks = clampedDtMs / FIXED_DT_MS;
    for (let orderIndex = activeOrder.length - 1; orderIndex >= 0; orderIndex -= 1) {
      const slot = activeOrder[orderIndex]!;
      const particle = particles[slot]!;
      if (!particle.active) {
        activeOrder.splice(orderIndex, 1);
        continue;
      }
      particle.x += particle.vx * dtSeconds;
      particle.y += particle.vy * dtSeconds;
      particle.lifeTicks -= dtTicks;
      if (particle.lifeTicks <= 0) {
        particle.lifeTicks = 0;
        particle.active = false;
        activeOrder.splice(orderIndex, 1);
      }
    }
  }

  function clear(): void {
    for (const particle of particles) {
      particle.active = false;
    }
    activeOrder.length = 0;
  }

  function spawnExplosion(params: ExplosionSpawnParams): number {
    const requested = Math.floor(params.count);
    const count = Number.isFinite(requested)
      ? Math.min(Math.max(requested, 0), PARTICLE_EXPLOSION_MAX_COUNT)
      : 0;
    const overflow = activeOrder.length + count - PARTICLE_ACTIVE_LIMIT;
    for (let index = 0; index < overflow; index += 1) {
      const oldest = activeOrder.shift() as number;
      particles[oldest]!.active = false;
    }
    for (let index = 0; index < count; index += 1) {
      const angle = random.next() * Math.PI * 2;
      spawn({
        x: params.x,
        y: params.y,
        vx: Math.cos(angle) * params.speed,
        vy: Math.sin(angle) * params.speed,
        maxLifeTicks: params.lifeTicks,
        size: params.size,
        colorKey: params.colorKey,
      });
    }
    return count;
  }

  return {
    capacity: PARTICLE_POOL_CAPACITY,
    particles,
    spawn,
    spawnExplosion,
    update,
    clear,
    activeCount() {
      return activeOrder.length;
    },
    forEachActive(visitor) {
      for (const slot of activeOrder) {
        const particle = particles[slot]!;
        if (particle.active) {
          visitor(particle);
        }
      }
    },
  };
}
