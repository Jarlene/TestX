import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const scriptsDir = join(projectRoot, 'scripts');

const EXACT_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'";
const FIRST_SCREEN_GZIP_BUDGET = 3 * 1024 * 1024;
const TOTAL_GZIP_BUDGET = 10 * 1024 * 1024;
const ALLOWED_LICENSES = [
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  '0BSD',
] as const;

interface GuardResult {
  status: number;
  stdout: string;
  stderr: string;
  output: string;
}

function runGuard(scriptName: string, fixtureRoot: string): GuardResult {
  const scriptPath = join(scriptsDir, scriptName);
  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: fixtureRoot,
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (result.error) {
    throw new Error(`执行 ${scriptName} 失败: ${result.error.message}`);
  }
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return {
    status: result.status ?? -1,
    stdout,
    stderr,
    output: `${stdout}\n${stderr}`,
  };
}

function withFixture<T>(run: (root: string) => T): T {
  const root = mkdtempSync(join(tmpdir(), 'slingshot-guard-'));
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function writeFixtureFile(root: string, relPath: string, content: string | Buffer): void {
  const absolutePath = join(root, relPath);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content);
}

function readFixtureText(root: string, relPath: string): string {
  const absolutePath = join(root, relPath);
  if (!existsSync(absolutePath)) {
    throw new Error(`夹具缺少文件: ${relPath}`);
  }
  return readFileSync(absolutePath, 'utf8');
}

function gzipSizeOfFile(root: string, relPath: string): number {
  return gzipSync(readFileSync(join(root, relPath))).length;
}

// 用不可压缩随机数据构造一个 gzip 后体积精确等于 targetGzipBytes 的文件，
// 使首屏/全部体积边界可以精确命中阈值而非近似值。
function writeGzipSizedFile(absolutePath: string, targetGzipBytes: number): void {
  mkdirSync(dirname(absolutePath), { recursive: true });
  const source = randomBytes(targetGzipBytes + 4096);
  let length = targetGzipBytes - 64;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const actual = gzipSync(source.subarray(0, length)).length;
    if (actual === targetGzipBytes) {
      writeFileSync(absolutePath, source.subarray(0, length));
      return;
    }
    length -= actual - targetGzipBytes;
  }
  throw new Error(`无法构造 gzip 体积精确为 ${targetGzipBytes} 字节的文件`);
}

type ManifestPhase = 'first' | 'chapter1' | 'chapter2' | 'chapter3';

interface ManifestEntry {
  key: string;
  path: string;
  type: 'image' | 'audio' | 'json';
  phase: ManifestPhase;
  bytes?: number;
}

function buildLicensesMarkdown(entries: readonly ManifestEntry[]): string {
  return [
    '# 资源授权记录',
    '',
    '| key | 文件 | 作者/来源 | 许可 |',
    '|---|---|---|---|',
    ...entries.map((entry) => `| ${entry.key} | ${entry.path} | 项目原创 | CC0 |`),
    '',
  ].join('\n');
}

function buildIndexHtml(csp: string | null): string {
  const headLines = ['    <meta charset="UTF-8">'];
  if (csp !== null) {
    headLines.push(`    <meta http-equiv="Content-Security-Policy" content="${csp}">`);
  }
  headLines.push('    <title>Slingshot Birds</title>');
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '  <head>',
    ...headLines,
    '  </head>',
    '  <body>',
    '    <canvas id="game-canvas"></canvas>',
    '    <script type="module" src="./assets/app.js"></script>',
    '  </body>',
    '</html>',
    '',
  ].join('\n');
}

const DEFAULT_BUILD_MANIFEST: ManifestEntry[] = [
  { key: 'ui.logo', path: 'assets/images/ui-logo.svg', type: 'image', phase: 'first' },
];

const DEFAULT_APP_JS = [
  'export const ready = true;',
  'export const evaluate = (value) => value + 1;',
  'export const newFunctionality = 1;',
  '',
].join('\n');

interface BuildFixtureOptions {
  csp: string | null;
  appJs: string;
  manifest: ManifestEntry[];
  licensesText: string | null;
  extraDistFiles: Record<string, string | Buffer>;
}

function defaultBuildOptions(): BuildFixtureOptions {
  const manifest = DEFAULT_BUILD_MANIFEST.map((entry) => ({ ...entry }));
  return {
    csp: EXACT_CSP,
    appJs: DEFAULT_APP_JS,
    manifest,
    licensesText: buildLicensesMarkdown(manifest),
    extraDistFiles: {},
  };
}

function createBuildFixture(root: string, options: BuildFixtureOptions): void {
  writeFixtureFile(
    root,
    'package.json',
    `${JSON.stringify({ name: 'guard-build-fixture', private: true }, null, 2)}\n`,
  );
  const manifestJson = `${JSON.stringify(options.manifest, null, 2)}\n`;
  writeFixtureFile(root, 'dist/index.html', buildIndexHtml(options.csp));
  writeFixtureFile(root, 'dist/assets/app.js', options.appJs);
  writeFixtureFile(root, 'dist/assets/manifest.json', manifestJson);
  writeFixtureFile(root, 'public/assets/manifest.json', manifestJson);
  if (options.licensesText !== null) {
    writeFixtureFile(root, 'dist/assets/LICENSES.md', options.licensesText);
    writeFixtureFile(root, 'public/assets/LICENSES.md', options.licensesText);
  }
  const logo = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"></svg>\n';
  writeFixtureFile(root, 'dist/assets/images/ui-logo.svg', logo);
  writeFixtureFile(root, 'public/assets/images/ui-logo.svg', logo);
  for (const [relPath, content] of Object.entries(options.extraDistFiles)) {
    writeFixtureFile(root, join('dist', relPath), content);
  }
}

// 体积夹具的首屏集合口径（方案设计 §16.2）：dist/index.html + 入口 JS/CSS
// + manifest 中 phase 为 first/chapter1 的资源；全部体积按 dist 下全部文件 gzip 体积之和。
const SIZED_MANIFEST: ManifestEntry[] = [
  { key: 'first.bin', path: 'assets/first.bin', type: 'audio', phase: 'first' },
  { key: 'chapter2.bin', path: 'assets/chapter2.bin', type: 'audio', phase: 'chapter2' },
];

function createSizedBuildFixture(root: string): void {
  const manifestJson = `${JSON.stringify(SIZED_MANIFEST, null, 2)}\n`;
  const licensesText = buildLicensesMarkdown(SIZED_MANIFEST);
  writeFixtureFile(
    root,
    'package.json',
    `${JSON.stringify({ name: 'guard-size-fixture', private: true }, null, 2)}\n`,
  );
  writeFixtureFile(root, 'dist/index.html', buildIndexHtml(EXACT_CSP));
  writeFixtureFile(root, 'dist/assets/app.js', 'export const ready = true;\n');
  writeFixtureFile(root, 'dist/assets/manifest.json', manifestJson);
  writeFixtureFile(root, 'public/assets/manifest.json', manifestJson);
  writeFixtureFile(root, 'dist/assets/LICENSES.md', licensesText);
  writeFixtureFile(root, 'public/assets/LICENSES.md', licensesText);
  writeFixtureFile(root, 'dist/assets/first.bin', Buffer.from('first-placeholder'));
  writeFixtureFile(root, 'dist/assets/chapter2.bin', Buffer.from('chapter2-placeholder'));
}

const IMPORT_FIXTURE_FILES: Record<string, string> = {
  'src/core/types.ts': "export type LayerId = 'core';\n",
  'src/core/constants.ts':
    "import type { LayerId } from './types';\nexport const LAYER: LayerId = 'core';\n",
  'src/data/levelOrder.ts': "export { LAYER } from '../core/constants';\n",
  'src/data/levels/chapter1.ts':
    "import { LAYER } from '../../core/constants';\nexport const chapter = [LAYER];\n",
  'src/physics/units.ts': [
    "import { LAYER } from '../core/constants';",
    "import Matter from 'matter-js';",
    'export const units = [LAYER, Matter];',
    '',
  ].join('\n'),
  'src/platform/storage.ts':
    'export interface StoragePort {\n  get(key: string): string | null;\n}\n',
  'src/save/SaveService.ts': [
    "import type { StoragePort } from '../platform/storage';",
    "import { LAYER } from '../core/constants';",
    'export const create = (port: StoragePort) => [port, LAYER];',
    '',
  ].join('\n'),
  'src/render/theme.ts': "export const color = '#ffffff';\n",
  'src/render/painter.ts': [
    "import { color } from './theme';",
    "import { LAYER } from '../core/constants';",
    'export const paint = [color, LAYER];',
    '',
  ].join('\n'),
  'src/ui/dom.ts': "import { LAYER } from '../core/constants';\nexport const dom = [LAYER];\n",
  'src/ui/OverlayHost.ts': "import { dom } from './dom';\nexport const host = dom;\n",
  'src/audio/AudioEngine.ts':
    "import { LAYER } from '../core/constants';\nexport const audio = [LAYER];\n",
  'src/input/KeyboardInput.ts':
    "import { LAYER } from '../core/constants';\nexport const keyboard = [LAYER];\n",
  'src/app/App.ts': [
    "import { LAYER } from '../core/constants';",
    "import { chapter } from '../data/levels/chapter1';",
    "import { units } from '../physics/units';",
    "import { create } from '../save/SaveService';",
    "import { paint } from '../render/painter';",
    "import { host } from '../ui/OverlayHost';",
    "import { audio } from '../audio/AudioEngine';",
    "import { keyboard } from '../input/KeyboardInput';",
    'export const app = [LAYER, chapter, units, create, paint, host, audio, keyboard];',
    '',
  ].join('\n'),
  'src/main.ts': "import { app } from './app/App';\nexport const main = app;\n",
};

function writeImportFixture(root: string, extraFiles: Record<string, string>): void {
  const files = { ...IMPORT_FIXTURE_FILES, ...extraFiles };
  for (const [relPath, content] of Object.entries(files)) {
    writeFixtureFile(root, relPath, content);
  }
  writeFixtureFile(
    root,
    'package.json',
    `${JSON.stringify({ name: 'guard-imports-fixture', private: true }, null, 2)}\n`,
  );
}

interface ImportViolation {
  name: string;
  file: string;
  content: string;
  expectedDetail: string;
}

const IMPORT_VIOLATIONS: ImportViolation[] = [
  {
    name: 'core 依赖 render',
    file: 'src/core/bad.ts',
    content: "import { color } from '../render/theme';\nexport const bad = color;\n",
    expectedDetail: 'render',
  },
  {
    name: 'core 动态 import render',
    file: 'src/core/badDynamic.ts',
    content: "export const load = () => import('../render/theme');\n",
    expectedDetail: 'render',
  },
  {
    name: 'core 依赖 data',
    file: 'src/core/badData.ts',
    content: "import { LAYER } from '../data/levelOrder';\nexport const bad = LAYER;\n",
    expectedDetail: 'data',
  },
  {
    name: 'core 依赖 matter-js',
    file: 'src/core/badMatter.ts',
    content: "import Matter from 'matter-js';\nexport const bad = Matter;\n",
    expectedDetail: 'matter-js',
  },
  {
    name: 'data 依赖 ui',
    file: 'src/data/bad.ts',
    content: "import { dom } from '../ui/dom';\nexport const bad = dom;\n",
    expectedDetail: 'ui',
  },
  {
    name: 'physics 依赖 app',
    file: 'src/physics/bad.ts',
    content: "import { app } from '../app/App';\nexport const bad = app;\n",
    expectedDetail: 'app',
  },
  {
    name: 'platform 依赖 physics',
    file: 'src/platform/bad.ts',
    content: "import { units } from '../physics/units';\nexport const bad = units;\n",
    expectedDetail: 'physics',
  },
  {
    name: 'save 依赖 ui',
    file: 'src/save/bad.ts',
    content: "import { dom } from '../ui/dom';\nexport const bad = dom;\n",
    expectedDetail: 'ui',
  },
  {
    name: 'render 依赖 physics',
    file: 'src/render/bad.ts',
    content: "import { units } from '../physics/units';\nexport const bad = units;\n",
    expectedDetail: 'physics',
  },
  {
    name: 'ui 依赖 render',
    file: 'src/ui/bad.ts',
    content: "import { color } from '../render/theme';\nexport const bad = color;\n",
    expectedDetail: 'render',
  },
  {
    name: 'audio 依赖 ui',
    file: 'src/audio/bad.ts',
    content: "import { dom } from '../ui/dom';\nexport const bad = dom;\n",
    expectedDetail: 'ui',
  },
  {
    name: 'input 依赖 app',
    file: 'src/input/bad.ts',
    content: "import { app } from '../app/App';\nexport const bad = app;\n",
    expectedDetail: 'app',
  },
];

const I18N_VALID_FILES: Record<string, string> = {
  'src/ui/HudView.ts': [
    '// 界面顶部状态栏',
    '/* 多行注释：',
    ' * 中文说明',
    ' */',
    "export const hudTitleKey = 'hud.score'; // 得分标签",
    'export const formatScore = (value: number): string => String(value);',
    '',
  ].join('\n'),
  'src/i18n/zh-CN.ts':
    "export const STRINGS: Record<string, string> = { 'menu.start': '开始游戏' };\n",
  'src/data/levels/chapter1.ts': "export const chapterTitle = '向阳草原';\n",
  'src/data/levels/1-1.json': '{\n  "name": "向阳草原"\n}\n',
  'src/core/constants.ts': "export const GAME_TITLE = 'Slingshot Birds';\n",
};

function writeI18nFixture(root: string, extraFiles: Record<string, string>): void {
  const files = { ...I18N_VALID_FILES, ...extraFiles };
  for (const [relPath, content] of Object.entries(files)) {
    writeFixtureFile(root, relPath, content);
  }
  writeFixtureFile(
    root,
    'package.json',
    `${JSON.stringify({ name: 'guard-i18n-fixture', private: true }, null, 2)}\n`,
  );
}

interface LicenseReportPackage {
  name: string;
  version: string;
  license: string;
  production: boolean;
}

interface LicenseReport {
  allowlist: string[];
  packages: LicenseReportPackage[];
}

function buildLockFixture(packages: Record<string, Record<string, unknown>>): string {
  return `${JSON.stringify(
    {
      name: 'guard-licenses-fixture',
      version: '0.1.0',
      lockfileVersion: 3,
      requires: true,
      packages: {
        '': {
          name: 'guard-licenses-fixture',
          version: '0.1.0',
          dependencies: { 'prod-ok': '1.0.0' },
          devDependencies: {
            'dev-apache': '1.0.0',
            'dev-bsd2': '1.0.0',
            'dev-bsd3': '1.0.0',
            'dev-isc': '1.0.0',
            'dev-0bsd': '1.0.0',
          },
        },
        ...packages,
      },
    },
    null,
    2,
  )}\n`;
}

function writeLicensesFixture(
  root: string,
  packages: Record<string, Record<string, unknown>>,
): void {
  writeFixtureFile(
    root,
    'package.json',
    `${JSON.stringify(
      {
        name: 'guard-licenses-fixture',
        version: '0.1.0',
        private: true,
        dependencies: { 'prod-ok': '1.0.0' },
        devDependencies: {
          'dev-apache': '1.0.0',
          'dev-bsd2': '1.0.0',
          'dev-bsd3': '1.0.0',
          'dev-isc': '1.0.0',
          'dev-0bsd': '1.0.0',
        },
      },
      null,
      2,
    )}\n`,
  );
  writeFixtureFile(root, 'package-lock.json', buildLockFixture(packages));
}

const VALID_LICENSE_PACKAGES: Record<string, Record<string, unknown>> = {
  'node_modules/prod-ok': { version: '1.0.0', license: 'MIT' },
  'node_modules/prod-ok/node_modules/transitive': { version: '2.0.0', license: 'MIT' },
  'node_modules/dev-apache': { version: '1.0.0', license: 'Apache-2.0', dev: true },
  'node_modules/dev-bsd2': { version: '1.0.0', license: 'BSD-2-Clause', dev: true },
  'node_modules/dev-bsd3': { version: '1.0.0', license: 'BSD-3-Clause', dev: true },
  'node_modules/dev-isc': { version: '1.0.0', license: 'ISC', dev: true },
  'node_modules/dev-0bsd': { version: '1.0.0', license: '0BSD', dev: true },
};

describe('TASK-002 静态门禁脚本', () => {
  describe('check-build.mjs', () => {
    it('合法构建产物通过全部检查并退出 0', () => {
      withFixture((root) => {
        createBuildFixture(root, defaultBuildOptions());
        const result = runGuard('check-build.mjs', root);
        expect(result.status, result.output).toBe(0);
        const reportPath = join(root, 'reports/build-size.json');
        expect(existsSync(reportPath), '应输出 reports/build-size.json').toBe(true);
        const report = JSON.parse(readFileSync(reportPath, 'utf8')) as {
          firstScreenGzipBytes: number;
          totalGzipBytes: number;
          passed: boolean;
        };
        expect(report.passed).toBe(true);
        expect(report.totalGzipBytes).toBeGreaterThan(0);
        expect(report.firstScreenGzipBytes).toBeGreaterThan(0);
      });
    });

    it('dist/index.html 的 CSP 与精确字符串逐字符一致时通过', () => {
      withFixture((root) => {
        createBuildFixture(root, defaultBuildOptions());
        expect(readFixtureText(root, 'dist/index.html')).toContain(`content="${EXACT_CSP}"`);
        const result = runGuard('check-build.mjs', root);
        expect(result.status, result.output).toBe(0);
      });
    });

    it('CSP 缺少 base-uri 指令时失败并输出可读明细', () => {
      withFixture((root) => {
        const wrongCsp =
          "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'";
        createBuildFixture(root, { ...defaultBuildOptions(), csp: wrongCsp });
        const result = runGuard('check-build.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toMatch(/CSP|Content-Security-Policy/);
        expect(result.output).toContain("base-uri 'none'");
      });
    });

    it('CSP 多一个尾随空格时因逐字符不等而失败', () => {
      withFixture((root) => {
        createBuildFixture(root, { ...defaultBuildOptions(), csp: `${EXACT_CSP} ` });
        const result = runGuard('check-build.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toMatch(/CSP|Content-Security-Policy/);
      });
    });

    it('dist/index.html 缺少 CSP meta 时失败', () => {
      withFixture((root) => {
        createBuildFixture(root, { ...defaultBuildOptions(), csp: null });
        const result = runGuard('check-build.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toMatch(/CSP|Content-Security-Policy/);
      });
    });

    it('dist 存在 .map 文件时失败并指出文件路径', () => {
      withFixture((root) => {
        createBuildFixture(root, {
          ...defaultBuildOptions(),
          extraDistFiles: { 'assets/app.js.map': '{"version":3}\n' },
        });
        const result = runGuard('check-build.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('app.js.map');
      });
    });

    const FORBIDDEN_JS_TOKENS: Array<{
      name: string;
      content: string;
      expectedDetail: RegExp;
    }> = [
      {
        name: 'eval(',
        content: 'export const run = (code) => eval(code);\n',
        expectedDetail: /eval\s*\(/,
      },
      {
        name: 'new Function(',
        content: 'export const build = (code) => new Function(code);\n',
        expectedDetail: /new\s+Function/,
      },
      {
        name: '__SLINGSHOT_TEST__',
        content: 'globalThis.__SLINGSHOT_TEST__ = { pauseClock: () => undefined };\n',
        expectedDetail: /__SLINGSHOT_TEST__/,
      },
    ];

    for (const tokenCase of FORBIDDEN_JS_TOKENS) {
      it(`dist/**/*.js 含 ${tokenCase.name} 时失败并输出命中文件与明细`, () => {
        withFixture((root) => {
          createBuildFixture(root, {
            ...defaultBuildOptions(),
            extraDistFiles: { 'assets/bundle.js': tokenCase.content },
          });
          const result = runGuard('check-build.mjs', root);
          expect(result.status, result.output).not.toBe(0);
          expect(result.output).toContain('bundle.js');
          expect(result.output).toMatch(tokenCase.expectedDetail);
        });
      });
    }

    it('manifest 对应 LICENSES.md 缺失时失败并输出明细', () => {
      withFixture((root) => {
        createBuildFixture(root, { ...defaultBuildOptions(), licensesText: null });
        const result = runGuard('check-build.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toMatch(/LICENSES/i);
      });
    });

    it('manifest 条目未在 LICENSES.md 登记时失败并输出缺失 key', () => {
      withFixture((root) => {
        const manifest: ManifestEntry[] = [
          ...DEFAULT_BUILD_MANIFEST,
          {
            key: 'missing.asset',
            path: 'assets/images/missing.svg',
            type: 'image',
            phase: 'first',
          },
        ];
        const base = defaultBuildOptions();
        createBuildFixture(root, {
          ...base,
          manifest,
          licensesText: buildLicensesMarkdown(DEFAULT_BUILD_MANIFEST),
          extraDistFiles: {
            'assets/images/missing.svg':
              '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>\n',
          },
        });
        const result = runGuard('check-build.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('missing.asset');
        expect(result.output).toMatch(/LICENSES/i);
      });
    });

    it('manifest 条目 key 仅为 LICENSES 中其他 key 的子串时仍判未登记', () => {
      withFixture((root) => {
        const manifest: ManifestEntry[] = [
          ...DEFAULT_BUILD_MANIFEST,
          { key: 'logo', path: 'assets/images/logo.svg', type: 'image', phase: 'first' },
        ];
        const base = defaultBuildOptions();
        createBuildFixture(root, {
          ...base,
          manifest,
          licensesText: buildLicensesMarkdown(DEFAULT_BUILD_MANIFEST),
          extraDistFiles: {
            'assets/images/logo.svg':
              '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>\n',
          },
        });
        const result = runGuard('check-build.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('logo');
        expect(result.output).toMatch(/LICENSES/i);
      });
    });

    it('首屏 gzip 体积恰好等于 3×1024×1024 字节时通过，超出 1 字节时失败', () => {
      withFixture((root) => {
        createSizedBuildFixture(root);
        const fixedFirstScreenGzip =
          gzipSizeOfFile(root, 'dist/index.html') + gzipSizeOfFile(root, 'dist/assets/app.js');
        const firstBlobGzip = FIRST_SCREEN_GZIP_BUDGET - fixedFirstScreenGzip;
        writeGzipSizedFile(join(root, 'dist/assets/first.bin'), firstBlobGzip);

        const okResult = runGuard('check-build.mjs', root);
        expect(okResult.status, okResult.output).toBe(0);

        writeGzipSizedFile(join(root, 'dist/assets/first.bin'), firstBlobGzip + 1);
        const badResult = runGuard('check-build.mjs', root);
        expect(badResult.status, badResult.output).not.toBe(0);
        expect(badResult.output).toContain('首屏');
        expect(badResult.output).toContain(String(FIRST_SCREEN_GZIP_BUDGET));
      });
    });

    it('全部 dist gzip 体积恰好等于 10×1024×1024 字节时通过，超出 1 字节时失败', () => {
      withFixture((root) => {
        createSizedBuildFixture(root);
        const firstBlobGzip = 1024 * 1024;
        writeGzipSizedFile(join(root, 'dist/assets/first.bin'), firstBlobGzip);
        const fixedTotalGzipWithoutChapter2 =
          gzipSizeOfFile(root, 'dist/index.html') +
          gzipSizeOfFile(root, 'dist/assets/app.js') +
          gzipSizeOfFile(root, 'dist/assets/first.bin') +
          gzipSizeOfFile(root, 'dist/assets/manifest.json') +
          gzipSizeOfFile(root, 'dist/assets/LICENSES.md');
        const chapter2Gzip = TOTAL_GZIP_BUDGET - fixedTotalGzipWithoutChapter2;
        writeGzipSizedFile(join(root, 'dist/assets/chapter2.bin'), chapter2Gzip);

        const okResult = runGuard('check-build.mjs', root);
        expect(okResult.status, okResult.output).toBe(0);

        writeGzipSizedFile(join(root, 'dist/assets/chapter2.bin'), chapter2Gzip + 1);
        const badResult = runGuard('check-build.mjs', root);
        expect(badResult.status, badResult.output).not.toBe(0);
        expect(badResult.output).toContain('全部');
        expect(badResult.output).toContain(String(TOTAL_GZIP_BUDGET));
      });
    });
  });

  describe('check-licenses.mjs', () => {
    it('全部依赖许可在白名单内时退出 0 并输出 reports/licenses.json', () => {
      withFixture((root) => {
        writeLicensesFixture(root, VALID_LICENSE_PACKAGES);
        const result = runGuard('check-licenses.mjs', root);
        expect(result.status, result.output).toBe(0);
        expect(result.output).toContain('prod-ok');

        const reportPath = join(root, 'reports/licenses.json');
        expect(existsSync(reportPath), '应输出 reports/licenses.json').toBe(true);
        const report = JSON.parse(readFileSync(reportPath, 'utf8')) as LicenseReport;
        expect(report.allowlist).toEqual([...ALLOWED_LICENSES]);
        expect(Array.isArray(report.packages)).toBe(true);

        const byName = new Map(report.packages.map((entry) => [entry.name, entry]));
        expect(byName.get('prod-ok')).toEqual({
          name: 'prod-ok',
          version: '1.0.0',
          license: 'MIT',
          production: true,
        });
        expect(byName.get('transitive')).toEqual({
          name: 'transitive',
          version: '2.0.0',
          license: 'MIT',
          production: true,
        });
        expect(byName.get('dev-apache')).toEqual({
          name: 'dev-apache',
          version: '1.0.0',
          license: 'Apache-2.0',
          production: false,
        });
        expect(byName.get('dev-bsd2')?.license).toBe('BSD-2-Clause');
        expect(byName.get('dev-bsd3')?.license).toBe('BSD-3-Clause');
        expect(byName.get('dev-isc')?.license).toBe('ISC');
        expect(byName.get('dev-0bsd')?.license).toBe('0BSD');
        expect(report.packages).toHaveLength(7);
      });
    });

    it('许可白名单外依赖失败并输出包名与许可', () => {
      withFixture((root) => {
        writeLicensesFixture(root, {
          'node_modules/gpl-pkg': { version: '1.0.0', license: 'GPL-3.0-only', dev: true },
        });
        const result = runGuard('check-licenses.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('gpl-pkg');
        expect(result.output).toContain('GPL-3.0-only');
      });
    });

    it('依赖缺少 license 字段时失败并输出包名', () => {
      withFixture((root) => {
        writeLicensesFixture(root, {
          'node_modules/no-license-pkg': { version: '1.0.0', dev: true },
        });
        const result = runGuard('check-licenses.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('no-license-pkg');
        expect(result.output).toMatch(/license|许可/i);
      });
    });
  });

  describe('check-imports.mjs', () => {
    it('符合分层导入矩阵的合法样例退出 0', () => {
      withFixture((root) => {
        writeImportFixture(root, {});
        const result = runGuard('check-imports.mjs', root);
        expect(result.status, result.output).toBe(0);
      });
    });

    for (const violation of IMPORT_VIOLATIONS) {
      it(`跨层 import 违规时失败并输出明细：${violation.name}`, () => {
        withFixture((root) => {
          writeImportFixture(root, { [violation.file]: violation.content });
          const result = runGuard('check-imports.mjs', root);
          expect(result.status, result.output).not.toBe(0);
          expect(result.output).toContain(violation.file);
          expect(result.output.toLowerCase()).toContain(violation.expectedDetail.toLowerCase());
        });
      });
    }
  });

  describe('check-i18n.mjs', () => {
    it('中文仅出现在 i18n、关卡数据与注释中时合法样例退出 0', () => {
      withFixture((root) => {
        writeI18nFixture(root, {});
        const result = runGuard('check-i18n.mjs', root);
        expect(result.status, result.output).toBe(0);
      });
    });

    it('逻辑代码字符串字面量含硬编码中文时失败并输出文件与明细', () => {
      withFixture((root) => {
        writeI18nFixture(root, {
          'src/ui/HudView.ts': "export const hudTitle = '得分';\n",
        });
        const result = runGuard('check-i18n.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('src/ui/HudView.ts');
        expect(result.output).toMatch(/得分|中文|硬编码/);
      });
    });

    it('模板字符串含硬编码中文时失败', () => {
      withFixture((root) => {
        writeI18nFixture(root, {
          'src/ui/NoticeView.ts':
            'export const notice = (name: string): string => `欢迎，${name}`;\n',
        });
        const result = runGuard('check-i18n.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('src/ui/NoticeView.ts');
        expect(result.output).toMatch(/欢迎|中文|硬编码/);
      });
    });

    it('HTML 注释中的中文不视为硬编码', () => {
      withFixture((root) => {
        writeI18nFixture(root, {
          'src/ui/Panel.html': '<!--\n  中文说明\n-->\n<p>Ready</p>\n',
        });
        const result = runGuard('check-i18n.mjs', root);
        expect(result.status, result.output).toBe(0);
      });
    });

    it('HTML 注释不会掩盖后续代码中的硬编码中文', () => {
      withFixture((root) => {
        writeI18nFixture(root, {
          'src/ui/Panel.html': '<!-- ok -->\n<p>中文</p>\n',
        });
        const result = runGuard('check-i18n.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('src/ui/Panel.html:2');
        expect(result.output).toMatch(/中文/);
      });
    });

    it('行尾注释不会掩盖同一文件中后续代码行的硬编码中文', () => {
      withFixture((root) => {
        writeI18nFixture(root, {
          'src/ui/Mixed.ts': "const a = 'ok'; // 注释\nconst b = '中文';\n",
        });
        const result = runGuard('check-i18n.mjs', root);
        expect(result.status, result.output).not.toBe(0);
        expect(result.output).toContain('src/ui/Mixed.ts');
        expect(result.output).toMatch(/中文/);
      });
    });
  });
});
