import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FIXED_DT_MS, MAX_SPEED_CAP } from '../../../src/core/constants';
import {
  ANGULAR_VELOCITY_SCALE,
  GRAVITY_SCALE,
  SPEED_CAP_MPS,
  VELOCITY_SCALE,
  clampSpeed,
  clampVelocity,
  fromMatterAngularVelocity,
  fromMatterVelocity,
  matterAngleToRotationRad,
  rotationDegreesToMatterAngle,
  substepDeltaMs,
  toMatterAngularVelocity,
  toMatterVelocity,
} from '../../../src/physics/units';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const physicsDir = join(projectRoot, 'src', 'physics');
const SOURCE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listSourceFiles(fullPath));
    } else if (entry.isFile() && SOURCE_EXT.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('物理单位换算 units', () => {
  it('速度换算使用 ÷60 / ×60 且往返一致', () => {
    expect(VELOCITY_SCALE).toBe(60);
    expect(toMatterVelocity(60)).toBe(1);
    expect(toMatterVelocity(22)).toBeCloseTo(22 / 60, 12);
    expect(fromMatterVelocity(1)).toBe(60);
    expect(fromMatterVelocity(0.5)).toBe(30);

    for (const speed of [0, 9.8, 12, 22, 40, 48, -22, -40]) {
      expect(fromMatterVelocity(toMatterVelocity(speed))).toBeCloseTo(speed, 12);
      expect(toMatterVelocity(fromMatterVelocity(speed))).toBeCloseTo(speed, 12);
    }
  });

  it('角速度换算使用 ÷60 / ×60 且往返一致', () => {
    expect(ANGULAR_VELOCITY_SCALE).toBe(60);
    expect(toMatterAngularVelocity(60)).toBe(1);
    expect(fromMatterAngularVelocity(1)).toBe(60);

    for (const omega of [0, 0.5, 2, -3, 12.5]) {
      expect(fromMatterAngularVelocity(toMatterAngularVelocity(omega))).toBeCloseTo(omega, 12);
      expect(toMatterAngularVelocity(fromMatterAngularVelocity(omega))).toBeCloseTo(omega, 12);
    }
  });

  it('旋转角换算为 body.angle = -rotation × π / 180 且可反向还原', () => {
    expect(rotationDegreesToMatterAngle(0)).toBe(0);
    expect(rotationDegreesToMatterAngle(90)).toBeCloseTo(-Math.PI / 2, 12);
    expect(rotationDegreesToMatterAngle(180)).toBeCloseTo(-Math.PI, 12);
    expect(rotationDegreesToMatterAngle(-45)).toBeCloseTo(Math.PI / 4, 12);
    expect(matterAngleToRotationRad(-Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12);
    expect(matterAngleToRotationRad(-Math.PI / 4)).toBeCloseTo(Math.PI / 4, 12);
    expect(matterAngleToRotationRad(0)).toBe(0);
  });

  it('重力标定常量为 9.8e-6', () => {
    expect(GRAVITY_SCALE).toBeCloseTo(9.8e-6, 12);
  });

  it('速度上限常量为 48 m/s 并与 core 常量一致', () => {
    expect(SPEED_CAP_MPS).toBe(48);
    expect(SPEED_CAP_MPS).toBe(MAX_SPEED_CAP);
  });

  it('clampSpeed 在边界 48 处保持原值并钳制超限速度', () => {
    expect(clampSpeed(0)).toBe(0);
    expect(clampSpeed(40)).toBe(40);
    expect(clampSpeed(48)).toBe(48);
    expect(clampSpeed(48.0001)).toBe(48);
    expect(clampSpeed(60)).toBe(48);
    expect(clampSpeed(-48)).toBe(-48);
    expect(clampSpeed(-48.0001)).toBe(-48);
    expect(clampSpeed(-60)).toBe(-48);
    expect(clampSpeed(40, 30)).toBe(30);
  });

  it('clampSpeed 与 clampVelocity 拒绝非有限速度和非正上限', () => {
    expect(() => clampSpeed(Number.NaN)).toThrow('Speed must be a finite number');
    expect(() => clampSpeed(Number.POSITIVE_INFINITY)).toThrow('Speed must be a finite number');
    expect(() => clampSpeed(1, 0)).toThrow('Max speed must be a positive finite number');
    expect(() => clampSpeed(1, -1)).toThrow('Max speed must be a positive finite number');
    expect(() => clampSpeed(1, Number.NaN)).toThrow('Max speed must be a positive finite number');
    expect(() => clampVelocity({ x: Number.NaN, y: 0 })).toThrow(
      'Velocity x must be a finite number',
    );
    expect(() => clampVelocity({ x: 0, y: Number.POSITIVE_INFINITY })).toThrow(
      'Velocity y must be a finite number',
    );
    expect(() => clampVelocity({ x: 0, y: 0 }, 0)).toThrow(
      'Max speed must be a positive finite number',
    );
  });

  it('clampVelocity 按模长钳制到 48 m/s，零向量与界内向量保持不变', () => {
    expect(clampVelocity({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(clampVelocity({ x: 36, y: 0 })).toEqual({ x: 36, y: 0 });

    const boundary = clampVelocity({ x: 48, y: 0 });
    expect(boundary.x).toBeCloseTo(48, 12);
    expect(boundary.y).toBeCloseTo(0, 12);

    const horizontal = clampVelocity({ x: 60, y: 0 });
    expect(horizontal.x).toBeCloseTo(48, 12);
    expect(horizontal.y).toBeCloseTo(0, 12);

    const negative = clampVelocity({ x: -60, y: 0 });
    expect(negative.x).toBeCloseTo(-48, 12);
    expect(negative.y).toBeCloseTo(0, 12);

    // 模长 50 的 (30, 40) 按比例缩放到模长 48
    const diagonal = clampVelocity({ x: 30, y: 40 });
    expect(diagonal.x).toBeCloseTo(28.8, 12);
    expect(diagonal.y).toBeCloseTo(38.4, 12);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(48, 12);

    const negativeDiagonal = clampVelocity({ x: -30, y: -40 });
    expect(negativeDiagonal.x).toBeCloseTo(-28.8, 12);
    expect(negativeDiagonal.y).toBeCloseTo(-38.4, 12);
    expect(Math.hypot(negativeDiagonal.x, negativeDiagonal.y)).toBeCloseTo(48, 12);

    const vertical = clampVelocity({ x: 0, y: -60 });
    expect(vertical.x).toBeCloseTo(0, 12);
    expect(vertical.y).toBeCloseTo(-48, 12);
  });

  it('substepDeltaMs 将固定步长均分到各子步', () => {
    expect(substepDeltaMs(1)).toBeCloseTo(FIXED_DT_MS, 6);
    expect(substepDeltaMs(2)).toBeCloseTo(FIXED_DT_MS / 2, 6);
    expect(substepDeltaMs(4)).toBeCloseTo(FIXED_DT_MS / 4, 6);
    expect(substepDeltaMs(4)).toBeCloseTo(1000 / 60 / 4, 2);
  });

  it('src/physics/** 仅依赖 src/physics/**、src/core/** 与 matter-js，不依赖上层或 DOM', () => {
    const files = listSourceFiles(physicsDir);
    expect(files.map((file) => relative(physicsDir, file).split(sep).join('/'))).toEqual(
      expect.arrayContaining(['units.ts', 'bodies.ts', 'snapshot.ts']),
    );

    const violations: string[] = [];
    const specifierPattern = /\b(?:from|import)\s*(?:\(\s*)?['"]([^'"]+)['"]/g;
    for (const file of files) {
      const relPath = relative(projectRoot, file).split(sep).join('/');
      const code = stripComments(readFileSync(file, 'utf8'));

      for (const match of code.matchAll(specifierPattern)) {
        const specifier = match[1] ?? '';
        if (specifier.startsWith('./') || specifier.startsWith('../')) {
          const target = resolve(dirname(file), specifier);
          const relTarget = relative(projectRoot, target).split(sep).join('/');
          if (!relTarget.startsWith('src/physics/') && !relTarget.startsWith('src/core/')) {
            violations.push(`${relPath} 引用了不允许的路径: ${specifier}`);
          }
          continue;
        }
        if (specifier !== 'matter-js') {
          violations.push(`${relPath} 引用了非允许的外部依赖: ${specifier}`);
        }
      }

      for (const forbidden of [
        /\bwindow\b/,
        /\bdocument\b/,
        /\blocalStorage\b/,
        /\brequestAnimationFrame\b/,
      ]) {
        if (forbidden.test(code)) {
          violations.push(`${relPath} 引用了 DOM 全局对象: ${forbidden.source}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
