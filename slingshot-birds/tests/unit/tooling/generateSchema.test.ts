import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generateLevelSchema } from '../../../scripts/generate-level-schema';
import { MAX_LEVEL_ENTITIES } from '../../../src/core/constants';
import { LEVEL_ORDER } from '../../../src/core/levelOrder';
import {
  BIRD_TYPES,
  BLOCK_MATERIALS,
  listBirdTypeIds,
  listBlockMaterialIds,
  listPigTypeIds,
  PIG_TYPES,
  type BirdTypeRegistry,
  type BlockMaterialRegistry,
  type PigTypeRegistry,
} from '../../../src/core/registry';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const scriptPath = join(projectRoot, 'scripts', 'generate-level-schema.ts');
const tsxCliPath = join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const schemaPath = join(projectRoot, 'schemas', 'level.schema.json');

const JSON_SCHEMA_2020_12 = 'https://json-schema.org/draft/2020-12/schema';

const EXPECTED_TOP_LEVEL_REQUIRED = [
  'schemaVersion',
  'id',
  'chapter',
  'name',
  'world',
  'birdQueue',
  'star2Score',
  'star3Score',
  'entities',
] as const;

const EXPECTED_DEPENDENCY_NAMES = ['matter-js'] as const;
const EXPECTED_DEV_DEPENDENCY_NAMES = [
  '@playwright/test',
  '@types/matter-js',
  '@types/node',
  '@vitest/coverage-v8',
  'eslint',
  'prettier',
  'tsx',
  'typescript',
  'typescript-eslint',
  'vite',
  'vitest',
] as const;

interface CommandResult {
  status: number;
  stdout: string;
  stderr: string;
  output: string;
}

const EXTENDED_BIRD_TYPES: BirdTypeRegistry = {
  ...BIRD_TYPES,
  eagle: {
    radius: 0.4,
    relativeMass: 1.2,
    ability: 'sprint',
    firstAppearanceLevelId: '2-2',
  },
};

const EXTENDED_PIG_TYPES: PigTypeRegistry = {
  ...PIG_TYPES,
  giant: {
    maxHp: 400,
    radius: 0.75,
    score: 20000,
    vTh: 1.5,
    k: 15,
    explosionFactor: 1.0,
    mass: 2.5,
  },
};

const EXTENDED_BLOCK_MATERIALS: BlockMaterialRegistry = {
  ...BLOCK_MATERIALS,
  ice: {
    maxHp: 15,
    score: 500,
    vTh: 1.2,
    k: 16,
    explosionFactor: 2.0,
    density: 0.4,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`${label} 必须为对象`);
  }
  return value;
}

function requireArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${label} 必须为数组`);
  }
  return value;
}

function pick(root: unknown, ...keys: readonly string[]): unknown {
  let current: unknown = root;
  const visited: string[] = [];
  for (const key of keys) {
    visited.push(key);
    if (!isRecord(current)) {
      throw new Error(`${visited.join('.') || '<root>'} 的父级不是对象`);
    }
    current = current[key];
  }
  return current;
}

function recordAt(root: unknown, ...keys: readonly string[]): Record<string, unknown> {
  return requireRecord(pick(root, ...keys), keys.join('.') || '<root>');
}

function arrayAt(root: unknown, ...keys: readonly string[]): unknown[] {
  return requireArray(pick(root, ...keys), keys.join('.') || '<root>');
}

function refAt(value: unknown, label: string): unknown {
  return requireRecord(value, label)['$ref'];
}

function stringArrayAt(root: unknown, ...keys: readonly string[]): string[] {
  const value = pick(root, ...keys);
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error(`${keys.join('.')} 必须为字符串数组`);
  }
  return value;
}

function runGenerateScript(args: readonly string[] = []): CommandResult {
  const result = spawnSync(process.execPath, [tsxCliPath, scriptPath, ...args], {
    cwd: projectRoot,
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (result.error) {
    throw new Error(`执行 generate-level-schema.ts 失败: ${result.error.message}`);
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

function readPackageJson(): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'));
  return requireRecord(parsed, 'package.json');
}

describe('TASK-026 关卡 JSON Schema 生成脚本与生成物', () => {
  describe('导出的 Schema 生成函数', () => {
    it('生成 JSON Schema 2020-12 且顶层字段约束与 DR-04 一致', () => {
      const schema = generateLevelSchema();

      expect(schema['$schema']).toBe(JSON_SCHEMA_2020_12);
      expect(schema['type']).toBe('object');
      expect(schema['additionalProperties']).toBe(false);
      expect(stringArrayAt(schema, 'required')).toEqual([...EXPECTED_TOP_LEVEL_REQUIRED]);

      const properties = recordAt(schema, 'properties');

      expect(recordAt(properties, 'schemaVersion')).toMatchObject({ type: 'integer', const: 1 });
      expect(recordAt(properties, 'id')).toMatchObject({ type: 'string' });
      expect(arrayAt(properties, 'id', 'enum')).toEqual([...LEVEL_ORDER]);
      expect(recordAt(properties, 'chapter')).toMatchObject({
        type: 'integer',
        minimum: 1,
        maximum: 3,
      });
      expect(recordAt(properties, 'name')).toMatchObject({
        type: 'string',
        minLength: 1,
        maxLength: 10,
      });

      const world = recordAt(properties, 'world');
      expect(world['type']).toBe('object');
      expect(world['additionalProperties']).toBe(false);
      expect(stringArrayAt(world, 'required')).toEqual(['width', 'height', 'gravity']);
      expect(recordAt(world, 'properties', 'width')).toMatchObject({ type: 'number', const: 20 });
      expect(recordAt(world, 'properties', 'height')).toMatchObject({ type: 'number', const: 12 });
      expect(recordAt(world, 'properties', 'gravity')).toMatchObject({
        type: 'number',
        const: 9.8,
      });

      const birdQueue = recordAt(properties, 'birdQueue');
      expect(birdQueue).toMatchObject({ type: 'array', minItems: 2, maxItems: 6 });
      expect(recordAt(birdQueue, 'items')).toMatchObject({ type: 'string' });
      expect(arrayAt(birdQueue, 'items', 'enum')).toEqual([...listBirdTypeIds(BIRD_TYPES)]);

      expect(recordAt(properties, 'star2Score')).toMatchObject({ type: 'integer', minimum: 1 });
      expect(recordAt(properties, 'star3Score')).toMatchObject({ type: 'integer', minimum: 1 });

      const entities = recordAt(properties, 'entities');
      expect(entities).toMatchObject({ type: 'array', minItems: 1, maxItems: MAX_LEVEL_ENTITIES });
      expect(MAX_LEVEL_ENTITIES).toBe(40);

      const oneOf = arrayAt(entities, 'items', 'oneOf');
      expect(oneOf.map((item, index) => refAt(item, `entities.items.oneOf[${index}]`))).toEqual([
        '#/$defs/blockEntity',
        '#/$defs/pigEntity',
      ]);

      const allOf = arrayAt(entities, 'allOf');
      expect(allOf).toHaveLength(2);
      expect(recordAt(allOf[0], 'contains')).toMatchObject({ $ref: '#/$defs/pigEntity' });
      expect(recordAt(allOf[0])).toMatchObject({ minContains: 1, maxContains: 10 });
      expect(recordAt(allOf[1], 'contains')).toMatchObject({ $ref: '#/$defs/blockEntity' });
      expect(recordAt(allOf[1])).toMatchObject({ minContains: 0, maxContains: 30 });
    });

    it('$defs 中实体字段约束与注册表枚举一致', () => {
      const schema = generateLevelSchema();
      const defs = recordAt(schema, '$defs');

      expect(recordAt(defs, 'entityId')).toMatchObject({
        type: 'string',
        pattern: '^[a-z][a-z0-9_]{0,15}$',
      });

      const block = recordAt(defs, 'blockEntity');
      expect(block['type']).toBe('object');
      expect(block['additionalProperties']).toBe(false);
      expect(stringArrayAt(block, 'required')).toEqual([
        'id',
        'kind',
        'material',
        'x',
        'y',
        'width',
        'height',
        'rotation',
      ]);
      expect(recordAt(block, 'properties', 'id')).toMatchObject({ $ref: '#/$defs/entityId' });
      expect(recordAt(block, 'properties', 'kind')).toMatchObject({
        type: 'string',
        const: 'block',
      });
      expect(recordAt(block, 'properties', 'material')).toMatchObject({ type: 'string' });
      expect(arrayAt(block, 'properties', 'material', 'enum')).toEqual([
        ...listBlockMaterialIds(BLOCK_MATERIALS),
      ]);
      expect(recordAt(block, 'properties', 'x')).toMatchObject({
        type: 'number',
        minimum: 0,
        maximum: 20,
      });
      expect(recordAt(block, 'properties', 'y')).toMatchObject({
        type: 'number',
        minimum: 0,
        maximum: 12,
      });
      expect(recordAt(block, 'properties', 'width')).toMatchObject({
        type: 'number',
        minimum: 0.3,
        maximum: 4,
      });
      expect(recordAt(block, 'properties', 'height')).toMatchObject({
        type: 'number',
        minimum: 0.3,
        maximum: 4,
      });
      expect(recordAt(block, 'properties', 'rotation')).toMatchObject({
        type: 'number',
        minimum: -180,
        maximum: 180,
      });

      const pig = recordAt(defs, 'pigEntity');
      expect(pig['type']).toBe('object');
      expect(pig['additionalProperties']).toBe(false);
      expect(stringArrayAt(pig, 'required')).toEqual(['id', 'kind', 'pigType', 'x', 'y']);
      expect(recordAt(pig, 'properties', 'id')).toMatchObject({ $ref: '#/$defs/entityId' });
      expect(recordAt(pig, 'properties', 'kind')).toMatchObject({ type: 'string', const: 'pig' });
      expect(recordAt(pig, 'properties', 'pigType')).toMatchObject({ type: 'string' });
      expect(arrayAt(pig, 'properties', 'pigType', 'enum')).toEqual([...listPigTypeIds(PIG_TYPES)]);
      expect(recordAt(pig, 'properties', 'x')).toMatchObject({
        type: 'number',
        minimum: 0.5,
        maximum: 19.5,
      });
      expect(recordAt(pig, 'properties', 'y')).toMatchObject({
        type: 'number',
        minimum: 0.5,
        maximum: 11.5,
      });
    });

    it('注入新增鸟、猪与方块材质类型后输出枚举随之变化', () => {
      const baseSchema = generateLevelSchema();

      expect(arrayAt(baseSchema, 'properties', 'birdQueue', 'items', 'enum')).toEqual([
        ...listBirdTypeIds(BIRD_TYPES),
      ]);
      expect(arrayAt(baseSchema, 'properties', 'entities', 'items', 'oneOf')).toHaveLength(2);
      expect(arrayAt(baseSchema, '$defs', 'pigEntity', 'properties', 'pigType', 'enum')).toEqual([
        ...listPigTypeIds(PIG_TYPES),
      ]);
      expect(arrayAt(baseSchema, '$defs', 'blockEntity', 'properties', 'material', 'enum')).toEqual(
        [...listBlockMaterialIds(BLOCK_MATERIALS)],
      );

      const birdOnlySchema = generateLevelSchema({ birdTypes: EXTENDED_BIRD_TYPES });
      expect(arrayAt(birdOnlySchema, 'properties', 'birdQueue', 'items', 'enum')).toEqual([
        ...listBirdTypeIds(EXTENDED_BIRD_TYPES),
      ]);
      expect(
        arrayAt(birdOnlySchema, '$defs', 'pigEntity', 'properties', 'pigType', 'enum'),
      ).toEqual([...listPigTypeIds(PIG_TYPES)]);

      const extendedSchema = generateLevelSchema({
        birdTypes: EXTENDED_BIRD_TYPES,
        pigTypes: EXTENDED_PIG_TYPES,
        blockMaterials: EXTENDED_BLOCK_MATERIALS,
      });
      expect(arrayAt(extendedSchema, 'properties', 'birdQueue', 'items', 'enum')).toEqual([
        ...listBirdTypeIds(EXTENDED_BIRD_TYPES),
      ]);
      expect(
        arrayAt(extendedSchema, '$defs', 'pigEntity', 'properties', 'pigType', 'enum'),
      ).toEqual([...listPigTypeIds(EXTENDED_PIG_TYPES)]);
      expect(
        arrayAt(extendedSchema, '$defs', 'blockEntity', 'properties', 'material', 'enum'),
      ).toEqual([...listBlockMaterialIds(EXTENDED_BLOCK_MATERIALS)]);

      expect(JSON.stringify(extendedSchema)).not.toBe(JSON.stringify(baseSchema));
    });
  });

  describe('生成脚本 CLI 与 --check 校验', () => {
    it('无参数运行写入最新 schema，且与导出函数输出一致并可重复生成', { timeout: 120_000 }, () => {
      expect(existsSync(scriptPath), '缺少 scripts/generate-level-schema.ts').toBe(true);

      const firstRun = runGenerateScript();
      expect(firstRun.status, firstRun.output).toBe(0);

      const generatedText = readFileSync(schemaPath, 'utf8');
      expect(generatedText.endsWith('\n')).toBe(true);
      const parsed: unknown = JSON.parse(generatedText);
      expect(parsed).toEqual(generateLevelSchema());

      const secondRun = runGenerateScript();
      expect(secondRun.status, secondRun.output).toBe(0);
      expect(readFileSync(schemaPath, 'utf8')).toBe(generatedText);

      const checkRun = runGenerateScript(['--check']);
      expect(checkRun.status, checkRun.output).toBe(0);
    });

    it(
      '--check 在生成物被篡改时以非 0 退出并输出可读信息，重新生成后通过',
      { timeout: 120_000 },
      () => {
        expect(existsSync(schemaPath), '缺少 schemas/level.schema.json').toBe(true);
        if (!existsSync(schemaPath)) {
          return;
        }

        const original = readFileSync(schemaPath, 'utf8');
        try {
          const tampered = requireRecord(JSON.parse(original), 'level.schema.json');
          const properties = recordAt(tampered, 'properties');
          properties['schemaVersion'] = { type: 'integer', const: 2 };
          writeFileSync(schemaPath, `${JSON.stringify(tampered, null, 2)}\n`, 'utf8');

          const tamperedCheck = runGenerateScript(['--check']);
          expect(tamperedCheck.status, tamperedCheck.output).not.toBe(0);
          expect(tamperedCheck.output.trim().length).toBeGreaterThan(0);
          expect(tamperedCheck.output).toMatch(/level\.schema\.json|schema/i);

          const regenerate = runGenerateScript();
          expect(regenerate.status, regenerate.output).toBe(0);
          expect(JSON.parse(readFileSync(schemaPath, 'utf8'))).toEqual(generateLevelSchema());

          const restoredCheck = runGenerateScript(['--check']);
          expect(restoredCheck.status, restoredCheck.output).toBe(0);
        } finally {
          writeFileSync(schemaPath, original, 'utf8');
        }
      },
    );
  });

  describe('依赖约束', () => {
    it('package.json 未新增任何 npm 依赖', () => {
      const pkg = readPackageJson();
      const dependencies = requireRecord(pkg['dependencies'], 'package.json dependencies');
      const devDependencies = requireRecord(pkg['devDependencies'], 'package.json devDependencies');

      expect(Object.keys(dependencies).sort()).toEqual([...EXPECTED_DEPENDENCY_NAMES].sort());
      expect(Object.keys(devDependencies).sort()).toEqual(
        [...EXPECTED_DEV_DEPENDENCY_NAMES].sort(),
      );
      expect(pkg['optionalDependencies']).toBeUndefined();
      expect(pkg['peerDependencies']).toBeUndefined();
    });
  });
});
