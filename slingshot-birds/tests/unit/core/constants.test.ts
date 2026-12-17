import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACTUAL_MAX_DYNAMIC_ENTITIES,
  BIRD_QUIET_ANGULAR_SPEED,
  BIRD_QUIET_LINEAR_SPEED,
  BIRD_QUIET_TICKS,
  BOMB_AUTO_DETONATION_TICKS,
  BOMB_BASE_DAMAGE,
  BOMB_CENTER_EPSILON,
  BOMB_IMPULSE_BASE,
  BOMB_POST_DETONATION_TICKS,
  BOMB_RADIUS,
  BOUNDS_X_MAX,
  BOUNDS_X_MIN,
  BOUNDS_Y_MAX,
  BOUNDS_Y_MIN,
  FIXED_DT_MS,
  FIXED_DT_SECONDS,
  GRAVITY,
  GROUND_X_MAX,
  GROUND_X_MIN,
  GROUND_Y,
  KEYBOARD_ANGLE_DEFAULT,
  KEYBOARD_ANGLE_MAX,
  KEYBOARD_ANGLE_MIN,
  KEYBOARD_ANGLE_STEP,
  KEYBOARD_POWER_DEFAULT,
  KEYBOARD_POWER_MAX,
  KEYBOARD_POWER_MIN,
  KEYBOARD_POWER_STEP,
  MAX_BIRD_PROJECTILES,
  MAX_BLOCKS,
  MAX_LAUNCH_SPEED,
  MAX_LEVEL_ENTITIES,
  MAX_PIGS,
  MAX_SPEED_CAP,
  MAX_STEPS_PER_FRAME,
  MAX_STRETCH,
  MAX_SUBSTEP_DISPLACEMENT,
  MAX_SUBSTEPS,
  MIN_LAUNCH_STRETCH,
  MIN_SUBSTEPS,
  NEXT_BIRD_DELAY_TICKS,
  SETTLING_MAX_TICKS,
  SLING_ANCHOR,
  SLING_HIT_RADIUS,
  STABLE_ANGULAR_SPEED,
  STABLE_LINEAR_SPEED,
  STABLE_TICKS,
  THEORETICAL_MAX_DYNAMIC_ENTITIES,
  TICKS_PER_SECOND,
  TRAJECTORY_DT,
  TRAJECTORY_MAX_T,
  TRAJECTORY_SAMPLE_COUNT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../../../src/core/constants';

describe('DR-01 世界、地面与出界常量', () => {
  it('世界尺寸、地面与出界边界逐项等于基线值', () => {
    expect(WORLD_WIDTH).toBe(20);
    expect(WORLD_HEIGHT).toBe(12);
    expect(GROUND_Y).toBe(0);
    expect(GROUND_X_MIN).toBe(-2);
    expect(GROUND_X_MAX).toBe(22);
    expect(BOUNDS_X_MIN).toBe(-2);
    expect(BOUNDS_X_MAX).toBe(22);
    expect(BOUNDS_Y_MIN).toBe(-1);
    expect(BOUNDS_Y_MAX).toBe(14);
    expect(GRAVITY).toBe(9.8);
  });
});

describe('DR-01 固定步、子步与速度上限常量', () => {
  it('固定步长、每帧步数、子步范围与速度上限逐项等于基线值', () => {
    expect(FIXED_DT_SECONDS).toBe(1 / 60);
    expect(FIXED_DT_MS).toBe(16.6667);
    expect(TICKS_PER_SECOND).toBe(60);
    expect(MAX_STEPS_PER_FRAME).toBe(5);
    expect(MAX_SUBSTEP_DISPLACEMENT).toBe(0.2);
    expect(MIN_SUBSTEPS).toBe(1);
    expect(MAX_SUBSTEPS).toBe(4);
    expect(MAX_SPEED_CAP).toBe(48);
  });
});

describe('DR-01 弹弓、发射与轨迹常量', () => {
  it('弹弓锚点、拉伸、命中半径与轨迹参数逐项等于基线值', () => {
    expect(SLING_ANCHOR).toEqual({ x: 2.5, y: 4.5 });
    expect(MAX_STRETCH).toBe(2.0);
    expect(MIN_LAUNCH_STRETCH).toBe(0.4);
    expect(MAX_LAUNCH_SPEED).toBe(22);
    expect(SLING_HIT_RADIUS).toBe(0.6);
    expect(TRAJECTORY_SAMPLE_COUNT).toBe(24);
    expect(TRAJECTORY_DT).toBe(0.05);
    expect(TRAJECTORY_MAX_T).toBe(1.15);
  });

  it('轨迹采样覆盖 t=0..1.15 s 的 24 个等间隔点', () => {
    expect(TRAJECTORY_SAMPLE_COUNT).toBe(24);
    expect((TRAJECTORY_SAMPLE_COUNT - 1) * TRAJECTORY_DT).toBeCloseTo(TRAJECTORY_MAX_T, 10);
    expect((TRAJECTORY_SAMPLE_COUNT - 1) * TRAJECTORY_DT).toBeCloseTo(1.15, 10);
  });
});

describe('DR-01 实体与动态实体上限常量', () => {
  it('关卡实体、猪、方块、鸟弹体与动态实体上限逐项等于基线值', () => {
    expect(MAX_LEVEL_ENTITIES).toBe(40);
    expect(MAX_PIGS).toBe(10);
    expect(MAX_BLOCKS).toBe(30);
    expect(MAX_BIRD_PROJECTILES).toBe(3);
    expect(ACTUAL_MAX_DYNAMIC_ENTITIES).toBe(26);
    expect(THEORETICAL_MAX_DYNAMIC_ENTITIES).toBe(43);
  });
});

describe('DR-01 时间与稳定常量', () => {
  it('静止、稳定、超时与延迟阈值逐项等于基线值', () => {
    expect(BIRD_QUIET_LINEAR_SPEED).toBe(0.15);
    expect(BIRD_QUIET_ANGULAR_SPEED).toBe(0.5);
    expect(BIRD_QUIET_TICKS).toBe(48);
    expect(STABLE_LINEAR_SPEED).toBe(0.15);
    expect(STABLE_ANGULAR_SPEED).toBe(0.5);
    expect(STABLE_TICKS).toBe(30);
    expect(SETTLING_MAX_TICKS).toBe(180);
    expect(NEXT_BIRD_DELAY_TICKS).toBe(30);
    expect(BOMB_POST_DETONATION_TICKS).toBe(12);
    expect(BOMB_AUTO_DETONATION_TICKS).toBe(60);
  });

  it('tick 换算与秒制阈值一致（0.8s=48、0.5s=30、0.2s=12、1.0s=60、3.0s=180）', () => {
    expect(FIXED_DT_SECONDS).toBeCloseTo(1 / TICKS_PER_SECOND, 12);
    expect(FIXED_DT_MS).toBeCloseTo(1000 / TICKS_PER_SECOND, 3);
    expect(BIRD_QUIET_TICKS).toBe(48);
    expect(BIRD_QUIET_TICKS).toBeCloseTo(0.8 * TICKS_PER_SECOND, 9);
    expect(STABLE_TICKS).toBe(30);
    expect(STABLE_TICKS).toBeCloseTo(0.5 * TICKS_PER_SECOND, 9);
    expect(BOMB_POST_DETONATION_TICKS).toBe(12);
    expect(BOMB_POST_DETONATION_TICKS).toBeCloseTo(0.2 * TICKS_PER_SECOND, 9);
    expect(BOMB_AUTO_DETONATION_TICKS).toBe(60);
    expect(BOMB_AUTO_DETONATION_TICKS).toBeCloseTo(1.0 * TICKS_PER_SECOND, 9);
    expect(SETTLING_MAX_TICKS).toBe(180);
    expect(SETTLING_MAX_TICKS).toBeCloseTo(3.0 * TICKS_PER_SECOND, 9);
    expect(NEXT_BIRD_DELAY_TICKS).toBe(30);
    expect(NEXT_BIRD_DELAY_TICKS).toBeCloseTo(0.5 * TICKS_PER_SECOND, 9);
  });
});

describe('DR-02 爆炸与键盘瞄准常量', () => {
  it('爆炸半径、伤害、冲量与中心阈值逐项等于基线值', () => {
    expect(BOMB_RADIUS).toBe(2.2);
    expect(BOMB_BASE_DAMAGE).toBe(150);
    expect(BOMB_IMPULSE_BASE).toBe(8);
    expect(BOMB_CENTER_EPSILON).toBe(0.05);
  });

  it('键盘角度与力度范围、步长和默认值逐项等于基线值', () => {
    expect(KEYBOARD_ANGLE_MIN).toBe(5);
    expect(KEYBOARD_ANGLE_MAX).toBe(85);
    expect(KEYBOARD_ANGLE_STEP).toBe(1);
    expect(KEYBOARD_ANGLE_DEFAULT).toBe(45);
    expect(KEYBOARD_POWER_MIN).toBe(40);
    expect(KEYBOARD_POWER_MAX).toBe(100);
    expect(KEYBOARD_POWER_STEP).toBe(5);
    expect(KEYBOARD_POWER_DEFAULT).toBe(70);
  });
});

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const coreDir = join(projectRoot, 'src', 'core');
const SOURCE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;

const FORBIDDEN_CORE_PATTERNS: readonly { label: string; pattern: RegExp }[] = [
  { label: 'matter-js', pattern: /\bmatter-js\b/ },
  { label: 'src/data', pattern: /\bsrc\/data\b/ },
  { label: 'data 层相对路径', pattern: /\.\.\/(?:[^'"\s]*\/)?data(?:\/|\b)/ },
  { label: 'DOM window', pattern: /\bwindow\b/ },
  { label: 'DOM document', pattern: /\bdocument\b/ },
  { label: 'DOM navigator', pattern: /\bnavigator\b/ },
  { label: 'localStorage', pattern: /\blocalStorage\b/ },
  { label: 'sessionStorage', pattern: /\bsessionStorage\b/ },
  { label: 'requestAnimationFrame', pattern: /\brequestAnimationFrame\b/ },
  {
    label: 'DOM 类型',
    pattern: /\b(?:HTMLElement|HTMLCanvasElement|CanvasRenderingContext2D|PointerEvent)\b/,
  },
  { label: 'Math.random', pattern: /\bMath\.random\b/ },
  { label: 'Date', pattern: /\bDate\b/ },
];

function listCoreFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listCoreFiles(fullPath));
    } else if (entry.isFile() && SOURCE_EXT.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('core 层依赖纯净性', () => {
  it('src/core/** 仅依赖 core 内部，不引用 DOM、matter-js 或 src/data/**', () => {
    const files = listCoreFiles(coreDir);
    const relativeNames = files.map((file) => relative(coreDir, file).split(sep).join('/'));
    expect(relativeNames).toEqual(
      expect.arrayContaining(['constants.ts', 'types.ts', 'levelOrder.ts', 'geometry.ts']),
    );

    const violations: string[] = [];
    for (const file of files) {
      const relPath = relative(projectRoot, file).split(sep).join('/');
      const code = stripComments(readFileSync(file, 'utf8'));

      const specifierPattern = /\b(?:from|import)\s*(?:\(\s*)?['"]([^'"]+)['"]/g;
      for (const match of code.matchAll(specifierPattern)) {
        const specifier = match[1] ?? '';
        if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
          violations.push(`${relPath} 引用了非 core 依赖: ${specifier}`);
          continue;
        }
        const target = resolve(dirname(file), specifier);
        const relToCore = relative(coreDir, target);
        if (relToCore.startsWith('..') || isAbsolute(relToCore)) {
          violations.push(`${relPath} 引用了 core 之外的路径: ${specifier}`);
        }
      }

      for (const rule of FORBIDDEN_CORE_PATTERNS) {
        if (rule.pattern.test(code)) {
          violations.push(`${relPath} 命中禁用引用: ${rule.label}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
