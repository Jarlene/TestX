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
```

无原生 `AudioContext` 时显示静音计时回退；支持的浏览器使用 Web Audio 三振荡器原创提示音。这只提供可交互的音频后端，不是完整的 36 秒歌曲或真实音乐流。仅当前标签页播放，不会自动跨设备续播。

## 已实现 / 验证

- 12 首曲目、3 张歌单、2 张专辑、3 位音乐人的静态目录；hash 页面、分类筛选、搜索空态、详情、响应式布局。
- 独占播放控制器：冻结播放世代、异步状态和启动取消、最后意图生效、停止等待、参数拒绝与失败状态；真实 `SynthDriver` 与 `PlayerController` 以受控 AudioContext 联动测试，不等同于浏览器真实出声。
- 收藏/偏好用 localStorage：启动不写、写入失败回滚、版本/类型校验、确认清空保留偏好。
- `npm test`：5 文件 / 12 条通过的当前测试快照（对象为目录、路由、收藏、控制器的部分契约与 UI 集成）。`npm run typecheck` 与 `npm run build` 通过。

## 未完成 / 已知限制

- 上游任务树的 31 项逐项契约并未全部实现；文件结构、可播放媒体授权/校验与反欺诈、跨标签页互斥、全部键盘/读屏/离线条件、性能与真实浏览器出声的停止证据、TDD 红/绿逐任务过程及发布门禁都未达到。测试简化过若干断言；不能作为完整验收证据。需要继续开发，不建议发布为正式 QQ 音乐替代品。
- `scripts/browser-smoke.mjs` 是未完成的生产包自动化走查草稿；本机无头浏览器探针不稳定，只完成了对 home 的桌面截图检查（1440 px 无横向溢出）。
- 仓库内历史 Cloud Quest 文件尚未清理：`src/*.js`、`public/src`、`public/style.css`、`server.js`、`scripts/build.mjs`、`test/game.test.js` 均不是本应用入口；未作为新页面功能验证。
