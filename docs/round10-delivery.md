# 第 10 轮修复说明（开发节点证据，不是评审或原生验收）

基线/前一登记代码为 `befea88f2f55b85e16b056a48c689a4232931f98`（PR #5）。本轮在 `costrict/task-40fd368c` 上提交可定位的修复和受控回归，不把受控 Node/jsdom 结果说成真实浏览器、声卡或 QQ 音乐 100% 复刻。

## 1. 停稳结果绑定到本次意图（红 → 绿）

`PlayerController` 的 `stop()` 现在返回与具体物理调用绑定的 `StopOutcome`，不再由 `toggle()` 读取全局 `lease === null && phase === 'idle'` 来构造 `accepted`。只有本次 `draining` 返回 `confirmed` 且自身仍持有该逻辑结果时才接受暂停；释放期间/关闭后、拒绝、被新意图取代都返回 `rejected`。停稳失败与后继恢复的 `failedId`/`trackId` 保持失败目标身份，不会让新目标假报失败。

- 红灯（`befea88` 基线导出+同一探针）：`tests/domain/player/stop-outcome.test.mjs` 中“释放发生在挂起暂停期间”得到 `expected 'accepted' to be 'rejected'`。
- 绿灯（本轮）：同一测试在新代码通过；`tests/domain/player/stop-outcome.test.mjs`、`tests/ui/player-stop-failure.test.mjs` 覆盖同步停稳拒绝、到期停稳拒绝、主按钮重试与已确认暂停后的重放。

## 2. 最长路径补齐

`tests/domain/player/lifecycle.test.mjs` 与 `tests/ui/player-controls.test.mjs` 共用同一场景：

1. 初始 `start` 的 `play`/resume 尚在途；
2. `toggle` 加入暂停并取消旧启动，物理停稳挂起；
3. 对同一对象发起 `start` 重试，必须等待该次停稳结算；
4. 停稳拒绝时重试收到 `rejected`，`phase=error`、`failedId=golden-hour`、`trackId=null`，不能有第二次播放；后续恢复意图可重新开始；
5. 停稳确认时重试才进入新的 `play` 并返回 `accepted`，旧暂停回执为 `rejected`。

所有动作的原始回执对象保存在 `PlayerReader.receiptLog()`，读模只发布单调投影。

## 3. 同组装双实际适配路径与同组规则

- 新增 `src/platform/audio/DemoAudio.ts`：实际映射单个普通 `HTMLAudioElement` 的 `play`/`pause`/`setTime`/音量/静音/释放，不持有控制器仲裁。
- `tests/helpers/player-matrix.mjs` 的 `AudioDecor` 是测试层装饰器，仅注入延迟/拒绝并原样委派/保留真实 `DemoAudio` 实例的返回值；`SynthHost`/`AudioElementHost` 只替代浏览器宿主对象。
- `tests/ui/player-controls.test.mjs` 通过真实 `PlaybackControls` → `PlaybackCommands` → `PlaybackProjectionPort` → `PlayerController` → `PlayerReader`，对两条实际适配路径执行同一规则集：受控 `AudioContext` 的 `SynthDriver`，以及受控 `HTMLAudioElement` 的 `DemoAudio + AudioDecor`。覆盖开始/暂停/续播、启动失败重试、最长路径两支、到期停稳失败重试、释放 pending/closed 与迟到拒绝，并核对原回执与原子读模。
- `tests/platform/demo-audio.test.mjs` 在 Node 非浏览器环境直接实例化 `DemoAudio`，由受控全局 `HTMLAudioElement` 与测试装饰器按同一合同调用；`SilentFallback` 仅保留为无音频能力的回退，不计入双路径矩阵。

## 4. 公共事件边界、实例隔离、独立消费者与释放矩阵

- `src/contracts/events.ts` 删除模块级 port 绑定、全局序号和 `PLAYBACK_EVENT_PORT`；新增每实例自有序号的 `PlaybackEventChannel`/`PlaybackCommandChannel` 与 `validatePlaybackAnswer`。
- `src/app/playback.ts` 的 `createPlaybackRuntime` 为每个组装创建独立 Controller/Reader/Commands/Port/序号；应用 `MusicProviders` 使用同一工厂。Card、Dock、Sheet、My Music 通过公共适配上下文读取投影与发送意图，不再直接访问私有播放器服务。
- `PlayerReader` 在释放开始后封存动作回执进入，保留原始日志；`PlayerController.dispose()` 区分 `live → releasing → closed`，释放中/关闭后拒绝新意图，迟到启动或停稳结算不改写输出。
- `tests/contracts/ui-command-routing.test.mjs` 覆盖两独立组装隔离、同通道两独立消费者序号/原回执、非法/重复/过时信封拒绝、释放 pending/closed/迟到拒绝及原回执日志封存。

## 5. 实际运行

在干净安装依赖的本轮工作树执行 `npm ci` 后运行 `npm run verify:delivery`（严格 TypeScript、Vite 构建、全部 Vitest）：

- 严格 TypeScript 通过；
- Vite 构建通过；
- 测试文件 12 个、48 条通过（见交付仓第 10 轮验证日志）。

这些仍是受控宿主证据，不是独立评审，也不是原生浏览器/物理声卡/可听输出证据；本轮未实现或验证 TASK-027 的真实浏览器原生媒体与停稳，也不宣称 31 项上游契约全部完成。仍不发布为 QQ 音乐 100% 复刻或正式服务替代品。
