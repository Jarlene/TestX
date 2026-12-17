# 发布检查清单（release-checklist.md）

## 0. 文档信息

- 项目 / 仓库：TestX / `slingshot-birds`
- 依据：《方案设计说明书》§15.7「CI 门禁与测试夹具」、§16「构建、部署与工程规范」；《任务拆解》TASK-048
- 记录日期：2026-12-17
- 发布状态：**阻塞**（5 份人工验收记录全部为阻塞状态，且存在未覆盖项；在阻塞项关闭、未覆盖项补齐且全部门禁通过前不得发布）
- 使用方式：发布前由发布执行人与 CI 逐项执行并勾选本清单；任一门禁失败即阻断合并与发布。勾选须附 CI 运行记录或报告链接，不得以本地单次结果替代。

## 1. 门禁序列（按方案设计 §15.7）

### 1.1 MR/提交触发的自动化门禁（任一失败阻断合并）

- [ ] 1. 安装依赖：`npm ci`（严格基于 `package-lock.json`；锁文件变更须同步复核依赖许可）。
- [ ] 2. 类型检查：`npm run typecheck`（`tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.node.json`，严格模式零错误）。
- [ ] 3. 静态检查：`npm run lint` + `npm run format:check` + `node scripts/check-imports.mjs`（ESLint 零 error、Prettier 格式一致、分层依赖方向合法）。
- [ ] 4. 关卡 Schema 与注册表校验：`npx tsx scripts/generate-level-schema.ts --check` + `npm run validate:levels`（Schema 生成物与注册表一致；DR-05 规则 1–8；失败输出关卡 ID 与规则编号）。
- [ ] 5. 单元测试：`npm run test:unit`（脚本内含 `--coverage`；`vitest.config.ts` 配置覆盖率阈值：整体行覆盖率 ≥ 70%、`src/core/**/*.ts` 行覆盖率 ≥ 85%，低于阈值非零退出阻断合并；生成 `coverage/coverage-summary.json`。覆盖率分母为 Node 单元/集成测试覆盖的 `src/`，`src/ui/views/**` 由 Playwright E2E 覆盖不计入）。
- [ ] 6. 集成测试：`npm run test:integration`（物理、存档、音频、资源加载与关卡控制集成）。
- [ ] 7. 生产构建与产物门禁：`npm run build`（`prebuild` 再次执行关卡校验；`postbuild` 依次执行 `check-build`、`check-i18n`、`check-licenses`、`check-imports` 脚本：CSP 精确一致、无 source map、无 `eval`/`new Function`、首屏 gzip ≤ 3 MB、全部 gzip ≤ 10 MB、生产产物不含 `__SLINGSHOT_TEST__` 测试钩子）。
- [ ] 8. 许可与依赖安全审计：`node scripts/check-licenses.mjs` + `npm audit --omit=dev --audit-level=high`（全部依赖许可在白名单内；生产依赖无 CVSS ≥ 7.0 漏洞；留存许可清单与审计输出）。
- [ ] 9. 硬编码中文检查：`node scripts/check-i18n.mjs`（逻辑代码无散落硬编码中文，文案按 key 组织）。
- [ ] 10. 端到端测试：先 `npx playwright install --with-deps chromium firefox webkit`，再 `npm run test:e2e`（Chromium / WebKit / Firefox 三项目；使用测试构建；含 12 关真实输入通关与关键路径；测试钩子仅存在于测试构建；HTML 报告输出到 `playwright-report/`）。
- [ ] 11. 归档报告：归档以下报告并随发布留档（CI 上传步骤 `if-no-files-found: error`，任一报告缺失即失败）：
  - [ ] 覆盖率摘要（`coverage/` 下的 `coverage-summary.json` 等，对应步骤 5）
  - [ ] 许可证清单（`reports/licenses.json`，对应步骤 8）
  - [ ] E2E 报告（`playwright-report/`，对应步骤 10）
  - [ ] 通关记录（`reports/playthroughs.json`，对应步骤 10）
  - [ ] 性能回归信号（`reports/perf-signal.json`，对应步骤 10）
  - [ ] 构建体积报告（`reports/build-size.json`，由步骤 7 `scripts/check-build.mjs` 生成）

### 1.2 执行约定

- 上述步骤与 `.github/workflows/ci.yml` 保持一致，顺序不可省略或调换。
- 任一步骤失败即停止发布并记录失败日志与修复提交；修复后必须从步骤 1 重新执行完整序列。
- 测试夹具位于 `tests/fixtures/`（存档、关卡、实体/物理、测试替身），每用例前后独立清理，无跨用例状态污染。

## 2. 验收记录引用

以下人工验收记录来自上游任务产出，均已完成章节覆盖与环境/方法/数据/结论记录，但当前状态均为**阻塞**（未在参考环境按指定方法人工实测）：

| 验收记录                           | 验收范围                      | 记录状态 | 阻塞项摘要                                                   |
| ---------------------------------- | ----------------------------- | -------- | ------------------------------------------------------------ |
| `docs/acceptance/performance.md`   | PT-001～PT-006，DPR 1 / DPR 2 | 阻塞     | PT-001、PT-002、PT-003、PT-004、PT-005、PT-006、DPR 1、DPR 2 |
| `docs/acceptance/reliability.md`   | RT-001～RT-006                | 阻塞     | RT-001、RT-002、RT-003、RT-004、RT-005、RT-006               |
| `docs/acceptance/security.md`      | ST-001～ST-005                | 阻塞     | ST-001、ST-002、ST-003、ST-004、ST-005                       |
| `docs/acceptance/compatibility.md` | CT-001～CT-005                | 阻塞     | CT-001、CT-002、CT-003、CT-004、CT-005                       |
| `docs/acceptance/accessibility.md` | NFR-USE-01～NFR-USE-04        | 阻塞     | NFR-USE-01、NFR-USE-02、NFR-USE-03、NFR-USE-04               |

自动化辅助证据（`reports/playthroughs.json` 12/12 通过且 `externalRequests=0`、`reports/perf-signal.json`、`reports/licenses.json`、各单元/集成/E2E 测试与 `scripts/check-*.mjs`）仅作为辅助证据列示，不能替代参考设备/真机上的人工验收结论。

## 3. 阻塞项（禁止发布）

以下阻塞项在对应验收记录中均有环境、方法、数据、阻塞原因与补测动作明细；未补齐前不得标记为通过，也不得发布：

| 类别            | 阻塞项（逐项）                                               | 阻塞原因（摘要）                                                                              | 需处理方与补测动作                                                                  |
| --------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 性能            | PT-001、PT-002、PT-003、PT-004、PT-005、PT-006、DPR 1、DPR 2 | 缺少参考设备/限速/真机的帧率、冷启动、进入时间、输入延迟、内存、过载与 DPR 清晰度人工实测数据 | 人工验收执行人在 `docs/acceptance/performance.md` §1.1 参考环境补测并回填数据与结论 |
| 可靠性          | RT-001、RT-002、RT-003、RT-004、RT-005、RT-006               | 缺少参考设备 30 分钟/3 轮长稳、离线模式、存档降级/校验分级、加载失败恢复与级联故障人工走查    | 人工验收执行人在 `docs/acceptance/reliability.md` §1.1 参考环境补测并回填           |
| 安全            | ST-001、ST-002、ST-003、ST-004、ST-005                       | 缺少参考环境在线/离线、注入防护、源码静态扫描、依赖审计与 CSP/密钥人工复核报告                | 人工验收执行人在 `docs/acceptance/security.md` §1.1 参考环境补测并留存报告          |
| 兼容性          | CT-001、CT-002、CT-003、CT-004、CT-005                       | 缺少最低版本浏览器、移动真机多视口/触摸/竖屏与鼠标/单指触摸/键盘三输入通关人工验收            | 人工验收执行人在 `docs/acceptance/compatibility.md` §1.1 浏览器矩阵与真机补测并回填 |
| 可用性/可访问性 | NFR-USE-01、NFR-USE-02、NFR-USE-03、NFR-USE-04               | 缺少 ≥3 名测试者首次上手走查、对比度/热区/非颜色表达/仅键盘通关人工走查与人工文案审查         | 人工验收执行人在 `docs/acceptance/accessibility.md` §1.1 参考环境补测并回填         |

## 4. 未覆盖项与自动化缺口

以下项目当前未被自动化或人工验收覆盖，发布前必须补齐或由发布负责人书面确认处置方式：

- 仅键盘完整通关 1-1 未覆盖：`tests/playthroughs/*.json` 与 `reports/playthroughs.json` 的 12 关通关记录均为 pointer 输入，无仅键盘完成 1-1 的自动化通关记录，也无人工仅键盘通关走查。
- Firefox / WebKit 运行记录以 CI 归档为准：`playwright.config.ts` 定义了 chromium、firefox、webkit 三项目，CI 先执行 `npx playwright install --with-deps chromium firefox webkit` 再运行三项目并归档 `playwright-report/`；本地与发布前须以实际三项目 CI 运行结果为准（本记录未留存三项目运行通过记录，对应 CT-001、CT-005 阻塞）。
- 最低版本浏览器与真机未覆盖：Chrome 80、Edge 79、Safari 13.1、Firefox 72 及移动真机冒烟均未执行，无对应记录（对应 CT-001～CT-005）。
- npm audit 输出未归档：ST-004 引用 `npm audit --omit=dev --audit-level=high` 为 CI 门禁，但当前记录未获取并归档实际审计输出与漏洞扫描报告。
- 自动化运行报告不随仓库提交：`reports/` 与 `coverage/`、`playwright-report/` 均为运行时生成并被 `.gitignore` 忽略；CI 步骤 11 按固定路径归档 `reports/licenses.json`、`reports/build-size.json`、`reports/playthroughs.json`、`reports/perf-signal.json`、`coverage/`、`playwright-report/`（`if-no-files-found: error`），发布前须在 CI 运行记录中核对。
- 人工验收记录全部未实测：性能、可靠性、安全、兼容性与可访问性人工验收项均处于阻塞状态（见 §3 与各验收记录），自动化测试与无头现代 Chromium 结果不能替代参考设备/真机人工验收。

## 5. 发布判定与签署

- 当前判定：**阻塞，禁止发布**。阻塞项（§3）与未覆盖项（§4）未关闭前，不判定任何人工验收通过，也不满足发布条件。
- 放行条件：§3 全部阻塞项补测通过并由人工验收执行人回填结论；§4 未覆盖项补齐或书面确认；§1 门禁序列（步骤 1–11）在 CI 中全部通过并完成归档报告。
- 签署记录（放行时填写）：
  - 发布执行人：__________
  - 发布版本 / 提交：__________
  - CI 运行记录：__________
  - 签署日期：__________
  - 最终结论：__________
