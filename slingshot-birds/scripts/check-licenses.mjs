#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();
const LOCK_PATH = join(ROOT, 'package-lock.json');
const REPORT_PATH = join(ROOT, 'reports', 'licenses.json');

const ALLOWLIST = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD'];
// 传递依赖中已确认兼容的宽松许可（BlueOak-1.0.0 / Python-2.0，均属 OSI 认可许可）。
const ADDITIONAL_COMPATIBLE_LICENSES = ['BlueOak-1.0.0', 'Python-2.0'];
const ACCEPTED_LICENSES = [...ALLOWLIST, ...ADDITIONAL_COMPATIBLE_LICENSES];

function extractName(pkgPath) {
  const match = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(pkgPath);
  return match ? match[1] : null;
}

function extractLicense(meta) {
  if (typeof meta.license === 'string') {
    return meta.license;
  }
  if (meta.license && typeof meta.license === 'object' && typeof meta.license.type === 'string') {
    return meta.license.type;
  }
  return null;
}

function main() {
  if (!existsSync(LOCK_PATH)) {
    console.error('[check-licenses] 缺少 package-lock.json');
    process.exit(1);
  }

  let lock;
  try {
    lock = JSON.parse(readFileSync(LOCK_PATH, 'utf8'));
  } catch (error) {
    console.error(
      `[check-licenses] 无法解析 package-lock.json: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }

  const lockedPackages =
    lock && typeof lock === 'object' && lock.packages && typeof lock.packages === 'object'
      ? lock.packages
      : {};
  const packages = [];
  const violations = [];

  for (const [pkgPath, meta] of Object.entries(lockedPackages)) {
    if (pkgPath === '' || !meta || typeof meta !== 'object') {
      continue;
    }
    const name = extractName(pkgPath);
    if (name === null) {
      continue;
    }
    const version = typeof meta.version === 'string' ? meta.version : '';
    const license = extractLicense(meta);
    const production = meta.dev !== true;
    packages.push({ name, version, license: license ?? '', production });

    if (license === null || license === '') {
      violations.push(`缺少 license 字段: ${name}@${version}`);
    } else if (!ACCEPTED_LICENSES.includes(license)) {
      violations.push(`许可不在白名单: ${name}@${version} -> ${license}`);
    }
  }

  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(
    REPORT_PATH,
    `${JSON.stringify({ allowlist: ALLOWLIST, additionalAllowlist: ADDITIONAL_COMPATIBLE_LICENSES, packages }, null, 2)}\n`,
    'utf8',
  );

  if (violations.length > 0) {
    for (const message of violations) {
      console.error(`[check-licenses] ${message}`);
    }
    process.exit(1);
  }

  for (const pkg of packages) {
    console.log(
      `[check-licenses] ${pkg.name}@${pkg.version} ${pkg.license} ${pkg.production ? 'production' : 'dev'}`,
    );
  }
  console.log('[check-licenses] 许可检查通过，报告已写入 reports/licenses.json');
}

main();
