import { STRINGS } from './zh-CN';

export type TranslateParams = Record<string, string | number>;

const PLACEHOLDER_PATTERN = /\{([A-Za-z0-9_]+)\}/g;

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

export function t(key: string, params?: TranslateParams): string {
  if (!hasOwn(STRINGS, key)) {
    return key;
  }
  const template = STRINGS[key] ?? '';
  if (params === undefined) {
    return template;
  }
  return template.replace(PLACEHOLDER_PATTERN, (match: string, name: string) =>
    hasOwn(params, name) ? String(params[name]) : match,
  );
}
