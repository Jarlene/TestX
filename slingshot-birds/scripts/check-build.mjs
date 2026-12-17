#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const INDEX_HTML = join(DIST, 'index.html');
const MANIFEST_PATH = join(DIST, 'assets', 'manifest.json');
const LICENSES_PATH = join(DIST, 'assets', 'LICENSES.md');
const BUILD_SIZE_REPORT_PATH = join(ROOT, 'reports', 'build-size.json');

const EXACT_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'";
const FIRST_SCREEN_GZIP_BUDGET = 3 * 1024 * 1024;
const TOTAL_GZIP_BUDGET = 10 * 1024 * 1024;

const FORBIDDEN_JS_PATTERNS = [
  { label: 'eval(', pattern: /\beval\s*\(/ },
  { label: 'new Function(', pattern: /\bnew\s+Function\s*\(/ },
  { label: '__SLINGSHOT_TEST__', pattern: /__SLINGSHOT_TEST__/ },
];

const errors = [];

function toRel(file) {
  return relative(ROOT, file).split(sep).join('/');
}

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
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

function gzipSize(file) {
  return gzipSync(readFileSync(file)).length;
}

function checkCsp(html) {
  const metaMatch = /<meta\b[^>]*\bhttp-equiv\s*=\s*["']Content-Security-Policy["'][^>]*>/i.exec(
    html,
  );
  if (!metaMatch) {
    errors.push('dist/index.html 缺少 Content-Security-Policy (CSP) meta 标签');
    return;
  }
  const tag = metaMatch[0];
  const contentMatch =
    /\bcontent\s*=\s*"([^"]*)"/i.exec(tag) ?? /\bcontent\s*=\s*'([^']*)'/i.exec(tag);
  if (!contentMatch) {
    errors.push('CSP meta 标签缺少 content 属性');
    return;
  }
  const actual = contentMatch[1] ?? '';
  if (actual !== EXACT_CSP) {
    errors.push(`CSP 与精确字符串不一致\n  期望: ${EXACT_CSP}\n  实际: ${actual}`);
  }
}

function loadManifest() {
  if (!existsSync(MANIFEST_PATH)) {
    errors.push('缺少 dist/assets/manifest.json');
    return [];
  }
  try {
    const parsed = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
    if (!Array.isArray(parsed)) {
      errors.push('dist/assets/manifest.json 必须是数组');
      return [];
    }
    return parsed;
  } catch (error) {
    errors.push(
      `无法解析 dist/assets/manifest.json: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
}

function collectFirstScreenFiles(html, manifest) {
  const files = new Set();
  if (existsSync(INDEX_HTML)) {
    files.add(INDEX_HTML);
  }
  if (html !== null) {
    for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
      const ref = match[1] ?? '';
      if (!/\.(?:js|css)(?:[?#].*)?$/i.test(ref)) {
        continue;
      }
      if (/^(?:[a-z]+:)?\/\//i.test(ref)) {
        continue;
      }
      const cleanRef = ref.replace(/[?#].*$/, '').replace(/^\.?\//, '');
      const resolved = join(DIST, cleanRef);
      if (existsSync(resolved)) {
        files.add(resolved);
      }
    }
  }
  for (const entry of manifest) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    if (entry.phase !== 'first' && entry.phase !== 'chapter1') {
      continue;
    }
    if (typeof entry.path !== 'string') {
      continue;
    }
    const assetPath = join(DIST, entry.path);
    if (existsSync(assetPath)) {
      files.add(assetPath);
    }
  }
  return [...files];
}

function licensesIncludesKey(licensesText, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^A-Za-z0-9._-])${escaped}(?:$|[^A-Za-z0-9._-])`).test(licensesText);
}

function main() {
  let html = null;
  if (!existsSync(INDEX_HTML)) {
    errors.push('缺少 dist/index.html');
  } else {
    html = readFileSync(INDEX_HTML, 'utf8');
    checkCsp(html);
  }

  const distFiles = walkFiles(DIST);
  for (const file of distFiles) {
    const relPath = toRel(file);
    if (file.endsWith('.map')) {
      errors.push(`发现 source map 文件: ${relPath}`);
      continue;
    }
    if (file.endsWith('.js')) {
      const source = readFileSync(file, 'utf8');
      for (const forbidden of FORBIDDEN_JS_PATTERNS) {
        if (forbidden.pattern.test(source)) {
          errors.push(`${relPath} 包含禁用内容: ${forbidden.label}`);
        }
      }
    }
  }

  const manifest = loadManifest();
  if (!existsSync(LICENSES_PATH)) {
    errors.push('缺少 LICENSES.md（manifest 资源授权记录）');
  } else if (manifest.length > 0) {
    const licensesText = readFileSync(LICENSES_PATH, 'utf8');
    for (const entry of manifest) {
      if (!entry || typeof entry !== 'object' || typeof entry.key !== 'string') {
        continue;
      }
      if (!licensesIncludesKey(licensesText, entry.key)) {
        errors.push(`LICENSES.md 未登记 manifest 条目: ${entry.key}`);
      }
    }
  }

  const totalGzip = distFiles.reduce((sum, file) => sum + gzipSize(file), 0);
  if (totalGzip > TOTAL_GZIP_BUDGET) {
    errors.push(`全部 gzip 体积超限: ${totalGzip} > ${TOTAL_GZIP_BUDGET}`);
  }

  const firstScreenFiles = collectFirstScreenFiles(html, manifest);
  const firstScreenGzip = firstScreenFiles.reduce((sum, file) => sum + gzipSize(file), 0);
  if (firstScreenGzip > FIRST_SCREEN_GZIP_BUDGET) {
    errors.push(`首屏 gzip 体积超限: ${firstScreenGzip} > ${FIRST_SCREEN_GZIP_BUDGET}`);
  }

  const report = {
    firstScreenGzipBytes: firstScreenGzip,
    firstScreenBudgetBytes: FIRST_SCREEN_GZIP_BUDGET,
    totalGzipBytes: totalGzip,
    totalBudgetBytes: TOTAL_GZIP_BUDGET,
    distFileCount: distFiles.length,
    firstScreenFileCount: firstScreenFiles.length,
    passed: errors.length === 0,
  };
  const reportsDir = dirname(BUILD_SIZE_REPORT_PATH);
  if (!existsSync(reportsDir)) {
    mkdirSync(reportsDir, { recursive: true });
  }
  writeFileSync(
    BUILD_SIZE_REPORT_PATH,
    `${JSON.stringify(report, null, 2)}
`,
    'utf8',
  );

  if (errors.length > 0) {
    for (const message of errors) {
      console.error(`[check-build] ${message}`);
    }
    process.exit(1);
  }
  console.log('[check-build] 构建产物检查通过');
}

main();
