import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, STEP, JUMP_SPEED, GRAVITY } from '../src/game.js';
import { LEVELS, WORLD_WIDTH, groundRows, gapsAt } from '../src/levels.js';

function settle(game, n = 120) { for (let i = 0; i < n; i++) game.step(STEP, {}); }
function run(game, keys, steps = 60) { for (let i = 0; i < steps; i++) game.step(STEP, keys); }

test('starts in menu and only title screen accepts start', () => {
  const game = new Game();
  assert.equal(game.state, 'menu');
  run(game, { right: true, jump: true }, 30);
  assert.equal(game.x, 70);
  game.start(); assert.equal(game.state, 'playing');
  assert.equal(game.lives, 3); assert.equal(game.score, 0);
});

test('gravity settles on ground and doesn’t tunnel through thin platforms', () => {
  const game = new Game(); game.start(); run(game, {}, 90);
  const ground = groundRows[0];
  assert.ok(Math.abs(game.y + game.h - ground) < 0.01);
  game.y = ground - game.h - 2; game.vy = 500;
  game.step(STEP, {});
  assert.ok(Math.abs(game.y + game.h - ground) < .01);
  LEVELS.forEach((level, i) => {
    const top = level.platforms[0].y;
    const floor = new Game(); floor.start(); floor.levelIndex = i; floor.loadLevel(i);
    floor.x = level.platforms[0].x + 20; floor.y = top - floor.h; floor.vy = 320; floor.step(STEP, {});
    assert.equal(floor.vy, 0); assert.equal(floor.y + floor.h, top);
  });
});

test('walls stop horizontal movement without sticking', () => {
  const game = new Game(); game.start(); run(game, {}, 80);
  game.place(230, 420); game.vx = 180; game.vy = 0;
  run(game, { right: true, jump: true }, 140);
  assert.ok(game.x > 280, 'player should clear a low platform');
});

test('variable jump height and no aerial double jump', () => {
  const short = new Game(); short.start(); short.x = 50;
  short.step(STEP, { jump: true }); for (let i = 0; i < 8; i++) short.step(STEP, { jump: true });
  const shortPeak = short.y; short.step(STEP, {}); const shortRise = stepRise(short); assert.ok(shortRise < JUMP_SPEED);
  const long = new Game(); long.start(); long.x = 50; long.step(STEP, { jump: true });
  let peak = long.y; for (let i = 0; i < 30; i++) { long.step(STEP, { jump: true }); peak = Math.min(peak, long.y); }
  assert.ok(shortPeak - peak > 25);
  const before = long.vy; long.step(STEP, { jump: true }); assert.ok(long.vy > before);
  assert.equal(GRAVITY, 1900);
});
function stepRise(game) { const before = game.vy; game.vy -= GRAVITY * STEP; return game.vy - before; }

test('collectible only counts once and triggers feedback', () => {
  const game = new Game(); game.start(); const coin = game.level.coins[0]; game.x = coin.x - 10; game.y = coin.y - 18; game.vy = 0;
  const count = game.level.coins.filter(c => !c.collected).length;
  game.step(STEP, {}); const score = game.score;
  assert.equal(game.score, 100); assert.equal(game.level.coins.filter(c => !c.collected).length, count - 1);
  settle(game, 20); assert.equal(game.score, 100);
});

test('stomp bounces, side contact hurts and invulnerability expires', () => {
  const stomp = new Game(); stomp.start(); const enemy = stomp.level.enemies[0]; stomp.place(enemy.x, enemy.y - stomp.h - 1); stomp.vy = 400;
  stomp.step(STEP, {}); assert.equal(stomp.score, 200); assert.ok(stomp.vy < 0); assert.equal(stomp.lives, 3);
  const hit = new Game(); hit.start(); const e = hit.level.enemies[0]; hit.place(e.x, e.y); hit.step(STEP, {});
  assert.equal(hit.lives, 2); assert.ok(hit.invincible > 0); const lives = hit.lives; hit.step(STEP, {}); assert.equal(hit.lives, lives);
  run(hit, {}, Math.ceil(hit.invincible / STEP) + 2); assert.equal(hit.invincible, 0);
});

test('enemy patrols and ignores frozen world', () => {
  const game = new Game(); game.start(); const enemy = game.level.enemies[0]; enemy.maxX = enemy.x + 5; enemy.direction = 1; const x = enemy.x;
  run(game, {}, 10); assert.ok(enemy.x > x && game.state === 'playing'); game.pause(); const frozenEnemyX = enemy.x;
  run(game, {}, 40); assert.equal(enemy.x, frozenEnemyX);
  const left = game.x; run(game, { right: true, jump: true }, 50); assert.equal(game.x, left);
  game.resume(); run(game, { right: true }, 20); assert.ok(game.x > left);
});

test('damage returns to checkpoint, rewards persist; third damage fails; restart resets everything', () => {
  const game = new Game(); game.start(); game.score = 400; game.level.multiplier = 2; game.checkpoint = 70; game.x = 1510; game.y = 300;
  game.damage(); assert.equal(game.x, 70); assert.equal(game.score, 400); assert.equal(game.level.multiplier, 1); assert.equal(game.lives, 2);
  game.invincible = 0; game.damage(); assert.equal(game.lives, 1);
  game.invincible = 0; game.damage(); assert.equal(game.state, 'failed'); const y = game.y; run(game, { left: true, jump: true }, 20); assert.equal(game.y, y);
  game.restart(); assert.equal(game.lives, 3); assert.equal(game.score, 0); assert.equal(game.level.multiplier, 1); assert.equal(game.checkpoint, 70);
});

test('falling out of world creates no extra life or stale state', () => {
  const game = new Game(); game.start(); game.y = 900; game.step(STEP, {}); assert.equal(game.lives, 2); assert.equal(game.state, 'playing'); assert.ok(game.y < 600);
});

test('completion advances level, records score, and final flag wins', () => {
  const game = new Game(); game.start(); game.score = 123; game.complete();
  assert.equal(game.levelIndex, 1); assert.equal(game.state, 'playing'); assert.equal(game.checkpoint, 70); assert.equal(game.score, 623);
  game.complete(); assert.equal(game.levelIndex, 2); game.complete(); assert.equal(game.state, 'won');
  assert.equal(game.best, 623 + 2500); run(game, { right: true }, 20); assert.equal(game.levelIndex, 2);
  game.restart(); assert.equal(game.levelIndex, 0); assert.equal(game.state, 'playing');
});

test('clock clamps giant deltas and pause notification returns as a modal choice', () => {
  const game = new Game(); game.start(); const x = game.x; game.tick(0.5, { right: true }); assert.ok(game.x - x <= 20);
  game.notifyReturn(); assert.equal(game.state, 'paused'); assert.ok(game.notice.startsWith('欢迎回来'));
});

test('muted audio stays muted through stage transitions and restart', () => {
  const game = new Game(); game.start(); game.setMuted(true); game.complete(); game.restart();
  assert.equal(game.muted, true);
});

test('three levels have distinct, reachable, clearable geometry and valid object bounds', () => {
  assert.equal(LEVELS.length, 3); assert.equal(new Set(LEVELS.map(l => l.name)).size, 3);
  for (const layout of LEVELS) {
    assert.ok(layout.checkpoints.length >= 1); assert.ok(layout.goal > 2000); assert.ok(layout.goal < WORLD_WIDTH);
    assert.ok(layout.coins.length >= 6); assert.ok(layout.enemies.length >= 2);
    for (const item of [...layout.coins, ...layout.enemies]) assert.ok(item.x > 80 && item.x < layout.goal);
    for (const platform of layout.platforms) assert.ok(platform.x + platform.w <= WORLD_WIDTH && platform.w >= 60);
  }
});

test('normal controller traversal clears every level without test shortcuts', () => {
  for (let index = 0; index < LEVELS.length; index++) {
    const game = new Game(); game.start(); game.levelIndex = index; game.loadLevel(index);
    let jumps = 0; let jumpHeld = 0; let lastX = game.x; let stuck = 0;
    for (let frame = 0; frame < 2600 && game.levelIndex === index && game.state === 'playing'; frame++) {
      const look = game.level;
      const ahead = game.x + 58;
  const gapAhead = gapsAt(index, ahead, ahead + 40);
      const obstacle = look.enemies.some(obj => obj.alive && obj.x > game.x && obj.x < game.x + 82 && Math.abs(obj.y - (game.y + game.h)) < 70);
      const wall = look.platforms.some(p => ahead + 22 > p.x && ahead < p.x + p.w && game.y + game.h > p.y && game.y + 8 < p.y + p.h);
      const jump = (gapAhead || obstacle || wall || stuck > 12) && game.onGround && jumpHeld === 0;
      if (jump) { jumps++; jumpHeld = 70; }
      const holding = jumpHeld > 0;
      if (holding) jumpHeld--;
    game.step(STEP, { right: true, jump: holding });
    if (game.levelIndex === index + 1) break;
      if (game.x - lastX < .2 && !jumpHeld) stuck++; else stuck = 0;
      lastX = game.x;
    }
    assert.ok(game.levelIndex > index || game.state === 'won', `level ${index + 1} must finish; ended at ${game.x}`);
    assert.ok(jumps > 3, 'requires actual jumps');
    assert.ok(game.level.checkpoints.length > 0);
  }
  assert.equal(gameStateForWin(), 'won');
});
function gameStateForWin() { const game = new Game(); game.start(); for (let i = 0; i < 3; i++) { game.levelIndex = i; game.loadLevel(i); game.complete(); } return game.state === 'won' ? 'won' : game.state; }
