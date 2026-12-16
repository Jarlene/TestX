function rect(ctx, x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.clock = 0;
  }

  draw(game, delta) {
    const ctx = this.ctx;
    const level = game.level;
    const isNight = game.levelIndex === 2;
    this.clock += delta;
    this.drawSky(level, isNight);

    const camera = Math.max(0, Math.min(3400, game.x - 300));
    ctx.save();
    ctx.translate(-camera, 0);
    this.drawBackdrop(level, camera, isNight);
    this.drawTerrain(level);
    this.drawObjects(game, level);
    ctx.restore();
    this.drawHud(game);
  }

  drawSky(level, night) {
    const { ctx, canvas } = this;
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, level.sky[0]); gradient.addColorStop(1, level.sky[1]);
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (night) {
      for (let i = 0; i < 46; i++) {
        const sx = (i * 173) % 960, sy = (i * 79) % 290;
        rect(ctx, sx, sy, i % 5 === 0 ? 3 : 2, i % 5 === 0 ? 3 : 2, i % 3 ? '#d7ecff' : '#fff2ae');
      }
      ctx.fillStyle = '#fff0b5'; ctx.beginPath(); ctx.arc(790, 118, 42, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = level.sky[0]; ctx.beginPath(); ctx.arc(812, 105, 39, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = night ? '#a9afd9' : level.index === 1 ? '#fff0ba' : '#ffe15d';
      ctx.beginPath(); ctx.arc(780, 133, 70, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'.replace('ffffff', level.index ? '#fff5cb' : '#fff3a3');
      ctx.beginPath(); ctx.arc(770, 125, 43, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawBackdrop(level, camera, night) {
    const { ctx } = this;
    for (let i = 0; i < 5; i++) {
      const hillX = i * 820 - camera * .14;
      rect(ctx, hillX + 320, 440, 250, 220, night ? '#313460' : level.index ? '#df7d57' : '#6bbfa8');
    }
    for (const cloud of level.clouds) {
      ctx.fillStyle = night ? '#7687b852' : '#ffffffd9';
      ctx.beginPath();
      ctx.ellipse(cloud - camera * .3, 140 + (cloud % 3) * 28, 75, 20, 0, 0, Math.PI * 2);
      ctx.ellipse(cloud + 24 - camera * .3, 125 + (cloud % 3) * 28, 43, 28, 0, 0, Math.PI * 2);
      ctx.ellipse(cloud - 30 - camera * .3, 132 + (cloud % 3) * 28, 31, 22, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const [x, y] of level.trees) {
      rect(ctx, x + 12, y - 66, 9, 66, night ? '#3d325d' : '#6b512e');
      for (let row = 0; row < 3; row++) rect(ctx, x + row * 7, y - 102 + row * 19, 34 - row * 14, 19, night ? '#4b437c' : level.index ? '#d66b50' : '#419a72');
    }
  }

  drawTerrain(level) {
    const { ctx, canvas } = this;
    const night = level.index === 2;
    const ground = level.ground;
    for (let x = 0; x < 3800; x += 40) {
      if (level.gaps.some(([a, b]) => x + 40 > a && x < b)) continue;
      rect(ctx, x, ground, 40, canvas.height - ground, level.ground);
      rect(ctx, x, ground + 20, 40, 2, '#743f3f44');
      rect(ctx, x + 7, ground + 26, 10, 4, '#ffffff18');
      rect(ctx, x, ground, 40, 8, level.grass);
      rect(ctx, x + 12, ground - 5, 4, 5, level.grass);
      rect(ctx, x + 24, ground - 3, 3, 3, level.accent);
    }
    ctx.save(); ctx.fillStyle = '#ffffff30'; ctx.font = '700 13px "DM Mono", monospace';
    level.gaps.forEach(([a, b], i) => ctx.fillText(`${String(i + 1).padStart(2, '0')}`, a + (b - a) / 2 - 10, ground + 36));
    ctx.restore();

    for (const platform of level.platforms) {
      rect(ctx, platform.x, platform.y, platform.w, 10, level.grass);
      rect(ctx, platform.x, platform.y + 10, platform.w, 3, level.accent);
      rect(ctx, platform.x + 12, platform.y + 4, 8, 3, '#ffffff30');
    }
    const goal = level.goal;
    rect(ctx, goal + 45, ground - 154, 4, 154, '#d9e8ea');
    rect(ctx, goal + 49, ground - 149, 54, 28, night ? '#f2b849' : '#f9dd76');
    rect(ctx, goal + 55, ground - 141, 42, 4, '#b77b48');
    rect(ctx, goal + 63, ground - 132, 26, 4, '#b77b48');
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) rect(ctx, goal + 47 + (c % 2) * 5, ground - 118 + r * 50 + c * 7, 3, 15, '#f1b64d');
    rect(ctx, goal + 32, ground - 10, 27, 10, '#fff0b6');
    rect(ctx, goal + 40, ground - 4, 11, 4, '#3b4f70');
  }

  drawObjects(game, level) {
    const { ctx } = this;
    const night = level.index === 2;
    for (const coin of level.coins) {
      if (coin.collected) continue;
      const shimmer = Math.round(Math.sin(this.clock * 5 + coin.x) * 2);
      rect(ctx, coin.x - 8 + shimmer, coin.y - 12, 16 - shimmer * 2, 24, '#7f522d');
      rect(ctx, coin.x - 6 + shimmer, coin.y - 10, 12 - shimmer * 2, 20, '#ffd453');
      rect(ctx, coin.x - 2 + shimmer, coin.y - 6, 2, 12, '#fff6bc');
    }
    for (const enemy of level.enemies) {
      if (!enemy.alive) continue;
      const step = Math.round(Math.sin(this.clock * 10 + enemy.x) * 2);
      rect(ctx, enemy.x - 14, enemy.y - 15, 28, 27, '#4b325e');
      rect(ctx, enemy.x - 18, enemy.y - 7, 4, 10, '#4b325e'); rect(ctx, enemy.x + 14, enemy.y - 7, 4, 10, '#4b325e');
      rect(ctx, enemy.x - 15, enemy.y + 9 + step, 12, 6, '#231c42'); rect(ctx, enemy.x + 4, enemy.y + 11 - step, 12, 6, '#231c42');
      rect(ctx, enemy.x - 10, enemy.y - 8, 7, 9, '#fff'); rect(ctx, enemy.x + 4, enemy.y - 8, 7, 9, '#fff');
      rect(ctx, enemy.x - 8 + Math.sign(enemy.direction) * 3, enemy.y - 5, 4, 5, '#201f3b');
      rect(ctx, enemy.x + 6 + Math.sign(enemy.direction) * 3, enemy.y - 5, 4, 5, '#201f3b');
      rect(ctx, enemy.x - 5, enemy.y - 19, 10, 4, '#ff9164');
    }
    const checkpoint = [...level.checkpoints].reverse().find(x => x > level.checkpoints[0]);
    if (checkpoint) {
      const passed = game.checkpoint >= checkpoint;
      rect(ctx, checkpoint, level.ground - 84, 4, 84, '#e1dfc7');
      rect(ctx, checkpoint + 4, level.ground - 82, 29, 20, passed ? '#73e0b4' : '#fff0bd');
    }
    this.drawHero(game);
  }

  drawHero(game) {
    const { ctx } = this;
    if (game.invincible > 0 && Math.floor(this.clock * 16) % 2 === 0) return;
    const x = game.x, y = game.y;
    const stride = game.onGround && Math.abs(game.vx) > 15 ? Math.floor(this.clock * 12) % 2 : 0;
    ctx.fillStyle = '#252046'; ctx.save(); ctx.translate(x + 14, y + 20); ctx.scale(game.facing, 1); ctx.translate(-14, -20);
    rect(ctx, 5, 0, 19, 4, '#efc65c'); rect(ctx, 3, 4, 23, 4, '#f3a94d');
    rect(ctx, 6, 8, 16, 12, '#f4cf83'); rect(ctx, 18, 11, 4, 3, '#332646'); rect(ctx, 10, 18, 12, 4, '#b8754f');
    rect(ctx, 4, 22, 20, 11, '#2d83a2'); rect(ctx, 10, 24, 8, 3, '#a7e6d6'); rect(ctx, 2, 27, 4, 10, '#efc17d'); rect(ctx, 23, 27, 4, 10, '#efc17d');
    rect(ctx, 7 + stride * 3, 33, 6, 5, '#26324f'); rect(ctx, 15 - stride * 3, 33, 6, 5, '#26324f'); ctx.restore();
  }

  drawHud(game) {
    const { ctx, canvas } = this;
    const progress = Math.max(0, Math.min(1, (game.x + 60) / (game.level.goal + 60)));
    rect(ctx, 0, canvas.height - 15, canvas.width, 4, '#12233966');
    rect(ctx, 0, canvas.height - 15, canvas.width * progress, 4, '#ffcf5a');
    if (game.state === 'paused') {
      rect(ctx, canvas.width - 152, 20, 124, 32, '#172d4699');
      ctx.fillStyle = '#fff'; ctx.font = '700 12px Manrope, sans-serif'; ctx.fillText('Ⅱ  已暂停', canvas.width - 135, 41);
    }
  }
}
