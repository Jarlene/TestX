# 安全人工验收记录（security.md）

## 0. 文档信息

- 项目 / 仓库：TestX / `slingshot-birds`
- 关联需求与设计：《系统需求规格说明书》§4.3、§5.4（ST-001～ST-005）、NFR-SEC-01～NFR-SEC-04、NFR-REL-02、NFR-AC-03；《方案设计说明书》§14.3、§15.6、§15.7
- 验收范围：ST-001～ST-005
- 记录日期：2026-12-17
- 记录状态：**阻塞**（安全人工验收尚未在参考环境执行；所有未实测项均标记为阻塞项，不编造人工结论）
- 总体结论：**阻塞项**。本文档已覆盖 ST-001～ST-005 的环境、方法、数据、结果与阻塞项；安全人工验收尚未执行，不能判定安全验收通过，需按本文方法在参考环境补测并回填后重新判定。

> 说明：本文档是人工验收记录，不是自动化测试报告。`check-build`、`check-licenses`、`check-i18n`、E2E 与网络拦截等自动化结果只作为辅助证据列示，不替代参考环境/真机上的人工验收，也不据此宣布验收通过。

## 1. 环境与方法基线

### 1.1 验收要求的参考环境（人工补测时必须满足）

| 维度       | 桌面参考设备                                                          | 移动参考设备                                         |
| ---------- | --------------------------------------------------------------------- | ---------------------------------------------------- |
| 设备规格   | 4 核 CPU 2.5 GHz、8 GB 内存、集成显卡、1280×720 视口                  | 2020 年及以后发布的中端手机，真机，横屏视口 ≥640×360 |
| 浏览器     | Chrome 最新稳定版                                                     | Safari / Chrome 最新稳定版                           |
| 运行方式   | 本地托管生产构建产物（`dist/`）；在线与浏览器离线模式（断网）均需覆盖 | 同左                                                 |
| 存储与网络 | 正常 localStorage；浏览器 DevTools 网络面板与 Application 面板检查    | 同左                                                 |
| 扫描环境   | Node.js ≥22.12.0、`package-lock.json` 锁定依赖、构建/CI 环境          | 同左                                                 |

### 1.2 本次记录编写与自动化辅助环境

- 编写记录时的环境：Windows 11 Pro（10.0.26300）、Node.js v24.14.1、本地工作目录中的既有 `dist/` 构建产物、Playwright Chromium（无头、现代稳定版，自动化测试环境）。
- 该环境**不属于** §1.1 的参考设备/真机，不具备人工在线/离线和真人操作走查条件，也不能替代最低版本浏览器或真机验收；因此不产出人工验收结论。
- 自动化辅助证据（`reports/licenses.json`、`reports/playthroughs.json`、`reports/perf-signal.json`、单元/集成/E2E 测试与 `scripts/check-*.mjs` 门禁）仅按仓库现状列示，未在人工验收环境重新取证。

### 1.3 数据与结论判读规则

- 通过：在 §1.1 环境按指定方法完成全部检查，全部通过标准达标，且记录环境、方法、样本/场景与数据。
- 不通过：任一通过标准未达标或出现外部请求、脚本执行、禁止的动态代码、离群许可、高危漏洞、CSP 不一致、source map 暴露或密钥命中等禁止现象。
- 阻塞项：尚未在 §1.1 环境按指定方法实测，或缺少必要设备、人工操作、漏洞扫描/密钥扫描条件；阻塞项不得标记为通过，也不得用自动化测试结果或估算值替代人工实测数据。

## 2. 编号覆盖核对清单

| 编号   | 覆盖章节 | 环境                                             | 方法                                                                                              | 数据                                                                                                   | 结果 / 结论 | 核对结果 |
| ------ | -------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------- | -------- |
| ST-001 | §3.1     | 桌面参考设备 + 移动参考设备（真机）；在线与离线  | 在线与浏览器离线模式运行，抓取网络请求与 localStorage 内容，检查无账号/统计/广告 SDK              | 人工数据未采集（阻塞项）；自动化辅助：12 关 E2E 与 perf-signal 外部请求均为 0，存档键/字段有测试覆盖   | 阻塞项      | 已覆盖   |
| ST-002 | §3.2     | 桌面参考设备 + 移动参考设备（真机）              | 注入含 `<script>` 文本的存档字段、关卡名称与非法字段/越界值，检查脚本不执行、纯文本展示、字段修复 | 人工注入数据未采集（阻塞项）；自动化辅助：saveValidator 注入测试、DOM 纯文本渲染静态扫描               | 阻塞项      | 已覆盖   |
| ST-003 | §3.3     | 源码仓库 + 生产构建产物（Node/CI 静态检查环境）  | 对源码与生产构建静态扫描 `eval`、`new Function`、动态远程脚本                                     | 人工源码审查未执行（阻塞项）；自动化辅助：check-build 扫描产物与 guardScripts 失败样例测试             | 阻塞项      | 已覆盖   |
| ST-004 | §3.4     | Node ≥22.12.0、`package-lock.json`、依赖审计环境 | 审查生产依赖清单、复核许可证清单并执行漏洞扫描（`npm audit --omit=dev --audit-level=high`）       | 自动化辅助：`reports/licenses.json` 已输出，生产依赖仅 matter-js MIT；独立漏洞审计报告未获取（阻塞项） | 阻塞项      | 已覆盖   |
| ST-005 | §3.5     | 生产构建产物 + 仓库源码（Node/CI 检查环境）      | 检查生产构建 CSP、仓库密钥扫描、生产构建产物源码与 source map                                     | 人工检查未执行（阻塞项）；自动化辅助：check-build 校验 CSP 精确字符串/无 .map/无测试钩子，CI 配置测试  | 阻塞项      | 已覆盖   |

核对过程记录：初版覆盖核对清单建立时，缺失项为 ST-001～ST-005（红灯）；逐项补齐环境、方法、数据、结果与阻塞项字段后复核，缺失项为 0（绿灯）。

产品源码范围核对：本任务仅新增 `docs/acceptance/security.md`、`docs/acceptance/compatibility.md`、`docs/acceptance/accessibility.md`，未修改 `src/`、`tests/`、`scripts/`、`index.html` 等产品源码或测试/构建配置。

## 3. 逐项人工验收记录

### 3.1 ST-001 在线与离线运行、网络请求与存储内容

- 验收标准：在线与离线运行游戏，抓取网络请求与存储内容；外部请求 0 个、无统计/广告 SDK、无账号/登录、本地存储仅含 DR-06 字段。
- 环境：桌面参考设备（Chrome 最新稳定版、1280×720）与移动参考设备（2020 年及以后中端真机、Safari/Chrome 最新稳定版、横屏 ≥640×360）；在线网络与浏览器离线模式（DevTools Offline/真机断网）；正常 localStorage。
- 方法：在参考设备分别于在线与离线模式从首屏进入主菜单、游玩 12 关及设置/帮助/暂停/存档等功能；用 DevTools 网络面板或请求拦截统计全部请求，核对外部请求数为 0；用 Application 面板检查 localStorage 仅出现 `slingshot-birds-save` / `slingshot-birds-save-corrupt` 及 DR-06 定义字段；审查界面与源码确认无账号/登录入口、无统计/广告 SDK。
- 数据：**未实测（阻塞项）**。尚未在参考设备完成在线/离线人工运行与网络面板、存储面板检查，无人工观察数据。自动化辅助证据（非人工验收数据）：`tests/e2e/helpers.ts` 监听页面请求并把非 `BASE_URL` 同源的 `http(s)` 请求记入 `externalRequests`；`tests/e2e/startup.spec.ts` TC-001 断言 `externalRequests=[]`；`tests/e2e/levels.spec.ts` TC-039/TC-040 对 12 关逐关断言 `externalRequests=[]` 且 `pageErrors=[]`；`reports/playthroughs.json` 记录 12/12 `passed=true`、`externalRequests=0`、`pageErrors=[]`；`reports/perf-signal.json` 记录 `externalRequests=0`、`uncaughtErrorCount=0`、`pageErrors=[]`；`tests/e2e/save.spec.ts` TC-023 断言写入存档键集合精确为 `schemaVersion`/`unlockedLevelId`/`levels`/`settings`/`tutorial`，`src/core/saveSchema.ts` 固定主键与备份键；`tests/unit/tooling/guardScripts.test.ts` 与 `scripts/check-build.mjs` 检查产物中无测试钩子。上述自动化均在无头现代 Chromium 的正常网络上下文中执行，未替代参考设备在线/离线模式的人工全功能走查与存储面板核对。
- 结果：**阻塞项**——未在 §1.1 参考环境实测，不判定通过。
- 结论：**阻塞项**——需人工验收执行人按上述方法在在线与离线模式补测，确认外部请求 0、无账号/SDK、存储仅 DR-06 字段后回填数据再判定。
- 阻塞项：缺少参考设备在线/离线人工运行、网络面板与存储面板核对数据。

### 3.2 ST-002 注入防护与存档校验

- 验收标准：注入含 `<script>` 文本的存档字段、关卡名称与非法字段/越界值；脚本不被执行、界面按纯文本展示、字段按 DR-06 修复、无异常。
- 环境：桌面参考设备与移动参考设备（真机），Chrome/Safari 最新稳定版；本地托管生产构建产物；通过 DevTools/测试夹具构造存档与关卡配置。
- 方法：在参考设备分别向 `slingshot-birds-save` 与关卡名称/配置注入含 `<script>` 文本、非法字段与越界值；启动并进入界面，检查无脚本执行（无弹窗/无控制台执行痕迹）、界面文本按字面纯文本展示、存档按 DR-06 修复规则处理、无未捕获异常。
- 数据：**未实测（阻塞项）**。尚未在参考设备执行人工注入与界面检查，无人工数据。自动化辅助证据（非人工验收数据）：`tests/unit/core/saveValidator.test.ts`「含 `<script>` 文本的存档作为普通 JSON 字符串解析并完成修复，不执行脚本」「仅处理自有属性，不合并 `__proto__` 或原型链键」「repairSaveFields 忽略继承属性，只读取自有属性」覆盖存档注入、原型污染与字段级修复/越界钳制；`tests/unit/core/levelValidator.test.ts` 覆盖关卡 `name` 1–10 字符边界、唯一性与非法字段/越界值的规则 1–8 拒绝；`src/ui/dom.ts` 仅使用 `createElement`/`textContent`，`tests/unit/ui/overlayStack.test.ts` 静态扫描断言 `dom.ts` 不含 `innerHTML`/`outerHTML`/`insertAdjacentHTML`/内联 style；`src/ui/views/LevelSelectView.ts` 以 `textContent` 渲染关卡名称与星数，`src/i18n/zh-CN.ts` 固定词条不拼接未信任 HTML；`tests/unit/i18n/strings.test.ts` 断言普通参数插值不含 HTML 标签。现有证据未发现针对关卡名称 `<script>` 注入的独立 E2E 用例，且未在参考设备做人工界面纯文本展示走查。
- 结果：**阻塞项**——未在 §1.1 参考环境实测，不判定通过。
- 结论：**阻塞项**——需人工验收执行人在参考设备注入含 `<script>` 文本的存档字段与关卡名称、非法字段/越界值，核对脚本不执行、界面纯文本展示、字段修复与无异常后回填。
- 阻塞项：缺少参考设备人工注入与界面展示走查数据；关卡名称注入的自动化 E2E 覆盖缺口需人工补测覆盖。

### 3.3 ST-003 动态代码执行静态扫描

- 验收标准：对源码与生产构建静态扫描 `eval`、`new Function`、动态远程脚本；命中数 0。
- 环境：源码仓库（`src/`、`index.html`、配置与脚本）与生产构建产物 `dist/`；Node.js ≥22.12.0 执行静态门禁脚本。
- 方法：对源码与生产构建产物分别扫描 `eval(`、`new Function(`、动态远程脚本/远程 URL 导入；运行 `node scripts/check-build.mjs` 并核对源码静态扫描命中数为 0。
- 数据：**未实测（阻塞项）**。尚未形成人工源码静态审查记录。自动化辅助证据（非人工验收数据）：`scripts/check-build.mjs` 对 `dist/**/*.js` 扫描 `eval(`、`new Function(`、`__SLINGSHOT_TEST__`，命中即失败，并在 `npm run build` 的 `postbuild` 与 CI 中执行；`tests/unit/tooling/guardScripts.test.ts` 的 `check-build.mjs` 用例覆盖「合法构建产物通过」「`eval(`/`new Function(` 注入时失败并输出命中文件与明细」；`tests/unit/tooling/config.test.ts` 校验 `vite.config.ts` 的 `sourcemap: false`、`base: './'` 与生产构建契约。编写环境对 `src/` 与 `index.html` 的初步检索未命中 `eval(`、`new Function(` 调用（辅助线索，不构成正式人工审查结论）；现有检查未覆盖动态远程脚本（如远程 `import()` URL）的专门静态规则，源码级正式扫描报告尚未留存。
- 结果：**阻塞项**——未在参考/CI 环境完成人工静态审查与正式扫描取证，不判定通过。
- 结论：**阻塞项**——需人工验收执行人补充源码与生产构建静态扫描记录（含 `eval`、`new Function`、动态远程脚本），确认命中数 0 后回填。
- 阻塞项：缺少人工源码静态扫描记录与动态远程脚本专项检查证据。

### 3.4 ST-004 依赖清单与漏洞扫描

- 验收标准：审查生产依赖清单并执行漏洞扫描；依赖许可均为 MIT/Apache-2.0/BSD、CVSS ≥7.0 漏洞 0 个、许可证清单已输出。
- 环境：Node.js ≥22.12.0、`package-lock.json`、`scripts/check-licenses.mjs`、依赖审计环境（CI 配置 `npm audit --omit=dev --audit-level=high`）。
- 方法：审查生产依赖清单与 `reports/licenses.json`，核对全部依赖许可是否在允许列表、生产依赖是否无 CVSS ≥7.0 高危漏洞，并确认许可证清单已输出。
- 数据：**未实测（阻塞项）**。尚未获取独立漏洞扫描报告与人工依赖审查记录。自动化辅助证据（非人工验收数据）：`reports/licenses.json` 已输出，`allowlist` 为 `["MIT","Apache-2.0","BSD-2-Clause","BSD-3-Clause","ISC","0BSD"]`，`additionalAllowlist` 为 `["BlueOak-1.0.0","Python-2.0"]`；报告共记录 209 个包，其中生产依赖仅 `matter-js@0.20.0`（MIT），其余 208 个为开发/传递依赖，许可分布为 MIT 173、Apache-2.0 18、BlueOak-1.0.0 2、Python-2.0 1、BSD-2-Clause 6、BSD-3-Clause 2、ISC 7，全部在配置允许列表内；`scripts/check-licenses.mjs` 读取 `package-lock.json` 校验并写出该报告，`tests/unit/tooling/guardScripts.test.ts` 覆盖白名单内通过、列表外许可失败与缺少 license 字段失败；`.github/workflows/ci.yml` 配置 `node scripts/check-licenses.mjs && npm audit --omit=dev --audit-level=high`，`tests/unit/tooling/ciConfig.test.ts` 校验该步骤顺序。说明：TR2 §5.4 表述为「MIT/Apache-2.0/BSD」，实际允许列表额外纳入 ISC/0BSD 与兼容项 BlueOak-1.0.0/Python-2.0（仅见开发/传递依赖）；仓库未留存本次 `npm audit` 输出或 CVSS ≥7.0 漏洞扫描报告，不能据许可清单推定漏洞扫描通过。
- 结果：**阻塞项**——许可证清单与许可门禁证据已具备，但人工依赖审查与漏洞扫描结果未获取，不判定通过。
- 结论：**阻塞项**——需人工验收执行人在审计环境重新执行 `node scripts/check-licenses.mjs` 与 `npm audit --omit=dev --audit-level=high`，留存输出并确认生产依赖无 CVSS ≥7.0 漏洞、全部许可符合要求后回填。
- 阻塞项：缺少人工依赖审查记录与 CVSS ≥7.0 漏洞扫描报告；非 MIT/Apache-2.0/BSD 但已列入白名单的开发依赖许可需人工确认可接受。

### 3.5 ST-005 CSP、仓库密钥与生产产物源码保护

- 验收标准：检查生产构建 CSP 配置、仓库密钥扫描、生产构建产物源码与 source map；CSP 字符串与 NFR-SEC-04 完全一致、仓库密钥 0 命中、生产构建不暴露源码（无 source map）。
- 环境：生产构建产物 `dist/`、仓库源码与 `.github/workflows/ci.yml`；Node.js ≥22.12.0；密钥扫描环境。
- 方法：核对生产 `dist/index.html` 的 CSP meta 字符串与 NFR-SEC-04 精确值逐字符一致；检查 `dist/` 无 `.map` 文件、无内联脚本/内联事件处理器、源码不暴露；对仓库执行密钥/凭据扫描，确认 0 命中。
- 数据：**未实测（阻塞项）**。尚未形成人工 CSP/密钥/产物检查记录。自动化辅助证据（非人工验收数据）：`scripts/check-build.mjs` 定义 `EXACT_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'"` 并校验 `dist/index.html` CSP meta 与精确字符串逐字符相等、`dist/` 不得出现 `.map` 文件、`dist/**/*.js` 不得包含 `eval(`/`new Function(`/`__SLINGSHOT_TEST__`；`tests/unit/tooling/guardScripts.test.ts` 覆盖 CSP 精确一致、缺少 `base-uri`、多尾随空格、缺少 CSP meta、存在 `.map` 文件、LICENSES 缺失/未登记等通过/失败样例；`tests/unit/tooling/config.test.ts` 校验 `index.html` 不含内联脚本、内联样式与 `on*` 事件属性，`vite.config.ts` 设置 `sourcemap: false`、`base: './'`；`tests/unit/tooling/ciConfig.test.ts` 校验 CI 工作流不引用 `secrets`、不声明密钥类变量且无部署步骤；编写环境对现有 `dist/` 的初步核对未发现 `.map` 文件（辅助线索，未重新执行 `check-build` 留存本任务报告）。仓库未配置专门密钥扫描脚本，未留存密钥扫描报告；人工检查未执行。
- 结果：**阻塞项**——未在参考/CI 环境完成人工 CSP、密钥与产物检查取证，不判定通过。
- 结论：**阻塞项**——需人工验收执行人执行生产构建与 `node scripts/check-build.mjs`、核对 CSP 精确字符串、确认无 `.map`/无源码泄露，并完成仓库密钥扫描 0 命中后回填。
- 阻塞项：缺少人工 CSP/产物源码检查记录与仓库密钥扫描报告。

## 4. 阻塞项汇总

| 阻塞项 | 阻塞原因                                                  | 已具备的辅助内容                                                                                | 需处理方与补测动作                                                                |
| ------ | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| ST-001 | 缺少参考设备在线/离线人工运行与网络/存储面板检查          | E2E 12 关与 perf-signal `externalRequests=0`；save TC-023 存储键/字段检查；请求监听实现         | 人工验收执行人在参考设备在线/离线运行并抓取请求与存储内容后回填                   |
| ST-002 | 缺少参考设备人工注入 `<script>`/非法字段/越界值与界面走查 | saveValidator 注入与原型污染单测；levelValidator 边界测试；dom.ts 仅 `textContent` 静态扫描     | 人工验收执行人注入存档与关卡名称/配置，核对不执行、纯文本展示与 DR-06 修复        |
| ST-003 | 缺少人工源码静态扫描记录与动态远程脚本专项检查            | check-build 产物扫描与 guardScripts 失败样例测试；构建配置契约                                  | 人工验收执行人补充源码与产物静态扫描（eval/new Function/动态远程脚本）并留存报告  |
| ST-004 | 缺少人工依赖审查记录与 CVSS ≥7.0 漏洞扫描报告             | `reports/licenses.json`（生产依赖 matter-js MIT）；check-licenses 及失败样例测试；CI audit 步骤 | 人工验收执行人复跑许可检查与 `npm audit --omit=dev --audit-level=high` 并留存结果 |
| ST-005 | 缺少人工 CSP/产物检查与仓库密钥扫描报告                   | check-build CSP 精确匹配/无 .map/无测试钩子及失败样例测试；CI 无密钥引用校验；config 测试       | 人工验收执行人复核 CSP、确认无 source map/源码泄露并执行仓库密钥扫描后回填        |

## 5. 自动化证据索引（辅助，不替代人工实测）

- `scripts/check-build.mjs` 与 `tests/unit/tooling/guardScripts.test.ts`：CSP 精确字符串、无 `.map`、无 `eval(`/`new Function(`/`__SLINGSHOT_TEST__`、LICENSES 覆盖、首屏/全部 gzip 体积门禁；`npm run build` 的 `postbuild` 与 CI 均执行。
- `scripts/check-licenses.mjs` 与 `reports/licenses.json`：许可白名单、`package-lock.json` 全量依赖许可输出；生产依赖仅 `matter-js@0.20.0`（MIT）；CI 以 `npm audit --omit=dev --audit-level=high` 作为漏洞门禁（本记录未获取审计输出）。
- `scripts/check-i18n.mjs` 与 `tests/unit/i18n/strings.test.ts`：词条 key 完整性、无硬编码中文与纯文本渲染；固定文案不拼接未信任 HTML。
- E2E 与网络拦截：`tests/e2e/helpers.ts` 记录非本地请求；`tests/e2e/startup.spec.ts` TC-001、`tests/e2e/levels.spec.ts` TC-039/TC-040、`tests/e2e/perf-signal.spec.ts` 断言 `externalRequests=[]`、`pageErrors=[]`、`uncaughtErrorCount=0`。
- E2E 报告：`reports/playthroughs.json`（12/12 通过、`externalRequests=0`、`pageErrors=[]`）、`reports/perf-signal.json`（`externalRequests=0`、`uncaughtErrorCount=0`）。
- 单元/集成测试：`tests/unit/core/saveValidator.test.ts`（`<script>` 文本、`__proto__`、字段修复与越界钳制）、`tests/unit/core/levelValidator.test.ts`（关卡名称与非法/越界字段规则）、`tests/unit/ui/overlayStack.test.ts`（`dom.ts` 禁用 `innerHTML`/`outerHTML`/`insertAdjacentHTML` 静态扫描）、`tests/e2e/save.spec.ts`（存储键与降级/只读语义）。
- CI 配置：`.github/workflows/ci.yml` 与 `tests/unit/tooling/ciConfig.test.ts`（构建后安全/许可/i18n 门禁顺序，工作流无 `secrets` 引用与部署配置）。

## 6. 核对结论

- 编号覆盖：ST-001～ST-005 均已在第 2 节核对清单与第 3 节逐项记录中给出环境、方法、数据、结果与阻塞项；缺失项为 0。
- 人工实测状态：全部安全人工验收项为**阻塞项**（未在参考环境按指定方法实测，未编造任何人工数据或通过结论）。
- 通过判定：不判定安全验收通过；须在 §1.1 参考/CI 环境补测并回填数据后，由人工验收执行人重新给出通过/不通过结论。
