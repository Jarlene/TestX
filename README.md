# ECHO MUSIC — QQ 音乐风格 Web 音乐馆

原创内容的本地演示：React 19、严格 TypeScript、Vite、CSS 双栏布局（侧边导航、发现页、搜索、收藏/偏好、播放器、移动抽屉与沉浸面板）。品牌、封面与曲目均为原创，不包含 QQ 音乐商标、商业录音、登录/支付、服务端推荐或任何账号抓取。不是 QQ 音乐 100% 复刻。

## 启动与校验

```bash
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm run preview
npm run verify:delivery
npm run smoke:browser
```

无原生 `AudioContext` 时显示静音计时回退；受控联调中使用 Web Audio 提示音，每次成功启动创建 3 个振荡器，停止时对实际创建的节点执行 stop/disconnect；这是受控宿主证据，不是原生声卡验收。这只提供可交互的音频后端，不是完整的 36 秒歌曲或真实音乐流。仅当前标签页拥有播放会话，不跨标签页互斥、也不会跨设备续播。必须从干净检出的目录运行以下命令；工作区临时探针不是交付测试入口。

## 已实现 / 受控验证

- 12 首曲目、3 张歌单、2 张专辑、3 位音乐人的静态目录；hash 页面、分类筛选、搜索空态、详情、响应式布局。
- 播放控制面：`PlayerController` 把每次停稳结果绑定到具体物理调用与 lease，不会再从全局 `idle` 快照推断接受；`stop` 成功/拒绝与 lease 归属一致；释放期间和关闭后拒绝新意图，迟到回执不能改写读模或进入原回执日志。
- 公共事件入口：`src/contracts/events.ts` 定义独立公共 UI 意图/版本化回执合同，不导入领域控制器、Reader 或存储；无模块级单例；`PlaybackCommands`/`CollectionCommands` 以 channelId + 序号 + requestId 关联每次动作，`PlaybackProjectionPort` 按通道分别校验单调序号；`PlaybackControls`/`CollectionControls` 只依赖注入命令通道、读订阅和原回执，并在返回前校验域/动作号/版本/结果、失败身份与请求关联。Card、Dock、Sheet、My Music 通过公共适配上下文消费播放投影与意图，不再直接读私有播放器服务。
- 收藏公共命令：`CollectionController.command` 受理 `favorite/unfavorite/setPreference/clearAll` 的必需字段、scope、expectedUserRevision，按范围写存储并返回版本化原回执；无变/坏版本/越范围/坏值/写失败不落盘、不前进版本。`tests/contracts/ui-command-routing.test.mjs` 与 `tests/ui/collection-controls.test.mjs` 以真实 Writer、受控同步存储、`CollectionCommands` 与 `CollectionControls` 验证原动作、scope、版本、无变/拒绝/过期隔离。
- 双后端同规则矩阵：`tests/ui/player-controls.test.mjs` 通过真实 `PlaybackControls` → 公共命令 → Controller → Reader 驱动两条实际适配路径：受控 `AudioContext` 上的 `SynthDriver`，以及受控全局 `HTMLAudioElement` 上的 `DemoAudio` + 测试层 `AudioDecor` 装饰器。同一组规则覆盖开始/暂停/续播、启动失败重试、初始 resume 在途→暂停→同对象重试（停稳拒绝与确认两支）、到期停稳失败重试、释放 pending/closed 及迟到拒绝，并核对原回执与原子读模。
- `tests/platform/demo-audio.test.mjs` 在 Node 非浏览器环境直接实例化 `src/platform/audio/DemoAudio.ts`，由受控全局 `HTMLAudioElement` 与测试装饰器提供同合同调用，不把该结果计为原生浏览器或声卡证据。
- `tests/domain/player/lifecycle.test.mjs` 与 `tests/contracts/ui-command-routing.test.mjs` 补充最长路径、实例隔离、独立通道消费者、请求关联、失败身份篡改拒绝、序号拒绝、释放 pending/closed/迟到拒绝。
- 真实 Chromium 成品走查：`npm run build && npm run smoke:browser` 在构建产物上用真实 Chromium 页面验证桌面内容列不被侧栏遮挡、无横向溢出、播放/暂停/切歌、搜索结果路由、收藏即时可见且刷新保留、375×812 无溢出及移动导航开关无页面/控制台错误。这是真实浏览器 DOM/CSS 与受控 AudioContext 证据，不是可听声学或物理停稳证据。
- 收藏/偏好用 localStorage：启动不写、写入失败回滚、版本/类型校验、确认清空保留偏好；卡片/侧栏/播放条订阅收藏读模，收藏后即时重绘。
- `npm run build` 先严格 TypeScript 检查再 Vite 构建；`npm run verify:delivery` 为构建加 `npm test`。正式入口为 `index.html → src/main.tsx`。`npm ci` 需可访问 npm。

## 验收边界 / 不可声称完成

- 以上全部是受控假音频宿主 + Node/jsdom 的受控证据，不是原生浏览器、声卡、可听输出或真实 QQ 音乐服务证据；不宣称 QQ 音乐 100% 复刻。`SilentFallback` 仅保留为无音频能力时的静音计时回退，不作为双后端同规则验收路径。
- `DemoAudio`/`SynthDriver`/`SilentFallback` 都不提供 36 秒歌曲或真实媒体流；`DemoAudio` 的本机元素播放由受控 `HTMLAudioElement` 调用检验，未取得真实浏览器原生停稳与物理输出证据（TASK-027 范围）。
- 上游 31 项契约未全部实现：商业录音与授权校验、同源媒体门禁、完整命令与 Reader 对账/回读/离线行为、跨标签页独占策略、全部键盘与读屏条件、性能、原生播放停止与频域观察、逐任务红绿记录、发布门禁和自动化视觉验收仍不达标。应用只在 `window.name` 标记的当前标签页保留会话，不能当作跨标签隔离已验证；测试使用 `observeProviders` 宿主观察接缝，直接卸载仍不等于物理释放音频。不要发布为 QQ 音乐替代品。
- `scripts/browser-smoke.mjs` 是构建产物的真实 Chromium 走查脚本，覆盖基础布局、播放/暂停、切歌、搜索路由、收藏持久化与移动导航；它不替代 TASK-027 的完整原生媒体/声卡/时延/故障证伪场景，也不构成可听输出证据。
- 仓库历史 Cloud Quest 文件尚未清理：`src/*.js`、`public/src`、`public/style.css`、`server.js`、`scripts/build.mjs`、`test/game.test.js` 均不是本应用入口；未作为新页面功能验证。

## 未完成 / 已知限制

- 上游任务树的 31 项逐项契约并未全部实现；文件结构、可播放媒体授权/校验与反欺诈、跨标签页互斥、全部键盘/读屏/离线条件、性能与真实浏览器出声的停止证据、TDD 红/绿逐任务过程及发布门禁都未达到。测试简化过若干断言；不能作为完整验收证据。需要继续开发，不建议发布为正式 QQ 音乐替代品。
- 仓库内历史 Cloud Quest 文件尚未清理：`src/*.js`、`public/src`、`public/style.css`、`server.js`、`scripts/build.mjs`、`test/game.test.js` 均不是本应用入口；未作为新页面功能验证。
- [第 5 轮交付说明](docs/round5-delivery.md)、[第 10 轮交付说明](docs/round10-delivery.md) 与 [第 11 轮交付说明](docs/round11-delivery.md)：受控修复范围、通过证据与保留的非验收项。
