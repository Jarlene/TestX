#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const SOURCE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;

const ALLOWED_TARGETS = {
  core: ['core'],
  i18n: ['core', 'i18n'],
  platform: ['core', 'platform'],
  data: ['core', 'data'],
  physics: ['core', 'physics'],
  save: ['core', 'platform', 'save'],
  render: ['core', 'render'],
  audio: ['core', 'audio'],
  input: ['core', 'input'],
  ui: ['core', 'i18n', 'ui'],
  app: [
    'core',
    'i18n',
    'platform',
    'data',
    'physics',
    'save',
    'render',
    'audio',
    'input',
    'ui',
    'app',
  ],
};

const SPECIFIER_PATTERN = /\b(?:from|import)\s*(?:\(\s*)?["']([^"']+)["']/g;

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
    } else if (entry.isFile() && SOURCE_EXT.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function layerOf(relPath) {
  if (!relPath.startsWith('src/')) {
    return null;
  }
  const parts = relPath.slice(4).split('/');
  if (parts.length === 1) {
    return Object.hasOwn(ALLOWED_TARGETS, parts[0]) ? parts[0] : null;
  }
  return parts[0];
}

function resolveRelative(fromRelPath, specifier) {
  const dir = fromRelPath.split('/').slice(0, -1).join('/');
  const raw = specifier.startsWith('/') ? specifier.slice(1) : `${dir}/${specifier}`;
  const output = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..') {
      output.pop();
      continue;
    }
    output.push(part);
  }
  return output.join('/');
}

function extractSpecifiers(source) {
  const specifiers = [];
  for (const match of source.matchAll(SPECIFIER_PATTERN)) {
    const specifier = match[1];
    if (specifier && !specifiers.includes(specifier)) {
      specifiers.push(specifier);
    }
  }
  return specifiers;
}

function main() {
  const files = walkFiles(SRC);
  const violations = [];

  for (const file of files) {
    const relPath = relative(ROOT, file).split(sep).join('/');
    const fromLayer = layerOf(relPath);
    const source = readFileSync(file, 'utf8');

    for (const rawSpecifier of extractSpecifiers(source)) {
      const specifier = rawSpecifier.replace(/[?#].*$/, '');
      if (specifier.startsWith('.') || specifier.startsWith('/')) {
        const targetPath = resolveRelative(relPath, specifier);
        const toLayer = layerOf(targetPath);
        if (toLayer === null) {
          if (fromLayer !== null) {
            violations.push(
              `${relPath} -> ${rawSpecifier}（${fromLayer} 层禁止导入 src 层结构之外的路径）`,
            );
          }
          continue;
        }
        if (fromLayer === null) {
          continue;
        }
        const allowed = ALLOWED_TARGETS[fromLayer];
        if (allowed && !allowed.includes(toLayer)) {
          violations.push(`${relPath} -> ${rawSpecifier}（${fromLayer} 层禁止依赖 ${toLayer} 层）`);
        }
      } else if (fromLayer === 'core') {
        violations.push(`${relPath} -> ${rawSpecifier}（core 层禁止导入外部依赖）`);
      }
    }
  }

  if (violations.length > 0) {
    for (const message of violations) {
      console.error(`[check-imports] 违规 import: ${message}`);
    }
    process.exit(1);
  }
  console.log(`[check-imports] 分层导入检查通过（${files.length} 个文件）`);
}

main();
