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
```

无原生 `AudioContext` 时显示静音计时回退；受控联调中使用 Web Audio 提示音，每次成功启动创建 3 个振荡器，停止时对实际创建的节点执行 stop/disconnect；这是受控宿主证据，不是原生声卡验收。这只提供可交互的音频后端，不是完整的 36 秒歌曲或真实音乐流。仅当前标签页拥有播放会话，不跨标签页互斥、也不会跨设备续播。必须从干净检出的目录运行以下命令；工作区临时探针不是交付测试入口。

## 已实现 / 受控验证

- 12 首曲目、3 张歌单、2 张专辑、3 位音乐人的静态目录；hash 页面、分类筛选、搜索空态、详情、响应式布局。
- 播放控制面：`PlayerController` 把每次停稳结果绑定到具体物理调用与 lease，不会再从全局 `idle` 快照推断接受；`stop` 成功/拒绝与 lease 归属一致；释放期间和关闭后拒绝新意图，迟到回执不能改写读模或进入原回执日志。
- 公共事件入口：`src/contracts/events.ts` 无模块级单例；`PlaybackCommands`/`PlaybackProjectionPort` 各自持有独立序号；`PlaybackControls` 只依赖注入的 `PlaybackCommandChannel`、读订阅和原回执，并在返回前校验域/范围/序号/动作号/版本/结果。Card、Dock、Sheet、My Music 通过公共适配上下文消费播放投影与意图，不再直接读私有播放器服务。
- 双后端同规则矩阵：`tests/ui/player-controls.test.mjs` 通过真实 `PlaybackControls` → 公共命令 → Controller → Reader 驱动两条实际适配路径：受控 `AudioContext` 上的 `SynthDriver`，以及受控全局 `HTMLAudioElement` 上的 `DemoAudio` + 测试层 `AudioDecor` 装饰器。同一组规则覆盖开始/暂停/续播、启动失败重试、初始 resume 在途→暂停→同对象重试（停稳拒绝与确认两支）、到期停稳失败重试、释放 pending/closed 及迟到拒绝，并核对原回执与原子读模。
- `tests/platform/demo-audio.test.mjs` 在 Node 非浏览器环境直接实例化 `src/platform/audio/DemoAudio.ts`，由受控全局 `HTMLAudioElement` 与测试装饰器提供同合同调用，不把该结果计为原生浏览器或声卡证据。
- `tests/domain/player/lifecycle.test.mjs` 与 `tests/contracts/ui-command-routing.test.mjs` 补充最长路径、实例隔离、独立消费者、序号拒绝、释放 pending/closed/迟到拒绝。
- 收藏/偏好用 localStorage：启动不写、写入失败回滚、版本/类型校验、确认清空保留偏好。
- `npm run build` 先严格 TypeScript 检查再 Vite 构建；`npm run verify:delivery` 为构建加 `npm test`。正式入口为 `index.html → src/main.tsx`。`npm ci` 需可访问 npm。

## 验收边界 / 不可声称完成

- 以上全部是受控假音频宿主 + Node/jsdom 的受控证据，不是原生浏览器、声卡、可听输出或真实 QQ 音乐服务证据；不宣称 QQ 音乐 100% 复刻。`SilentFallback` 仅保留为无音频能力时的静音计时回退，不作为双后端同规则验收路径。
- `DemoAudio`/`SynthDriver`/`SilentFallback` 都不提供 36 秒歌曲或真实媒体流；`DemoAudio` 的本机元素播放由受控 `HTMLAudioElement` 调用检验，未取得真实浏览器原生停稳与物理输出证据（TASK-027 范围）。
- 上游 31 项契约未全部实现：商业录音与授权校验、同源媒体门禁、完整命令与 Reader 对账/回读/离线行为、跨标签页独占策略、全部键盘与读屏条件、性能、原生播放停止与频域观察、逐任务红绿记录、发布门禁和自动化视觉验收仍不达标。应用只在 `window.name` 标记的当前标签页保留会话，不能当作跨标签隔离已验证；测试使用 `observeProviders` 宿主观察接缝，直接卸载仍不等于物理释放音频。不要发布为 QQ 音乐替代品。
- `scripts/browser-smoke.mjs` 未完成；仅早版桌面截图做过有限检查，未验证最新构建像素一致。
- 仓库历史 Cloud Quest 文件尚未清理；不是新应用入口，未作验收。

## 未完成 / 已知限制

- 上游任务树的 31 项逐项契约并未全部实现；文件结构、可播放媒体授权/校验与反欺诈、跨标签页互斥、全部键盘/读屏/离线条件、性能与真实浏览器出声的停止证据、TDD 红/绿逐任务过程及发布门禁都未达到。测试简化过若干断言；不能作为完整验收证据。需要继续开发，不建议发布为正式 QQ 音乐替代品。
- `scripts/browser-smoke.mjs` 是未完成的生产包自动化走查草稿；本机无头浏览器探针不稳定，只完成了对 home 的桌面截图检查（1440 px 无横向溢出）。
- 仓库内历史 Cloud Quest 文件尚未清理：`src/*.js`、`public/src`、`public/style.css`、`server.js`、`scripts/build.mjs`、`test/game.test.js` 均不是本应用入口；未作为新页面功能验证。
- [第 5 轮交付说明](docs/round5-delivery.md) 与 [第 10 轮交付说明](docs/round10-delivery.md)：受控修复范围、通过证据与保留的非验收项。
