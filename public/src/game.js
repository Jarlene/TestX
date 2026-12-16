import { LEVELS, WORLD_WIDTH, gapsAt } from './levels.js';

export const STEP = 1 / 120;
export const GRAVITY = 1900;
export const JUMP_SPEED = 650;
export const JUMP_CUT_SPEED = 190;
export const JUMP_BUFFER_TIME = 0.14;
const PLAYER_WIDTH = 28;
const PLAYER_HEIGHT = 38;
const WALK_SPEED = 230;

export class Game {
  constructor(levels = LEVELS) {
    this.levels = levels;
    this.levelIndex = 0;
    this.state = 'menu';
    this.muted = false;
    this.notice = '';
    this.best = 0;
    this.resetRun();
  }

  resetRun() {
    this.lives = 3;
    this.score = 0;
    this.loadLevel(0);
  }

  start() {
    this.resetRun();
    this.state = 'playing';
    this.emit('start');
  }

  restart() {
    this.start();
  }

  loadLevel(index) {
    const source = this.levels[index];
    this.levelIndex = index;
    this.level = {
      ...source,
      multiplier: 1,
      checkpoints: [...source.checkpoints],
      coins: source.coins.map(coin => ({ ...coin, collected: false })),
      enemies: source.enemies.map(enemy => ({
        ...enemy, dead: false, alive: true, minX: enemy.x - 62, maxX: enemy.x + 62,
        y: source.ground - 24,
      })),
      platforms: source.platforms.map(platform => ({ ...platform })),
    };
    this.checkpoint = source.checkpoints[0];
    this.place(this.checkpoint, source.ground - PLAYER_HEIGHT - 2);
    this.w = PLAYER_WIDTH;
    this.h = PLAYER_HEIGHT;
    this.invincible = 0;
    this.facing = 1;
    this.combo = 0;
    this.upHeld = false;
    this.bufferedJump = 0;
  }

  place(x, y) {
    this.x = x; this.y = y; this.vy = 0; this.vx = 0; this.onGround = false;
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.notice = '游戏暂停';
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.notice = '';
  }

  notifyReturn() {
    if (this.state !== 'playing') return;
    this.pause();
    this.notice = '欢迎回来 · 准备好继续了吗？';
  }

  setMuted(muted) { this.muted = Boolean(muted); }

  tick(delta, keys) {
    if (this.state !== 'playing') return;
    const safe = Math.min(Math.max(delta, 0), 0.1);
    let rest = safe;
    while (rest > 0 && this.state === 'playing') {
      const dt = Math.min(STEP, rest);
      this.step(dt, keys);
      rest -= dt;
    }
  }

  step(dt, keys) {
    if (this.state !== 'playing') return;
    let jumpHeld = Boolean(keys.jump || keys.jumpPressed);
    const acceleration = this.onGround ? 1700 : 1100;
    const requested = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (requested) {
      this.vx += requested * acceleration * dt;
      this.facing = requested;
    } else {
      const friction = (this.onGround ? 2200 : 500) * dt;
      this.vx = Math.sign(this.vx) * Math.max(0, Math.abs(this.vx) - friction);
    }
    this.vx = Math.max(-WALK_SPEED, Math.min(WALK_SPEED, this.vx));
    if (this.onGround && (jumpHeld || this.bufferedJump > 0)) {
      this.fireJump();
    } else {
      if (!jumpHeld && this.vy < -JUMP_CUT_SPEED) this.vy = -JUMP_CUT_SPEED;
      if (jumpHeld) this.bufferedJump = JUMP_BUFFER_TIME;
      else if (!this.onGround) this.bufferedJump = Math.max(0, this.bufferedJump - dt);
    }
    this.invincible = Math.max(0, this.invincible - dt);

    this.vy = Math.min(this.vy + GRAVITY * dt, 1250);
    const previousX = this.x;
    const previousBottom = this.y + this.h;
    this.y += this.vy * dt;
    this.onGround = false;
    this.x += this.vx * dt;
    this.collideWalls(previousBottom, previousX);
    const surfaces = [{ x: 0, y: this.level.ground, w: WORLD_WIDTH }, ...this.level.platforms];
    for (const surface of surfaces) {
      const overlapsX = this.x + this.w > surface.x + 0.01 && this.x < surface.x + surface.w - 0.01;
      const bottom = this.y + this.h;
      if (overlapsX && this.vy >= 0 && previousBottom <= surface.y + 0.1 && bottom >= surface.y) {
        this.y = surface.y - this.h;
        this.vy = 0;
        this.onGround = true;
      }
    }
    if (this.y > this.level.ground + 220) {
      this.damage();
      if (this.state !== 'playing') return;
    }

    this.interact(dt);
    if (this.x + this.w >= this.level.goal) {
      this.complete();
    }
  }

  fireJump() {
    this.vy = -JUMP_SPEED;
    this.onGround = false;
    this.bufferedJump = 0;
    this.combo = 0;
    this.emit('jump');
  }

  collideWalls(previousBottom, previousX) {
    for (const platform of this.level.platforms) {
      const overlapsX = this.x + this.w > platform.x + 0.01 && this.x < platform.x + platform.w - 0.01;
      if (overlapsX && this.vy < 0 && previousBottom >= platform.y + platform.h - 0.1 && this.y < platform.y + platform.h) {
        this.y = platform.y + platform.h;
        this.vy = 0;
      }
      if (!overlapsX || this.y + this.h <= platform.y + 0.01 || this.y >= platform.y + platform.h - 0.01) continue;
      const approachingFromSide = previousBottom > platform.y + platform.h + 0.1
        && (this.vx > 0 ? previousX + this.w <= platform.x + 0.25 : previousX >= platform.x + platform.w - 0.25);
      if (!approachingFromSide) continue;
      if (this.vx > 0) this.x = platform.x - this.w;
      else this.x = platform.x + platform.w;
      this.vx = 0;
    }
    this.x = Math.max(0, Math.min(WORLD_WIDTH - this.w, this.x));
  }

  interact(dt) {
    const center = { x: this.x + this.w / 2, y: this.y + this.h / 2 };
    for (const coin of this.level.coins) {
      if (coin.collected) continue;
      if (coin.x >= this.x - 12 && coin.x <= this.x + this.w + 12 && coin.y >= this.y - 12 && coin.y <= this.y + this.h + 12) {
        coin.collected = true;
        this.roundScore(100);
        this.emit('coin');
      }
    }

    for (const enemy of this.level.enemies) {
      if (!enemy.alive) continue;
      enemy.x += enemy.direction * 55 * dt;
      if (enemy.x < enemy.minX) { enemy.x = enemy.minX; enemy.direction = 1; }
      if (enemy.x > enemy.maxX) { enemy.x = enemy.maxX; enemy.direction = -1; }
      const hit = this.x + this.w > enemy.x - 15 && this.x < enemy.x + 15 && this.y + this.h > enemy.y - 22 && this.y < enemy.y + 22;
      if (!hit) continue;
      const stomp = this.vy > 100 && this.y + this.h - this.vy / 60 <= enemy.y - 2;
      if (stomp) {
        enemy.alive = false;
        this.vy = -(JUMP_SPEED * 0.62);
        this.onGround = false;
        this.roundScore(200, true);
        this.emit('stomp');
      } else if (!this.invincible) {
        this.damage();
        if (this.state !== 'playing') return;
      }
    }

    for (const checkpoint of this.level.checkpoints) {
      if (this.x >= checkpoint && checkpoint > this.checkpoint) {
        this.checkpoint = checkpoint;
        this.emit('checkpoint');
      }
    }
  }

  roundScore(points, chain = false) {
    if (chain) this.combo = Math.min(3, this.combo + 1); else this.combo = 0;
    this.score += points * this.level.multiplier * (chain ? 2 ** (this.combo - 1) : 1);
  }

  damage() {
    if (this.state !== 'playing') return;
    if (this.invincible > 0) return;
    const previousCheckpoint = this.checkpoint;
    this.lives--;
    this.level.multiplier = 1;
    this.level.enemies.forEach(enemy => { enemy.alive = true; });
    this.emit('hurt');
    if (this.lives <= 0) {
      this.state = 'failed';
      this.best = Math.max(this.best, this.score);
      this.emit('failed');
      return;
    }
    this.place(previousCheckpoint, this.level.ground - this.h - 2);
    this.invincible = 2.2;
  }

  complete() {
    if (this.state !== 'playing') return;
    this.score += 500 * this.level.multiplier;
    this.emit('clear');
    if (this.levelIndex === this.levels.length - 1) {
      this.state = 'won';
      this.best = Math.max(this.best, this.score);
      this.emit('won');
      return;
    }
    const multiplier = Math.min(3, this.level.multiplier + 1);
    this.loadLevel(this.levelIndex + 1);
    this.level.multiplier = multiplier;
  }

  emit(type) {
    this.lastEvent = type;
    if (this.onEvent) this.onEvent(type, this);
  }
}
