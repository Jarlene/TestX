import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import {
  GRAVITY,
  MAX_BLOCKS,
  MAX_LEVEL_ENTITIES,
  MAX_PIGS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../src/core/constants';
import { LEVEL_ORDER } from '../src/core/levelOrder';
import {
  BIRD_TYPES,
  BLOCK_MATERIALS,
  PIG_TYPES,
  listBirdTypeIds,
  listBlockMaterialIds,
  listPigTypeIds,
  type BirdTypeRegistry,
  type BlockMaterialRegistry,
  type PigTypeRegistry,
} from '../src/core/registry';

export interface LevelSchemaRegistryOverrides {
  readonly birdTypes?: BirdTypeRegistry;
  readonly pigTypes?: PigTypeRegistry;
  readonly blockMaterials?: BlockMaterialRegistry;
}

export function generateLevelSchema(
  overrides: LevelSchemaRegistryOverrides = {},
): Record<string, unknown> {
  const birdTypes = overrides.birdTypes ?? BIRD_TYPES;
  const pigTypes = overrides.pigTypes ?? PIG_TYPES;
  const blockMaterials = overrides.blockMaterials ?? BLOCK_MATERIALS;

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    additionalProperties: false,
    required: [
      'schemaVersion',
      'id',
      'chapter',
      'name',
      'world',
      'birdQueue',
      'star2Score',
      'star3Score',
      'entities',
    ],
    properties: {
      schemaVersion: { type: 'integer', const: 1 },
      id: { type: 'string', enum: [...LEVEL_ORDER] },
      chapter: { type: 'integer', minimum: 1, maximum: 3 },
      name: { type: 'string', minLength: 1, maxLength: 10 },
      world: {
        type: 'object',
        additionalProperties: false,
        required: ['width', 'height', 'gravity'],
        properties: {
          width: { type: 'number', const: WORLD_WIDTH },
          height: { type: 'number', const: WORLD_HEIGHT },
          gravity: { type: 'number', const: GRAVITY },
        },
      },
      birdQueue: {
        type: 'array',
        minItems: 2,
        maxItems: 6,
        items: { type: 'string', enum: listBirdTypeIds(birdTypes) },
      },
      star2Score: { type: 'integer', minimum: 1 },
      star3Score: { type: 'integer', minimum: 1 },
      entities: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_LEVEL_ENTITIES,
        items: {
          oneOf: [{ $ref: '#/$defs/blockEntity' }, { $ref: '#/$defs/pigEntity' }],
        },
        allOf: [
          { contains: { $ref: '#/$defs/pigEntity' }, minContains: 1, maxContains: MAX_PIGS },
          { contains: { $ref: '#/$defs/blockEntity' }, minContains: 0, maxContains: MAX_BLOCKS },
        ],
      },
    },
    $defs: {
      entityId: { type: 'string', pattern: '^[a-z][a-z0-9_]{0,15}$' },
      blockEntity: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'kind', 'material', 'x', 'y', 'width', 'height', 'rotation'],
        properties: {
          id: { $ref: '#/$defs/entityId' },
          kind: { type: 'string', const: 'block' },
          material: { type: 'string', enum: listBlockMaterialIds(blockMaterials) },
          x: { type: 'number', minimum: 0, maximum: WORLD_WIDTH },
          y: { type: 'number', minimum: 0, maximum: WORLD_HEIGHT },
          width: { type: 'number', minimum: 0.3, maximum: 4 },
          height: { type: 'number', minimum: 0.3, maximum: 4 },
          rotation: { type: 'number', minimum: -180, maximum: 180 },
        },
      },
      pigEntity: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'kind', 'pigType', 'x', 'y'],
        properties: {
          id: { $ref: '#/$defs/entityId' },
          kind: { type: 'string', const: 'pig' },
          pigType: { type: 'string', enum: listPigTypeIds(pigTypes) },
          x: { type: 'number', minimum: 0.5, maximum: WORLD_WIDTH - 0.5 },
          y: { type: 'number', minimum: 0.5, maximum: WORLD_HEIGHT - 0.5 },
        },
      },
    },
  };
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const schemaPath = resolve(scriptDir, '..', 'schemas', 'level.schema.json');

function isMainModule(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url);
}

async function renderSchema(): Promise<string> {
  const config = await prettier.resolveConfig(schemaPath);
  return prettier.format(JSON.stringify(generateLevelSchema()), { ...config, parser: 'json' });
}

async function runCli(): Promise<void> {
  const expected = await renderSchema();

  if (process.argv.includes('--check')) {
    const actual = existsSync(schemaPath) ? readFileSync(schemaPath, 'utf8') : null;
    if (actual !== expected) {
      console.error(
        'schemas/level.schema.json 不是最新生成物，请运行 npx tsx scripts/generate-level-schema.ts 重新生成',
      );
      process.exitCode = 1;
      return;
    }
    console.log('schemas/level.schema.json 已是最新');
    return;
  }

  mkdirSync(dirname(schemaPath), { recursive: true });
  writeFileSync(schemaPath, expected, 'utf8');
}

if (isMainModule()) {
  runCli().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
