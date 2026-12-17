/**
 * Level rules 1-8 validation, full-set validation and score bounds.
 */

import {
  GRAVITY,
  MAX_BLOCKS,
  MAX_LEVEL_ENTITIES,
  MAX_PIGS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants';
import { rotateBoundingBox } from './geometry';
import { LEVEL_ORDER } from './levelOrder';
import { getBirdType, getBlockMaterial, getFirstAppearanceMap, getPigType } from './registry';
import { scoreForBlockDestroyed } from './scoring';

export type LevelRule = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface LevelValidationIssue {
  readonly levelId: string;
  readonly rule: LevelRule;
  readonly message: string;
  readonly path?: string;
}

export interface LevelScoreBounds {
  readonly P: number;
  readonly B: number;
  readonly U_cap: number;
}

const LEVEL_COUNT = LEVEL_ORDER.length;
const REQUIRED_LEVEL_KEYS = [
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
const REQUIRED_LEVEL_KEY_SET: ReadonlySet<string> = new Set(REQUIRED_LEVEL_KEYS);
const ENTITY_ID_PATTERN = /^[a-z][a-z0-9_]{0,15}$/;
const BOUNDS_EPSILON = 1e-9;
const REMAINING_BIRD_SCORE = 10000;
const MIN_BLOCK_SIZE = 0.3;
const MAX_BLOCK_SIZE = 4.0;
const MIN_ROTATION = -180;
const MAX_ROTATION = 180;
const MIN_PIG_X = 0.5;
const MAX_PIG_X = 19.5;
const MIN_PIG_Y = 0.5;
const MAX_PIG_Y = 11.5;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function issue(
  levelId: string,
  rule: LevelRule,
  message: string,
  path?: string,
): LevelValidationIssue {
  return path === undefined ? { levelId, rule, message } : { levelId, rule, message, path };
}

function isValidWorld(world: unknown): boolean {
  if (!isRecord(world)) {
    return false;
  }
  if (Object.keys(world).length !== 3) {
    return false;
  }
  return (
    hasOwn(world, 'width') &&
    hasOwn(world, 'height') &&
    hasOwn(world, 'gravity') &&
    world.width === WORLD_WIDTH &&
    world.height === WORLD_HEIGHT &&
    world.gravity === GRAVITY
  );
}

export function computeLevelScoreBounds(level: unknown): LevelScoreBounds {
  let pigScore = 0;
  let blockCount = 0;
  let birdCount = 0;

  if (isRecord(level)) {
    const entities = Array.isArray(level.entities) ? level.entities : [];
    for (const entity of entities) {
      if (!isRecord(entity)) {
        continue;
      }
      if (entity.kind === 'pig' && typeof entity.pigType === 'string') {
        const spec = getPigType(entity.pigType);
        if (spec !== undefined) {
          pigScore += spec.score;
        }
      } else if (entity.kind === 'block') {
        blockCount += 1;
      }
    }
    if (Array.isArray(level.birdQueue)) {
      birdCount = level.birdQueue.length;
    }
  }

  return {
    P: pigScore,
    B: blockCount * scoreForBlockDestroyed(),
    U_cap: Math.max(0, birdCount - 1) * REMAINING_BIRD_SCORE,
  };
}

export function validateLevel(level: unknown, levelIndex: number): LevelValidationIssue[] {
  if (!isRecord(level)) {
    return [issue('', 1, 'level must be an object', 'level')];
  }

  const levelId = typeof level.id === 'string' ? level.id : '';
  const issues: LevelValidationIssue[] = [];
  const add = (rule: LevelRule, message: string, path?: string): void => {
    issues.push(issue(levelId, rule, message, path));
  };

  for (const key of REQUIRED_LEVEL_KEYS) {
    if (!hasOwn(level, key)) {
      add(1, `missing required field ${key}`, key);
    }
  }
  for (const key of Object.keys(level)) {
    if (!REQUIRED_LEVEL_KEY_SET.has(key)) {
      add(1, `unexpected field ${key}`, key);
    }
  }

  const indexValid =
    typeof levelIndex === 'number' &&
    Number.isInteger(levelIndex) &&
    levelIndex >= 0 &&
    levelIndex < LEVEL_COUNT;
  if (!indexValid) {
    add(1, `levelIndex must be an integer in [0, ${LEVEL_COUNT - 1}]`, 'levelIndex');
  }

  if (level.schemaVersion !== 1) {
    add(1, 'schemaVersion must be 1', 'schemaVersion');
  }

  if (indexValid) {
    const expectedId = LEVEL_ORDER[levelIndex];
    if (level.id !== expectedId) {
      add(1, `id must equal ${expectedId}`, 'id');
    }
  }

  const idPrefix = typeof level.id === 'string' ? level.id.split('-')[0] : undefined;
  const chapter = level.chapter;
  const chapterValid =
    typeof chapter === 'number' &&
    Number.isInteger(chapter) &&
    chapter >= 1 &&
    chapter <= 3 &&
    idPrefix === String(chapter);
  if (!chapterValid) {
    add(1, 'chapter must match id prefix and be an integer in [1, 3]', 'chapter');
  }

  const name = level.name;
  if (typeof name !== 'string' || name.length < 1 || name.length > 10) {
    add(1, 'name must be a string of length 1-10', 'name');
  }

  if (!isValidWorld(level.world)) {
    add(
      1,
      `world must be exactly {width:${WORLD_WIDTH}, height:${WORLD_HEIGHT}, gravity:${GRAVITY}}`,
      'world',
    );
  }

  const birdQueue = level.birdQueue;
  if (!Array.isArray(birdQueue)) {
    add(2, 'birdQueue must be an array', 'birdQueue');
  } else {
    if (birdQueue.length < 2 || birdQueue.length > 6) {
      add(2, 'birdQueue length must be between 2 and 6', 'birdQueue');
    }
    birdQueue.forEach((bird, index) => {
      if (typeof bird !== 'string' || getBirdType(bird) === undefined) {
        add(2, 'birdQueue entry must be a registered bird type', `birdQueue[${index}]`);
      }
    });
  }

  const rawStar2 = level.star2Score;
  const rawStar3 = level.star3Score;
  const star2PositiveInt =
    typeof rawStar2 === 'number' &&
    Number.isFinite(rawStar2) &&
    Number.isInteger(rawStar2) &&
    rawStar2 > 0;
  const star3PositiveInt =
    typeof rawStar3 === 'number' &&
    Number.isFinite(rawStar3) &&
    Number.isInteger(rawStar3) &&
    rawStar3 > 0;
  if (!star2PositiveInt) {
    add(3, 'star2Score must be a positive integer', 'star2Score');
  }
  if (!star3PositiveInt) {
    add(3, 'star3Score must be a positive integer', 'star3Score');
  }
  if (
    star2PositiveInt &&
    star3PositiveInt &&
    typeof rawStar2 === 'number' &&
    typeof rawStar3 === 'number' &&
    rawStar2 >= rawStar3
  ) {
    add(3, 'star2Score must be less than star3Score', 'star3Score');
  }

  const bounds = computeLevelScoreBounds(level);
  const baseScore = bounds.P + bounds.B;

  if (isFiniteNumber(rawStar2) && rawStar2 > baseScore) {
    add(4, `star2Score must not exceed P + B (${baseScore})`, 'star2Score');
  }

  if (isFiniteNumber(rawStar3)) {
    const maxStar3 = baseScore + bounds.U_cap;
    if (!(rawStar3 > baseScore && rawStar3 <= maxStar3)) {
      add(5, `star3Score must satisfy ${baseScore} < star3Score <= ${maxStar3}`, 'star3Score');
    }
  }

  const rawEntities = level.entities;
  const entityList = Array.isArray(rawEntities) ? rawEntities : [];
  let pigCount = 0;
  let blockCount = 0;
  for (const entity of entityList) {
    if (!isRecord(entity)) {
      continue;
    }
    if (entity.kind === 'pig') {
      pigCount += 1;
    } else if (entity.kind === 'block') {
      blockCount += 1;
    }
  }
  if (pigCount < 1) {
    add(6, 'level must contain at least one pig', 'entities');
  }
  if (pigCount > MAX_PIGS) {
    add(6, `pig count must not exceed ${MAX_PIGS}`, 'entities');
  }
  if (blockCount > MAX_BLOCKS) {
    add(6, `block count must not exceed ${MAX_BLOCKS}`, 'entities');
  }
  if (entityList.length > MAX_LEVEL_ENTITIES) {
    add(6, `entity count must not exceed ${MAX_LEVEL_ENTITIES}`, 'entities');
  }

  if (!Array.isArray(rawEntities)) {
    add(7, 'entities must be an array', 'entities');
  } else {
    const seenIds = new Set<string>();
    rawEntities.forEach((entity, index) => {
      const path = `entities[${index}]`;
      if (!isRecord(entity)) {
        add(7, 'entity must be an object', path);
        return;
      }

      const id = entity.id;
      if (typeof id !== 'string' || !ENTITY_ID_PATTERN.test(id)) {
        add(7, 'entity id must match ^[a-z][a-z0-9_]{0,15}$', `${path}.id`);
      } else if (seenIds.has(id)) {
        add(7, `duplicate entity id ${id}`, `${path}.id`);
      } else {
        seenIds.add(id);
      }

      const kind = entity.kind;
      if (kind !== 'block' && kind !== 'pig') {
        add(7, 'entity kind must be block or pig', `${path}.kind`);
        return;
      }

      if (kind === 'block') {
        const material = entity.material;
        if (typeof material !== 'string' || getBlockMaterial(material) === undefined) {
          add(7, 'block material must be a registered material id', `${path}.material`);
        }

        const x = entity.x;
        const y = entity.y;
        const width = entity.width;
        const height = entity.height;
        const rotation = entity.rotation;

        if (!isFiniteNumber(x)) {
          add(7, 'block x must be finite', `${path}.x`);
        }
        if (!isFiniteNumber(y)) {
          add(7, 'block y must be finite', `${path}.y`);
        }
        if (!isFiniteNumber(width)) {
          add(7, 'block width must be finite', `${path}.width`);
        } else if (width < MIN_BLOCK_SIZE || width > MAX_BLOCK_SIZE) {
          add(7, `block width must be in [${MIN_BLOCK_SIZE}, ${MAX_BLOCK_SIZE}]`, `${path}.width`);
        }
        if (!isFiniteNumber(height)) {
          add(7, 'block height must be finite', `${path}.height`);
        } else if (height < MIN_BLOCK_SIZE || height > MAX_BLOCK_SIZE) {
          add(
            7,
            `block height must be in [${MIN_BLOCK_SIZE}, ${MAX_BLOCK_SIZE}]`,
            `${path}.height`,
          );
        }
        if (!isFiniteNumber(rotation)) {
          add(7, 'block rotation must be finite', `${path}.rotation`);
        } else if (rotation < MIN_ROTATION || rotation > MAX_ROTATION) {
          add(
            7,
            `block rotation must be in [${MIN_ROTATION}, ${MAX_ROTATION}]`,
            `${path}.rotation`,
          );
        }

        if (
          isFiniteNumber(x) &&
          isFiniteNumber(y) &&
          isFiniteNumber(width) &&
          isFiniteNumber(height) &&
          isFiniteNumber(rotation)
        ) {
          const { halfWidth, halfHeight } = rotateBoundingBox(width, height, rotation);
          const left = x - halfWidth;
          const right = x + halfWidth;
          const bottom = y - halfHeight;
          const top = y + halfHeight;
          if (
            left < -BOUNDS_EPSILON ||
            right > WORLD_WIDTH + BOUNDS_EPSILON ||
            bottom < -BOUNDS_EPSILON ||
            top > WORLD_HEIGHT + BOUNDS_EPSILON
          ) {
            add(7, 'block rotated bounding box must stay within world bounds', `${path}.bounds`);
          }
        }
      } else {
        const pigType = entity.pigType;
        if (typeof pigType !== 'string' || getPigType(pigType) === undefined) {
          add(7, 'pigType must be a registered pig type id', `${path}.pigType`);
        }

        const x = entity.x;
        const y = entity.y;
        if (!isFiniteNumber(x)) {
          add(7, 'pig x must be finite', `${path}.x`);
        } else if (x < MIN_PIG_X || x > MAX_PIG_X) {
          add(7, `pig x must be in [${MIN_PIG_X}, ${MAX_PIG_X}]`, `${path}.x`);
        }
        if (!isFiniteNumber(y)) {
          add(7, 'pig y must be finite', `${path}.y`);
        } else if (y < MIN_PIG_Y || y > MAX_PIG_Y) {
          add(7, `pig y must be in [${MIN_PIG_Y}, ${MAX_PIG_Y}]`, `${path}.y`);
        }
      }
    });
  }

  if (Array.isArray(birdQueue) && indexValid) {
    const firstAppearance = getFirstAppearanceMap();
    birdQueue.forEach((bird, index) => {
      if (typeof bird !== 'string' || getBirdType(bird) === undefined) {
        return;
      }
      const firstLevelId = firstAppearance[bird];
      if (firstLevelId === undefined) {
        return;
      }
      const firstIndex = LEVEL_ORDER.indexOf(firstLevelId);
      if (firstIndex > levelIndex) {
        add(
          8,
          `${bird} must not appear before its first level ${firstLevelId}`,
          `birdQueue[${index}]`,
        );
      }
    });
  }

  return issues;
}

export function validateAllLevels(levels: unknown[]): LevelValidationIssue[] {
  const issues: LevelValidationIssue[] = [];
  const list = Array.isArray(levels) ? levels : [];

  if (list.length !== LEVEL_COUNT) {
    issues.push(
      issue('', 1, `expected exactly ${LEVEL_COUNT} levels, received ${list.length}`, 'levels'),
    );
  }

  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  list.forEach((level, index) => {
    issues.push(...validateLevel(level, index));
    if (!isRecord(level)) {
      return;
    }
    const rawId = typeof level.id === 'string' ? level.id : '';
    if (rawId.length > 0) {
      if (seenIds.has(rawId)) {
        issues.push(issue(rawId, 1, `duplicate level id ${rawId}`, `levels[${index}].id`));
      } else {
        seenIds.add(rawId);
      }
    }
    if (typeof level.name === 'string') {
      if (seenNames.has(level.name)) {
        issues.push(issue(rawId, 1, `duplicate level name ${level.name}`, `levels[${index}].name`));
      } else {
        seenNames.add(level.name);
      }
    }
  });

  return issues;
}
