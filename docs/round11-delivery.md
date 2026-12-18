# 第 11 轮修复说明（开发节点证据，不是评审或原生验收）

基线为第 10 轮 PR #6 的 `37a5e072be98629436f329d5bbd8557fd570e618`。本轮补齐独立公共事件合同、收藏公共命令与真实浏览器走查，并修复真实浏览器中发现的界面缺陷。仍不把受控 Node/jsdom 或受控 Chromium 结果说成可听声学、物理停稳或 QQ 音乐 100% 复刻。

## 1. 独立公共事件合同与失败身份校验

- `src/contracts/events.ts` 定义独立的 `PlaybackUiIntent`/`PlaybackUiProjection`/`PlaybackUiReceipt` 与 `CollectionIntent`/`CollectionUiState`/`CollectionUiReceipt`，不再导入领域控制器、Reader、存储或具体应用实例。
- 通道关联：每次 `PlaybackCommands.send`/`CollectionCommands.send`/`PlaybackEventChannel.send` 生成 channelId、单调 `sequence` 与 `requestId`；`PlaybackProjectionPort` 按 channelId 分别记录序号，两个独立消费者（`primary` 与 `ui-secondary`）在同一组装上序号互不冲突、重复序号仍被拒绝且不修改状态。
- 返回值校验：`validatePlaybackAnswer` 校验 domain/scope/channel 关联、动作号、版本、结果、原因、`failedId` 与投影关键字段一致；`validateCollectionAnswer` 校验 domain、原回执动作号/scope/版本/结果/原因与关联。`PlaybackControls.tsx` 与新增 `CollectionControls.tsx` 只依赖公共合同，原样返回领域/写者原始回执对象。
- 恶意/畸形输入（未知 intent、未知事件、跨 domain scope、错请求关联、篡改失败身份或投影）在没有副作用前被拒绝。对应测试在 `tests/contracts/ui-command-routing.test.mjs`、`tests/ui/collection-controls.test.mjs`、`tests/ui/playback-controls-contract.test.mjs`。

## 2. 收藏公共命令与版本化回执

- `CollectionController.command` 受理 `favorite/unfavorite/setPreference/clearAll`，强制校验 `actionId`、`kind`、`scope`、`expectedUserRevision`、`targetId`/`value` 组合与范围；按范围写入受控存储并返回 `domain:'collection'`、原 `scope`、新版本与结果。
- 无变更（重复收藏、取消未收藏、同值偏好、空范围清空）、坏版本、越范围、未知目标、坏值、写失败、存储不可读均不写存储、不前进版本或保留原状态；`clearAll` 区分收藏、偏好与两者，保留未涉及范围。
- `tests/contracts/ui-command-routing.test.mjs` 覆盖上述真实 Writer + 受控存储路径；`tests/ui/collection-controls.test.mjs` 覆盖 `CollectionControls` 订阅渲染、原回执身份与篡改拒绝。

## 3. 真实 Chromium 走查发现并修复的界面缺陷

用真实 Chromium（本机 Playwright 缓存）加载 `dist/` 生产构建走查时发现三处真实缺陷，并已修复：

1. **桌面首屏内容被侧栏覆盖**：`.app-shell` 为两列 grid，但 `.sidebar` 为 `position: fixed` 脱离栅格流，`.app-column` 落入第一列（214px 宽、x=0）并被固定侧栏遮住，桌面端无法点击卡片。给 `.app-column` 增加 `grid-column: 2` 后内容列位于 x=214、宽 1226，1440×900 下无横向溢出。
2. **搜索结果路由失效**：`routeHash` 生成 `#/results/...`，但 `parseRoute` 只识别 `search/result`，导致搜索提交后回到首页；现已识别 `results` 并保留 `#/search/...` 兼容，测试改为断言真实往返。
3. **收藏点击后卡片不重绘**：`Cards`/`PlayerDock`/`Sidebar` 只读取 `collection.snapshot()` 未订阅，存储已更新但按钮 `aria-pressed` 与标签不刷新；现统一通过 `useSyncExternalStore` 订阅收藏读模，并补充 `ui-search-collection` 断言。另修复移动端导航缺少 `open` 状态传递及 `Dialog` 直接改侧栏 class 的问题。

新增 `scripts/browser-smoke.mjs`（`npm run smoke:browser`）作为可重复构建产物走查：真实 Chromium 交互验证桌面列不被遮挡、播放/暂停/切歌、搜索路由、收藏即时可见与刷新持久化、375×812 无横向溢出、移动导航开合以及零页面/控制台错误。

## 4. 验证与边界

- `npm run verify:delivery`：严格 TypeScript、Vite 构建、Vitest 全量通过（见交付侧验证日志）。
- `npm run smoke:browser`：上述真实 Chromium 走查全部通过（见交付侧原始输出）。
- 仍是受控 `AudioContext`/`HTMLAudioElement` 与本地演示音频提示，不是可听声学、物理声卡或真实媒体流；TASK-027 的完整原生媒体/故障证伪场景、时延/对比度/可访问性门禁及上游其余任务契约仍未完成。本报告是开发节点交付说明，不构成评审通过或发布结论。
