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

## 已实现 / 局部验证

- 12 首曲目、3 张歌单、2 张专辑、3 位音乐人的静态目录；hash 页面、分类筛选、搜索空态、详情、响应式布局。
- `App → PlayButton/PlayerDock → PlaybackControls/PlaybackCommands → PlayerController → PlayerReader` 是实际页面使用的接线。选中卡片再点同一卡片会暂停；暂停后的底栏继续播放；失败的 `failedId` 才使底栏显示重试。Reader 发布控制器原始回执引用（`receiptLog`），界面读的是投影而非回执。
- `SynthDriver` 每次成功启动建立 3 个振荡器；受控宿主观察分支释放与 suspend 握手。无 `AudioContext` 时装配同一个 Controller 与真实 `SilentFallback`，仅真实定时器延时，不创建任何发声节点。`tests/ui/player-controls.test.mjs` 对两条后端分别检查播放→暂停→恢复、启动失败→底栏重试（共四条）。`tests/ui/player-stop-failure.test.mjs` 新增三条仅针对 Synth 的停止失败／到期探针，不等同于双后端同组矩阵。**只有受控宿主证据，没有原生播放或可听输出结论。**
- 收藏/偏好用 localStorage：启动不写、写入失败回滚、版本/类型校验、确认清空保留偏好。
- `npm run build` 先严格 TypeScript 检查再 Vite 构建；`npm run verify:delivery` 为构建加 `npm test`。正式入口为 `index.html → src/main.tsx`。`npm ci` 需可访问 npm；本次复验未重新锁定或安装依赖。

## 验收未通过 / 不可声称完成

- 上面是受控假音频宿主 + jsdom 的局部探针，不是原生浏览器、声卡或真实 QQ 音乐服务证据。已运行的受控场景也**不是双后端全绿**：旧 `ca0a0b5` 的 Synth 启动失败重试并无失败（控制面行为已修复）；新提交把实际 UI 的同步停稳拒绝和到期后主按钮恢复补成通过，但没有完成**同组双后端**矩阵，也没有用静音后端验同一新增场景。见 [本轮结果](../docs/round5-delivery.md)、真实测试输出及报告。不要将脚本可运行或单项通过写成双后端成组验收通过。
- 旧临时输出若仍留在某个开发工作区，会干扰该工作区的全量测试。Git 交付树不包含这些探针；以下脚本计数以新提交干净检出运行的 `npm run verify:delivery` 为准。
- 上游 31 项契约未全部实现或验证：商业录音与授权校验、同源媒体门禁、完整命令与 Reader 对账/回读/离线行为、跨标签页独占策略、全部键盘与读屏条件、性能、原生播放停止与频域观察、逐任务红绿记录、发布门禁和自动化视觉验收均不达标。应用只在 `window.name` 标记的当前标签页保留会话，不能当作跨标签隔离已验证；测试使用 `observeProviders` 宿主观察接缝，直接卸载仍不等于释放音频。不要发布为 QQ 音乐替代品。
- `scripts/browser-smoke.mjs` 未完成；仅早版桌面截图做过有限检查，未验证最新构建像素一致。
- 仓库历史 Cloud Quest 文件尚未清理；不是新应用入口，未作验收。

## 未完成 / 已知限制

- 上游任务树的 31 项逐项契约并未全部实现；文件结构、可播放媒体授权/校验与反欺诈、跨标签页互斥、全部键盘/读屏/离线条件、性能与真实浏览器出声的停止证据、TDD 红/绿逐任务过程及发布门禁都未达到。测试简化过若干断言；不能作为完整验收证据。需要继续开发，不建议发布为正式 QQ 音乐替代品。
- `scripts/browser-smoke.mjs` 是未完成的生产包自动化走查草稿；本机无头浏览器探针不稳定，只完成了对 home 的桌面截图检查（1440 px 无横向溢出）。
- 仓库内历史 Cloud Quest 文件尚未清理：`src/*.js`、`public/src`、`public/style.css`、`server.js`、`scripts/build.mjs`、`test/game.test.js` 均不是本应用入口；未作为新页面功能验证。
- [第 5 轮交付说明](../docs/round5-delivery.md)：红→绿变更、通过范围、保留的非验收项。
