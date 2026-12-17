import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ciConfigPath = join(projectRoot, '.github', 'workflows', 'ci.yml');

const require = createRequire(import.meta.url);
const yaml = require('js-yaml') as {
  load(source: string): unknown;
};

const REQUIRED_TRIGGERS = ['pull_request', 'push'] as const;
const TRIGGER_FILTER_KEYS = [
  'branches',
  'branches-ignore',
  'tags',
  'tags-ignore',
  'paths',
  'paths-ignore',
  'types',
] as const;
const CONFLICT_FILTER_PAIRS = [
  ['branches', 'branches-ignore'],
  ['tags', 'tags-ignore'],
  ['paths', 'paths-ignore'],
] as const;

const SENSITIVE_KEY_PATTERN =
  /(?:^|_)(?:TOKEN|SECRET|SECRETS|PASSWORD|PASSWD|PRIVATE_KEY|API_KEY|ACCESS_KEY|CREDENTIALS?)(?:$|_)/i;
const SECRET_REF_PATTERN = /\$\{\{\s*secrets(?:\.|\[)|\bsecrets\s*(?:\.|\[)/i;
const DEPLOY_PATTERN =
  /(?:^|[^a-z0-9])(?:deploy|deployment|deploy-pages|upload-pages-artifact|gh-pages|gh_pages|github-pages|vercel|netlify|cloudflare|wrangler|firebase|heroku|scp|rsync|ssh|kubectl|docker\s+push|npm\s+publish|git\s+push|aws\s+s3|gsutil|az\s+(?:storage|webapp)|helm\s+(?:install|upgrade))(?:[^a-z0-9]|$)/i;

interface ParsedStep {
  jobId: string;
  indexInJob: number;
  order: number;
  value: Record<string, unknown>;
}

interface CommandUnit {
  stepOrder: number;
  command: string;
}

interface CommandRequirement {
  description: string;
  pattern: RegExp;
}

interface StageRequirement {
  id: number;
  label: string;
  commands: readonly CommandRequirement[];
}

interface ArchiveRequirement {
  label: string;
  pattern: RegExp;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseWorkflowYaml(source: string): unknown {
  return yaml.load(source);
}

function nodeScriptPattern(scriptName: string): RegExp {
  return new RegExp(`^node\\s+(?:\\./)?scripts/${scriptName}\\.mjs(?:\\s|$)`);
}

// 方案设计 §15.7 步骤 1–10 的必需命令与顺序（步骤 11 归档报告单独校验）。
const STAGES: readonly StageRequirement[] = [
  {
    id: 1,
    label: '安装依赖',
    commands: [{ description: 'npm ci', pattern: /^npm\s+ci(?:\s|$)/ }],
  },
  {
    id: 2,
    label: '类型检查',
    commands: [{ description: 'npm run typecheck', pattern: /^npm\s+run\s+typecheck(?:\s|$)/ }],
  },
  {
    id: 3,
    label: '静态检查',
    commands: [
      { description: 'npm run lint', pattern: /^npm\s+run\s+lint(?:\s|$)/ },
      { description: 'npm run format:check', pattern: /^npm\s+run\s+format:check(?:\s|$)/ },
      {
        description: 'node scripts/check-imports.mjs',
        pattern: nodeScriptPattern('check-imports'),
      },
    ],
  },
  {
    id: 4,
    label: '关卡 Schema 与注册表校验',
    commands: [
      {
        description: 'tsx scripts/generate-level-schema.ts --check',
        pattern:
          /^(?:(?:npx\s+)?tsx\s+(?:\.\/)?scripts\/generate-level-schema\.ts\s+--check|npm\s+run\s+generate:schema\s+(?:--\s+)?--check)(?:\s|$)/,
      },
      {
        description: 'npm run validate:levels',
        pattern: /^npm\s+run\s+validate:levels(?:\s|$)/,
      },
    ],
  },
  {
    id: 5,
    label: '单元测试',
    commands: [{ description: 'npm run test:unit', pattern: /^npm\s+run\s+test:unit(?:\s|$)/ }],
  },
  {
    id: 6,
    label: '集成测试',
    commands: [
      { description: 'npm run test:integration', pattern: /^npm\s+run\s+test:integration(?:\s|$)/ },
    ],
  },
  {
    id: 7,
    label: '生产构建与产物门禁',
    commands: [{ description: 'npm run build', pattern: /^npm\s+run\s+build(?:\s|$)/ }],
  },
  {
    id: 8,
    label: '许可与依赖安全审计',
    commands: [
      {
        description: 'node scripts/check-licenses.mjs',
        pattern: nodeScriptPattern('check-licenses'),
      },
      {
        description: 'npm audit --omit=dev --audit-level=high',
        pattern: /^npm\s+audit\b(?=.*--omit=dev\b)(?=.*--audit-level=high\b)/,
      },
    ],
  },
  {
    id: 9,
    label: '硬编码中文检查',
    commands: [
      { description: 'node scripts/check-i18n.mjs', pattern: nodeScriptPattern('check-i18n') },
    ],
  },
  {
    id: 10,
    label: '端到端测试',
    commands: [
      {
        description: 'npx playwright install --with-deps chromium firefox webkit',
        pattern:
          /^npx\s+playwright\s+install\s+--with-deps\b(?=.*\bchromium\b)(?=.*\bfirefox\b)(?=.*\bwebkit\b)/,
      },
      { description: 'npm run test:e2e', pattern: /^npm\s+run\s+test:e2e(?:\s|$)/ },
    ],
  },
];

const ARCHIVE_REQUIREMENTS: readonly ArchiveRequirement[] = [
  { label: '覆盖率摘要', pattern: /(?:^|\n)coverage\/?(?=\n|$)/ },
  { label: '许可证清单', pattern: /(?:^|\n)reports\/licenses\.json(?=\n|$)/ },
  { label: 'E2E 报告', pattern: /(?:^|\n)playwright-report\/?(?=\n|$)/ },
  { label: '通关记录', pattern: /(?:^|\n)reports\/playthroughs\.json(?=\n|$)/ },
  { label: '性能回归信号', pattern: /(?:^|\n)reports\/perf-signal\.json(?=\n|$)/ },
  { label: '构建体积报告', pattern: /(?:^|\n)reports\/build-size\.json(?=\n|$)/ },
];

// 每个归档报告必须在仓库内有真实生成者（脚本、测试或配置）。
const REPORT_PRODUCERS: readonly { label: string; file: string; pattern: RegExp }[] = [
  { label: '覆盖率摘要', file: 'vitest.config.ts', pattern: /json-summary/ },
  {
    label: '许可证清单',
    file: 'scripts/check-licenses.mjs',
    pattern: /(?:reports\/licenses\.json|['"]reports['"],\s*['"]licenses\.json['"])/,
  },
  {
    label: 'E2E 报告',
    file: 'playwright.config.ts',
    pattern: /outputFolder:\s*['"]playwright-report['"]/,
  },
  {
    label: '通关记录',
    file: 'tests/e2e/levels.spec.ts',
    pattern: /(?:reports\/playthroughs\.json|['"]reports['"],\s*['"]playthroughs\.json['"])/,
  },
  {
    label: '性能回归信号',
    file: 'tests/e2e/perf-signal.spec.ts',
    pattern: /(?:reports\/perf-signal\.json|['"]reports['"],\s*['"]perf-signal\.json['"])/,
  },
  {
    label: '构建体积报告',
    file: 'scripts/check-build.mjs',
    pattern: /(?:reports\/build-size\.json|['"]reports['"],\s*['"]build-size\.json['"])/,
  },
];

function validateFilterValue(trigger: string, filterKey: string, value: unknown): string | null {
  if (typeof value === 'string') {
    return value.trim().length > 0
      ? null
      : `${trigger}.${filterKey} 必须为非空字符串或非空字符串数组`;
  }
  if (!Array.isArray(value)) {
    return `${trigger}.${filterKey} 必须为非空字符串或非空字符串数组`;
  }
  if (value.length === 0) {
    return `${trigger}.${filterKey} 不得为空数组`;
  }
  const allNonEmptyStrings = value.every(
    (item) => typeof item === 'string' && item.trim().length > 0,
  );
  return allNonEmptyStrings ? null : `${trigger}.${filterKey} 必须为非空字符串或非空字符串数组`;
}

function validateTriggers(workflow: Record<string, unknown>, errors: string[]): void {
  if (!Object.prototype.hasOwnProperty.call(workflow, 'on')) {
    errors.push('缺少 on 触发器配置');
    return;
  }

  const onValue = workflow['on'];
  let triggerNames: string[] = [];
  let triggerConfigs: Record<string, unknown> = {};

  if (typeof onValue === 'string') {
    triggerNames = [onValue];
  } else if (Array.isArray(onValue)) {
    if (onValue.length === 0) {
      errors.push('on 触发配置不得为空');
      return;
    }
    if (onValue.some((item) => typeof item !== 'string' || item.trim().length === 0)) {
      errors.push('on 触发器列表只能包含非空字符串');
      return;
    }
    triggerNames = onValue as string[];
  } else if (isRecord(onValue)) {
    triggerConfigs = onValue;
    triggerNames = Object.keys(onValue);
    if (triggerNames.length === 0) {
      errors.push('on 触发配置不得为空');
      return;
    }
  } else {
    errors.push('on 触发配置必须为字符串、数组或对象');
    return;
  }

  for (const required of REQUIRED_TRIGGERS) {
    if (!triggerNames.includes(required)) {
      errors.push(`缺少 ${required} 触发`);
    }
  }

  for (const required of REQUIRED_TRIGGERS) {
    if (!Object.prototype.hasOwnProperty.call(triggerConfigs, required)) {
      continue;
    }
    const config = triggerConfigs[required];
    if (config === null || config === undefined) {
      continue;
    }
    if (!isRecord(config)) {
      errors.push(`${required} 的触发配置必须为对象`);
      continue;
    }
    for (const filterKey of TRIGGER_FILTER_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(config, filterKey)) {
        continue;
      }
      const filterError = validateFilterValue(required, filterKey, config[filterKey]);
      if (filterError !== null) {
        errors.push(filterError);
      }
    }
    for (const [left, right] of CONFLICT_FILTER_PAIRS) {
      const hasLeft = Object.prototype.hasOwnProperty.call(config, left);
      const hasRight = Object.prototype.hasOwnProperty.call(config, right);
      if (hasLeft && hasRight) {
        errors.push(`${required} 不得同时配置 ${left} 与 ${right}`);
      }
    }
  }
}

function scanSecurity(value: unknown, path: string, errors: string[]): void {
  if (typeof value === 'string') {
    if (SECRET_REF_PATTERN.test(value)) {
      errors.push(`不得引用密钥: ${path}`);
    }
    const deployMatch = DEPLOY_PATTERN.exec(value);
    if (deployMatch !== null) {
      errors.push(`不得包含外网部署配置: ${path}（命中 ${deployMatch[0].trim()}）`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      scanSecurity(item, `${path}[${index}]`, errors);
    });
    return;
  }
  if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      const childPath = path.length > 0 ? `${path}.${key}` : key;
      if (key === 'environment') {
        errors.push(`不得配置部署环境（environment）: ${childPath}`);
      }
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        errors.push(`不得声明密钥类变量或字段: ${childPath}`);
      }
      const deployMatch = DEPLOY_PATTERN.exec(key);
      if (deployMatch !== null) {
        errors.push(`不得包含外网部署配置: ${childPath}（命中 ${deployMatch[0].trim()}）`);
      }
      scanSecurity(child, childPath, errors);
    }
  }
}

function collectSteps(workflow: Record<string, unknown>, errors: string[]): ParsedStep[] {
  const jobsValue = workflow['jobs'];
  if (!isRecord(jobsValue)) {
    errors.push('jobs 必须为非空对象');
    return [];
  }
  const jobEntries = Object.entries(jobsValue);
  if (jobEntries.length === 0) {
    errors.push('jobs 必须为非空对象');
    return [];
  }

  const collected: ParsedStep[] = [];
  let order = 0;
  for (const [jobId, jobValue] of jobEntries) {
    if (!isRecord(jobValue)) {
      errors.push(`任务 ${jobId} 必须为对象`);
      continue;
    }
    const stepsValue = jobValue['steps'];
    if (!Array.isArray(stepsValue) || stepsValue.length === 0) {
      errors.push(`任务 ${jobId} 缺少非空 steps 数组`);
      continue;
    }
    stepsValue.forEach((stepValue, indexInJob) => {
      if (!isRecord(stepValue)) {
        errors.push(`任务 ${jobId} 第 ${indexInJob + 1} 步必须为对象`);
        return;
      }
      const run = stepValue['run'];
      const uses = stepValue['uses'];
      const hasRun = typeof run === 'string' && run.trim().length > 0;
      const hasUses = typeof uses === 'string' && uses.trim().length > 0;
      if (!hasRun && !hasUses) {
        errors.push(`任务 ${jobId} 第 ${indexInJob + 1} 步必须包含 run 或 uses`);
        return;
      }
      collected.push({ jobId, indexInJob, order, value: stepValue });
      order += 1;
    });
  }
  return collected;
}

function normalizeCommand(command: string): string {
  return command
    .replace(/\bnpm\s+(?:--prefix(?:=|\s+)\S+|-C\s+\S+)\s+/g, 'npm ')
    .replace(/\s+/g, ' ')
    .trim();
}

function collectCommandUnits(steps: readonly ParsedStep[]): CommandUnit[] {
  const units: CommandUnit[] = [];
  for (const parsed of steps) {
    const run = parsed.value['run'];
    if (typeof run !== 'string') {
      continue;
    }
    for (const line of run.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length === 0 || trimmed.startsWith('#')) {
        continue;
      }
      for (const part of trimmed.split('&&')) {
        const command = normalizeCommand(part);
        if (command.length > 0) {
          units.push({ stepOrder: parsed.order, command });
        }
      }
    }
  }
  return units;
}

function validateStageOrder(units: readonly CommandUnit[], errors: string[]): number | null {
  let cursor = 0;
  let e2eStepOrder: number | null = null;

  for (const stage of STAGES) {
    for (const requirement of stage.commands) {
      let matchIndex = -1;
      for (let index = cursor; index < units.length; index += 1) {
        const unit = units[index];
        if (unit !== undefined && requirement.pattern.test(unit.command)) {
          matchIndex = index;
          break;
        }
      }
      if (matchIndex < 0) {
        errors.push(
          `阶段 ${stage.id}（${stage.label}）缺少或顺序不符: 需要 ${requirement.description}`,
        );
        continue;
      }
      const matched = units[matchIndex];
      cursor = matchIndex + 1;
      if (stage.id === 10 && matched !== undefined) {
        e2eStepOrder = matched.stepOrder;
      }
    }
  }

  return e2eStepOrder;
}

function collectArchivePaths(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item : ''))
      .filter((item) => item.length > 0)
      .join('\n');
  }
  return '';
}

function validateArchive(
  steps: readonly ParsedStep[],
  e2eStepOrder: number,
  errors: string[],
): void {
  const archiveSteps = steps.filter((step) => {
    if (step.order <= e2eStepOrder) {
      return false;
    }
    const uses = step.value['uses'];
    return typeof uses === 'string' && /^actions\/upload-artifact@/.test(uses.trim());
  });

  if (archiveSteps.length === 0) {
    errors.push('阶段 11（归档报告）缺少上传归档动作: actions/upload-artifact');
    return;
  }

  const pathTexts: string[] = [];
  for (const step of archiveSteps) {
    const withValue = step.value['with'];
    if (isRecord(withValue)) {
      if (withValue['if-no-files-found'] !== 'error') {
        errors.push('阶段 11（归档报告）必须设置 if-no-files-found: error，报告缺失不得静默跳过');
      }
      pathTexts.push(collectArchivePaths(withValue['path']));
    }
  }
  const combinedPaths = pathTexts.join('\n');

  for (const requirement of ARCHIVE_REQUIREMENTS) {
    if (!requirement.pattern.test(combinedPaths)) {
      errors.push(`阶段 11（归档报告）缺少归档路径: ${requirement.label}`);
    }
  }
}

function validateReportProducers(root: string): string[] {
  const errors: string[] = [];
  for (const producer of REPORT_PRODUCERS) {
    const filePath = join(root, producer.file);
    if (!existsSync(filePath)) {
      errors.push(`归档报告缺少生成者文件: ${producer.file}（${producer.label}）`);
      continue;
    }
    if (!producer.pattern.test(readFileSync(filePath, 'utf8'))) {
      errors.push(`归档报告 ${producer.label} 缺少生成逻辑: ${producer.file}`);
    }
  }
  return errors;
}

function validateWorkflow(workflow: unknown): string[] {
  if (!isRecord(workflow)) {
    return ['ci.yml 根节点必须为 YAML 映射对象'];
  }
  const errors: string[] = [];
  validateTriggers(workflow, errors);
  scanSecurity(workflow, '', errors);
  const steps = collectSteps(workflow, errors);
  const units = collectCommandUnits(steps);
  const e2eStepOrder = validateStageOrder(units, errors);
  if (e2eStepOrder !== null) {
    validateArchive(steps, e2eStepOrder, errors);
  }
  return errors;
}

function createValidWorkflow(): Record<string, unknown> {
  return {
    name: 'CI',
    on: {
      pull_request: null,
      push: null,
    },
    permissions: {
      contents: 'read',
    },
    jobs: {
      ci: {
        'runs-on': 'ubuntu-latest',
        defaults: {
          run: {
            'working-directory': 'slingshot-birds',
          },
        },
        steps: [
          { uses: 'actions/checkout@v4' },
          {
            name: 'Setup Node.js',
            uses: 'actions/setup-node@v4',
            with: {
              'node-version': '22.12.0',
              cache: 'npm',
              'cache-dependency-path': 'slingshot-birds/package-lock.json',
            },
          },
          { name: 'Install dependencies', run: 'npm ci' },
          { name: 'Typecheck', run: 'npm run typecheck' },
          {
            name: 'Lint and static checks',
            run: 'npm run lint && npm run format:check && node scripts/check-imports.mjs',
          },
          {
            name: 'Validate level schema and registry',
            run: 'npx tsx scripts/generate-level-schema.ts --check && npm run validate:levels',
          },
          { name: 'Unit tests', run: 'npm run test:unit' },
          { name: 'Integration tests', run: 'npm run test:integration' },
          { name: 'Build and production checks', run: 'npm run build' },
          {
            name: 'License and dependency audit',
            run: 'node scripts/check-licenses.mjs && npm audit --omit=dev --audit-level=high',
          },
          { name: 'i18n check', run: 'node scripts/check-i18n.mjs' },
          {
            name: 'Install Playwright browsers',
            run: 'npx playwright install --with-deps chromium firefox webkit',
          },
          { name: 'E2E tests', run: 'npm run test:e2e' },
          {
            name: 'Archive reports',
            uses: 'actions/upload-artifact@v4',
            with: {
              name: 'ci-reports',
              path: [
                'coverage/',
                'reports/licenses.json',
                'playwright-report/',
                'reports/playthroughs.json',
                'reports/perf-signal.json',
                'reports/build-size.json',
              ],
              'if-no-files-found': 'error',
            },
          },
        ],
      },
    },
  };
}

function getSingleJobSteps(workflow: Record<string, unknown>): Array<Record<string, unknown>> {
  const jobs = workflow['jobs'];
  if (!isRecord(jobs)) {
    throw new Error('夹具缺少 jobs');
  }
  const job = jobs['ci'];
  if (!isRecord(job)) {
    throw new Error('夹具缺少 ci 任务');
  }
  const steps = job['steps'];
  if (!Array.isArray(steps)) {
    throw new Error('夹具缺少 steps');
  }
  const result: Array<Record<string, unknown>> = [];
  for (const step of steps) {
    if (!isRecord(step)) {
      throw new Error('夹具步骤必须为对象');
    }
    result.push(step);
  }
  return result;
}

function setSingleJobSteps(
  workflow: Record<string, unknown>,
  steps: readonly Record<string, unknown>[],
): void {
  const jobs = workflow['jobs'];
  if (!isRecord(jobs)) {
    throw new Error('夹具缺少 jobs');
  }
  const job = jobs['ci'];
  if (!isRecord(job)) {
    throw new Error('夹具缺少 ci 任务');
  }
  job['steps'] = steps.map((step) => ({ ...step }));
}

function removeCommandUnit(workflow: Record<string, unknown>, commandUnit: string): void {
  const steps = getSingleJobSteps(workflow);
  const nextSteps: Array<Record<string, unknown>> = [];
  let removed = false;

  for (const step of steps) {
    const run = step['run'];
    if (typeof run !== 'string') {
      nextSteps.push({ ...step });
      continue;
    }
    const parts = run.split('&&').map((part) => part.trim());
    const remaining = parts.filter((part) => part !== commandUnit);
    if (remaining.length === parts.length) {
      nextSteps.push({ ...step });
      continue;
    }
    removed = true;
    if (remaining.length > 0) {
      nextSteps.push({ ...step, run: remaining.join(' && ') });
    }
  }

  if (!removed) {
    throw new Error(`夹具未找到命令: ${commandUnit}`);
  }
  setSingleJobSteps(workflow, nextSteps);
}

function loadActualWorkflow(): Record<string, unknown> {
  if (!existsSync(ciConfigPath)) {
    throw new Error('缺少文件 .github/workflows/ci.yml');
  }
  const parsed = parseWorkflowYaml(readFileSync(ciConfigPath, 'utf8'));
  if (!isRecord(parsed)) {
    throw new Error('ci.yml 根节点必须为 YAML 映射对象');
  }
  return parsed;
}

const REQUIRED_STAGE_COMMANDS = [
  { unit: 'npm ci', expected: '阶段 1（安装依赖）缺少或顺序不符: 需要 npm ci' },
  {
    unit: 'npm run typecheck',
    expected: '阶段 2（类型检查）缺少或顺序不符: 需要 npm run typecheck',
  },
  {
    unit: 'npm run lint',
    expected: '阶段 3（静态检查）缺少或顺序不符: 需要 npm run lint',
  },
  {
    unit: 'npm run format:check',
    expected: '阶段 3（静态检查）缺少或顺序不符: 需要 npm run format:check',
  },
  {
    unit: 'node scripts/check-imports.mjs',
    expected: '阶段 3（静态检查）缺少或顺序不符: 需要 node scripts/check-imports.mjs',
  },
  {
    unit: 'npx tsx scripts/generate-level-schema.ts --check',
    expected:
      '阶段 4（关卡 Schema 与注册表校验）缺少或顺序不符: 需要 tsx scripts/generate-level-schema.ts --check',
  },
  {
    unit: 'npm run validate:levels',
    expected: '阶段 4（关卡 Schema 与注册表校验）缺少或顺序不符: 需要 npm run validate:levels',
  },
  {
    unit: 'npm run test:unit',
    expected: '阶段 5（单元测试）缺少或顺序不符: 需要 npm run test:unit',
  },
  {
    unit: 'npm run test:integration',
    expected: '阶段 6（集成测试）缺少或顺序不符: 需要 npm run test:integration',
  },
  {
    unit: 'npm run build',
    expected: '阶段 7（生产构建与产物门禁）缺少或顺序不符: 需要 npm run build',
  },
  {
    unit: 'node scripts/check-licenses.mjs',
    expected: '阶段 8（许可与依赖安全审计）缺少或顺序不符: 需要 node scripts/check-licenses.mjs',
  },
  {
    unit: 'npm audit --omit=dev --audit-level=high',
    expected:
      '阶段 8（许可与依赖安全审计）缺少或顺序不符: 需要 npm audit --omit=dev --audit-level=high',
  },
  {
    unit: 'node scripts/check-i18n.mjs',
    expected: '阶段 9（硬编码中文检查）缺少或顺序不符: 需要 node scripts/check-i18n.mjs',
  },
  {
    unit: 'npx playwright install --with-deps chromium firefox webkit',
    expected:
      '阶段 10（端到端测试）缺少或顺序不符: 需要 npx playwright install --with-deps chromium firefox webkit',
  },
  {
    unit: 'npm run test:e2e',
    expected: '阶段 10（端到端测试）缺少或顺序不符: 需要 npm run test:e2e',
  },
] as const;

describe('TASK-006 CI 流水线配置契约', () => {
  describe('YAML 解析与触发配置', () => {
    it('ci.yml 存在且可解析为包含 jobs 的 YAML 映射对象', () => {
      expect(existsSync(ciConfigPath), '缺少文件 .github/workflows/ci.yml').toBe(true);
      if (!existsSync(ciConfigPath)) {
        return;
      }
      const parsed = parseWorkflowYaml(readFileSync(ciConfigPath, 'utf8'));
      expect(isRecord(parsed)).toBe(true);
      if (isRecord(parsed)) {
        expect(isRecord(parsed['jobs']), 'ci.yml 必须包含 jobs 映射').toBe(true);
      }
    });

    it('非法 YAML 语法与重复键在解析时抛出异常', () => {
      expect(() => parseWorkflowYaml('on: [push, pull_request\njobs: {')).toThrow(
        /missed comma between flow collection entries/,
      );
      expect(() => parseWorkflowYaml('on:\n  push:\non:\n  pull_request:\n')).toThrow(
        /duplicated mapping key/,
      );
    });

    it('同时包含 pull_request 与 push 触发的正常配置通过校验', () => {
      const errors = validateWorkflow(createValidWorkflow());
      expect(errors).toEqual([]);
    });

    it('字符串、数组与分支过滤等边界触发配置均被接受', () => {
      const workflowForms: Array<Record<string, unknown>> = [
        { pull_request: null, push: null },
        { pull_request: {}, push: {} },
        { pull_request: { branches: ['main'] }, push: { branches: ['main'] } },
        {
          pull_request: { branches: 'main' },
          push: { branches: ['main'], 'paths-ignore': ['docs/**'] },
        },
        {
          pull_request: { types: ['opened', 'synchronize'] },
          push: { 'branches-ignore': ['release/**'], tags: ['v*'] },
        },
      ];

      for (const onValue of workflowForms) {
        const workflow = createValidWorkflow();
        workflow['on'] = onValue;
        expect(validateWorkflow(workflow)).toEqual([]);
      }

      const arrayWorkflow = createValidWorkflow();
      arrayWorkflow['on'] = ['push', 'pull_request'];
      expect(validateWorkflow(arrayWorkflow)).toEqual([]);
    });

    it('缺少任一必需触发或边界配置非法时断言失败', () => {
      const onlyPush = createValidWorkflow();
      onlyPush['on'] = 'push';
      expect(validateWorkflow(onlyPush)).toContain('缺少 pull_request 触发');

      const onlyPullRequest = createValidWorkflow();
      onlyPullRequest['on'] = ['pull_request'];
      expect(validateWorkflow(onlyPullRequest)).toContain('缺少 push 触发');

      const emptyObject = createValidWorkflow();
      emptyObject['on'] = {};
      expect(validateWorkflow(emptyObject)).toContain('on 触发配置不得为空');

      const emptyArray = createValidWorkflow();
      emptyArray['on'] = [];
      expect(validateWorkflow(emptyArray)).toContain('on 触发配置不得为空');

      const invalidConfigShape = createValidWorkflow();
      invalidConfigShape['on'] = { pull_request: ['opened'], push: null };
      expect(validateWorkflow(invalidConfigShape)).toContain('pull_request 的触发配置必须为对象');

      const emptyBranches = createValidWorkflow();
      emptyBranches['on'] = { pull_request: { branches: [] }, push: null };
      expect(validateWorkflow(emptyBranches)).toContain('pull_request.branches 不得为空数组');

      const emptyPaths = createValidWorkflow();
      emptyPaths['on'] = { pull_request: null, push: { paths: [] } };
      expect(validateWorkflow(emptyPaths)).toContain('push.paths 不得为空数组');

      const conflictingBranches = createValidWorkflow();
      conflictingBranches['on'] = {
        pull_request: { branches: ['main'], 'branches-ignore': ['release/**'] },
        push: null,
      };
      expect(validateWorkflow(conflictingBranches)).toContain(
        'pull_request 不得同时配置 branches 与 branches-ignore',
      );
    });
  });

  describe('§15.7 步骤顺序与报告归档', () => {
    it('真实 ci.yml 通过完整契约校验', () => {
      expect(existsSync(ciConfigPath), '缺少文件 .github/workflows/ci.yml').toBe(true);
      if (!existsSync(ciConfigPath)) {
        return;
      }
      const errors = validateWorkflow(loadActualWorkflow());
      expect(errors, errors.join('\n')).toEqual([]);
    });

    it('正常配置按 §15.7 步骤 1–11 顺序通过校验', () => {
      const errors = validateWorkflow(createValidWorkflow());
      expect(errors).toEqual([]);
    });

    for (const stageCase of REQUIRED_STAGE_COMMANDS) {
      it(`缺少关键步骤命令时校验失败：${stageCase.unit}`, () => {
        const workflow = createValidWorkflow();
        removeCommandUnit(workflow, stageCase.unit);
        const errors = validateWorkflow(workflow);
        expect(errors).toEqual([stageCase.expected]);
      });
    }

    it('步骤顺序颠倒时校验失败并指明缺失阶段', () => {
      const workflow = createValidWorkflow();
      const steps = getSingleJobSteps(workflow);
      const unitIndex = steps.findIndex(
        (step) => typeof step['run'] === 'string' && step['run'].includes('npm run test:unit'),
      );
      const integrationIndex = steps.findIndex(
        (step) => typeof step['run'] === 'string' && step['run'].includes('test:integration'),
      );
      const unitStep = steps[unitIndex];
      const integrationStep = steps[integrationIndex];
      if (
        unitIndex < 0 ||
        integrationIndex < 0 ||
        unitStep === undefined ||
        integrationStep === undefined
      ) {
        throw new Error('夹具缺少 test:unit 或 test:integration 步骤');
      }
      steps[unitIndex] = integrationStep;
      steps[integrationIndex] = unitStep;
      setSingleJobSteps(workflow, steps);

      const errors = validateWorkflow(workflow);
      expect(errors).toEqual(['阶段 6（集成测试）缺少或顺序不符: 需要 npm run test:integration']);
    });

    it('同一阶段内多个命令拆分为独立 step 时仍按顺序通过', () => {
      const workflow = createValidWorkflow();
      const steps = getSingleJobSteps(workflow);
      const staticCheckIndex = steps.findIndex(
        (step) => typeof step['run'] === 'string' && step['run'].includes('npm run lint'),
      );
      const staticCheckStep = steps[staticCheckIndex];
      if (staticCheckIndex < 0 || staticCheckStep === undefined) {
        throw new Error('夹具缺少静态检查步骤');
      }
      const run = staticCheckStep['run'];
      if (typeof run !== 'string') {
        throw new Error('夹具静态检查步骤缺少 run');
      }
      const splitSteps: Array<Record<string, unknown>> = run
        .split('&&')
        .map((part) => part.trim())
        .map((command, index) => ({ name: `Static check ${index + 1}`, run: command }));
      steps.splice(staticCheckIndex, 1, ...splitSteps);
      setSingleJobSteps(workflow, steps);

      expect(validateWorkflow(workflow)).toEqual([]);
    });

    it('缺少报告归档步骤或归档早于 E2E 时校验失败', () => {
      const withoutArchive = createValidWorkflow();
      const archivedSteps = getSingleJobSteps(withoutArchive).filter(
        (step) => step['uses'] !== 'actions/upload-artifact@v4',
      );
      setSingleJobSteps(withoutArchive, archivedSteps);
      expect(validateWorkflow(withoutArchive)).toEqual([
        '阶段 11（归档报告）缺少上传归档动作: actions/upload-artifact',
      ]);

      const archiveTooEarly = createValidWorkflow();
      const steps = getSingleJobSteps(archiveTooEarly);
      const archiveIndex = steps.findIndex((step) => step['uses'] === 'actions/upload-artifact@v4');
      const e2eIndex = steps.findIndex(
        (step) => typeof step['run'] === 'string' && step['run'].includes('npm run test:e2e'),
      );
      const archiveStep = steps[archiveIndex];
      if (archiveIndex < 0 || e2eIndex < 0 || archiveStep === undefined) {
        throw new Error('夹具缺少归档或 E2E 步骤');
      }
      steps.splice(archiveIndex, 1);
      const insertAt = archiveIndex < e2eIndex ? e2eIndex - 1 : e2eIndex;
      steps.splice(insertAt, 0, archiveStep);
      setSingleJobSteps(archiveTooEarly, steps);
      expect(validateWorkflow(archiveTooEarly)).toEqual([
        '阶段 11（归档报告）缺少上传归档动作: actions/upload-artifact',
      ]);
    });

    it('归档路径缺少任一要求报告类型时校验失败并指明类型', () => {
      const workflow = createValidWorkflow();
      const steps = getSingleJobSteps(workflow);
      const archiveStep = steps.find((step) => step['uses'] === 'actions/upload-artifact@v4');
      if (archiveStep === undefined) {
        throw new Error('夹具缺少归档步骤');
      }
      const withValue = archiveStep['with'];
      if (!isRecord(withValue)) {
        throw new Error('夹具归档步骤缺少 with');
      }
      const paths = withValue['path'];
      if (!Array.isArray(paths)) {
        throw new Error('夹具归档步骤缺少 path');
      }
      withValue['path'] = paths.filter((item) => item !== 'reports/playthroughs.json');
      setSingleJobSteps(workflow, steps);

      expect(validateWorkflow(workflow)).toEqual(['阶段 11（归档报告）缺少归档路径: 通关记录']);
    });

    it('归档报告拆分到多个 upload-artifact 步骤时合并校验通过', () => {
      const workflow = createValidWorkflow();
      const steps = getSingleJobSteps(workflow);
      const archiveIndex = steps.findIndex((step) => step['uses'] === 'actions/upload-artifact@v4');
      const archiveStep = steps[archiveIndex];
      if (archiveIndex < 0 || archiveStep === undefined) {
        throw new Error('夹具缺少归档步骤');
      }
      const withValue = archiveStep['with'];
      if (!isRecord(withValue)) {
        throw new Error('夹具归档步骤缺少 with');
      }
      const paths = withValue['path'];
      if (!Array.isArray(paths)) {
        throw new Error('夹具归档步骤缺少 path');
      }
      withValue['path'] = paths.slice(0, 2);
      steps.splice(archiveIndex + 1, 0, {
        name: 'Archive remaining reports',
        uses: 'actions/upload-artifact@v4',
        with: {
          name: 'ci-reports-extra',
          path: paths.slice(2),
          'if-no-files-found': 'error',
        },
      });
      setSingleJobSteps(workflow, steps);

      expect(validateWorkflow(workflow)).toEqual([]);
    });

    it('真实归档路径均由仓库内脚本/测试/配置生成', () => {
      expect(validateReportProducers(projectRoot)).toEqual([]);
    });

    it('归档路径使用旧目录或不存在的报告路径时校验失败', () => {
      const workflow = createValidWorkflow();
      const steps = getSingleJobSteps(workflow);
      const archiveStep = steps.find((step) => step['uses'] === 'actions/upload-artifact@v4');
      if (archiveStep === undefined) {
        throw new Error('夹具缺少归档步骤');
      }
      const withValue = archiveStep['with'];
      if (!isRecord(withValue) || !Array.isArray(withValue['path'])) {
        throw new Error('夹具归档步骤缺少 path');
      }
      withValue['path'] = withValue['path'].map((item) =>
        item === 'reports/playthroughs.json' ? 'reports/playthrough/' : item,
      );
      setSingleJobSteps(workflow, steps);

      expect(validateWorkflow(workflow)).toEqual(['阶段 11（归档报告）缺少归档路径: 通关记录']);
    });

    it('归档步骤使用 if-no-files-found: warn 时校验失败', () => {
      const workflow = createValidWorkflow();
      const steps = getSingleJobSteps(workflow);
      const archiveStep = steps.find((step) => step['uses'] === 'actions/upload-artifact@v4');
      if (archiveStep === undefined) {
        throw new Error('夹具缺少归档步骤');
      }
      const withValue = archiveStep['with'];
      if (!isRecord(withValue)) {
        throw new Error('夹具归档步骤缺少 with');
      }
      withValue['if-no-files-found'] = 'warn';
      setSingleJobSteps(workflow, steps);

      expect(validateWorkflow(workflow)).toEqual([
        '阶段 11（归档报告）必须设置 if-no-files-found: error，报告缺失不得静默跳过',
      ]);
    });

    it('步骤 5 使用 npm run test:unit（脚本内启用覆盖率）且步骤 10 安装三种浏览器', () => {
      const workflow = loadActualWorkflow();
      const units = collectCommandUnits(collectSteps(workflow, [])).map((unit) => unit.command);
      expect(units).toContain('npm run test:unit');
      expect(units.some((command) => command.includes('test:unit -- --coverage'))).toBe(false);
      const installIndex = units.indexOf(
        'npx playwright install --with-deps chromium firefox webkit',
      );
      const e2eIndex = units.indexOf('npm run test:e2e');
      expect(installIndex).toBeGreaterThanOrEqual(0);
      expect(e2eIndex).toBeGreaterThan(installIndex);
    });

    it('test:unit 启用覆盖率且 vitest.config.ts 配置核心与整体行覆盖率阈值', () => {
      const pkg = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8')) as {
        scripts?: Record<string, unknown>;
      };
      expect(String(pkg.scripts?.['test:unit'] ?? '')).toMatch(/vitest\s+run\s+--coverage/);
      const vitestSource = readFileSync(join(projectRoot, 'vitest.config.ts'), 'utf8');
      expect(vitestSource).toMatch(/provider:\s*'v8'/);
      expect(vitestSource).toMatch(/lines:\s*70/);
      expect(vitestSource).toMatch(/'src\/core\/\*\*\/\*\.ts':\s*\{\s*lines:\s*85/);
    });

    it('步骤 10 缺少浏览器安装或缺少任一浏览器时校验失败', () => {
      const workflow = createValidWorkflow();
      removeCommandUnit(workflow, 'npx playwright install --with-deps chromium firefox webkit');
      expect(validateWorkflow(workflow)).toEqual([
        '阶段 10（端到端测试）缺少或顺序不符: 需要 npx playwright install --with-deps chromium firefox webkit',
      ]);

      const missingFirefox = createValidWorkflow();
      const steps = getSingleJobSteps(missingFirefox);
      const installStep = steps.find(
        (step) =>
          typeof step['run'] === 'string' &&
          String(step['run']).includes('playwright install --with-deps'),
      );
      if (installStep === undefined) {
        throw new Error('夹具缺少浏览器安装步骤');
      }
      installStep['run'] = 'npx playwright install --with-deps chromium webkit';
      setSingleJobSteps(missingFirefox, steps);
      expect(validateWorkflow(missingFirefox)).toEqual([
        '阶段 10（端到端测试）缺少或顺序不符: 需要 npx playwright install --with-deps chromium firefox webkit',
      ]);
    });
  });

  describe('安全边界：无外网部署与密钥引用', () => {
    it('出现密钥类环境变量或 secrets 引用时校验失败', () => {
      const envWorkflow = createValidWorkflow();
      const envSteps = getSingleJobSteps(envWorkflow);
      envSteps.push({
        name: 'Pass token to script',
        env: { NPM_TOKEN: 'plain-value' },
        run: 'echo ready',
      });
      setSingleJobSteps(envWorkflow, envSteps);
      const envErrors = validateWorkflow(envWorkflow);
      expect(envErrors).toHaveLength(1);
      expect(
        envErrors.some(
          (message) =>
            message.startsWith('不得声明密钥类变量或字段: ') && message.endsWith('.env.NPM_TOKEN'),
        ),
      ).toBe(true);

      const secretRefWorkflow = createValidWorkflow();
      const secretSteps = getSingleJobSteps(secretRefWorkflow);
      secretSteps.push({
        name: 'Echo secret',
        run: 'echo ${{ secrets.RELEASE_TOKEN }}',
      });
      setSingleJobSteps(secretRefWorkflow, secretSteps);
      const secretErrors = validateWorkflow(secretRefWorkflow);
      expect(secretErrors).toHaveLength(1);
      expect(
        secretErrors.some(
          (message) => message.startsWith('不得引用密钥: ') && message.endsWith('.run'),
        ),
      ).toBe(true);
    });

    it('出现部署环境、部署作业或外网部署命令时校验失败', () => {
      const environmentWorkflow = createValidWorkflow();
      const jobsValue = environmentWorkflow['jobs'];
      if (!isRecord(jobsValue)) {
        throw new Error('夹具缺少 jobs');
      }
      const ciJob = jobsValue['ci'];
      if (!isRecord(ciJob)) {
        throw new Error('夹具缺少 ci 任务');
      }
      ciJob['environment'] = { name: 'production' };
      expect(validateWorkflow(environmentWorkflow)).toEqual([
        '不得配置部署环境（environment）: jobs.ci.environment',
      ]);

      const deployJobWorkflow = createValidWorkflow();
      const deployJobs = deployJobWorkflow['jobs'];
      if (!isRecord(deployJobs)) {
        throw new Error('夹具缺少 jobs');
      }
      deployJobs['deploy'] = {
        'runs-on': 'ubuntu-latest',
        steps: [{ name: 'Run command', run: 'echo ready' }],
      };
      const deployJobErrors = validateWorkflow(deployJobWorkflow);
      expect(deployJobErrors).toEqual(['不得包含外网部署配置: jobs.deploy（命中 deploy）']);

      const deployActionWorkflow = createValidWorkflow();
      const actionSteps = getSingleJobSteps(deployActionWorkflow);
      actionSteps.push({
        name: 'Pages publish',
        uses: 'peaceiris/actions-gh-pages@v4',
      });
      setSingleJobSteps(deployActionWorkflow, actionSteps);
      const deployActionErrors = validateWorkflow(deployActionWorkflow);
      expect(deployActionErrors).toHaveLength(1);
      expect(
        deployActionErrors.some(
          (message) => message.startsWith('不得包含外网部署配置: ') && message.includes('gh-pages'),
        ),
      ).toBe(true);

      const deployCommandWorkflow = createValidWorkflow();
      const commandSteps = getSingleJobSteps(deployCommandWorkflow);
      commandSteps.push({
        name: 'Upload dist',
        run: 'scp -r dist user@example.com:/var/www',
      });
      setSingleJobSteps(deployCommandWorkflow, commandSteps);
      const deployCommandErrors = validateWorkflow(deployCommandWorkflow);
      expect(deployCommandErrors).toHaveLength(1);
      expect(
        deployCommandErrors.some(
          (message) => message.startsWith('不得包含外网部署配置: ') && message.includes('命中 scp'),
        ),
      ).toBe(true);
    });

    it('常规 checkout、setup-node 与 upload-artifact 动作不被误判', () => {
      const workflow = createValidWorkflow();
      const steps = getSingleJobSteps(workflow);
      expect(steps.some((step) => step['uses'] === 'actions/checkout@v4')).toBe(true);
      expect(steps.some((step) => step['uses'] === 'actions/setup-node@v4')).toBe(true);
      expect(steps.some((step) => step['uses'] === 'actions/upload-artifact@v4')).toBe(true);
      expect(validateWorkflow(workflow)).toEqual([]);
    });
  });
});
