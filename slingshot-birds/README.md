# 弹弓小鸟（Slingshot Birds）

## 产品简介

《弹弓小鸟》是一款原创的 2D 弹弓抛物线物理益智游戏，可直接在桌面或移动浏览器中离线游玩。玩家拖拽弹弓瞄准并发射不同技能的鸟，击倒木块、玻璃、石块与猪，在 3 章 × 4 关共 12 个关卡中取得星级与最高分。

- 纯客户端静态 Web 应用：无服务端、无数据库、无账号，运行期零外部网络请求。
- 技术栈：TypeScript（严格模式）、Vite 7、Canvas 2D、Matter.js 0.20.0、Web Audio API；无前端框架。
- 本地存档：使用浏览器 `localStorage` 保存关卡进度、星级、最高分与设置；存档损坏时按规则修复或备份回退。
- 输入方式：鼠标、单指触摸与键盘；界面仅简体中文（zh-CN）。
- 原创资源：全部图片、音频与关卡数据均为项目原创，不使用 Rovio 商标、角色、美术、音乐或关卡数据。

## 环境要求

- Node.js **≥ 22.12.0**（`package.json` 的 `engines.node` 为 `>=22.12.0`，与 Vite 7 要求一致；CI 使用 Node 22.12.0）。
- npm（随 Node 安装），安装严格使用仓库提交的 `package-lock.json`。
- 浏览器目标：Chrome 80+、Edge 79+、Safari 13.1+、Firefox 72+（含移动端）。

## 安装

```bash
npm ci
```

首次本地开发也可使用 `npm install`；CI 与可复现构建统一使用 `npm ci`。

## 开发

```bash
npm run dev
```

Vite 开发服务器默认监听 `http://localhost:5173`，修改源码后热更新。

## 构建

```bash
npm run build
```

`npm run build` 依次执行：

1. `prebuild` → `npm run validate:levels`：执行关卡规则 1–8 校验，失败时输出关卡 ID 与规则编号。
2. `build` → `vite build`：在 `dist/` 生成带内容哈希的生产静态产物；`base: './'`、`build.sourcemap: false`、CSP meta 注入 `index.html`。
3. `postbuild` → `npm run check-build && npm run check-i18n && npm run check-licenses && npm run check-imports`：校验 CSP 精确一致、无 source map、无 `eval`/`new Function`/测试钩子、首屏 gzip ≤ 3 MB、全部资源 gzip ≤ 10 MB、无硬编码中文、依赖许可白名单与分层导入方向。

预览构建产物：

```bash
npm run preview
```

## 测试

```bash
npm run test             # 等价于 npm run test:unit && npm run test:integration
npm run test:unit        # Vitest 单元 + 集成测试并生成覆盖率报告（覆盖率阈值见 vitest.config.ts）
npm run test:integration # Vitest 集成测试（tests/integration）
npm run test:e2e         # Playwright 端到端测试（tests/e2e，Chromium/WebKit/Firefox）
npx playwright install --with-deps chromium firefox webkit  # 本地或 CI 首次运行 E2E 前安装浏览器
```

- 单元与集成测试使用 Vitest 5.1.2（Node 环境），不依赖浏览器或外部服务。`test:unit` 启用 `--coverage`，由 `vitest.config.ts` 的 v8 provider 生成 `coverage/coverage-summary.json` 并按阈值阻断：整体行覆盖率 ≥ 70%，`src/core/**/*.ts` 行覆盖率 ≥ 85%。覆盖率分母为 Node 单元/集成测试覆盖的 `src/`（`src/vite-env.d.ts` 与由 Playwright E2E 覆盖的 `src/ui/views/**` 不计入）。
- E2E 使用 Playwright 1.66.0，`playwright.config.ts` 定义 `chromium`、`firefox`、`webkit` 三个项目并生成 `playwright-report/` HTML 报告；`webServer` 会先执行 `npm run build:test`，再以 `npm run preview -- --port 4173 --strictPort` 提供测试构建。CI 先执行 `npx playwright install --with-deps chromium firefox webkit` 再运行三项目。
- 单元测试覆盖核心规则、物理适配、存档、输入、渲染与工具脚本；集成测试覆盖物理世界、存档服务、音频引擎、资源加载与关卡控制。
- 构建与测试运行时生成 `reports/`（`licenses.json`、`build-size.json`、`playthroughs.json`、`perf-signal.json`），该目录已加入 `.gitignore` 不随仓库提交，由 CI 归档。
- 自动化运行报告由 CI 执行后归档（Chromium/WebKit/Firefox）；人工验收项状态见 `docs/acceptance/`。

## 关卡校验与 Schema 生成

```bash
npm run validate:levels   # 校验 12 关配置（规则 1–8）
npm run generate:schema   # 由 core/registry.ts 重新生成 schemas/level.schema.json
npx tsx scripts/generate-level-schema.ts --check  # 校验 schema 生成物是否最新
```

- `validate:levels` 也支持传入自定义关卡目录：`npx tsx scripts/validate-levels.ts <关卡目录>`。
- `generate:schema` 生成的 `schemas/level.schema.json` 需与 `src/core/registry.ts` 保持一致；CI 使用 `--check` 校验。
- 原创图片/音频与资源清单可通过 `node scripts/generate-assets.mjs` 重新生成（非发布门禁步骤）。

## 部署（dist/ 静态托管）

`npm run build` 生成的 `dist/` 是完整、可独立运行的静态站点，可部署到任意静态文件托管服务（Nginx、Apache、对象存储、本地静态服务器等）：

- 无需 Node.js 运行时、数据库、服务端接口或环境变量；`base: './'` 支持部署在域名根目录或任意子路径。
- 静态资源带内容哈希，可长期缓存；`index.html` 与 `manifest.json` 建议短缓存或协商缓存。
- 运行期零外部请求，不依赖 Service Worker；首次加载完成后由浏览器缓存提供离线可玩，刷新时需静态资源可访问。
- CSP 由 `index.html` 内精确的 `Content-Security-Policy` meta 约束；生产产物无 source map、无 `eval`/`new Function`、无测试钩子。
- 发布前必须使用 `npm run build` 的产物，禁止发布 E2E 使用的 `npm run build:test` 产物（测试构建会覆盖 `dist/`）；HTTPS 由托管平台决定。

## 目录结构

```text
slingshot-birds/
├─ src/
│  ├─ core/          规则与数据纯函数（常量、技能、伤害、计分、存档/关卡校验）
│  ├─ data/          12 关 JSON 配置与章节聚合
│  ├─ physics/       Matter.js 物理适配层（固定步、子步、接触事件、速度快照）
│  ├─ render/        Canvas 2D 渲染（视口变换、主题、图层、粒子池）
│  ├─ ui/            原生 DOM 视图与覆盖层（菜单、关卡选择、HUD、结算、设置等）
│  ├─ input/         指针与键盘输入适配
│  ├─ audio/         Web Audio 引擎与音效清单
│  ├─ save/          本地存档服务
│  ├─ platform/      存储、时钟、日志、视口、全屏、资源加载等平台端口
│  ├─ i18n/          简体中文词条与安全文本插值
│  ├─ styles/        外置 CSS 与可访问性令牌
│  ├─ app/           应用编排、状态机接入、输入路由与固定步主循环
│  └─ main.ts        应用入口
├─ tests/
│  ├─ unit/          Vitest 单元测试
│  ├─ integration/   Vitest 集成测试
│  ├─ e2e/           Playwright 端到端测试
│  ├─ fixtures/      测试夹具
│  └─ playthroughs/  12 关通关输入记录
├─ scripts/          关卡校验、Schema 生成、资源生成与静态门禁脚本
├─ schemas/          level.schema.json
├─ public/assets/    原创图片、音频、manifest.json 与 LICENSES.md
├─ docs/acceptance/  人工验收记录与发布检查清单
├─ reports/          运行期生成的许可清单、构建体积、通关记录与性能回归信号（gitignore）
├─ .github/workflows/ci.yml  CI 门禁流水线
├─ dist/             构建产物（已 gitignore，不提交）
└─ package.json / vite.config.ts / vitest.config.ts / playwright.config.ts / tsconfig*.json
```

## 测试构建与生产构建差异

| 维度           | 生产构建（`npm run build`）                                                                        | 测试构建（`npm run build:test`）                                               |
| -------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Vite 命令      | `vite build`（production）                                                                         | `vite build --mode test`                                                       |
| 环境变量       | 不加载 `.env.test`，`VITE_TEST_HOOKS` 未定义                                                       | 读取仓库提交的 `.env.test`（`VITE_TEST_HOOKS=true`）                           |
| 测试钩子       | `__TEST_HOOKS__` 为 `false`，测试钩子被消除；`check-build` 扫描 `__SLINGSHOT_TEST__` 必须为 0 命中 | 注入测试钩子（调试端口与固定步注入），供 Playwright 通关与性能信号使用         |
| 门禁链         | 自动执行 `prebuild` 关卡校验与 `postbuild` 产物/中文/许可/导入检查                                 | 仅构建产物，不执行 `prebuild`/`postbuild` 门禁链                               |
| 产物用途与位置 | 输出到 `dist/`，用于静态托管发布                                                                   | 输出到同一 `dist/`，仅供本地 E2E；会覆盖生产产物，发布前需重新 `npm run build` |

测试构建通过 `.env.test` 的 `VITE_TEST_HOOKS=true` 与 `vite.config.ts` 中的 `__TEST_HOOKS__` 常量开关启用测试能力；生产构建不加载该变量，`check-build` 同时校验生产产物不含测试钩子、无 source map、CSP 完全一致且 base 为相对路径。

## 可用脚本（与 package.json 一致）

| 脚本               | 命令                                                                                           | 说明                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `dev`              | `vite`                                                                                         | 本地开发服务器                                                                 |
| `typecheck`        | `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.node.json`                          | 源码与脚本/配置文件的严格类型检查                                              |
| `lint`             | `eslint .`                                                                                     | ESLint 检查（零 error 门禁）                                                   |
| `check:imports`    | `node scripts/check-imports.mjs`                                                               | 分层依赖方向检查                                                               |
| `format:check`     | `prettier --check .`                                                                           | Prettier 格式检查                                                              |
| `validate:levels`  | `tsx scripts/validate-levels.ts`                                                               | 关卡规则 1–8 校验                                                              |
| `generate:schema`  | `tsx scripts/generate-level-schema.ts`                                                         | 生成 `schemas/level.schema.json`                                               |
| `prebuild`         | `npm run validate:levels`                                                                      | `build` 前自动执行关卡校验                                                     |
| `build`            | `vite build`                                                                                   | 生产构建到 `dist/`                                                             |
| `postbuild`        | `npm run check-build && npm run check-i18n && npm run check-licenses && npm run check-imports` | `build` 后自动执行产物、i18n、许可与导入检查                                   |
| `check-build`      | `node scripts/check-build.mjs`                                                                 | 校验 CSP、体积、source map、禁用内容与资源授权并输出 `reports/build-size.json` |
| `check-i18n`       | `node scripts/check-i18n.mjs`                                                                  | 硬编码中文检查                                                                 |
| `check-licenses`   | `node scripts/check-licenses.mjs`                                                              | 依赖许可白名单检查并输出 `reports/licenses.json`                               |
| `build:check`      | `node scripts/check-build.mjs`                                                                 | `check-build` 的别名                                                           |
| `test:unit`        | `vitest run --coverage`                                                                        | 单元+集成测试与覆盖率门禁（整体行 ≥70%、core 行 ≥85%）                         |
| `test:integration` | `vitest run tests/integration`                                                                 | 集成测试                                                                       |
| `test:e2e`         | `playwright test`                                                                              | Playwright 端到端测试                                                          |
| `preview`          | `vite preview`                                                                                 | 预览 `dist/` 构建产物                                                          |
| `build:test`       | `vite build --mode test`                                                                       | 读取 `.env.test` 的测试构建                                                    |
| `test`             | `npm run test:unit && npm run test:integration`                                                | 本地全量单元测试与集成测试                                                     |
| `check-imports`    | `node scripts/check-imports.mjs`                                                               | `check:imports` 的别名                                                         |

## 已知不支持项

以下范围明确不在 v1.0 内（对应方案设计排除项 EXC-01～EXC-12）：

- 无账号、登录、云存档、跨设备同步（EXC-01）。
- 无服务端、数据库、多人对战、社交分享与好友系统（EXC-02）。
- 无关卡编辑器与玩家自制关卡（EXC-03）。
- 无广告、内购、支付或第三方商业化 SDK（EXC-04）。
- 无原生 Android/iOS 打包与应用商店上架，仅提供浏览器静态站点（EXC-05）。
- 不使用 Rovio 商标、角色名、美术、音乐、音效或关卡数据（EXC-06）。
- 无章节标题过场（EXC-07）、无剧情演出（EXC-08）。
- 仅 small/big 两种猪（EXC-09）。
- 无连击系统、本地/在线排行榜、每日挑战与成就系统（EXC-10）。
- 仅简体中文，不提供多语言切换与多语言资源包（EXC-11）。
- 不提供重新观看引导入口（EXC-12）。

其他已知限制：

- 无 Service Worker / PWA 安装与自动缓存管理；离线可玩依赖浏览器对已加载资源的缓存。
- 自动化 E2E 报告仅留存 Chromium 结果；Firefox/WebKit 虽已配置但无仓库内运行报告，最低版本浏览器与真机尚未人工验收。
- 自动化未覆盖仅用键盘完整通关 1-1；人工性能、可靠性、安全、兼容性与可访问性验收目前均为阻塞项，详见 `docs/acceptance/`。

## 验收记录与发布

- `docs/acceptance/release-checklist.md`：发布门禁清单、阻塞项与未覆盖项。
- `docs/acceptance/performance.md`：性能人工验收记录（PT-001～PT-006、DPR 1/DPR 2）。
- `docs/acceptance/reliability.md`：可靠性与长稳人工验收记录（RT-001～RT-006）。
- `docs/acceptance/security.md`：安全人工验收记录（ST-001～ST-005）。
- `docs/acceptance/compatibility.md`：兼容性人工验收记录（CT-001～CT-005）。
- `docs/acceptance/accessibility.md`：可用性与可访问性人工验收记录（NFR-USE-01～NFR-USE-04）。
