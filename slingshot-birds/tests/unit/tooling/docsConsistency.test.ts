import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const readmePath = join(projectRoot, 'README.md');
const checklistPath = join(projectRoot, 'docs', 'acceptance', 'release-checklist.md');
const acceptanceDir = join(projectRoot, 'docs', 'acceptance');
const packageJsonPath = join(projectRoot, 'package.json');

const README_REQUIRED_SECTIONS = [
  '产品简介',
  '环境要求',
  '安装',
  '开发',
  '构建',
  '测试',
  '关卡校验',
  '部署',
  '目录结构',
  '测试构建与生产构建差异',
  '可用脚本',
  '已知不支持项',
] as const;

const README_REQUIRED_TOPICS = [
  '账号',
  '服务端',
  '关卡编辑器',
  '广告',
  'Android',
  'Rovio',
  '多语言',
  '排行榜',
];

const ACCEPTANCE_DOCS = [
  'performance.md',
  'reliability.md',
  'security.md',
  'compatibility.md',
  'accessibility.md',
] as const;

const BLOCKED_ITEMS = [
  'NFR-USE-01',
  'NFR-USE-02',
  'NFR-USE-03',
  'NFR-USE-04',
  'CT-001',
  'CT-002',
  'CT-003',
  'CT-004',
  'CT-005',
  'PT-001',
  'PT-002',
  'PT-003',
  'PT-004',
  'PT-005',
  'PT-006',
  'DPR 1',
  'DPR 2',
  'RT-001',
  'RT-002',
  'RT-003',
  'RT-004',
  'RT-005',
  'RT-006',
  'ST-001',
  'ST-002',
  'ST-003',
  'ST-004',
  'ST-005',
] as const;

const GATE_COMMANDS: readonly { step: number; commands: readonly string[] }[] = [
  { step: 1, commands: ['npm ci'] },
  { step: 2, commands: ['npm run typecheck'] },
  {
    step: 3,
    commands: ['npm run lint', 'npm run format:check', 'node scripts/check-imports.mjs'],
  },
  {
    step: 4,
    commands: ['generate-level-schema.ts --check', 'npm run validate:levels'],
  },
  { step: 5, commands: ['npm run test:unit'] },
  { step: 6, commands: ['npm run test:integration'] },
  { step: 7, commands: ['npm run build'] },
  {
    step: 8,
    commands: ['node scripts/check-licenses.mjs', 'npm audit --omit=dev --audit-level=high'],
  },
  { step: 9, commands: ['node scripts/check-i18n.mjs'] },
  { step: 10, commands: ['npm run test:e2e'] },
];

const ARCHIVE_REQUIREMENTS: readonly { label: string; pattern: RegExp }[] = [
  { label: '覆盖率摘要', pattern: /覆盖率摘要|coverage/i },
  { label: '许可证清单', pattern: /许可证清单|licenses\.json/i },
  { label: 'E2E 报告', pattern: /E2E 报告|playwright-report/i },
  { label: '通关记录', pattern: /通关记录|playthrough/i },
  { label: '构建体积报告', pattern: /构建体积报告|build-size/i },
];

const UNCOVERED_KEYWORDS = [
  '仅键盘',
  'Firefox',
  'WebKit',
  '最低版本',
  'npm audit',
  '构建体积报告',
] as const;

const BLOCKED_ID_PATTERN = /\b(?:PT-\d{3}|RT-\d{3}|ST-\d{3}|CT-\d{3}|NFR-USE-\d{2})\b|DPR [12]/g;

function readText(absolutePath: string, label: string): string {
  if (!existsSync(absolutePath)) {
    throw new Error(`缺少文件: ${label}`);
  }
  return readFileSync(absolutePath, 'utf8');
}

function collectMatches(source: string, pattern: RegExp): RegExpExecArray[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const regex = new RegExp(pattern.source, flags);
  const matches: RegExpExecArray[] = [];
  let match = regex.exec(source);
  while (match !== null) {
    matches.push(match);
    if (match[0] === '') {
      regex.lastIndex += 1;
    }
    match = regex.exec(source);
  }
  return matches;
}

function loadPackageScripts(): Record<string, string> {
  const parsed: unknown = JSON.parse(readText(packageJsonPath, 'package.json'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('package.json 根节点必须为对象');
  }
  const scripts = (parsed as { scripts?: unknown }).scripts;
  if (typeof scripts !== 'object' || scripts === null || Array.isArray(scripts)) {
    throw new Error('package.json 缺少 scripts 对象');
  }
  const result: Record<string, string> = {};
  for (const [name, command] of Object.entries(scripts)) {
    if (typeof command !== 'string') {
      throw new Error(`package.json scripts.${name} 必须为字符串`);
    }
    result[name] = command;
  }
  return result;
}

function extractH2Headings(markdown: string): string[] {
  return collectMatches(markdown, /^##\s+(.+?)\s*$/gm).map((match) => match[1] ?? '');
}

function findSection(markdown: string, keyword: string): string | null {
  const lines = markdown.split(/\r?\n/);
  let start = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (/^##\s+/.test(line) && line.includes(keyword)) {
      start = index + 1;
      break;
    }
  }
  if (start < 0) {
    return null;
  }
  const collected: string[] = [];
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (/^##\s+/.test(line)) {
      break;
    }
    collected.push(line);
  }
  return collected.join('\n');
}

function parseReadmeScriptTable(markdown: string, errors: string[]): Map<string, string> {
  const table = new Map<string, string>();
  const section = findSection(markdown, '可用脚本');
  if (section === null) {
    errors.push('README 缺少必需章节: 可用脚本');
    return table;
  }
  const rowPattern = /^\|\s*`([^`]+)`\s*\|\s*`([^`\r\n]+)`\s*\|/gm;
  for (const match of collectMatches(section, rowPattern)) {
    const name = match[1];
    const command = match[2];
    if (name !== undefined && command !== undefined) {
      table.set(name.trim(), command.trim());
    }
  }
  return table;
}

function validateReadme(markdown: string, scripts: Record<string, string>): string[] {
  const errors: string[] = [];
  const headings = extractH2Headings(markdown);

  for (const section of README_REQUIRED_SECTIONS) {
    if (!headings.some((heading) => heading.includes(section))) {
      errors.push(`README 缺少必需章节: ${section}`);
    }
  }

  if (!/Node(?:\.js)?[^\n]{0,40}22\.12\.0/.test(markdown)) {
    errors.push('README 缺少 Node ≥22.12.0 要求');
  }

  if (!markdown.includes('npm ci')) {
    errors.push('README 缺少安装命令: npm ci');
  }

  if (!markdown.includes('dist/')) {
    errors.push('README 缺少 dist/ 静态托管说明');
  }

  if (!markdown.includes('VITE_TEST_HOOKS') || !markdown.includes('build:test')) {
    errors.push('README 缺少测试构建与生产构建差异说明');
  }

  for (const topic of README_REQUIRED_TOPICS) {
    if (!markdown.includes(topic)) {
      errors.push(`README 已知不支持项缺少内容: ${topic}`);
    }
  }

  const table = parseReadmeScriptTable(markdown, errors);
  for (const [name, command] of Object.entries(scripts)) {
    const documented = table.get(name);
    if (documented === undefined) {
      errors.push(`README 脚本表缺少脚本: ${name}`);
    } else if (documented !== command) {
      errors.push(
        `README 脚本 ${name} 命令与 package.json 不一致: README="${documented}" package.json="${command}"`,
      );
    }
  }
  for (const name of table.keys()) {
    if (!Object.prototype.hasOwnProperty.call(scripts, name)) {
      errors.push(`README 脚本表包含 package.json 不存在的脚本: ${name}`);
    }
  }

  for (const match of collectMatches(markdown, /\bnpm\s+run\s+([A-Za-z0-9:._-]+)/g)) {
    const name = match[1] ?? '';
    if (name.length > 0 && !Object.prototype.hasOwnProperty.call(scripts, name)) {
      errors.push(`README 引用了不存在的脚本: npm run ${name}`);
    }
  }

  return errors;
}

function validateChecklist(markdown: string): string[] {
  const errors: string[] = [];
  const headings = extractH2Headings(markdown);

  for (const section of ['门禁序列', '验收记录', '阻塞项', '未覆盖项', '发布判定']) {
    if (!headings.some((heading) => heading.includes(section))) {
      errors.push(`发布检查清单缺少必需章节: ${section}`);
    }
  }

  if (!/发布状态[^\n]*阻塞/.test(markdown)) {
    errors.push('发布检查清单须如实标注发布状态为阻塞');
  }

  for (let step = 1; step <= 11; step += 1) {
    const checkbox = new RegExp(`^\\s*-\\s*\\[[ xX]\\]\\s*${step}\\.\\s`, 'm');
    if (!checkbox.test(markdown)) {
      errors.push(`发布检查清单缺少门禁步骤 ${step} 勾选项`);
    }
  }

  const gateSection = findSection(markdown, '门禁序列');
  if (gateSection === null) {
    errors.push('发布检查清单缺少门禁序列章节');
  } else {
    let cursor = 0;
    for (const group of GATE_COMMANDS) {
      for (const command of group.commands) {
        const found = gateSection.indexOf(command, cursor);
        if (found < 0) {
          errors.push(`门禁步骤 ${group.step} 缺少命令或顺序不符: ${command}`);
        } else {
          cursor = found + command.length;
        }
      }
    }
  }

  for (const requirement of ARCHIVE_REQUIREMENTS) {
    if (!requirement.pattern.test(markdown)) {
      errors.push(`发布检查清单缺少归档报告项: ${requirement.label}`);
    }
  }

  for (const doc of ACCEPTANCE_DOCS) {
    if (!markdown.includes(`docs/acceptance/${doc}`)) {
      errors.push(`发布检查清单缺少验收记录引用: docs/acceptance/${doc}`);
    }
  }

  const blockedSection = findSection(markdown, '阻塞项');
  if (blockedSection === null) {
    errors.push('发布检查清单缺少阻塞项章节');
  } else {
    for (const item of BLOCKED_ITEMS) {
      if (!blockedSection.includes(item)) {
        errors.push(`发布检查清单阻塞项遗漏: ${item}`);
      }
    }
    if (!blockedSection.includes('阻塞')) {
      errors.push('发布检查清单阻塞项章节须如实标注阻塞');
    }
  }

  const uncoveredSection = findSection(markdown, '未覆盖项');
  if (uncoveredSection === null) {
    errors.push('发布检查清单缺少未覆盖项章节');
  } else {
    const lowered = uncoveredSection.toLowerCase();
    for (const keyword of UNCOVERED_KEYWORDS) {
      if (!lowered.includes(keyword.toLowerCase())) {
        errors.push(`发布检查清单未覆盖项遗漏: ${keyword}`);
      }
    }
  }

  return errors;
}

function loadAcceptanceDocs(): { name: string; text: string }[] {
  return ACCEPTANCE_DOCS.map((name) => ({
    name,
    text: readText(join(acceptanceDir, name), `docs/acceptance/${name}`),
  }));
}

describe('README 与 package.json 一致性', () => {
  it('README 章节齐全且脚本表与 package.json scripts 完全一致', () => {
    const scripts = loadPackageScripts();
    const readme = readText(readmePath, 'README.md');
    expect(Object.keys(scripts).length).toBeGreaterThan(0);
    expect(validateReadme(readme, scripts)).toEqual([]);
  });

  it('README 命令与脚本不一致时被拒绝', () => {
    const scripts = loadPackageScripts();
    const readme = readText(readmePath, 'README.md');
    const mismatched = readme.replace(/\|\s*`dev`\s*\|\s*`vite`\s*\|/, '| `dev` | `vite build` |');
    expect(mismatched).not.toBe(readme);
    const errors = validateReadme(mismatched, scripts);
    expect(errors.join('\n')).toContain('README 脚本 dev 命令与 package.json 不一致');
  });

  it('README 引用不存在的脚本时被拒绝', () => {
    const scripts = loadPackageScripts();
    const readme = readText(readmePath, 'README.md');
    const errors = validateReadme(`${readme}\n\n执行 \`npm run deploy\` 发布。\n`, scripts);
    expect(errors.join('\n')).toContain('README 引用了不存在的脚本: npm run deploy');
  });

  it('README 缺少必需章节时被拒绝', () => {
    const scripts = loadPackageScripts();
    const readme = readText(readmePath, 'README.md');
    const missingStructure = readme.replace(/^##\s+目录结构.*$/m, '');
    expect(missingStructure).not.toBe(readme);
    const errors = validateReadme(missingStructure, scripts);
    expect(errors.join('\n')).toContain('README 缺少必需章节: 目录结构');
  });
});

describe('发布检查清单完整性', () => {
  it('按方案设计 §15.7 覆盖 11 步门禁、归档项、验收记录、阻塞项与未覆盖项', () => {
    const checklist = readText(checklistPath, 'docs/acceptance/release-checklist.md');
    expect(validateChecklist(checklist)).toEqual([]);
  });

  it('验收记录均为阻塞状态且清单如实收录全部阻塞项', () => {
    const checklist = readText(checklistPath, 'docs/acceptance/release-checklist.md');
    const docs = loadAcceptanceDocs();
    const blockedIds = new Set<string>();
    for (const doc of docs) {
      expect(doc.text, doc.name).toContain('记录状态：**阻塞**');
      expect(checklist, doc.name).toContain(`docs/acceptance/${doc.name}`);
      for (const match of collectMatches(doc.text, BLOCKED_ID_PATTERN)) {
        blockedIds.add(match[0]);
      }
    }
    expect(blockedIds.size).toBeGreaterThanOrEqual(BLOCKED_ITEMS.length);
    for (const id of blockedIds) {
      expect(checklist, `阻塞项 ${id}`).toContain(id);
    }
  });

  it('遗漏门禁步骤或门禁命令时被拒绝', () => {
    const checklist = readText(checklistPath, 'docs/acceptance/release-checklist.md');
    const missingIntegration = checklist.replace(/^- \[ \] 6\..*$/m, '');
    expect(missingIntegration).not.toBe(checklist);
    expect(validateChecklist(missingIntegration).join('\n')).toContain('门禁步骤 6');

    const missingI18n = checklist.replace('node scripts/check-i18n.mjs', 'check-i18n');
    expect(missingI18n).not.toBe(checklist);
    expect(validateChecklist(missingI18n).join('\n')).toContain('门禁步骤 9');
  });

  it('缺少阻塞项/未覆盖项或伪造状态时被拒绝', () => {
    const checklist = readText(checklistPath, 'docs/acceptance/release-checklist.md');
    const withoutUncovered = checklist.replace(/^##\s+4\.\s+未覆盖项.*$/m, '');
    expect(withoutUncovered).not.toBe(checklist);
    expect(validateChecklist(withoutUncovered).join('\n')).toContain('未覆盖项');

    const withoutBlocker = checklist.replace(/RT-006/g, '');
    expect(withoutBlocker).not.toBe(checklist);
    expect(validateChecklist(withoutBlocker).join('\n')).toContain('RT-006');

    const claimedReleased = checklist.replace(/发布状态[^\n]*阻塞/, '发布状态：**可发布**');
    expect(claimedReleased).not.toBe(checklist);
    expect(validateChecklist(claimedReleased).join('\n')).toContain('发布状态');
  });
});
