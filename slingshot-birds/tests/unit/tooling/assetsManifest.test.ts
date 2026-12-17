import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const publicDir = join(projectRoot, 'public');
const assetsDir = join(publicDir, 'assets');
const scriptsDir = join(projectRoot, 'scripts');
const generateScriptPath = join(scriptsDir, 'generate-assets.mjs');

const SVG_BUDGET_BYTES = 30 * 1024;
const SFX_BUDGET_BYTES = 50 * 1024;
const BGM_BUDGET_BYTES = 512 * 1024;

const MANIFEST_PHASES = ['first', 'chapter1', 'chapter2', 'chapter3'] as const;
const MANIFEST_TYPES = ['image', 'audio', 'json'] as const;

type ManifestPhase = (typeof MANIFEST_PHASES)[number];
type ManifestType = (typeof MANIFEST_TYPES)[number];

interface ManifestEntry {
  key: string;
  path: string;
  type: ManifestType;
  phase: ManifestPhase;
  bytes?: number;
}

interface ExpectedAssetSpec {
  key: string;
  path: string;
  type: Exclude<ManifestType, 'json'>;
  phase: ManifestPhase;
}

const EXPECTED_ASSET_SPECS: readonly ExpectedAssetSpec[] = [
  { key: 'ui.logo', path: 'assets/images/ui-logo.svg', type: 'image', phase: 'first' },
  { key: 'ui.icon.star', path: 'assets/images/ui-icon-star.svg', type: 'image', phase: 'first' },
  { key: 'ui.icon.lock', path: 'assets/images/ui-icon-lock.svg', type: 'image', phase: 'first' },
  {
    key: 'ui.icon.pause',
    path: 'assets/images/ui-icon-pause.svg',
    type: 'image',
    phase: 'first',
  },
  {
    key: 'ui.icon.fullscreen',
    path: 'assets/images/ui-icon-fullscreen.svg',
    type: 'image',
    phase: 'first',
  },
  {
    key: 'world.background',
    path: 'assets/images/world-background.svg',
    type: 'image',
    phase: 'first',
  },
  {
    key: 'world.slingshot',
    path: 'assets/images/world-slingshot.svg',
    type: 'image',
    phase: 'first',
  },
  { key: 'world.ground', path: 'assets/images/world-ground.svg', type: 'image', phase: 'first' },
  { key: 'bird.red', path: 'assets/images/bird-red.svg', type: 'image', phase: 'first' },
  { key: 'bird.chuck', path: 'assets/images/bird-chuck.svg', type: 'image', phase: 'first' },
  { key: 'bird.blues', path: 'assets/images/bird-blues.svg', type: 'image', phase: 'first' },
  { key: 'bird.bomb', path: 'assets/images/bird-bomb.svg', type: 'image', phase: 'first' },
  { key: 'pig.small', path: 'assets/images/pig-small.svg', type: 'image', phase: 'first' },
  { key: 'pig.big', path: 'assets/images/pig-big.svg', type: 'image', phase: 'first' },
  { key: 'block.glass', path: 'assets/images/block-glass.svg', type: 'image', phase: 'first' },
  { key: 'block.wood', path: 'assets/images/block-wood.svg', type: 'image', phase: 'first' },
  { key: 'block.stone', path: 'assets/images/block-stone.svg', type: 'image', phase: 'first' },
  {
    key: 'audio.bgm.menu',
    path: 'assets/audio/audio-bgm-menu.mp3',
    type: 'audio',
    phase: 'first',
  },
  {
    key: 'audio.bgm.level',
    path: 'assets/audio/audio-bgm-level.mp3',
    type: 'audio',
    phase: 'chapter1',
  },
  { key: 'sfx.launch', path: 'assets/audio/sfx-launch.wav', type: 'audio', phase: 'first' },
  { key: 'sfx.collision', path: 'assets/audio/sfx-collision.wav', type: 'audio', phase: 'first' },
  {
    key: 'sfx.blockDestroy',
    path: 'assets/audio/sfx-blockDestroy.wav',
    type: 'audio',
    phase: 'first',
  },
  {
    key: 'sfx.pigDefeat',
    path: 'assets/audio/sfx-pigDefeat.wav',
    type: 'audio',
    phase: 'first',
  },
  { key: 'sfx.skill', path: 'assets/audio/sfx-skill.wav', type: 'audio', phase: 'first' },
  { key: 'sfx.button', path: 'assets/audio/sfx-button.wav', type: 'audio', phase: 'first' },
  { key: 'sfx.result', path: 'assets/audio/sfx-result.wav', type: 'audio', phase: 'first' },
  { key: 'sfx.star', path: 'assets/audio/sfx-star.wav', type: 'audio', phase: 'first' },
];

const EXPECTED_KEYS = EXPECTED_ASSET_SPECS.map((spec) => spec.key);

const ALLOWED_LICENSE_PATTERN =
  /原创|CC0|CC-BY|CC BY|MIT|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC|0BSD/i;

const FORBIDDEN_RIGHTS_PATTERN = /rovio/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lineMentionsKey(line: string, key: string): boolean {
  const pattern = new RegExp(`(^|[^A-Za-z0-9_.-])${escapeRegExp(key)}(?=$|[^A-Za-z0-9_.-])`);
  return pattern.test(line);
}

function findLicenseLine(licensesText: string, key: string): string | null {
  const line = licensesText.split(/\r?\n/).find((candidate) => lineMentionsKey(candidate, key));
  return line ?? null;
}

function budgetBytesFor(entry: Pick<ManifestEntry, 'key' | 'path' | 'type'>): number | null {
  const lowerPath = entry.path.toLowerCase();
  if (entry.key.startsWith('audio.bgm.') || lowerPath.endsWith('.mp3')) {
    return BGM_BUDGET_BYTES;
  }
  if (entry.key.startsWith('sfx.') || lowerPath.endsWith('.wav')) {
    return SFX_BUDGET_BYTES;
  }
  if (entry.type === 'image' && lowerPath.endsWith('.svg')) {
    return SVG_BUDGET_BYTES;
  }
  return null;
}

function validateManifest(
  manifest: unknown,
  rootDir: string,
  licensesText: string | null,
): string[] {
  if (!Array.isArray(manifest)) {
    return ['manifest 必须是数组'];
  }

  const errors: string[] = [];
  const entries: ManifestEntry[] = [];
  const seenKeys = new Set<string>();

  for (let index = 0; index < manifest.length; index += 1) {
    const raw: unknown = manifest[index];
    if (!isRecord(raw)) {
      errors.push(`manifest 第 ${index + 1} 项必须是对象`);
      continue;
    }

    const rawKey = raw['key'];
    if (typeof rawKey !== 'string' || rawKey.trim().length === 0) {
      errors.push(`manifest 第 ${index + 1} 项缺少有效 key`);
      continue;
    }
    const key = rawKey.trim();

    if (seenKeys.has(key)) {
      errors.push(`manifest 存在重复 key: ${key}`);
    } else {
      seenKeys.add(key);
    }

    const rawPath = raw['path'];
    if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
      errors.push(`manifest 条目 ${key} 缺少有效 path`);
      continue;
    }
    const assetPath = rawPath.trim();

    const rawType = raw['type'];
    if (typeof rawType !== 'string' || !MANIFEST_TYPES.includes(rawType as ManifestType)) {
      errors.push(`manifest 条目 ${key} 的 type 非法: ${String(rawType)}`);
      continue;
    }
    const assetType = rawType as ManifestType;

    const rawPhase = raw['phase'];
    if (typeof rawPhase !== 'string' || !MANIFEST_PHASES.includes(rawPhase as ManifestPhase)) {
      errors.push(`manifest 条目 ${key} 的 phase 非法: ${String(rawPhase)}`);
      continue;
    }
    const assetPhase = rawPhase as ManifestPhase;

    if (assetPath.startsWith('/') || assetPath.includes('..')) {
      errors.push(`manifest 条目 ${key} 的 path 必须是资源目录内的相对路径: ${assetPath}`);
      continue;
    }
    if (assetType === 'image' && !assetPath.startsWith('assets/images/')) {
      errors.push(`图片资源 ${key} 的 path 必须位于 assets/images/: ${assetPath}`);
    }
    if (assetType === 'audio' && !assetPath.startsWith('assets/audio/')) {
      errors.push(`音频资源 ${key} 的 path 必须位于 assets/audio/: ${assetPath}`);
    }
    if (assetType === 'image' && !/\.(svg|png)$/i.test(assetPath)) {
      errors.push(`图片资源 ${key} 必须为 SVG 或 PNG: ${assetPath}`);
    }
    if (key.startsWith('sfx.') && !assetPath.toLowerCase().endsWith('.wav')) {
      errors.push(`音效 ${key} 必须为 WAV 文件: ${assetPath}`);
    }
    if (key.startsWith('audio.bgm.') && !assetPath.toLowerCase().endsWith('.mp3')) {
      errors.push(`背景音乐 ${key} 必须为 MP3 文件: ${assetPath}`);
    }

    const rawBytes = raw['bytes'];
    if (typeof rawBytes !== 'number' || !Number.isInteger(rawBytes) || rawBytes <= 0) {
      errors.push(`manifest 条目 ${key} 缺少有效的 bytes 字段`);
    }

    const absolutePath = resolve(rootDir, assetPath);
    if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
      errors.push(`资源文件缺失: ${key} -> ${assetPath}`);
    } else {
      const actualSize = statSync(absolutePath).size;
      if (typeof rawBytes === 'number' && rawBytes !== actualSize) {
        errors.push(
          `manifest 条目 ${key} 的 bytes 与文件大小不一致: ${rawBytes} !== ${actualSize}`,
        );
      }
      const budget = budgetBytesFor({ key, path: assetPath, type: assetType });
      if (budget !== null && actualSize > budget) {
        errors.push(`资源 ${key} 体积超限: ${actualSize} > ${budget} 字节`);
      }
    }

    entries.push({ key, path: assetPath, type: assetType, phase: assetPhase });
  }

  const entriesByKey = new Map(entries.map((entry) => [entry.key, entry]));
  for (const spec of EXPECTED_ASSET_SPECS) {
    const entry = entriesByKey.get(spec.key);
    if (entry === undefined) {
      errors.push(`manifest 缺少期望 key: ${spec.key}`);
      continue;
    }
    if (entry.path !== spec.path) {
      errors.push(`manifest 条目 ${spec.key} 的 path 应为 ${spec.path}，实际为 ${entry.path}`);
    }
    if (entry.type !== spec.type) {
      errors.push(`manifest 条目 ${spec.key} 的 type 应为 ${spec.type}，实际为 ${entry.type}`);
    }
    if (entry.phase !== spec.phase) {
      errors.push(`manifest 条目 ${spec.key} 的 phase 应为 ${spec.phase}，实际为 ${entry.phase}`);
    }
  }

  if (licensesText === null) {
    errors.push('缺少 LICENSES.md（资源授权记录）');
  } else {
    if (FORBIDDEN_RIGHTS_PATTERN.test(licensesText)) {
      errors.push('LICENSES.md 不得包含 Rovio 相关素材或权利声明');
    }
    for (const entry of entries) {
      const licenseLine = findLicenseLine(licensesText, entry.key);
      if (licenseLine === null) {
        errors.push(`LICENSES.md 未登记资源: ${entry.key}`);
        continue;
      }
      if (!ALLOWED_LICENSE_PATTERN.test(licenseLine)) {
        errors.push(`LICENSES.md 中资源 ${entry.key} 缺少原创或兼容许可声明`);
      }
    }
  }

  return errors;
}

function readTextFile(relPath: string): string {
  const absolutePath = join(projectRoot, relPath);
  if (!existsSync(absolutePath)) {
    throw new Error(`缺少必需文件: ${relPath}`);
  }
  return readFileSync(absolutePath, 'utf8');
}

function readActualManifest(): ManifestEntry[] {
  const parsed: unknown = JSON.parse(readTextFile('public/assets/manifest.json'));
  if (!Array.isArray(parsed)) {
    throw new Error('public/assets/manifest.json 必须是数组');
  }
  return parsed as ManifestEntry[];
}

function readActualLicenses(): string {
  return readTextFile('public/assets/LICENSES.md');
}

function fixturePathFor(spec: ExpectedAssetSpec): string {
  return spec.path;
}

function fixtureContentFor(spec: ExpectedAssetSpec): Buffer {
  if (spec.type === 'image') {
    return Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"></svg>\n',
      'utf8',
    );
  }
  if (spec.key.startsWith('audio.bgm.')) {
    return Buffer.from('ID3-fixture-bgm', 'utf8');
  }
  return Buffer.from('RIFF-fixture-sfx', 'utf8');
}

function buildLicensesMarkdown(entries: readonly ManifestEntry[]): string {
  return [
    '# 资源授权记录',
    '',
    '全部资源为项目原创，采用 CC0 许可。',
    '',
    '| key | 文件 | 作者/来源 | 许可 | 生成方式 |',
    '|---|---|---|---|---|',
    ...entries.map(
      (entry) => `| ${entry.key} | ${entry.path} | 项目原创 | CC0 | scripts/generate-assets.mjs |`,
    ),
    '',
  ].join('\n');
}

function createAssetsFixture(root: string): {
  manifest: ManifestEntry[];
  licensesText: string;
} {
  const manifest: ManifestEntry[] = EXPECTED_ASSET_SPECS.map((spec) => {
    const assetPath = fixturePathFor(spec);
    const absolutePath = join(root, assetPath);
    mkdirSync(dirname(absolutePath), { recursive: true });
    const content = fixtureContentFor(spec);
    writeFileSync(absolutePath, content);
    return {
      key: spec.key,
      path: assetPath,
      type: spec.type,
      phase: spec.phase,
      bytes: content.length,
    };
  });

  return { manifest, licensesText: buildLicensesMarkdown(manifest) };
}

function withFixture<T>(run: (root: string) => T): T {
  const root = mkdtempSync(join(tmpdir(), 'slingshot-assets-'));
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function writeSizedAsset(root: string, entry: ManifestEntry, size: number): void {
  const absolutePath = join(root, entry.path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, Buffer.alloc(size, 0x61));
  entry.bytes = size;
}

interface CommandResult {
  status: number;
  output: string;
}

function runGenerateAssets(): CommandResult {
  const result = spawnSync(process.execPath, [generateScriptPath], {
    cwd: projectRoot,
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (result.error) {
    throw new Error(`执行 generate-assets.mjs 失败: ${result.error.message}`);
  }
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return {
    status: result.status ?? -1,
    output: `${stdout}\n${stderr}`,
  };
}

function snapshotTree(root: string): Record<string, string> {
  const snapshot: Record<string, string> = {};
  if (!existsSync(root)) {
    return snapshot;
  }

  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const absolutePath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(absolutePath);
      } else if (entry.isFile()) {
        const relPath = relative(root, absolutePath).split(sep).join('/');
        snapshot[relPath] = createHash('sha256').update(readFileSync(absolutePath)).digest('hex');
      }
    }
  };

  walk(root);
  return snapshot;
}

describe('TASK-003 原创资源、manifest 与授权记录', () => {
  describe('真实资源清单完整性', () => {
    it('manifest 键唯一、覆盖全部期望 key 且 phase 合法', () => {
      const manifest = readActualManifest();
      const licensesText = readActualLicenses();
      const errors = validateManifest(manifest, publicDir, licensesText);
      expect(errors, errors.join('\n')).toEqual([]);

      const keys = manifest.map((entry) => entry.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const key of EXPECTED_KEYS) {
        expect(keys, `缺少期望 key: ${key}`).toContain(key);
      }
      for (const entry of manifest) {
        expect(MANIFEST_PHASES, `phase 非法: ${entry.key}`).toContain(entry.phase);
      }
    });

    it('每个条目对应文件存在且满足 SVG≤30KB、SFX≤50KB、BGM≤512KB 预算', () => {
      const manifest = readActualManifest();
      for (const entry of manifest) {
        const absolutePath = join(publicDir, entry.path);
        expect(existsSync(absolutePath), `缺少资源文件 ${entry.key}: ${entry.path}`).toBe(true);
        const size = statSync(absolutePath).size;
        const budget = budgetBytesFor(entry);
        if (budget !== null) {
          expect(size, `${entry.key} 超出体积预算 ${budget} 字节`).toBeLessThanOrEqual(budget);
        }
      }
      expect(SVG_BUDGET_BYTES).toBe(30 * 1024);
      expect(SFX_BUDGET_BYTES).toBe(50 * 1024);
      expect(BGM_BUDGET_BYTES).toBe(512 * 1024);
    });

    it('每个资源项在 LICENSES.md 有原创或兼容许可记录且不含 Rovio 素材', () => {
      const manifest = readActualManifest();
      const licensesText = readActualLicenses();
      expect(licensesText).not.toMatch(FORBIDDEN_RIGHTS_PATTERN);

      for (const entry of manifest) {
        const licenseLine = findLicenseLine(licensesText, entry.key);
        expect(licenseLine, `LICENSES.md 未登记资源 ${entry.key}`).not.toBeNull();
        if (licenseLine !== null) {
          expect(licenseLine, `资源 ${entry.key} 缺少兼容许可`).toMatch(ALLOWED_LICENSE_PATTERN);
        }
      }
    });
  });

  describe('清单校验器正常与异常断言', () => {
    it('合法夹具通过校验', () => {
      withFixture((root) => {
        const { manifest, licensesText } = createAssetsFixture(root);
        expect(validateManifest(manifest, root, licensesText)).toEqual([]);
      });
    });

    it('重复 key 时校验失败并指明 key', () => {
      withFixture((root) => {
        const { manifest, licensesText } = createAssetsFixture(root);
        const duplicated = manifest.map((entry) => ({ ...entry }));
        const first = duplicated[0];
        if (first === undefined) {
          throw new Error('夹具为空');
        }
        duplicated.push({ ...first });
        const errors = validateManifest(duplicated, root, licensesText);
        expect(
          errors.some((message) => message.includes('重复 key') && message.includes(first.key)),
        ).toBe(true);
      });
    });

    it('phase 不在 first/chapter1/chapter2/chapter3 时校验失败', () => {
      withFixture((root) => {
        const { manifest, licensesText } = createAssetsFixture(root);
        const broken = manifest.map((entry) => ({ ...entry })) as unknown as Array<
          Record<string, unknown>
        >;
        const target = broken.find((entry) => entry['key'] === 'ui.logo');
        if (target === undefined) {
          throw new Error('夹具缺少 ui.logo');
        }
        target['phase'] = 'chapter9';
        const errors = validateManifest(broken, root, licensesText);
        expect(
          errors.some((message) => message.includes('ui.logo') && message.includes('phase')),
        ).toBe(true);
      });
    });

    it('path 与期望资产路径不一致时校验失败并指明 key 与 path', () => {
      withFixture((root) => {
        const { manifest, licensesText } = createAssetsFixture(root);
        const broken = manifest.map((entry) => ({ ...entry }));
        const target = broken.find((entry) => entry.key === 'bird.red');
        if (target === undefined) {
          throw new Error('夹具缺少 bird.red');
        }
        target.path = 'assets/images/bird-blues.svg';
        const errors = validateManifest(broken, root, licensesText);
        expect(
          errors.some(
            (message) =>
              message.includes('bird.red') &&
              message.includes('path') &&
              message.includes('assets/images/bird-blues.svg'),
          ),
        ).toBe(true);
      });
    });

    it('缺少期望 key 时校验失败并指明缺失 key', () => {
      withFixture((root) => {
        const { manifest, licensesText } = createAssetsFixture(root);
        const missing = manifest.filter((entry) => entry.key !== 'block.stone');
        const errors = validateManifest(missing, root, licensesText);
        expect(
          errors.some(
            (message) => message.includes('缺少期望 key') && message.includes('block.stone'),
          ),
        ).toBe(true);
      });
    });

    it('资源文件缺失时校验失败并指明 key 与路径', () => {
      withFixture((root) => {
        const { manifest, licensesText } = createAssetsFixture(root);
        const target = manifest.find((entry) => entry.key === 'world.background');
        if (target === undefined) {
          throw new Error('夹具缺少 world.background');
        }
        rmSync(join(root, target.path), { force: true });
        const errors = validateManifest(manifest, root, licensesText);
        expect(
          errors.some(
            (message) =>
              message.includes('资源文件缺失') &&
              message.includes('world.background') &&
              message.includes(target.path),
          ),
        ).toBe(true);
      });
    });

    it('LICENSES.md 缺失或缺少某个资源记录时校验失败', () => {
      withFixture((root) => {
        const { manifest, licensesText } = createAssetsFixture(root);
        const missingFileErrors = validateManifest(manifest, root, null);
        expect(missingFileErrors.some((message) => message.includes('LICENSES.md'))).toBe(true);

        const withoutStar = licensesText
          .split(/\r?\n/)
          .filter((line) => !line.includes('| sfx.star |'))
          .join('\n');
        const errors = validateManifest(manifest, root, withoutStar);
        expect(
          errors.some((message) => message.includes('sfx.star') && message.includes('LICENSES.md')),
        ).toBe(true);
      });
    });

    it('LICENSES.md 含 Rovio 或非原创且不兼容许可时校验失败', () => {
      withFixture((root) => {
        const { manifest, licensesText } = createAssetsFixture(root);

        const rovioText = `${licensesText}\n| rovio.demo | assets/images/rovio-demo.svg | Rovio Entertainment | 专有 | 外部下载 |\n`;
        const rovioErrors = validateManifest(manifest, root, rovioText);
        expect(rovioErrors.some((message) => FORBIDDEN_RIGHTS_PATTERN.test(message))).toBe(true);

        const incompatibleText = licensesText
          .split(/\r?\n/)
          .map((line) =>
            line.startsWith('| bird.red |')
              ? '| bird.red | assets/images/bird-red.svg | 第三方素材 | All Rights Reserved | 外部下载 |'
              : line,
          )
          .join('\n');
        const licenseErrors = validateManifest(manifest, root, incompatibleText);
        expect(
          licenseErrors.some((message) => message.includes('bird.red') && message.includes('许可')),
        ).toBe(true);
      });
    });

    const BOUNDARY_CASES = [
      { name: 'SVG', key: 'bird.red', budget: SVG_BUDGET_BYTES },
      { name: 'SFX', key: 'sfx.launch', budget: SFX_BUDGET_BYTES },
      { name: 'BGM', key: 'audio.bgm.menu', budget: BGM_BUDGET_BYTES },
    ] as const;

    for (const testCase of BOUNDARY_CASES) {
      it(`${testCase.name} 文件恰好 ${testCase.budget} 字节时通过，超出 1 字节时失败`, () => {
        withFixture((root) => {
          const { manifest, licensesText } = createAssetsFixture(root);
          const target = manifest.find((entry) => entry.key === testCase.key);
          if (target === undefined) {
            throw new Error(`夹具缺少 ${testCase.key}`);
          }

          writeSizedAsset(root, target, testCase.budget);
          expect(validateManifest(manifest, root, licensesText)).toEqual([]);

          writeSizedAsset(root, target, testCase.budget + 1);
          const errors = validateManifest(manifest, root, licensesText);
          expect(
            errors.some(
              (message) =>
                message.includes(testCase.key) &&
                message.includes(String(testCase.budget + 1)) &&
                message.includes(String(testCase.budget)),
            ),
          ).toBe(true);
        });
      });
    }
  });

  describe('generate-assets.mjs 可复现生成', () => {
    it('重复运行生成脚本输出字节一致且产物通过清单校验', { timeout: 120_000 }, () => {
      expect(existsSync(generateScriptPath), '缺少 scripts/generate-assets.mjs').toBe(true);

      const firstRun = runGenerateAssets();
      expect(firstRun.status, firstRun.output).toBe(0);
      const firstSnapshot = snapshotTree(assetsDir);
      expect(Object.keys(firstSnapshot)).toEqual(
        expect.arrayContaining(['manifest.json', 'LICENSES.md']),
      );
      expect(Object.keys(firstSnapshot).some((file) => file.startsWith('images/'))).toBe(true);
      expect(Object.keys(firstSnapshot).some((file) => file.startsWith('audio/'))).toBe(true);

      const secondRun = runGenerateAssets();
      expect(secondRun.status, secondRun.output).toBe(0);
      const secondSnapshot = snapshotTree(assetsDir);
      expect(secondSnapshot).toEqual(firstSnapshot);

      const manifest = readActualManifest();
      const errors = validateManifest(manifest, publicDir, readActualLicenses());
      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
});
