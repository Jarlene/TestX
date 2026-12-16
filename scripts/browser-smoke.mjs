import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const port = 4197;
const origin = `http://127.0.0.1:${port}`;
let currentPage = null;
const trace = (...items) => console.log((Date.now() % 100000).toString().padStart(5, '0'), ...items);
const server = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
await once(server.stdout, 'data');
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_PATH || '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' });
const errors = [];
const external = [];
const gaps = [[680,840],[1560,1780],[2530,2680],[600,850],[1450,1660],[2420,2640],[740,820],[1310,1640],[2300,2470],[2890,3080]];
const watch = page => {
  currentPage = page;
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    const messageLocation = message.location();
    if (message.type() === 'error' && !(message.text().includes('status of 404') && messageLocation.url.endsWith('/favicon.ico'))) errors.push(message.text());
  });
  page.on('response', response => { if (response.status() >= 400) { errors.push(`${response.status()} ${response.url()}`); console.error('HTTP failure', response.status(), response.url()); } });
  page.on('request', request => { if (!request.url().startsWith(origin) && !request.url().startsWith('data:')) external.push(request.url()); });
};
const state = page => page.evaluate(() => {
  const game = window.__cloudQuest;
  return { x: game.x, y: game.y, vy: game.vy, onGround: game.onGround, level: game.levelIndex, state: game.state, lives: game.lives,
    enemy: game.level.enemies.some(enemy => enemy.alive && enemy.x > game.x && enemy.x < game.x + 95 && Math.abs(enemy.y - (game.y + game.h)) < 85),
    wall: game.level.platforms.some(platform => game.x + 70 > platform.x && game.x + 58 < platform.x + platform.w && game.y + game.h > platform.y && game.y + 10 < platform.y + platform.h) };
});
const playing = page => page.waitForFunction(() => window.__cloudQuest?.state === 'playing');
const desktop = await browser.newPage({ viewport: { width: 1280, height: 900 } });
watch(desktop);
try {
  trace('desktop loading');
  await desktop.goto(`${origin}/?debug=1`);
  await desktop.getByRole('button', { name: /开始冒险/ }).click();
  await playing(desktop);
  await desktop.waitForTimeout(180);
  const ground = await state(desktop);
  await desktop.keyboard.press('Space');
  await desktop.waitForFunction(y => window.__cloudQuest.y < y - 6, ground.y);
  const tapped = await state(desktop);
  await desktop.waitForFunction(() => window.__cloudQuest.onGround, null, { timeout: 2000 });
  await desktop.waitForTimeout(80);
  const holdStart = await state(desktop);
  await desktop.keyboard.down('Space');
  let holdPeak = holdStart.y;
  const holdUntil = Date.now() + 400;
  while (Date.now() < holdUntil) { holdPeak = Math.min(holdPeak, (await state(desktop)).y); await desktop.waitForTimeout(5); }
  await desktop.keyboard.up('Space');
  const tapRise = ground.y - tapped.y, holdRise = holdStart.y - holdPeak;
  if (!(tapRise > 6 && holdRise > tapRise + 40)) throw new Error(`keyboard tap/hold rise tap=${tapRise} hold=${holdRise}`);
  await desktop.waitForFunction(() => window.__cloudQuest.onGround, null, { timeout: 2000 });
  const x0 = (await state(desktop)).x;
  await desktop.keyboard.down('ArrowRight'); await desktop.waitForTimeout(260); await desktop.keyboard.up('ArrowRight');
  const x1 = (await state(desktop)).x;
  if (!(x1 > x0 + 30)) throw new Error(`keyboard movement failed ${x0} → ${x1}`);
  await desktop.keyboard.press('KeyP');
  await desktop.waitForFunction(() => window.__cloudQuest.state === 'paused');
  const frozen = (await state(desktop)).x; await desktop.waitForTimeout(140);
  if ((await state(desktop)).x !== frozen) throw new Error('pause did not freeze world');
  await desktop.getByRole('button', { name: /继续冒险/ }).click(); await playing(desktop);
  await desktop.locator('#soundButton').click();
  if (!(await desktop.evaluate(() => window.__cloudQuest.muted))) throw new Error('sound toggle failed');

  trace('keyboard/pause/mute verified');
  // A no-jump run must actually collide with danger and exhaust lives; no state writes.
  await desktop.getByRole('button', { name: /暂停或继续/ }).click();
  await desktop.getByRole('button', { name: /重新开始/ }).click(); await playing(desktop);
  await desktop.keyboard.down('ArrowRight');
  await desktop.waitForFunction(() => window.__cloudQuest.state === 'failed', null, { timeout: 18000 });
  await desktop.keyboard.up('ArrowRight');
  const failedTitle = await desktop.locator('#overlayTitle').textContent();
  if (!failedTitle.includes('差一点点') || !(await desktop.locator('#overlay').isVisible())) throw new Error('real failure overlay absent');
  if (!(await desktop.evaluate(() => window.__cloudQuest.muted))) throw new Error('mute did not survive restart');
  trace('failure verified');
  await desktop.getByRole('button', { name: /再次挑战/ }).click(); await playing(desktop);
  await desktop.waitForTimeout(150);

  // Read-only game state guides real key events; all collisions, goals and progression are handled by Game.
  let jumpDown = false, heldUntil = 0, lastLives = 3;
  let previousLevel = 0; const clears = [], hud = ['01 / 03 · 向阳草原'];
  const started = Date.now();
  await desktop.keyboard.down('ArrowRight');
  while (Date.now() - started < 100000) {
    const current = await state(desktop);
    if (current.state === 'won' || current.state === 'failed') break;
    if (current.state === 'playing') {
      if (current.lives !== lastLives) { lastLives = current.lives; heldUntil = 0; }
      const [gapStart, gapEnd] = gaps[current.level * 3 + 1];
      const gap = current.x + 86 >= gapStart && current.x + 52 <= gapEnd;
      const now = Date.now();
      if (current.onGround && now >= heldUntil && (gap || current.enemy || current.wall)) heldUntil = now + 500;
      const jump = now < heldUntil;
      if (jump && !jumpDown) { await desktop.keyboard.down('Space'); jumpDown = true; }
      if (!jump && jumpDown) { await desktop.keyboard.up('Space'); jumpDown = false; }
      const label = await desktop.locator('#levelLabel').textContent();
      if (current.level > previousLevel) { clears.push(previousLevel + 1); previousLevel = current.level; }
      if (hud.at(-1) !== label) hud.push(label);
    }
    await desktop.waitForTimeout(2);
  }
  await desktop.keyboard.up('Space'); await desktop.keyboard.up('ArrowRight');
  trace('journey returned', clears);
  const finish = await state(desktop);
  if (finish.state !== 'won' || clears.join() !== '1,2' || hud.join('|') !== ['01 / 03 · 向阳草原', '02 / 03 · 落日沙丘', '03 / 03 · 星光城堡'].join('|')) throw new Error(`real path did not win: ${JSON.stringify({ finish, clears })}`);
  const wonTitle = await desktop.locator('#overlayTitle').textContent();
  if (!wonTitle.includes('三关通关') || !(await desktop.locator('#overlay').isVisible())) throw new Error('win overlay absent');
  const desktopHud = { levels: hud, score: await desktop.locator('#scoreLabel').textContent(), lives: await desktop.locator('#livesLabel').textContent() };
  await desktop.screenshot({ path: '/tmp/cloud-quest-desktop.png', fullPage: true });

  trace('desktop done');
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  watch(mobile);
  await mobile.goto(`${origin}/?debug=1`);
  await mobile.getByRole('button', { name: /开始冒险/ }).click(); await playing(mobile); await mobile.waitForTimeout(180);
  if (!(await mobile.locator('.touch-controls').isVisible())) throw new Error('touch controls hidden');
  const bounds = await mobile.evaluate(() => {
    const rect = selector => { const box = document.querySelector(selector).getBoundingClientRect(); return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, width: box.width, height: box.height }; };
    return { canvas: rect('#gameCanvas'), controls: rect('.touch-controls'), viewport: rect('.viewport-wrap'), card: rect('.game-card'), left: rect('[data-key=left]'), right: rect('[data-key=right]'), jump: rect('[data-key=jump]'), width: innerWidth, height: innerHeight };
  });
  const inside = box => box.x >= 0 && box.y >= 0 && box.right <= bounds.width && box.bottom <= bounds.height;
  if (![bounds.controls, bounds.left, bounds.right, bounds.jump].every(inside)) throw new Error(`touch control outside viewport ${JSON.stringify(bounds)}`);
  if (bounds.controls.y < bounds.canvas.bottom - 0.5 || bounds.controls.y < bounds.viewport.bottom - 0.5) throw new Error(`touch controls overlap canvas ${JSON.stringify(bounds)}`);
  if (bounds.left.right > bounds.jump.x || bounds.right.right > bounds.jump.x) throw new Error('move/jump groups overlap');
  if (![bounds.left, bounds.right, bounds.jump].every(box => box.width >= 44 && box.height >= 44)) throw new Error('touch targets smaller than 44px');
  await mobile.screenshot({ path: '/tmp/cloud-quest-mobile.png', fullPage: true });
  const touchPoint = box => ({ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1, radiusX: 4, radiusY: 4, force: 1 });
  const tapPoint = { ...touchPoint(bounds.jump), id: 2 };
  const touchGround = await state(mobile);
  await mobile.touchscreen.tap(tapPoint.x, tapPoint.y);
  let touchTap = touchGround;
  const tapCheckUntil = Date.now() + 70;
  while (Date.now() < tapCheckUntil) { const now = await state(mobile); if (now.y < touchTap.y) touchTap = now; await mobile.waitForTimeout(4); }
  if (!(touchTap.y < touchGround.y - 6)) throw new Error(`real touch tap did not jump y=${touchTap.y} ground=${touchGround.y}`);
  await mobile.waitForFunction(() => window.__cloudQuest.onGround, null, { timeout: 2000 });
  const cdp = await mobile.context().newCDPSession(mobile);
  const rightPoint = touchPoint(bounds.right);
  const jumpPoint = { ...tapPoint };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [rightPoint] });
  await mobile.waitForTimeout(140);
  const touchedRight = await state(mobile);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [rightPoint, jumpPoint] });
  await mobile.waitForTimeout(100);
  const both = await state(mobile);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await mobile.waitForTimeout(30);
  if (!(touchedRight.x > touchGround.x + 10 && both.x > touchedRight.x + 20 && both.y < touchGround.y - 6)) throw new Error(`multi-touch movement+jump failed ${JSON.stringify({ touchGround, touchedRight, both })}`);
  if (await mobile.evaluate(() => scrollY !== 0)) throw new Error('touch gameplay scrolled page');

  trace('mobile done');
  const offline = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  watch(offline);
  await offline.route('**/*', route => route.request().url().startsWith(origin) || route.request().url().startsWith('data:') ? route.continue() : route.abort());
  await offline.goto(`${origin}/`);
  await offline.getByRole('button', { name: /开始冒险/ }).click();
  await offline.waitForFunction(() => !document.querySelector('#overlay').classList.contains('hidden') ? false : document.querySelector('#statusLabel').textContent.includes('向旗杆进发'));
  await offline.keyboard.down('ArrowRight'); await offline.waitForTimeout(230); await offline.keyboard.down('Space'); await offline.waitForTimeout(70);
  const offlineMarkup = await offline.evaluate(() => ({ title: document.title, status: document.querySelector('#statusLabel').textContent, sound: document.querySelector('#soundButton').textContent }));
  const offlineJumped = offlineMarkup.title.includes('云端冒险') && offlineMarkup.status.includes('向旗杆进发') && offlineMarkup.sound.includes('音效');
  await offline.keyboard.up('ArrowRight');
  if (!offlineJumped || !(await offline.locator('#soundButton').isVisible())) throw new Error('offline page did not initialize');
  if (external.length) throw new Error(`external network requests: ${external.join(', ')}`);
  if (errors.length) throw new Error(errors.join('; '));
  trace('offline done');
  console.log(JSON.stringify({ pass: true, timingMs: { journey: Date.now() - started }, tapRise: +tapRise.toFixed(1), holdRise: +holdRise.toFixed(1), failureTitle: failedTitle, wonTitle, desktopHud, clears, mobile: { canvas: bounds.canvas, controls: bounds.controls, targets: [bounds.left, bounds.right, bounds.jump].map(box => [box.width, box.height]) }, touchTapRise: +(touchGround.y - touchTap.y).toFixed(1), touchX: [+touchGround.x.toFixed(1), +touchedRight.x.toFixed(1), +both.x.toFixed(1)], externalRequests: external.length, errors: errors.length }, null, 2));
} catch (error) { console.log('FAIL on', currentPage?.url(), error.message); process.exitCode = 1; } finally { await browser.close(); server.kill(); }
