#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const SCAN_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs|json|html|css)$/;
const CJK_PATTERN = /[㐀-䶿一-鿿豈-﫿]/;

function walkFiles(dir) {
  if (!existsSync(dir)) {
    return [];
  }
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath));
    } else if (entry.isFile() && SCAN_EXT.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function isExcluded(relPath) {
  return relPath.startsWith('src/i18n/') || relPath.startsWith('src/data/levels/');
}

function findCjkLines(source) {
  const hits = [];
  let state = 'code';
  let line = 1;
  let lastHitLine = -1;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];

    if (char === '\n') {
      line += 1;
      if (state === 'lineComment') {
        state = 'code';
      }
      continue;
    }

    if (state === 'lineComment') {
      continue;
    }

    if (state === 'htmlComment') {
      if (char === '-' && next === '-' && source[index + 2] === '>') {
        state = 'code';
        index += 2;
      }
      continue;
    }

    if (state === 'blockComment') {
      if (char === '*' && next === '/') {
        state = 'code';
        index += 1;
      }
      continue;
    }

    if (state === 'single' || state === 'double' || state === 'template') {
      if (char === '\\') {
        index += 1;
        continue;
      }
      const quote = state === 'single' ? "'" : state === 'double' ? '"' : '`';
      if (char === quote) {
        state = 'code';
        continue;
      }
      if (CJK_PATTERN.test(char ?? '') && lastHitLine !== line) {
        hits.push(line);
        lastHitLine = line;
      }
      continue;
    }

    if (char === '/' && next === '/') {
      state = 'lineComment';
      index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      state = 'blockComment';
      index += 1;
      continue;
    }
    if (char === '<' && next === '!' && source[index + 2] === '-' && source[index + 3] === '-') {
      state = 'htmlComment';
      index += 3;
      continue;
    }
    if (char === "'") {
      state = 'single';
      continue;
    }
    if (char === '"') {
      state = 'double';
      continue;
    }
    if (char === '`') {
      state = 'template';
      continue;
    }
    if (CJK_PATTERN.test(char ?? '') && lastHitLine !== line) {
      hits.push(line);
      lastHitLine = line;
    }
  }

  return hits;
}

function main() {
  const files = walkFiles(SRC).filter(
    (file) => !isExcluded(relative(ROOT, file).split(sep).join('/')),
  );
  const violations = [];

  for (const file of files) {
    const relPath = relative(ROOT, file).split(sep).join('/');
    const source = readFileSync(file, 'utf8');
    const lines = source.split(/\r?\n/);
    for (const line of findCjkLines(source)) {
      const snippet = (lines[line - 1] ?? '').trim();
      violations.push(`${relPath}:${line}: 硬编码中文: ${snippet}`);
    }
  }

  if (violations.length > 0) {
    for (const message of violations) {
      console.error(`[check-i18n] ${message}`);
    }
    process.exit(1);
  }
  console.log(`[check-i18n] 未发现硬编码中文（${files.length} 个文件）`);
}

main();
