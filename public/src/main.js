import { Game } from './game.js';
import { GameAudio } from './audio.js';
import { Renderer } from './renderer.js';
import { createInput } from './input.js';

const game = new Game();
const canvas = document.getElementById('gameCanvas');
const overlay = document.getElementById('overlay');
const overlayEyebrow = document.getElementById('overlayEyebrow');
const overlayTitle = document.getElementById('overlayTitle');
const overlayText = document.getElementById('overlayText');
const primaryButton = document.getElementById('primaryButton');
const secondaryButton = document.getElementById('secondaryButton');
const levelLabel = document.getElementById('levelLabel');
const scoreLabel = document.getElementById('scoreLabel');
const livesLabel = document.getElementById('livesLabel');
const comboLabel = document.getElementById('comboLabel');
const statusLabel = document.getElementById('statusLabel');
const toast = document.getElementById('toast');
const soundButton = document.getElementById('soundButton');
const pauseButton = document.getElementById('pauseButton');
const renderer = new Renderer(canvas);
const audio = new GameAudio();
let toastTimer = 0;
let lastTime = performance.now();
let lastHud = '';
if (new URLSearchParams(location.search).has('debug')) window.__cloudQuest = game;

function showOverlay(eyebrow, title, text, primary, secondary = '') {
  overlayEyebrow.textContent = eyebrow;
  overlayTitle.textContent = title;
  overlayText.textContent = text;
  primaryButton.textContent = primary;
  secondaryButton.textContent = secondary || '重新开始';
  secondaryButton.hidden = !secondary;
  overlay.classList.remove('hidden');
}
function hideOverlay() { overlay.classList.add('hidden'); }
function notify(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 1200);
}
function syncOverlay() {
  if (game.state === 'menu') {
    showOverlay('CLOUD QUEST · 01', '云端冒险', '三片天空，一场冒险。越过山丘，去往星光城堡。', '开始冒险');
    statusLabel.textContent = '准备出发'; pauseButton.disabled = true;
  } else if (game.state === 'paused') {
    showOverlay('PAUSED', '暂停片刻', `${game.notice}。准备好后，从这一刻继续。`, '继续冒险', '重新开始');
    statusLabel.textContent = '已暂停'; pauseButton.disabled = false;
  } else if (game.state === 'failed') {
    showOverlay('GAME OVER', '差一点点！', `本次得分 ${String(game.score).padStart(6, '0')}，再来一次一定可以。`, '再次挑战');
    statusLabel.textContent = '旅程暂歇'; pauseButton.disabled = true;
  } else if (game.state === 'won') {
    showOverlay('JOURNEY COMPLETE', '三关通关！', `星光为你亮起。本次得分 ${String(game.score).padStart(6, '0')} · 最佳 ${String(game.best).padStart(6, '0')}`, '再玩一次');
    statusLabel.textContent = '旅程完整'; pauseButton.disabled = true;
  } else {
    hideOverlay(); statusLabel.textContent = `${game.level.name} · 向旗杆进发`; pauseButton.disabled = false;
  }
  pauseButton.textContent = game.state === 'paused' ? '▶ 继续' : 'Ⅱ 暂停';
  soundButton.textContent = game.muted ? '♪ 音效：关' : '♪ 音效：开';
  soundButton.setAttribute('aria-pressed', String(game.muted));
  soundButton.setAttribute('aria-label', game.muted ? '开启音效' : '关闭音效');
}
function syncHud() {
  const current = { level: game.levelIndex, name: game.level.name, score: game.score, lives: game.lives, multiplier: game.level.multiplier, x: game.x };
  const signature = JSON.stringify(current);
  if (signature === lastHud) return;
  lastHud = signature;
  levelLabel.textContent = `0${game.levelIndex + 1} / 0${game.levels.length} · ${game.level.name}`;
  scoreLabel.textContent = String(game.score).padStart(6, '0');
  livesLabel.textContent = Array.from({ length: 3 }, (_, index) => index < game.lives ? '♥' : '♡').join(' ');
  comboLabel.textContent = `×${current.multiplier}`;
}

function startGame() { audio.unlock(); audio.play('start'); game.start(); syncOverlay(); }
function restartGame() { audio.unlock(); game.restart(); syncOverlay(); }
function togglePause() {
  if (game.state === 'playing') { game.pause(); audio.setMusic(false); syncOverlay(); }
  else if (game.state === 'paused') { audio.unlock(); game.resume(); audio.setMusic(!game.muted, game.levelIndex === 2 ? 'night' : game.levelIndex === 1 ? 'sunset' : 'day'); syncOverlay(); }
}
function toggleSound() {
  game.setMuted(!game.muted);
  audio.setMusic(!game.muted && game.state === 'playing', game.levelIndex === 2 ? 'night' : game.levelIndex === 1 ? 'sunset' : 'day');
  syncOverlay();
}

const input = createInput(window, document.querySelector('.game-card'));
primaryButton.addEventListener('click', () => { if (game.state === 'playing') return; game.state === 'paused' ? togglePause() : startGame(); });
secondaryButton.addEventListener('click', restartGame);
pauseButton.addEventListener('click', togglePause);
soundButton.addEventListener('click', toggleSound);
window.addEventListener('game-toggle-pause', togglePause);
window.addEventListener('game-toggle-sound', toggleSound);
window.addEventListener('game-blur', () => { if (game.state === 'playing') game.notifyReturn(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (game.state === 'playing') game.notifyReturn(); }
  else if (game.state === 'paused' && game.notice.startsWith('欢迎回来')) syncOverlay();
});

game.onEvent = (type) => {
  syncOverlay();
  if (type !== 'start' && type !== 'jump' && type !== 'checkpoint') audio.play(type);
  if (type === 'checkpoint') notify('检查点已保存');
  if (type === 'clear' && game.state === 'playing') notify(`${game.level.name} · 出发！`);
  if (type === 'won') notify('三关通关 · 星光为你亮起');
};
syncOverlay();
function frame(now) {
  const delta = Math.min((now - lastTime) / 1000, .1);
  lastTime = now;
  const keys = { ...input.keys, jumpPressed: input.consumeJump() };
  game.tick(delta, keys);
  renderer.draw(game, delta);
  syncHud();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
