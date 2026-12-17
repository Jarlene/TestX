import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

const REQUIRED_OUTPUT_FILES = [
  'index.html',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.node.json',
  'vite.config.ts',
  'vitest.config.ts',
  'playwright.config.ts',
  'eslint.config.js',
  '.prettierrc.json',
  '.gitignore',
  '.env.test',
  'src/vite-env.d.ts',
] as const;

const REQUIRED_PINNED_VERSIONS = {
  typescript: '5.9.3',
  vite: '7.3.8',
  'matter-js': '0.20.0',
  '@types/matter-js': '0.20.2',
  vitest: '5.1.2',
  '@vitest/coverage-v8': '5.1.2',
  '@playwright/test': '1.66.0',
  eslint: '9.39.5',
  'typescript-eslint': '8.76.0',
  prettier: '3.10.3',
  tsx: '4.23.16',
  '@types/node': '24.19.5',
} as const;

const REQUIRED_SCRIPTS = [
  'dev',
  'typecheck',
  'lint',
  'check:imports',
  'format:check',
  'validate:levels',
  'generate:schema',
  'prebuild',
  'build',
  'postbuild',
  'build:check',
  'test:unit',
  'test:integration',
  'test:e2e',
  'build:test',
  'test',
] as const;

const EXPECTED_POSTBUILD_CHAIN = [
  'npm run check-build',
  'npm run check-i18n',
  'npm run check-licenses',
  'npm run check-imports',
] as const;

const REQUIRED_STRICT_COMPILER_OPTIONS = [
  'strict',
  'noUncheckedIndexedAccess',
  'exactOptionalPropertyTypes',
  'noImplicitOverride',
  'noFallthroughCasesInSwitch',
] as const;

const EXPECTED_VITE_TARGET = ['chrome80', 'edge79', 'safari13.1', 'firefox72'] as const;

const DEPENDENCY_SECTIONS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readText(relPath: string): string {
  const absolutePath = join(projectRoot, relPath);
  if (!existsSync(absolutePath)) {
    throw new Error(`缺少必需文件: ${relPath}`);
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

function parseJsonFile(relPath: string): unknown {
  const parsed: unknown = JSON.parse(readText(relPath));
  return parsed;
}

function stripJsonComments(input: string): string {
  let output = '';
  let index = 0;
  let inString = false;

  while (index < input.length) {
    const char = input.charAt(index);
    if (inString) {
      output += char;
      if (char === '\\') {
        const escaped = input.charAt(index + 1);
        if (escaped.length > 0) {
          output += escaped;
          index += 2;
          continue;
        }
      } else if (char === '"') {
        inString = false;
      }
      index += 1;
      continue;
    }

    if (char === '"') {
      inString = true;
      output += char;
      index += 1;
      continue;
    }

    if (char === '/' && input.charAt(index + 1) === '/') {
      while (index < input.length && input.charAt(index) !== '\n') {
        index += 1;
      }
      continue;
    }

    if (char === '/' && input.charAt(index + 1) === '*') {
      index += 2;
      while (index < input.length) {
        if (input.charAt(index) === '*' && input.charAt(index + 1) === '/') {
          index += 2;
          break;
        }
        index += 1;
      }
      continue;
    }

    output += char;
    index += 1;
  }

  return output;
}

function parseJsonc(text: string): unknown {
  const withoutComments = stripJsonComments(text);
  const withoutTrailingCommas = withoutComments.replace(/,(\s*[}\]])/g, '$1');
  const parsed: unknown = JSON.parse(withoutTrailingCommas);
  return parsed;
}

function parseJsoncFile(relPath: string): unknown {
  return parseJsonc(readText(relPath));
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`${label} 必须是 JSON 对象`);
  }
  return value;
}

function loadPackageJson(): Record<string, unknown> {
  return requireRecord(parseJsonFile('package.json'), 'package.json');
}

function loadTsConfig(): Record<string, unknown> {
  return requireRecord(parseJsoncFile('tsconfig.json'), 'tsconfig.json');
}

function loadTsConfigNode(): Record<string, unknown> {
  return requireRecord(parseJsoncFile('tsconfig.node.json'), 'tsconfig.node.json');
}

function collectDependencies(pkg: Record<string, unknown>): Map<string, string> {
  const result = new Map<string, string>();
  for (const section of ['dependencies', 'devDependencies'] as const) {
    const sectionValue = pkg[section];
    if (!isRecord(sectionValue)) {
      continue;
    }
    for (const [name, version] of Object.entries(sectionValue)) {
      if (typeof version === 'string') {
        result.set(name, version);
      }
    }
  }
  return result;
}

function collectAllDependencyEntries(pkg: Record<string, unknown>): Map<string, string> {
  const result = new Map<string, string>();
  for (const section of DEPENDENCY_SECTIONS) {
    const sectionValue = pkg[section];
    if (!isRecord(sectionValue)) {
      continue;
    }
    for (const [name, version] of Object.entries(sectionValue)) {
      if (typeof version === 'string') {
        result.set(name, version);
      }
    }
  }
  return result;
}

function splitCommandChain(command: string): string[] {
  return command
    .split('&&')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function arraysEqual(actual: readonly string[], expected: readonly string[]): boolean {
  return (
    actual.length === expected.length && actual.every((item, index) => item === expected[index])
  );
}

function validatePackageJson(value: unknown): string[] {
  if (!isRecord(value)) {
    return ['package.json 必须是 JSON 对象'];
  }

  const errors: string[] = [];
  const scriptsValue = value['scripts'];
  const scripts: Record<string, unknown> = isRecord(scriptsValue) ? scriptsValue : {};
  if (!isRecord(scriptsValue)) {
    errors.push('package.json 缺少 scripts 对象');
  }

  for (const name of REQUIRED_SCRIPTS) {
    const command = scripts[name];
    if (typeof command !== 'string' || command.trim().length === 0) {
      errors.push(`缺少必需脚本或脚本命令为空: ${name}`);
    }
  }

  const prebuild = scripts['prebuild'];
  if (typeof prebuild === 'string' && prebuild.trim() !== 'npm run validate:levels') {
    errors.push(`prebuild 必须为 "npm run validate:levels"，实际为 "${prebuild}"`);
  }

  const postbuild = scripts['postbuild'];
  if (typeof postbuild === 'string') {
    const chain = splitCommandChain(postbuild);
    if (!arraysEqual(chain, EXPECTED_POSTBUILD_CHAIN)) {
      errors.push(
        `postbuild 必须依次执行 ${EXPECTED_POSTBUILD_CHAIN.join('、')}，实际为 "${postbuild}"`,
      );
    }
  }

  const declaredDependencies = collectDependencies(value);
  for (const [name, expectedVersion] of Object.entries(REQUIRED_PINNED_VERSIONS)) {
    const actualVersion = declaredDependencies.get(name);
    if (actualVersion === undefined) {
      errors.push(`缺少锁定依赖: ${name}@${expectedVersion}`);
    } else if (actualVersion !== expectedVersion) {
      errors.push(`依赖 ${name} 必须精确锁定为 ${expectedVersion}，实际为 ${actualVersion}`);
    }
  }

  const allDependencies = collectAllDependencyEntries(value);
  const reportedRangeDependencies = new Set<string>();
  for (const [name, version] of allDependencies) {
    if (/^[\^~]/.test(version) && !reportedRangeDependencies.has(name)) {
      reportedRangeDependencies.add(name);
      errors.push(`依赖 ${name} 不得使用 ^ 或 ~ 范围符: ${version}`);
    }
  }

  const engines = value['engines'];
  if (!isRecord(engines) || typeof engines['node'] !== 'string') {
    errors.push('package.json 缺少 engines.node 配置');
  } else if (engines['node'].trim() !== '>=22.12.0') {
    errors.push(`engines.node 必须为 ">=22.12.0"，实际为 "${engines['node']}"`);
  }

  return errors;
}

function validatePackageLock(lockValue: unknown, pkgValue: unknown): string[] {
  if (!isRecord(lockValue)) {
    return ['package-lock.json 必须是 JSON 对象'];
  }

  const errors: string[] = [];
  const lockfileVersion = lockValue['lockfileVersion'];
  if (typeof lockfileVersion !== 'number' || lockfileVersion < 2) {
    errors.push('package-lock.json 缺少有效的 lockfileVersion（需要 >= 2）');
  }

  const packagesValue = lockValue['packages'];
  if (!isRecord(packagesValue)) {
    errors.push('package-lock.json 缺少 packages 字段');
    return errors;
  }

  const rootPackage = packagesValue[''];
  if (!isRecord(rootPackage)) {
    errors.push('package-lock.json 缺少根包条目 packages[""]');
    return errors;
  }

  const lockedDependencies = collectDependencies(rootPackage);
  const declaredDependencies = isRecord(pkgValue)
    ? collectDependencies(pkgValue)
    : new Map<string, string>();
  for (const [name, expectedVersion] of Object.entries(REQUIRED_PINNED_VERSIONS)) {
    const declared = declaredDependencies.get(name);
    if (declared !== undefined && declared !== expectedVersion) {
      errors.push(`package.json 中依赖 ${name} 与期望精确版本 ${expectedVersion} 不一致`);
      continue;
    }
    const locked = lockedDependencies.get(name);
    if (locked === undefined) {
      errors.push(`package-lock.json 锁定条目缺少依赖: ${name}`);
    } else if (locked !== expectedVersion) {
      errors.push(
        `package-lock.json 中依赖 ${name} 版本必须为 ${expectedVersion}，实际为 ${locked}`,
      );
    }
  }

  return errors;
}

function validateTsConfig(value: unknown): string[] {
  if (!isRecord(value)) {
    return ['tsconfig.json 必须是 JSON 对象'];
  }

  const errors: string[] = [];
  const compilerOptions = value['compilerOptions'];
  if (!isRecord(compilerOptions)) {
    return ['tsconfig.json 缺少 compilerOptions 对象'];
  }

  for (const option of REQUIRED_STRICT_COMPILER_OPTIONS) {
    if (compilerOptions[option] !== true) {
      errors.push(`编译选项 ${option} 必须为 true，实际为 ${String(compilerOptions[option])}`);
    }
  }

  if (compilerOptions['target'] !== 'ES2019') {
    errors.push(`编译选项 target 必须为 "ES2019"，实际为 ${String(compilerOptions['target'])}`);
  }

  return errors;
}

function validateTsConfigNode(value: unknown): string[] {
  if (!isRecord(value)) {
    return ['tsconfig.node.json 必须是 JSON 对象'];
  }

  const errors: string[] = [];
  const compilerOptions = value['compilerOptions'];
  if (!isRecord(compilerOptions)) {
    return ['tsconfig.node.json 缺少 compilerOptions 对象'];
  }

  const typesValue = compilerOptions['types'];
  if (!Array.isArray(typesValue)) {
    errors.push('tsconfig.node.json 的 compilerOptions.types 必须为 ["node"]');
  } else {
    const types: unknown[] = typesValue;
    if (types.length !== 1 || types[0] !== 'node') {
      errors.push(
        `tsconfig.node.json 仅应包含 @types/node 所需配置，compilerOptions.types 必须为 ["node"]，实际为 ${JSON.stringify(types)}`,
      );
    }
  }

  const libValue = compilerOptions['lib'];
  if (Array.isArray(libValue)) {
    const libs: unknown[] = libValue;
    const domLibs = libs.filter((lib) => typeof lib === 'string' && /dom/i.test(lib));
    if (domLibs.length > 0) {
      errors.push(`tsconfig.node.json 不应引入 DOM lib，实际包含 ${JSON.stringify(domLibs)}`);
    }
  }

  return errors;
}

interface ViteConfigContract {
  base: string | null;
  target: string[] | null;
  sourcemapFalse: boolean;
  cssCodeSplitTrue: boolean;
}

function extractViteConfig(source: string): ViteConfigContract {
  const baseMatch = /\bbase\s*:\s*(['"])([^'"]*)\1/.exec(source);
  const base = baseMatch?.[2] ?? null;

  let target: string[] | null = null;
  const targetMatch = /\btarget\s*:\s*\[([^\]]*)\]/.exec(source);
  if (targetMatch) {
    const itemSource = targetMatch[1] ?? '';
    target = collectMatches(itemSource, /['"]([^'"]+)['"]/g).map((match) => match[1] ?? '');
  }

  return {
    base,
    target,
    sourcemapFalse: /\bsourcemap\s*:\s*false\b/.test(source),
    cssCodeSplitTrue: /\bcssCodeSplit\s*:\s*true\b/.test(source),
  };
}

function validateViteConfig(source: string): string[] {
  const errors: string[] = [];
  const config = extractViteConfig(source);

  if (config.base !== './') {
    errors.push(`vite.config.ts 的 base 必须为 "./"，实际为 ${JSON.stringify(config.base)}`);
  }

  if (
    config.target === null ||
    !arraysEqual(
      config.target,
      EXPECTED_VITE_TARGET.map((value) => value),
    )
  ) {
    errors.push(
      `vite.config.ts 的 build.target 必须为 ${JSON.stringify(EXPECTED_VITE_TARGET)}，实际为 ${JSON.stringify(config.target)}`,
    );
  }

  if (!config.sourcemapFalse) {
    errors.push('vite.config.ts 的 build.sourcemap 必须为 false');
  }

  if (!config.cssCodeSplitTrue) {
    errors.push('vite.config.ts 的 build.cssCodeSplit 必须为 true');
  }

  return errors;
}

function findClosingBracket(source: string, openIndex: number): number {
  const open = source.charAt(openIndex);
  const close = open === '[' ? ']' : '}';
  let depth = 0;
  let index = openIndex;

  while (index < source.length) {
    const char = source.charAt(index);

    if (char === "'" || char === '"' || char === '`') {
      const quote = char;
      index += 1;
      while (index < source.length) {
        const inner = source.charAt(index);
        if (inner === '\\') {
          index += 2;
          continue;
        }
        index += 1;
        if (inner === quote) {
          break;
        }
      }
      continue;
    }

    if (char === '/' && source.charAt(index + 1) === '/') {
      while (index < source.length && source.charAt(index) !== '\n') {
        index += 1;
      }
      continue;
    }

    if (char === '/' && source.charAt(index + 1) === '*') {
      index += 2;
      while (
        index < source.length &&
        !(source.charAt(index) === '*' && source.charAt(index + 1) === '/')
      ) {
        index += 1;
      }
      index += 2;
      continue;
    }

    if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
    index += 1;
  }

  return -1;
}

function extractProjectsBlock(source: string): string | null {
  const match = /\bprojects\s*:\s*\[/.exec(source);
  if (!match) {
    return null;
  }
  const openIndex = (match.index ?? 0) + (match[0] ?? '').length - 1;
  if (source.charAt(openIndex) !== '[') {
    return null;
  }
  const closeIndex = findClosingBracket(source, openIndex);
  if (closeIndex < 0) {
    return null;
  }
  return source.slice(openIndex + 1, closeIndex);
}

function splitTopLevelItems(block: string): string[] {
  const items: string[] = [];
  let current = '';
  let depth = 0;
  let index = 0;

  while (index < block.length) {
    const char = block.charAt(index);

    if (char === "'" || char === '"' || char === '`') {
      const quote = char;
      current += char;
      index += 1;
      while (index < block.length) {
        const inner = block.charAt(index);
        current += inner;
        if (inner === '\\') {
          current += block.charAt(index + 1);
          index += 2;
          continue;
        }
        index += 1;
        if (inner === quote) {
          break;
        }
      }
      continue;
    }

    if (char === '/' && block.charAt(index + 1) === '/') {
      while (index < block.length && block.charAt(index) !== '\n') {
        current += block.charAt(index);
        index += 1;
      }
      continue;
    }

    if (char === '/' && block.charAt(index + 1) === '*') {
      current += '/*';
      index += 2;
      while (
        index < block.length &&
        !(block.charAt(index) === '*' && block.charAt(index + 1) === '/')
      ) {
        current += block.charAt(index);
        index += 1;
      }
      current += '*/';
      index += 2;
      continue;
    }

    if (char === '{' || char === '[' || char === '(') {
      depth += 1;
    } else if (char === '}' || char === ']' || char === ')') {
      depth -= 1;
    }

    if (char === ',' && depth === 0) {
      items.push(current);
      current = '';
      index += 1;
      continue;
    }

    current += char;
    index += 1;
  }

  if (current.trim().length > 0) {
    items.push(current);
  }

  return items.map((item) => item.trim()).filter((item) => item.length > 0);
}

function validatePlaywrightConfig(source: string): string[] {
  const block = extractProjectsBlock(source);
  if (block === null) {
    return ['playwright.config.ts 未定义 projects 数组'];
  }

  const errors: string[] = [];
  const items = splitTopLevelItems(block);
  if (items.length !== 3) {
    errors.push(`playwright.config.ts 必须定义三个项目配置，实际为 ${items.length} 个`);
  }

  items.forEach((item, index) => {
    if (!item.startsWith('{') || !item.endsWith('}')) {
      errors.push(`projects[${index}] 必须是对象配置`);
    } else if (!/\bname\s*:/.test(item)) {
      errors.push(`projects[${index}] 缺少 name 配置`);
    }
  });

  return errors;
}

interface HtmlInspection {
  hasZhCnLang: boolean;
  hasGameCanvasId: boolean;
  inlineScripts: string[];
  styleTags: string[];
  inlineStyleAttributes: string[];
  inlineEventAttributes: string[];
}

function inspectIndexHtml(html: string): HtmlInspection {
  const inlineScripts: string[] = [];
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  for (const match of collectMatches(html, scriptPattern)) {
    const attributes = match[1] ?? '';
    const body = match[2] ?? '';
    const hasExternalSource = /\bsrc\s*=\s*["'][^"']+["']/i.test(attributes);
    if (!hasExternalSource || body.trim().length > 0) {
      inlineScripts.push(match[0] ?? '');
    }
  }

  const styleTags = collectMatches(html, /<style\b[^>]*>[\s\S]*?<\/style\s*>/gi).map(
    (match) => match[0] ?? '',
  );

  const inlineStyleAttributes: string[] = [];
  const inlineEventAttributes: string[] = [];
  const tagPattern = /<[a-zA-Z][^>]*>/g;
  for (const match of collectMatches(html, tagPattern)) {
    const tag = match[0] ?? '';
    if (/\sstyle\s*=/i.test(tag)) {
      inlineStyleAttributes.push(tag);
    }
    if (/\son[a-z]+\s*=/i.test(tag)) {
      inlineEventAttributes.push(tag);
    }
  }

  return {
    hasZhCnLang: /<html\b[^>]*\blang\s*=\s*["']zh-CN["']/i.test(html),
    hasGameCanvasId: /\bid\s*=\s*["']game-canvas["']/i.test(html),
    inlineScripts,
    styleTags,
    inlineStyleAttributes,
    inlineEventAttributes,
  };
}

function validateIndexHtml(html: string): string[] {
  const errors: string[] = [];
  const inspection = inspectIndexHtml(html);

  if (!inspection.hasZhCnLang) {
    errors.push('index.html 的 <html> 必须包含 lang="zh-CN"');
  }
  if (!inspection.hasGameCanvasId) {
    errors.push('index.html 必须包含 id="game-canvas" 的页面元素');
  }
  if (inspection.inlineScripts.length > 0) {
    errors.push(`index.html 不得包含内联脚本，发现 ${inspection.inlineScripts.length} 处`);
  }
  if (inspection.styleTags.length > 0) {
    errors.push(`index.html 不得包含内联 <style>，发现 ${inspection.styleTags.length} 处`);
  }
  if (inspection.inlineStyleAttributes.length > 0) {
    errors.push(
      `index.html 不得包含内联 style 属性，发现 ${inspection.inlineStyleAttributes.length} 处`,
    );
  }
  if (inspection.inlineEventAttributes.length > 0) {
    errors.push(
      `index.html 不得包含 on* 事件属性，发现 ${inspection.inlineEventAttributes.length} 处`,
    );
  }

  return errors;
}

function parseEnvLines(content: string): string[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

function runNpmScript(script: string): void {
  try {
    execSync(`npm run ${script}`, {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 120_000,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    let output = '';
    if (isRecord(error)) {
      const stdout = error['stdout'];
      const stderr = error['stderr'];
      output = [stdout, stderr]
        .filter((part): part is string => typeof part === 'string')
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .join('\n');
    }
    throw new Error(`npm run ${script} 执行失败: ${detail}${output ? `\n${output}` : ''}`);
  }
}

describe('TASK-001 工程配置契约', () => {
  describe('必需配置文件与空骨架文件', () => {
    it('包含全部要求的配置文件与空骨架页面文件', () => {
      for (const relPath of REQUIRED_OUTPUT_FILES) {
        expect(existsSync(join(projectRoot, relPath)), `缺少文件 ${relPath}`).toBe(true);
      }
    });
  });

  describe('package.json 依赖与引擎契约', () => {
    it('正常配置通过完整校验', () => {
      const pkg = loadPackageJson();
      expect(validatePackageJson(pkg)).toEqual([]);
    });

    it('精确锁定全部依赖版本且不使用 ^ 或 ~ 范围符', () => {
      const pkg = loadPackageJson();
      const declaredDependencies = collectDependencies(pkg);
      for (const [name, expectedVersion] of Object.entries(REQUIRED_PINNED_VERSIONS)) {
        expect(declaredDependencies.get(name), `依赖 ${name} 版本`).toBe(expectedVersion);
      }

      const allDependencies = collectAllDependencyEntries(pkg);
      for (const [name, version] of allDependencies) {
        expect(version, `依赖 ${name} 不得使用范围符`).not.toMatch(/^[\^~]/);
      }
    });

    it('engines.node 精确声明为 >=22.12.0', () => {
      const pkg = loadPackageJson();
      const engines = pkg['engines'];
      expect(isRecord(engines)).toBe(true);
      if (isRecord(engines)) {
        expect(engines['node']).toBe('>=22.12.0');
      }
    });

    it('提交 package-lock.json 且锁定根依赖与 package.json 精确版本一致', () => {
      const pkg = loadPackageJson();
      const lock = parseJsonFile('package-lock.json');
      expect(validatePackageLock(lock, pkg)).toEqual([]);
    });

    it('缺少必需脚本时校验断言失败', () => {
      const pkg = structuredClone(loadPackageJson());
      const scripts = requireRecord(pkg['scripts'], 'package.json scripts');
      delete scripts['test:unit'];

      const errors = validatePackageJson(pkg);
      expect(errors.some((message) => message.includes('test:unit'))).toBe(true);
    });

    it('脚本命令为空时校验断言失败', () => {
      const pkg = structuredClone(loadPackageJson());
      const scripts = requireRecord(pkg['scripts'], 'package.json scripts');
      scripts['lint'] = '   ';

      const errors = validatePackageJson(pkg);
      expect(errors.some((message) => message.includes('lint'))).toBe(true);
    });

    it('prebuild 或 postbuild 不符合约定顺序时校验断言失败', () => {
      const pkg = structuredClone(loadPackageJson());
      const scripts = requireRecord(pkg['scripts'], 'package.json scripts');
      scripts['prebuild'] = 'npm run build';
      scripts['postbuild'] = 'npm run check-build && npm run check-licenses && npm run check-i18n';

      const errors = validatePackageJson(pkg);
      expect(errors.some((message) => message.includes('prebuild'))).toBe(true);
      expect(errors.some((message) => message.includes('postbuild'))).toBe(true);
    });

    it('依赖使用范围符或非法版本时校验断言失败', () => {
      const pkg = structuredClone(loadPackageJson());
      const devDependencies = requireRecord(pkg['devDependencies'], 'package.json devDependencies');
      devDependencies['typescript'] = '^5.9.3';
      devDependencies['vitest'] = '~5.1.2';

      const errors = validatePackageJson(pkg);
      expect(errors.some((message) => message.includes('typescript'))).toBe(true);
      expect(errors.some((message) => message.includes('vitest'))).toBe(true);
      expect(errors.some((message) => message.includes('^ 或 ~'))).toBe(true);
    });

    it('engines.node 不满足边界时校验断言失败', () => {
      const pkg = structuredClone(loadPackageJson());
      pkg['engines'] = { node: '>=20.0.0' };

      const errors = validatePackageJson(pkg);
      expect(errors.some((message) => message.includes('engines.node'))).toBe(true);
    });
  });

  describe('tsconfig 与 vite 配置契约', () => {
    it('tsconfig.json 启用全部严格编译选项且 target 为 ES2019', () => {
      const tsconfig = loadTsConfig();
      expect(validateTsConfig(tsconfig)).toEqual([]);

      const compilerOptions = requireRecord(
        tsconfig['compilerOptions'],
        'tsconfig compilerOptions',
      );
      expect(compilerOptions['strict']).toBe(true);
      expect(compilerOptions['noUncheckedIndexedAccess']).toBe(true);
      expect(compilerOptions['exactOptionalPropertyTypes']).toBe(true);
      expect(compilerOptions['noImplicitOverride']).toBe(true);
      expect(compilerOptions['noFallthroughCasesInSwitch']).toBe(true);
      expect(compilerOptions['target']).toBe('ES2019');
    });

    it('tsconfig.json 出现非法编译选项值时校验断言失败', () => {
      const tsconfig = structuredClone(loadTsConfig());
      const compilerOptions = requireRecord(
        tsconfig['compilerOptions'],
        'tsconfig compilerOptions',
      );
      compilerOptions['strict'] = false;
      compilerOptions['noUncheckedIndexedAccess'] = false;
      compilerOptions['exactOptionalPropertyTypes'] = false;
      compilerOptions['noImplicitOverride'] = false;
      compilerOptions['noFallthroughCasesInSwitch'] = false;
      compilerOptions['target'] = 'ES2020';

      const errors = validateTsConfig(tsconfig);
      expect(errors.some((message) => message.includes('strict'))).toBe(true);
      expect(errors.some((message) => message.includes('noUncheckedIndexedAccess'))).toBe(true);
      expect(errors.some((message) => message.includes('exactOptionalPropertyTypes'))).toBe(true);
      expect(errors.some((message) => message.includes('noImplicitOverride'))).toBe(true);
      expect(errors.some((message) => message.includes('noFallthroughCasesInSwitch'))).toBe(true);
      expect(errors.some((message) => message.includes('target'))).toBe(true);
    });

    it('tsconfig.node.json 仅包含 @types/node 所需配置', () => {
      const tsconfigNode = loadTsConfigNode();
      expect(validateTsConfigNode(tsconfigNode)).toEqual([]);

      const compilerOptions = requireRecord(
        tsconfigNode['compilerOptions'],
        'tsconfig.node compilerOptions',
      );
      expect(compilerOptions['types']).toEqual(['node']);
    });

    it('tsconfig.node.json 引入 DOM lib 或额外 types 时校验断言失败', () => {
      const tsconfigNode = structuredClone(loadTsConfigNode());
      const compilerOptions = requireRecord(
        tsconfigNode['compilerOptions'],
        'tsconfig.node compilerOptions',
      );
      compilerOptions['types'] = ['node', 'vite/client'];
      compilerOptions['lib'] = ['ES2022', 'DOM'];

      const errors = validateTsConfigNode(tsconfigNode);
      expect(errors.some((message) => message.includes('types'))).toBe(true);
      expect(errors.some((message) => message.includes('DOM'))).toBe(true);
    });

    it('vite.config.ts 设置 base、build.target、sourcemap 与 cssCodeSplit 精确值', () => {
      const source = readText('vite.config.ts');
      expect(validateViteConfig(source)).toEqual([]);

      const config = extractViteConfig(source);
      expect(config.base).toBe('./');
      expect(config.target).toEqual(['chrome80', 'edge79', 'safari13.1', 'firefox72']);
      expect(config.sourcemapFalse).toBe(true);
      expect(config.cssCodeSplitTrue).toBe(true);
    });

    it('vite.config.ts 使用非法选项值时校验断言失败', () => {
      const invalidSource = [
        "import { defineConfig } from 'vite';",
        'export default defineConfig({',
        "  base: '/sub-path/',",
        '  build: {',
        "    target: ['chrome80', 'safari13.1'],",
        '    sourcemap: true,',
        '    cssCodeSplit: false,',
        '  },',
        '});',
      ].join('\n');

      const errors = validateViteConfig(invalidSource);
      expect(errors.some((message) => message.includes('base'))).toBe(true);
      expect(errors.some((message) => message.includes('build.target'))).toBe(true);
      expect(errors.some((message) => message.includes('sourcemap'))).toBe(true);
      expect(errors.some((message) => message.includes('cssCodeSplit'))).toBe(true);
    });
  });

  describe('scripts、环境变量与 Playwright 配置契约', () => {
    it('package.json scripts 包含全部必需脚本且值非空', () => {
      const pkg = loadPackageJson();
      const scripts = requireRecord(pkg['scripts'], 'package.json scripts');

      for (const name of REQUIRED_SCRIPTS) {
        const command = scripts[name];
        expect(typeof command, `脚本 ${name} 必须为字符串`).toBe('string');
        if (typeof command === 'string') {
          expect(command.trim().length, `脚本 ${name} 不得为空`).toBeGreaterThan(0);
        }
      }
    });

    it('prebuild 为 npm run validate:levels 且 postbuild 依次执行四个检查', () => {
      const pkg = loadPackageJson();
      const scripts = requireRecord(pkg['scripts'], 'package.json scripts');

      expect(scripts['prebuild']).toBe('npm run validate:levels');
      expect(scripts['postbuild']).toBe(
        'npm run check-build && npm run check-i18n && npm run check-licenses && npm run check-imports',
      );

      const chain = splitCommandChain(String(scripts['postbuild'] ?? ''));
      const checkBuildIndex = chain.indexOf('npm run check-build');
      const checkI18nIndex = chain.indexOf('npm run check-i18n');
      const checkLicensesIndex = chain.indexOf('npm run check-licenses');
      const checkImportsIndex = chain.indexOf('npm run check-imports');

      expect(checkBuildIndex).toBeGreaterThanOrEqual(0);
      expect(checkI18nIndex).toBeGreaterThan(checkBuildIndex);
      expect(checkLicensesIndex).toBeGreaterThan(checkI18nIndex);
      expect(checkImportsIndex).toBeGreaterThan(checkLicensesIndex);
    });

    it('.env.test 设置 VITE_TEST_HOOKS=true', () => {
      const lines = parseEnvLines(readText('.env.test')).map((line) =>
        line.replace(/\s*=\s*/, '='),
      );
      expect(lines).toContain('VITE_TEST_HOOKS=true');
    });

    it('playwright.config.ts 定义三个项目配置', () => {
      const source = readText('playwright.config.ts');
      expect(validatePlaywrightConfig(source)).toEqual([]);

      const block = extractProjectsBlock(source);
      expect(block).not.toBeNull();
      if (block !== null) {
        expect(splitTopLevelItems(block)).toHaveLength(3);
      }
    });

    it('playwright.config.ts 项目数量不足或结构非法时校验断言失败', () => {
      const invalidSource = [
        "import { defineConfig } from '@playwright/test';",
        'export default defineConfig({',
        '  projects: [',
        "    { name: 'chromium' },",
        "    { name: 'firefox' },",
        '  ],',
        '});',
      ].join('\n');

      const errors = validatePlaywrightConfig(invalidSource);
      expect(errors.some((message) => message.includes('三个项目'))).toBe(true);
    });
  });

  describe('index.html 空骨架约束', () => {
    it('声明 lang="zh-CN" 并提供 #game-canvas', () => {
      const html = readText('index.html');
      const inspection = inspectIndexHtml(html);

      expect(inspection.hasZhCnLang).toBe(true);
      expect(inspection.hasGameCanvasId).toBe(true);
    });

    it('不含内联脚本、内联样式与 on* 事件属性', () => {
      const html = readText('index.html');
      const inspection = inspectIndexHtml(html);

      expect(inspection.inlineScripts).toEqual([]);
      expect(inspection.styleTags).toEqual([]);
      expect(inspection.inlineStyleAttributes).toEqual([]);
      expect(inspection.inlineEventAttributes).toEqual([]);
      expect(validateIndexHtml(html)).toEqual([]);
    });

    it('出现内联脚本、内联样式或 on* 事件属性时校验断言失败', () => {
      const invalidHtml = [
        '<!doctype html>',
        '<html lang="en">',
        '  <head>',
        '    <style>body { margin: 0; }</style>',
        '    <script>window.__injected = true;</script>',
        '  </head>',
        '  <body>',
        '    <canvas id="canvas" style="width: 100%" onclick="start()"></canvas>',
        '  </body>',
        '</html>',
      ].join('\n');

      const errors = validateIndexHtml(invalidHtml);
      expect(errors.some((message) => message.includes('lang="zh-CN"'))).toBe(true);
      expect(errors.some((message) => message.includes('game-canvas'))).toBe(true);
      expect(errors.some((message) => message.includes('内联脚本'))).toBe(true);
      expect(errors.some((message) => message.includes('<style>'))).toBe(true);
      expect(errors.some((message) => message.includes('style 属性'))).toBe(true);
      expect(errors.some((message) => message.includes('on*'))).toBe(true);
    });
  });

  describe('空骨架工程校验', () => {
    it('npm run typecheck 在空骨架下通过', { timeout: 120_000 }, () => {
      runNpmScript('typecheck');
    });

    it('npm run lint 在空骨架下通过', { timeout: 120_000 }, () => {
      runNpmScript('lint');
    });
  });
});
