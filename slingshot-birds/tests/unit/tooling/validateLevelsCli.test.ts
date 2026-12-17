import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatIssues, runValidation } from '../../../scripts/validate-levels';
import { LEVEL_ORDER } from '../../../src/core/levelOrder';
import { cloneValidLevelFixtures } from '../../fixtures/levelFixtures';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const scriptPath = join(projectRoot, 'scripts', 'validate-levels.ts');
const tsxCliPath = join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const levelsDir = join(projectRoot, 'src', 'data', 'levels');

interface CommandResult {
  status: number;
  stdout: string;
  stderr: string;
  output: string;
}

interface MutableEntity {
  id: string;
  kind: string;
  [key: string]: unknown;
}

interface MutableLevel {
  schemaVersion: number;
  id: string;
  chapter: number;
  name: string;
  world: { width: number; height: number; gravity: number; [key: string]: unknown };
  birdQueue: unknown[];
  star2Score: number;
  star3Score: number;
  entities: MutableEntity[];
  [key: string]: unknown;
}

function runCli(args: readonly string[] = []): CommandResult {
  const result = spawnSync(process.execPath, [tsxCliPath, scriptPath, ...args], {
    cwd: projectRoot,
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (result.error) {
    throw new Error(`执行 validate-levels.ts 失败: ${result.error.message}`);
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

function readLevelFiles(dir: string = levelsDir): Array<[string, string]> {
  return LEVEL_ORDER.map((levelId) => [
    levelId,
    readFileSync(join(dir, `${levelId}.json`), 'utf8'),
  ]);
}

function cloneLevels(): MutableLevel[] {
  return cloneValidLevelFixtures() as unknown as MutableLevel[];
}

function injectLevel1(mutate: (level: MutableLevel) => void): MutableLevel[] {
  const levels = cloneLevels();
  mutate(levels[0]!);
  return levels;
}

describe('TASK-041 关卡校验 CLI', () => {
  it('真实 12 关校验输出 Validated 12 levels: OK 且退出码 0，不修改任何关卡 JSON', () => {
    const before = readLevelFiles();
    const result = runCli();

    expect(result.status, result.output).toBe(0);
    expect(result.stdout.trim()).toBe('Validated 12 levels: OK');
    expect(readLevelFiles()).toEqual(before);
  });

  it('runValidation 对合法夹具返回成功输出', () => {
    const result = runValidation(cloneLevels());

    expect(result.ok).toBe(true);
    expect(result.lines).toEqual(['Validated 12 levels: OK']);
  });

  const RULE_CASES: Array<{
    rule: number;
    label: string;
    mutate: (level: MutableLevel) => void;
    expectedDetail?: (line: string) => boolean;
  }> = [
    {
      rule: 1,
      label: 'schemaVersion 非 1',
      mutate: (level) => {
        level.schemaVersion = 2;
      },
      expectedDetail: (line) => line.includes('schemaVersion'),
    },
    {
      rule: 2,
      label: 'birdQueue 长度超过 6',
      mutate: (level) => {
        level.birdQueue = ['red', 'red', 'red', 'red', 'red', 'red', 'red'];
      },
      expectedDetail: (line) => line.includes('birdQueue'),
    },
    {
      rule: 3,
      label: 'star2Score 非正整数',
      mutate: (level) => {
        level.star2Score = 0;
      },
      expectedDetail: (line) => line.includes('star2Score'),
    },
    {
      rule: 4,
      label: 'star2Score 超过 P+B',
      mutate: (level) => {
        level.star2Score = 6001;
      },
      expectedDetail: (line) => line.includes('6000'),
    },
    {
      rule: 5,
      label: 'star3Score 超过 P+B+U_cap',
      mutate: (level) => {
        level.star2Score = 3000;
        level.star3Score = 16001;
      },
      expectedDetail: (line) => line.includes('6000') && line.includes('16000'),
    },
    {
      rule: 6,
      label: '关卡无猪',
      mutate: (level) => {
        level.entities = level.entities.filter((entity) => entity.kind === 'block');
        level.star2Score = 500;
        level.star3Score = 2000;
      },
      expectedDetail: (line) => line.includes('pig'),
    },
    {
      rule: 7,
      label: '实体 ID 重复',
      mutate: (level) => {
        level.entities[0]!.id = 'b1';
      },
      expectedDetail: (line) => line.includes('b1'),
    },
    {
      rule: 8,
      label: 'birdQueue 提前使用后续关卡鸟类型',
      mutate: (level) => {
        level.birdQueue = ['red', 'chuck'];
      },
      expectedDetail: (line) => line.includes('1-3'),
    },
  ];

  for (const ruleCase of RULE_CASES) {
    it(`规则 ${ruleCase.rule} 注入失败（${ruleCase.label}）输出 [LEVEL 1-1] RULE ${ruleCase.rule}: 具体原因`, () => {
      const result = runValidation(injectLevel1(ruleCase.mutate));

      expect(result.ok).toBe(false);
      const prefix = `[LEVEL 1-1] RULE ${ruleCase.rule}: `;
      const line = result.lines.find((item) => item.startsWith(prefix));
      expect(line, result.lines.join('\n')).toBeDefined();
      expect(line).toMatch(/^\[LEVEL 1-1\] RULE [1-8]: .+/);
      if (ruleCase.expectedDetail !== undefined) {
        expect(ruleCase.expectedDetail(line ?? '')).toBe(true);
      }
    });
  }

  it('多问题全部输出（同关卡多条规则与多关卡问题同时保留）', () => {
    const levels = cloneLevels();
    const level11 = levels[0]!;
    level11.star2Score = 6001;
    level11.star3Score = 16001;
    level11.entities[0]!.id = 'b1';
    levels[1]!.star3Score = 40000;

    const result = runValidation(levels);

    expect(result.ok).toBe(false);
    expect(result.lines).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^\[LEVEL 1-1\] RULE 4: /),
        expect.stringMatching(/^\[LEVEL 1-1\] RULE 5: /),
        expect.stringMatching(/^\[LEVEL 1-1\] RULE 7: /),
        expect.stringMatching(/^\[LEVEL 1-2\] RULE 5: /),
      ]),
    );
    expect(result.lines).toHaveLength(4);
  });

  it('全局缺关输出 [LEVEL unknown] RULE 1 且收集问题', () => {
    const levels = cloneLevels().slice(0, 11);
    const result = runValidation(levels);

    expect(result.ok).toBe(false);
    expect(result.lines).toEqual(
      expect.arrayContaining([expect.stringMatching(/^\[LEVEL unknown\] RULE 1: /)]),
    );
  });

  it('formatIssues 为空问题列表返回空数组', () => {
    expect(formatIssues([])).toEqual([]);
  });

  it('CLI 在非法关卡目录下逐条输出全部问题、退出码 1 且不修改 JSON 文件', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'slingshot-levels-'));
    try {
      const levels = cloneLevels();
      const invalid = levels[0]!;
      invalid.star2Score = 6001;
      invalid.star3Score = 16001;
      invalid.entities[0]!.id = 'b1';
      levels[1]!.star3Score = 40000;
      for (const level of levels) {
        writeFileSync(join(tempDir, `${level.id}.json`), `${JSON.stringify(level, null, 2)}\n`);
      }

      const realBefore = readLevelFiles();
      const tempBefore = readLevelFiles(tempDir);
      const result = runCli([tempDir]);

      expect(result.status, result.output).toBe(1);
      expect(result.output).toContain('[LEVEL 1-1] RULE 4:');
      expect(result.output).toContain('[LEVEL 1-1] RULE 5:');
      expect(result.output).toContain('[LEVEL 1-1] RULE 7:');
      expect(result.output).toContain('[LEVEL 1-2] RULE 5:');
      expect(readLevelFiles(tempDir)).toEqual(tempBefore);
      expect(readLevelFiles()).toEqual(realBefore);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
