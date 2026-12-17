import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVEL_ORDER } from '../src/core/levelOrder';
import { validateAllLevels, type LevelValidationIssue } from '../src/core/levelValidator';

export interface ValidationResult {
  readonly ok: boolean;
  readonly lines: readonly string[];
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const defaultLevelsDir = resolve(scriptDir, '..', 'src', 'data', 'levels');

function formatIssue(issue: LevelValidationIssue): string {
  const levelId = issue.levelId.length > 0 ? issue.levelId : 'unknown';
  const reason = issue.path === undefined ? issue.message : `${issue.message} (${issue.path})`;
  return `[LEVEL ${levelId}] RULE ${issue.rule}: ${reason}`;
}

export function formatIssues(issues: readonly LevelValidationIssue[]): string[] {
  return issues.map(formatIssue);
}

export function runValidation(levels: unknown[]): ValidationResult {
  const issues = validateAllLevels(levels);
  if (issues.length === 0) {
    return { ok: true, lines: [`Validated ${LEVEL_ORDER.length} levels: OK`] };
  }
  return { ok: false, lines: formatIssues(issues) };
}

function loadLevels(dir: string): unknown[] {
  return LEVEL_ORDER.map(
    (levelId) => JSON.parse(readFileSync(join(dir, `${levelId}.json`), 'utf8')) as unknown,
  );
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url);
}

function runCli(): void {
  const customDir = process.argv[2];
  const dir = customDir === undefined ? defaultLevelsDir : resolve(process.cwd(), customDir);
  const result = runValidation(loadLevels(dir));
  if (result.ok) {
    for (const line of result.lines) {
      console.log(line);
    }
    return;
  }
  for (const line of result.lines) {
    console.error(line);
  }
  process.exitCode = 1;
}

if (isMainModule()) {
  try {
    runCli();
  } catch (error: unknown) {
    console.error(error);
    process.exitCode = 1;
  }
}
