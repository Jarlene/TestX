#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS_DIR = join(PROJECT_ROOT, 'public', 'assets');
const IMAGES_DIR = join(ASSETS_DIR, 'images');
const AUDIO_DIR = join(ASSETS_DIR, 'audio');

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgDoc(width, height, body) {
  return [
    `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`,
    body,
    '</svg>',
    '',
  ].join('\n');
}

const IMAGE_ASSETS = [
  {
    key: 'ui.logo',
    phase: 'first',
    name: 'ui-logo.svg',
    content: svgDoc(
      256,
      64,
      [
        '  <rect width="256" height="64" rx="16" fill="#1f6feb"/>',
        '  <circle cx="36" cy="32" r="16" fill="#e63946"/>',
        '  <circle cx="60" cy="32" r="12" fill="#ffd166"/>',
        '  <text x="88" y="39" font-family="sans-serif" font-size="20" fill="#ffffff">SLINGSHOT BIRDS</text>',
      ].join('\n'),
    ),
  },
  {
    key: 'ui.icon.star',
    phase: 'first',
    name: 'ui-icon-star.svg',
    content: svgDoc(
      64,
      64,
      [
        '  <rect width="64" height="64" rx="16" fill="#1d3557"/>',
        '  <polygon points="32,10 38,26 55,26 41,36 46,53 32,43 18,53 23,36 9,26 26,26" fill="#ffd166"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'ui.icon.lock',
    phase: 'first',
    name: 'ui-icon-lock.svg',
    content: svgDoc(
      64,
      64,
      [
        '  <rect width="64" height="64" rx="16" fill="#1d3557"/>',
        '  <path d="M22 30 L22 22 A10 10 0 0 1 42 22 L42 30" fill="none" stroke="#e5e7eb" stroke-width="6"/>',
        '  <rect x="17" y="28" width="30" height="24" rx="6" fill="#e5e7eb"/>',
        '  <circle cx="32" cy="39" r="4" fill="#1d3557"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'ui.icon.pause',
    phase: 'first',
    name: 'ui-icon-pause.svg',
    content: svgDoc(
      64,
      64,
      [
        '  <rect width="64" height="64" rx="16" fill="#1d3557"/>',
        '  <rect x="20" y="18" width="8" height="28" rx="2" fill="#e5e7eb"/>',
        '  <rect x="36" y="18" width="8" height="28" rx="2" fill="#e5e7eb"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'ui.icon.fullscreen',
    phase: 'first',
    name: 'ui-icon-fullscreen.svg',
    content: svgDoc(
      64,
      64,
      [
        '  <rect width="64" height="64" rx="16" fill="#1d3557"/>',
        '  <path d="M16 26 L16 16 L26 16 M38 16 L48 16 L48 26 M48 38 L48 48 L38 48 M26 48 L16 48 L16 38" fill="none" stroke="#e5e7eb" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'world.background',
    phase: 'first',
    name: 'world-background.svg',
    content: svgDoc(
      800,
      450,
      [
        '  <defs>',
        '    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">',
        '      <stop offset="0" stop-color="#8ecae6"/>',
        '      <stop offset="1" stop-color="#e0f4ff"/>',
        '    </linearGradient>',
        '  </defs>',
        '  <rect width="800" height="450" fill="url(#sky)"/>',
        '  <circle cx="660" cy="90" r="46" fill="#ffd166"/>',
        '  <ellipse cx="170" cy="110" rx="70" ry="24" fill="#ffffff" opacity="0.8"/>',
        '  <ellipse cx="220" cy="98" rx="46" ry="20" fill="#ffffff" opacity="0.8"/>',
        '  <path d="M0 360 Q160 280 320 350 T640 330 L800 360 L800 450 L0 450 Z" fill="#95d5b2"/>',
        '  <path d="M0 400 Q200 340 420 390 T800 380 L800 450 L0 450 Z" fill="#74c69d"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'world.slingshot',
    phase: 'first',
    name: 'world-slingshot.svg',
    content: svgDoc(
      120,
      160,
      [
        '  <path d="M60 150 L60 82" stroke="#7f5539" stroke-width="14" stroke-linecap="round"/>',
        '  <path d="M60 86 L32 26" stroke="#7f5539" stroke-width="12" stroke-linecap="round"/>',
        '  <path d="M60 86 L88 26" stroke="#7f5539" stroke-width="12" stroke-linecap="round"/>',
        '  <path d="M32 28 L60 70 L88 28" fill="none" stroke="#3d2b1f" stroke-width="3"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'world.ground',
    phase: 'first',
    name: 'world-ground.svg',
    content: svgDoc(
      800,
      120,
      [
        '  <rect width="800" height="40" fill="#52b788"/>',
        '  <rect y="40" width="800" height="80" fill="#7f5539"/>',
        '  <path d="M0 40 L20 24 L40 40 L60 22 L80 40 L100 26 L120 40 L140 24 L160 40 L180 22 L200 40 L220 26 L240 40 L260 24 L280 40 L300 22 L320 40 L340 26 L360 40 L380 24 L400 40 L420 22 L440 40 L460 26 L480 40 L500 24 L520 40 L540 22 L560 40 L580 26 L600 40 L620 24 L640 40 L660 22 L680 40 L700 26 L720 40 L740 24 L760 40 L780 22 L800 40 Z" fill="#40916c"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'bird.red',
    phase: 'first',
    name: 'bird-red.svg',
    content: svgDoc(
      96,
      96,
      [
        '  <circle cx="48" cy="50" r="38" fill="#e63946"/>',
        '  <ellipse cx="48" cy="72" rx="22" ry="14" fill="#f4a3a8"/>',
        '  <circle cx="36" cy="42" r="9" fill="#ffffff"/>',
        '  <circle cx="60" cy="42" r="9" fill="#ffffff"/>',
        '  <circle cx="38" cy="43" r="4" fill="#22223b"/>',
        '  <circle cx="62" cy="43" r="4" fill="#22223b"/>',
        '  <polygon points="48,50 62,57 48,64" fill="#f77f00"/>',
        '  <path d="M42 16 L44 4 M54 16 L56 4" stroke="#22223b" stroke-width="4" stroke-linecap="round"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'bird.chuck',
    phase: 'first',
    name: 'bird-chuck.svg',
    content: svgDoc(
      96,
      96,
      [
        '  <polygon points="48,10 92,84 4,84" fill="#ffd166"/>',
        '  <circle cx="38" cy="54" r="8" fill="#ffffff"/>',
        '  <circle cx="62" cy="54" r="8" fill="#ffffff"/>',
        '  <circle cx="40" cy="55" r="3.5" fill="#22223b"/>',
        '  <circle cx="64" cy="55" r="3.5" fill="#22223b"/>',
        '  <polygon points="48,62 60,70 48,76 36,70" fill="#f77f00"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'bird.blues',
    phase: 'first',
    name: 'bird-blues.svg',
    content: svgDoc(
      96,
      96,
      [
        '  <circle cx="26" cy="58" r="18" fill="#3a86ff"/>',
        '  <circle cx="48" cy="46" r="20" fill="#4ea8de"/>',
        '  <circle cx="72" cy="62" r="17" fill="#3a86ff"/>',
        '  <circle cx="43" cy="44" r="4" fill="#ffffff"/>',
        '  <circle cx="55" cy="44" r="4" fill="#ffffff"/>',
        '  <circle cx="44" cy="45" r="1.8" fill="#22223b"/>',
        '  <circle cx="56" cy="45" r="1.8" fill="#22223b"/>',
        '  <polygon points="49,50 57,55 49,60" fill="#f77f00"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'bird.bomb',
    phase: 'first',
    name: 'bird-bomb.svg',
    content: svgDoc(
      96,
      96,
      [
        '  <circle cx="48" cy="54" r="36" fill="#22223b"/>',
        '  <path d="M60 22 Q72 10 82 18" fill="none" stroke="#7f5539" stroke-width="4" stroke-linecap="round"/>',
        '  <circle cx="84" cy="16" r="6" fill="#f77f00"/>',
        '  <circle cx="38" cy="46" r="8" fill="#ffffff"/>',
        '  <circle cx="60" cy="46" r="8" fill="#ffffff"/>',
        '  <circle cx="40" cy="47" r="3.5" fill="#111111"/>',
        '  <circle cx="62" cy="47" r="3.5" fill="#111111"/>',
        '  <polygon points="48,54 60,60 48,66" fill="#f77f00"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'pig.small',
    phase: 'first',
    name: 'pig-small.svg',
    content: svgDoc(
      96,
      96,
      [
        '  <circle cx="48" cy="52" r="34" fill="#8ac926"/>',
        '  <circle cx="26" cy="22" r="10" fill="#8ac926"/>',
        '  <circle cx="70" cy="22" r="10" fill="#8ac926"/>',
        '  <circle cx="37" cy="46" r="8" fill="#ffffff"/>',
        '  <circle cx="59" cy="46" r="8" fill="#ffffff"/>',
        '  <circle cx="39" cy="47" r="3.5" fill="#22223b"/>',
        '  <circle cx="61" cy="47" r="3.5" fill="#22223b"/>',
        '  <ellipse cx="48" cy="62" rx="14" ry="10" fill="#6a994e"/>',
        '  <circle cx="43" cy="62" r="2.5" fill="#22223b"/>',
        '  <circle cx="53" cy="62" r="2.5" fill="#22223b"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'pig.big',
    phase: 'first',
    name: 'pig-big.svg',
    content: svgDoc(
      128,
      128,
      [
        '  <circle cx="64" cy="70" r="50" fill="#8ac926"/>',
        '  <circle cx="34" cy="30" r="14" fill="#8ac926"/>',
        '  <circle cx="94" cy="30" r="14" fill="#8ac926"/>',
        '  <circle cx="48" cy="62" r="11" fill="#ffffff"/>',
        '  <circle cx="80" cy="62" r="11" fill="#ffffff"/>',
        '  <circle cx="50" cy="63" r="5" fill="#22223b"/>',
        '  <circle cx="82" cy="63" r="5" fill="#22223b"/>',
        '  <ellipse cx="64" cy="86" rx="19" ry="13" fill="#6a994e"/>',
        '  <circle cx="57" cy="86" r="3.5" fill="#22223b"/>',
        '  <circle cx="71" cy="86" r="3.5" fill="#22223b"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'block.glass',
    phase: 'first',
    name: 'block-glass.svg',
    content: svgDoc(
      128,
      64,
      [
        '  <rect x="4" y="4" width="120" height="56" rx="6" fill="#a8dadc" opacity="0.7"/>',
        '  <rect x="4" y="4" width="120" height="56" rx="6" fill="none" stroke="#457b9d" stroke-width="4"/>',
        '  <path d="M18 14 L44 14 L18 42 Z" fill="#ffffff" opacity="0.6"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'block.wood',
    phase: 'first',
    name: 'block-wood.svg',
    content: svgDoc(
      128,
      64,
      [
        '  <rect x="4" y="4" width="120" height="56" rx="6" fill="#b08968"/>',
        '  <rect x="4" y="4" width="120" height="56" rx="6" fill="none" stroke="#7f5539" stroke-width="4"/>',
        '  <path d="M16 20 L112 20 M16 32 L112 32 M16 44 L112 44" stroke="#7f5539" stroke-width="3"/>',
      ].join('\n'),
    ),
  },
  {
    key: 'block.stone',
    phase: 'first',
    name: 'block-stone.svg',
    content: svgDoc(
      128,
      64,
      [
        '  <rect x="4" y="4" width="120" height="56" rx="6" fill="#adb5bd"/>',
        '  <rect x="4" y="4" width="120" height="56" rx="6" fill="none" stroke="#6c757d" stroke-width="4"/>',
        '  <path d="M24 16 L44 30 L36 48 M84 16 L100 34" fill="none" stroke="#6c757d" stroke-width="4" stroke-linecap="round"/>',
      ].join('\n'),
    ),
  },
];

const SFX_ASSETS = [
  { key: 'sfx.launch', phase: 'first', name: 'sfx-launch.wav', frequency: 620, duration: 0.22 },
  {
    key: 'sfx.collision',
    phase: 'first',
    name: 'sfx-collision.wav',
    frequency: 180,
    duration: 0.18,
  },
  {
    key: 'sfx.blockDestroy',
    phase: 'first',
    name: 'sfx-blockDestroy.wav',
    frequency: 240,
    duration: 0.25,
  },
  {
    key: 'sfx.pigDefeat',
    phase: 'first',
    name: 'sfx-pigDefeat.wav',
    frequency: 500,
    duration: 0.3,
  },
  { key: 'sfx.skill', phase: 'first', name: 'sfx-skill.wav', frequency: 880, duration: 0.28 },
  { key: 'sfx.button', phase: 'first', name: 'sfx-button.wav', frequency: 660, duration: 0.12 },
  { key: 'sfx.result', phase: 'first', name: 'sfx-result.wav', frequency: 440, duration: 0.35 },
  { key: 'sfx.star', phase: 'first', name: 'sfx-star.wav', frequency: 1040, duration: 0.2 },
];

const BGM_ASSETS = [
  { key: 'audio.bgm.menu', phase: 'first', name: 'audio-bgm-menu.mp3', frames: 24 },
  { key: 'audio.bgm.level', phase: 'chapter1', name: 'audio-bgm-level.mp3', frames: 32 },
];

function buildWav(frequency, duration) {
  const sampleRate = 8000;
  const sampleCount = Math.max(1, Math.round(sampleRate * duration));
  const buffer = Buffer.alloc(44 + sampleCount);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + sampleCount, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(sampleCount, 40);

  for (let index = 0; index < sampleCount; index += 1) {
    const envelope = 1 - index / sampleCount;
    const wave = Math.sin((2 * Math.PI * frequency * index) / sampleRate);
    const value = 128 + Math.round(90 * envelope * wave);
    buffer.writeUInt8(Math.min(255, Math.max(0, value)), 44 + index);
  }
  return buffer;
}

function buildMp3(frameCount) {
  const FRAME_LENGTH = 417;
  const buffer = Buffer.alloc(FRAME_LENGTH * frameCount);
  for (let frame = 0; frame < frameCount; frame += 1) {
    const offset = frame * FRAME_LENGTH;
    buffer[offset] = 0xff;
    buffer[offset + 1] = 0xfb;
    buffer[offset + 2] = 0x90;
    buffer[offset + 3] = 0x00;
  }
  return buffer;
}

function writeAsset(subDir, name, content) {
  const absolutePath = join(subDir, name);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content);
  return Buffer.byteLength(content);
}

function displayWidth(text) {
  let width = 0;
  for (const char of text) {
    width += /[⺀-鿿　-〿＀-￯]/.test(char) ? 2 : 1;
  }
  return width;
}

function formatMarkdownRow(cells, widths) {
  return `| ${cells
    .map((cell, index) => cell + ' '.repeat(widths[index] - displayWidth(cell)))
    .join(' | ')} |`;
}

function buildLicensesMarkdown(entries) {
  const header = ['key', '文件', '类型', '作者/来源', '许可', '生成方式'];
  const rows = entries.map((entry) => [
    entry.key,
    entry.path,
    entry.type,
    '项目原创',
    'CC0',
    'scripts/generate-assets.mjs',
  ]);
  const widths = header.map((title, index) =>
    Math.max(displayWidth(title), ...rows.map((row) => displayWidth(row[index] ?? ''))),
  );
  return [
    '# 资源授权记录',
    '',
    '本项目全部图片与音频资源均由 `scripts/generate-assets.mjs` 程序化生成，属于项目原创内容，采用 CC0 1.0 公共领域贡献许可，不包含任何第三方版权素材。',
    '',
    formatMarkdownRow(header, widths),
    `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`,
    ...rows.map((row) => formatMarkdownRow(row, widths)),
    '',
  ].join('\n');
}

function main() {
  mkdirSync(IMAGES_DIR, { recursive: true });
  mkdirSync(AUDIO_DIR, { recursive: true });

  const manifest = [];

  for (const asset of IMAGE_ASSETS) {
    const assetPath = `assets/images/${asset.name}`;
    const bytes = writeAsset(IMAGES_DIR, asset.name, asset.content);
    manifest.push({ key: asset.key, path: assetPath, type: 'image', phase: asset.phase, bytes });
  }

  for (const asset of SFX_ASSETS) {
    const assetPath = `assets/audio/${asset.name}`;
    const bytes = writeAsset(AUDIO_DIR, asset.name, buildWav(asset.frequency, asset.duration));
    manifest.push({ key: asset.key, path: assetPath, type: 'audio', phase: asset.phase, bytes });
  }

  for (const asset of BGM_ASSETS) {
    const assetPath = `assets/audio/${asset.name}`;
    const bytes = writeAsset(AUDIO_DIR, asset.name, buildMp3(asset.frames));
    manifest.push({ key: asset.key, path: assetPath, type: 'audio', phase: asset.phase, bytes });
  }

  writeFileSync(
    join(ASSETS_DIR, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(join(ASSETS_DIR, 'LICENSES.md'), buildLicensesMarkdown(manifest), 'utf8');

  console.log(`[generate-assets] 已生成 ${manifest.length} 个资源与 manifest.json、LICENSES.md`);
}

main();
