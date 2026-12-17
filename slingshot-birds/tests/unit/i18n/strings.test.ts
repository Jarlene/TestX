import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getAbilityTipKey } from '../../../src/core/registry';
import { t } from '../../../src/i18n/t';
import { STRINGS } from '../../../src/i18n/zh-CN';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const zhCnPath = resolve(projectRoot, 'src/i18n/zh-CN.ts');
const tPath = resolve(projectRoot, 'src/i18n/t.ts');
const zhCnSource = readFileSync(zhCnPath, 'utf8');
const tSource = readFileSync(tPath, 'utf8');

const REQUIRED_KEYS = [
  'loading.failed',
  'chapter.loadFailed',
  'menu.start',
  'hud.keyboardAim',
  'tutorial.intro.step1',
  'tutorial.intro.step2',
  'tutorial.intro.step3',
  'tutorial.ability.chuck',
  'tutorial.ability.blues',
  'tutorial.ability.bomb',
  'notice.storageUnavailable',
  'notice.versionIncompatible',
  'notice.levelConfigError',
  'error.recoverable.title',
  'error.recoverable.retry',
  'error.recoverable.home',
  'dialog.exit.title',
  'dialog.exit.message',
  'dialog.exit.cancel',
  'dialog.exit.confirm',
  'dialog.reset.title',
  'dialog.reset.message',
  'dialog.reset.cancel',
  'dialog.reset.confirm',
  'portrait.prompt',
  'result.newRecord',
  'settings.masterVolume',
] as const;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function extractDeclaredKeys(source: string): string[] {
  const stripped = stripComments(source);
  const keyPattern = /(['"])([^'"\\]+)\1\s*:/g;
  const keys: string[] = [];
  for (const match of stripped.matchAll(keyPattern)) {
    const key = match[2];
    if (key !== undefined) {
      keys.push(key);
    }
  }
  return keys;
}

describe('STRINGS 词条表完整性', () => {
  it('导出 Record<string,string> 且包含全部关键 key', () => {
    expect(typeof STRINGS).toBe('object');
    expect(STRINGS).not.toBeNull();

    const missing = REQUIRED_KEYS.filter(
      (key) => !Object.prototype.hasOwnProperty.call(STRINGS, key),
    );
    expect(missing).toEqual([]);
  });

  it('所有 key 采用点分命名且全部词条为非空字符串', () => {
    const entries = Object.entries(STRINGS);
    expect(entries.length).toBeGreaterThan(0);

    const keyPattern = /^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+$/;
    const invalidKeys = entries.map(([key]) => key).filter((key) => !keyPattern.test(key));
    expect(invalidKeys).toEqual([]);

    const emptyEntries = entries.filter(
      ([, value]) => typeof value !== 'string' || value.trim().length === 0,
    );
    expect(emptyEntries).toEqual([]);
  });

  it('词条源码中不存在重复声明的 key，且字面量 key 与 STRINGS 一致', () => {
    const declaredKeys = extractDeclaredKeys(zhCnSource);
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const key of declaredKeys) {
      if (seen.has(key)) {
        duplicates.push(key);
      }
      seen.add(key);
    }

    expect(duplicates).toEqual([]);
    expect([...seen].sort()).toEqual(Object.keys(STRINGS).sort());
  });
});

describe('t() 文本插值', () => {
  it('无参数时直接返回词条原文', () => {
    expect(t('menu.start')).toBe(STRINGS['menu.start']);
    expect(t('menu.start', {})).toBe(STRINGS['menu.start']);
  });

  it('替换 {param} 占位并把数值转为字符串', () => {
    const template = STRINGS['hud.keyboardAim'];
    expect(typeof template).toBe('string');
    expect(template).toContain('{angle}');
    expect(template).toContain('{power}');

    const expected = (template ?? '').split('{angle}').join('45').split('{power}').join('70');
    const result = t('hud.keyboardAim', { angle: 45, power: 70 });

    expect(result).toBe(expected);
    expect(result).toContain('45');
    expect(result).toContain('70');
    expect(result).not.toContain('{angle}');
    expect(result).not.toContain('{power}');
  });

  it('缺失的参数占位保持原样，且参数值中的 $ 序列按字面量插入', () => {
    const template = STRINGS['hud.keyboardAim'];
    expect(typeof template).toBe('string');

    const partial = t('hud.keyboardAim', { angle: "$& $` $'" });
    expect(partial).toBe((template ?? '').split('{angle}').join("$& $` $'"));

    const special = t('hud.keyboardAim', { angle: 15, power: "$'$&$1" });
    expect(special).toBe(
      (template ?? '').split('{angle}').join('15').split('{power}').join("$'$&$1"),
    );
  });

  it('未知 key 返回包含该 key 的可见占位且不抛异常', () => {
    expect(() => t('missing.unknown.key')).not.toThrow();
    const result = t('missing.unknown.key');
    expect(typeof result).toBe('string');
    expect(result.trim().length).toBeGreaterThan(0);
    expect(result).toContain('missing.unknown.key');
    expect(result).toBe('missing.unknown.key');

    expect(() => t('missing.unknown.key', { angle: 45 })).not.toThrow();
    expect(t('missing.unknown.key', { angle: 45 })).toContain('missing.unknown.key');
    expect(t('missing.{angle}', { angle: 45 })).toBe('missing.{angle}');
  });

  it('参数含 HTML 字符时将其作为纯文本原样插值，不生成额外 HTML', () => {
    const template = STRINGS['hud.keyboardAim'];
    expect(typeof template).toBe('string');

    const angle = '<b>45</b>';
    const power = '<img src=x onerror="alert(1)">';
    const result = t('hud.keyboardAim', { angle, power });

    expect(typeof result).toBe('string');
    expect(result).toBe((template ?? '').split('{angle}').join(angle).split('{power}').join(power));
    expect(result).toContain(angle);
    expect(result).toContain(power);
  });

  it('普通参数插值结果不含任何 HTML 标签', () => {
    const result = t('hud.keyboardAim', { angle: 30, power: 50 });
    expect(result).not.toMatch(/<[^<>]*>/);
  });
});

describe('getAbilityTipKey 与 STRINGS 一致性', () => {
  it('chuck/blues/bomb 的技能提示 key 均为 STRINGS 中的非空词条', () => {
    const tipKeys = ['chuck', 'blues', 'bomb'].map((birdType) => getAbilityTipKey(birdType));
    expect(tipKeys).toEqual([
      'tutorial.ability.chuck',
      'tutorial.ability.blues',
      'tutorial.ability.bomb',
    ]);

    for (const key of tipKeys) {
      expect(Object.prototype.hasOwnProperty.call(STRINGS, key)).toBe(true);
      expect(typeof STRINGS[key]).toBe('string');
      expect((STRINGS[key] ?? '').trim().length).toBeGreaterThan(0);
      expect(t(key)).toBe(STRINGS[key]);
    }
  });
});

describe('静态门禁与运行环境约束', () => {
  it('node scripts/check-i18n.mjs 通过', () => {
    const result = spawnSync(process.execPath, ['scripts/check-i18n.mjs'], {
      cwd: projectRoot,
      encoding: 'utf8',
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr || result.stdout).toBe(0);
  });

  it('i18n 模块不依赖 DOM 或浏览器全局', () => {
    const forbidden =
      /\b(document|window|navigator|localStorage|sessionStorage|HTMLElement|innerHTML|outerHTML|DOMParser)\b/;
    const violations: string[] = [];
    for (const [fileName, source] of [
      ['zh-CN.ts', zhCnSource],
      ['t.ts', tSource],
    ] as const) {
      if (forbidden.test(stripComments(source))) {
        violations.push(fileName);
      }
    }
    expect(violations).toEqual([]);
  });
});
