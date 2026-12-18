/**
 * Repeatable real-browser smoke check over the built production bundle.
 * It exercises the real Chromium DOM/CSS/AudioContext host; it does not claim
 * audible output, physical audio-device evidence or independent review.
 *
 * Usage: npm run build && node scripts/browser-smoke.mjs [projectRoot]
 * Browser selection: BROWSER_EXECUTABLE, then a local Playwright cache, then Edge.
 */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(process.argv[2] ?? process.cwd());
const require = createRequire(path.join(root, 'package.json'));
const { chromium } = require('playwright');
function cachedPlaywrightChrome() {
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (!fs.existsSync(base)) return undefined;
  for (const entry of fs.readdirSync(base)) {
    if (!entry.startsWith('chromium-')) continue;
    const candidate = path.join(base, entry, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}
const candidates = [
  process.env.BROWSER_EXECUTABLE,
  cachedPlaywrightChrome(),
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const executablePath = candidates.find(candidate => fs.existsSync(candidate));
const mime = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' };
const dist = path.join(root, 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/index.html missing; run npm run build first');
  process.exit(1);
}
const srv = createServer((req, res) => {
  const rel = new URL(req.url, 'http://x').pathname;
  const file = rel === '/' ? path.join(dist, 'index.html') : path.join(dist, rel);
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end(); return;
  }
  res.writeHead(200, { 'content-type': mime[file.split('.').pop()] ?? 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});
await new Promise(resolve => srv.listen(4321, '127.0.0.1', resolve));
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  if (!ok) throw new Error(`browser smoke failed: ${name} ${detail}`);
};
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:4321/');
  await page.waitForTimeout(350);

  const desktop = await page.evaluate(() => {
    const column = document.querySelector('.app-column')?.getBoundingClientRect();
    const sidebar = document.querySelector('.sidebar')?.getBoundingClientRect();
    return {
      columnX: column?.x ?? -1, columnWidth: column?.width ?? 0,
      sidebarRight: sidebar?.right ?? -1,
      scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
    };
  });
  check('desktop layout: content column starts beside sidebar',
    desktop.columnX >= desktop.sidebarRight && desktop.columnWidth > 600, JSON.stringify(desktop));
  check('desktop layout: no horizontal overflow', desktop.scrollWidth <= desktop.innerWidth, JSON.stringify(desktop));

  await page.getByRole('button', { name: '播放 Golden Hour', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.dock-readout')?.textContent?.includes('正在播放'), null, { timeout: 4000 });
  const playingLabel = await page.locator('button[data-listen="golden-hour"]').first().getAttribute('aria-pressed');
  check('playback start reaches visible playing state', playingLabel === 'true', String(playingLabel));
  await page.getByRole('button', { name: '暂停播放', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.dock-readout')?.textContent?.includes('已暂停'), null, { timeout: 4000 });
  check('playback pause reaches visible paused state', true);

  await page.locator('button[data-listen="blue-hour"]').first().click();
  await page.waitForFunction(() => document.querySelector('.now-title')?.textContent?.includes('Blue Hour'), null, { timeout: 4000 });
  check('switching track while playing updates the visible dock', true);

  await page.getByRole('searchbox', { name: '搜索音乐' }).fill('Golden Hour');
  await page.getByRole('searchbox', { name: '搜索音乐' }).press('Enter');
  await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('搜索「Golden Hour」'), null, { timeout: 4000 });
  check('search submits to the results route', (await page.evaluate(() => window.location.hash)).startsWith('#/results/Golden'));

  await page.goto('http://127.0.0.1:4321/#/discover');
  await page.waitForTimeout(250);
  await page.locator('[aria-label="收藏 Golden Hour"]').first().click();
  await page.waitForFunction(() => document.querySelector('[aria-label="取消收藏 Golden Hour"]')?.getAttribute('aria-pressed') === 'true', null, { timeout: 4000 });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('echo-music:v1') ?? '{}').songs ?? []);
  check('favorite updates visible control and local storage', stored.includes('golden-hour'), JSON.stringify(stored));
  await page.reload();
  await page.waitForTimeout(250);
  check('favorite survives reload', await page.locator('[aria-label="取消收藏 Golden Hour"]').count() > 0);

  const mobile = await context.newPage();
  mobile.on('pageerror', error => errors.push(`mobile:${error.message}`));
  await mobile.setViewportSize({ width: 375, height: 812 });
  await mobile.goto('http://127.0.0.1:4321/');
  await mobile.waitForTimeout(300);
  const mobileMetrics = await mobile.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
  }));
  check('mobile 375x812: no horizontal overflow', mobileMetrics.scrollWidth <= mobileMetrics.innerWidth, JSON.stringify(mobileMetrics));
  await mobile.getByLabel('打开导航').click();
  await mobile.waitForTimeout(200);
  check('mobile navigation opens', await mobile.locator('.sidebar.open').count() === 1);
  await mobile.locator('.mobile-scrim').click({ position: { x: 320, y: 400 } });
  await mobile.waitForTimeout(200);
  check('mobile navigation closes', await mobile.locator('.sidebar.open').count() === 0);

  check('no browser page or console errors', errors.length === 0, JSON.stringify(errors));
  console.log(JSON.stringify({ ok: true, browser: executablePath ?? 'playwright-default', results }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: String(error), results, errors }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
  srv.close();
}
