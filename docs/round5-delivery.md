# 停止失败恢复｜受控红→绿证据（第 5 轮）

这是开发节点的证据，不是平台评审结论。代码快照以 `costrict/task-c38dd612` 的提交 `0ec1255628448f3720fef811c4f2d0ae554b3e5e` 为准；前一快照 `ca0a0b5` 的 17 条通过不能代替本轮证据。

## 先复现失败，再验证恢复

1. 在交付新补丁前的 `ca0a0b5`，新增 `tests/ui/player-stop-failure.test.mjs`，用真实 `App` → 卡片 `onClick` → `PlaybackControls` → `PlaybackCommands` → `PlaybackProjectionPort` → `PlayerController` → `PlayerReader`，由实际 `SynthDriver` 向受控 `AudioContext` 发起调用。测试不替换或伪造 Controller、Reader 或回执；它只替换设备接口并用观察者记录返回，不把真实返回值改为替身。首条先由实际卡片开始播放，随后再暂停、由宿主在真实 `suspend` 尚未完成时拒绝。`ca0` 的旧日志输出为 `result=rejected, version=4`、`failedId=null`、按钮文案“重试试听”但 `disabled=true`。原日志见 [第 4 轮红灯](../r5-continuation/red-stop-ca0.log)（原始文件不在此代码仓基线下）。
2. `0ec1255` 的两处最小控制面更改：停稳失败的租约不再同时拥有播放权限，但失败投影保留旧曲目身份 `failedId=owner.id`；已有停稳先结算才进入新 begin start 的路径，若观察到旧租约停稳失败，则拒绝这次恢复意图，不覆盖错误也不擅自 `resume`/`play`。成功停稳、“已暂停”状态和后续真实播放仍走原 `stop`/`start` 路径。现有回执引用、失败投影身份与 UI 的 `visibleAction` 契约即能产生可操作按钮，未给按钮增加另一套重试算法。
3. 到期分支另把 `stopping` 投影置于挂起 `stop` 之前，避免其异步立即成功时被后一次旧状态写入覆盖。这是先置围栏、后发布等待态的顺序修复，不是原生时钟验收。新增到期探针在真实 session 中推进 `AudioContext.currentTime=36`，再让驱动实际发起的 `suspend` 拒绝。原回执仍只有启动 `player-1`，不凭空造到期回执。

## 本轮实际运行

命令在 Windows、Node 24、实际已安装的 Vitest 3.2.4/tsc 5.9.3/Vite 6.4.1 依赖下执行；不宣称执行了 `npm ci` 或独立评审。先将 `0ec1255` 用 `git archive` 导出至不含交付外临时探针的目录，再以安装依赖运行；源码工作区只有文档变更。复现文件见文档仓的 `code-delivery/round5-*`。

| 检查 | 结果与边界 |
|---|---|
| 新文件在修复前 | `ca0` 真红：回执无可重试对象且 UI 主按钮禁用，见文档仓上轮 `red-ui.log` 与第 4 轮说明。该次是同步 UI 行为，不能把本轮三种宿主时刻混成一个失败。 |
| 新文件在 `0ec1255` | 实际 UI 三条 Synth 受控宿主探针通过。见“三条探针”及终端原始 stdout。 |
| 全套 `verify:delivery` | 严格 TS、Vite 构建与全部交付测试见 `code-delivery/round5-verify.log`。本节点仍**未完成验收**，绿色脚本不等于完整规则矩阵。 |
| 修复前/后的初稿与中间探针 | 未包含在交付 Git 树；不把运行时调试输出、手工 `act` 重排、旧快照或模拟函数结果当作多条场景的独立通过证据。 |

### 三条探针的实际时刻

- **主按钮停稳失败**：卡片开始真实播放并拿到原接受回执 `player-1`，再次点卡片发出 `player-2`。宿主只在真实 `suspend` 已经挂起后拒绝；错误投影 `failedId=golden-hour, trackId=null`，底栏 label=“重试试听”且不 disabled。由该按钮发出恢复意图，真实返回的是新 `player-3` 接受回执，同一 receiptLog 可定位始发、失败和恢复三枚原对象。失败回执确实被保存，按钮不是点击后无动作。该条还确认了只在失败真正结算后点击，且同一宿主未完成两次 suspend。
- **到期停稳失败禁止直接恢复**：实际控制器以真实驱动时钟值 `36` 进入到期等待态，此时只有一条用户回执；真实 `suspend` 拒绝后错误保留可操作身份。点同一主按钮不会直接使宿主 `resume`（计数保持 1），UI 不丢失。本探针检查错误与 UI 存活，**不**把尚未取得新回执或迟到的 Promise 说成已成功返回其结果。
- **确认暂停后重播**：只有真实宿主 settle 暂停后才接受 `player-2` 的暂停回执，续播拿到 `player-3` 的新接受回执，两者在日志中。验证了正常暂停/恢复、原回执保存与 UI 归位；未覆盖暂停与替换同时挂起或迟到同 ID 取消响应的全排列。

## 不扩大结论

受控 `AudioContext` 是测试接口，不是原生浏览器、可听输出、声卡停稳或 QQ 音乐服务。`tests/ui/player-stop-failure.test.mjs` 只跑真实 `SynthDriver`，不证明 `SilentFallback` 支持相同规则；`tests/ui/player-controls.test.mjs` 的旧静音场景仍仅是启动、暂停、续播与启动失败重试。代码保留私有服务读取与具体 Controller 端口，未完成独立的 TASK-018 透明适配器/公共事件隔离。**两后端同组、到期→意图全序列、暂停→替换完整回执与迟到拒绝、释放 pending/closed/迟到及原回执矩阵仍未交付通过。** 本次仅对失败身份及实际 Synth 恢复等部分做了补丁，不能用它替代编码节点全量验收。
