import { mkdir, cp, rm, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url); const publicDir = new URL('public/', root); const srcDir = new URL('src/', root); const dist = new URL('dist/', root);
await rm(dist, { recursive: true, force: true }); await mkdir(dist, { recursive: true });
for (const file of ['index.html', 'style.css']) await cp(new URL(file, publicDir), new URL(file, dist));
await writeFile(new URL('version.txt', dist), '1.0.0\n');
await mkdir(new URL('src/', dist), { recursive: true });
for (const file of ['game.js', 'levels.js', 'audio.js', 'renderer.js', 'input.js', 'main.js']) await cp(new URL(file, publicDir + 'src/'), new URL(file, dist + 'src/'));
console.log('Built dist/ from public/ and src/');
