# ClipWright / 帧艺 — 编辑器页面架构重构与体验优化 PRD

> **版本**：v1.1（产品决策 D1–D5 已冻结 · 增补右侧 AI 副驾驶与 SSE 专项方案）  
> **日期**：2026-11-29  
> **工作分支**：`ref/zam_frontend_refresh`  
> **关联文档**：
> - 首页 / 设置 / 全局导航重构 PRD：[frontpage-settings-and-navigation-refresh-prd-2026-11-28.md](frontpage-settings-and-navigation-refresh-prd-2026-11-28.md)
> - 预览与素材库底座 PRD：[frontend-preview-and-library-prd-2026-11-02.md](frontend-preview-and-library-prd-2026-11-02.md)
> - Agent 运行态与会话时间线 PRD：[agent-runtime-frontend-prd-2026-10-30.md](agent-runtime-frontend-prd-2026-10-30.md)

---

## 0. 已冻结产品裁定（2026-11-29 确认）

| 编号 | 裁定主题 | 最终结论 |
|---|---|---|
| **D1** | 顶栏传输控制去重 | **收敛至监视器**：播放/暂停、逐帧、首尾跳转与主时间码统一收敛在 Preview 监视器下方控制条，顶部 `EditorHeader` 释放空间专注导航、项目、撤销历史、工作区预设、文件菜单与导出 |
| **D2** | `1024–1439px` 右侧栏形态 | **单栏双 Tab**：主流笔记本视口右侧采用单栏合并停靠 + 顶部「属性 / AI 副驾驶」双 Tab 切换；`>=1440px` 宽屏仍支持双栏并排停靠 |
| **D3** | `TimelineDiffView` 审阅体验 | **非遮挡对比**：改为底部/侧栏非遮挡对比抽屉 + 时间线画布高亮，支持边看预览、拖播放头边逐项审阅合并 |
| **D4** | 嵌套序列与音频 EQ | **暂不改动**：本期保持嵌套序列与音频 EQ 现有入口与提示形态不变，不做入口隐藏或功能重做 |
| **D5** | 旧模块退场 | **彻底收敛**：移除已下线的 `SupervisorLauncher` 死轮询与 `AgentPanel` 382 行僵尸 `BottomBar`；左栏旧「素材库」收拢为「工作区」内的只读旧库迁移入口（严格遵守不变量 #22 单一真相原则） |

---

## 1. 背景与目标

### 1.1 背景
在完成首页（Studio Editorial）、独立创作台 `/create`、设置中心 `/settings`、全局命令面板 `Ctrl+K` 及全仓 3,312 keys 动态 i18n 后，外围页面已形成统一、流畅、现代的创作工作室体验。  
然而作为核心生产力承载面的**编辑器页面（`/editor/$projectId`）**，在多轮 Agent、预览、文字动效与插件系统迭代后，已积累了显著的**架构巨石债、60Hz 渲染风暴、响应式断点黑洞、面板空间竞争、右侧 AI 副驾驶与 SSE 实时流链路故障，以及预览/导出一致性缺口**。

经全量代码级审计（含第二轮针对右侧 AI 副驾驶与 SSE 全链路的专项深挖），核心代码体量高度堆积在 8 个巨石文件中：

| 文件 | 行数 | 当前职责堆积 |
|---|---:|---|
| `src/features/agent/AgentPanel.tsx` | 2,245 | 需求对话、流式输出、意图卡、382 行僵尸 `BottomBar`、旧版非统一渲染栈、简报/规划书卡 |
| `src/features/preview/PreviewPanel.tsx` | 2,187 | React UI、3 个子组件、3 条 rAF 循环、指针拖拽、PNG 导出、完整 Canvas 2D 合成引擎 |
| `src/features/properties/PropertiesPanel.tsx` | 2,141 | 17 个内联子组件、MotionSpec 编辑器、MG 详情、动画预设、关键帧/贝塞尔、批量编辑 |
| `src/features/timeline/engine/TimelineEngine.ts` | 1,276 | 视口/滚动、10 种拖拽状态机、Marker CRUD、拖放碰撞策略、渲染调度 |
| `src/features/timeline/components/TimelinePanel.tsx` | 1,087 | 画布宿主、23+ 按钮工具栏、4 个内联弹出窗、OS 上传、版本历史、快捷键注册 |
| `src/features/copilot/CopilotTaskRunTab.tsx` | 950 | 14+ 叠层区块、事件流、工具配对、审批弹窗、追踪器、旧 `LogPanel` |
| `src/features/timeline/components/EditorToolbar.tsx` | 947 | 31 个顶部控件、SRT/EDL/JSON 导入导出、转写、代理工作流、历史下拉宿主 |
| `src/pages/EditorPage.tsx` | 860 | 12 个 Store 初始化、23 字段 `pendingReqRef` 搬运、双 4s 轮询、多标签同步、草稿恢复 |

### 1.2 优化目标
1. **架构去巨石 & 运行态解耦**：拆解 8 个核心大文件，根除 60Hz React 重绘风暴与闲置 rAF 空转，把 AI/任务/SSE 生命周期从可视 Dock 中解耦为页面级 Headless Runtime。
2. **SSE 传输与 AI 副驾驶体验全面升级**：重构 `connectSseStream` / `ssePost` / `taskStore` / `sessionTimelineStore` 传输与状态对账底座，消灭思考流二次方文本错乱、审批窗无限重弹、数字快捷键劫持输入、切 Tab 中断流式请求、连接状态不可见与重连全量重放等问题，将右侧 AI 副驾驶打磨为「日常简洁流畅 + 专业追踪可深挖」的高信噪比协作舱。
3. **空间重分配 & 布局零死角**：修复 `1024–1279px` 属性面板黑洞（D2 单栏双 Tab），保证预览与时间线拥有不可压缩的最小工作区，引入 4 套场景化工作区预设，并按 D1 减负顶栏。
4. **工程正确性与预览/导出保真**：修复本轮审计发现的 30+ 处明确功能与安全缺陷（旋转手柄双倍旋转、Marker 被标尺遮盖、视频无原声、音频倍速失步、`track.locked` 绕过、`capped` 终态漏判、`ReviewPanel` 确认丢参数、高危弹窗层级遮挡、工作区媒体无法上轴等）。

### 1.3 非目标与必须守住的不变量（对齐 `AGENTS.md`）
- **不改后端接口契约**：以现有 REST/SSE 接口为准；按 D4 暂不改动嵌套序列与音频 EQ 的入口形态。
- **不破坏 15 个冻结插件槽位**（`src/features/plugins/slots.ts`）：保持 `usableContributions()`、`safePluginPath()` 与受控代理调用契约。
- **严格守住核心不变量**：模型/接口字段一律过 `asText`/`textList`（#13，并修复本次发现的 4 处漏网之鱼）；`taskStore` 按 `taskId` 原子切换（#15）；SSE 共享流严格引用计数与终态关闭（#17）；停止必须真中止并留痕（#20）；`capped` 为独立第三终态（#21）；预览保持绝对时钟 + 连续解码 + `mg_def` 安全白名单，严禁执行 `mg_html`（#22）；所有新增/改动 UI 文本 100% 接入 `src/locales/*.json`（D1）。

---

## 2. 问题全量诊断（带代码证据）

### 2.1 P0 级阻断性问题（交互损坏 / 数据错乱 / 安全风险）

| 编号 | 维度 | 问题现象与根因 | 代码证据 |
|---|---|---|---|
| **E-P0-01** | 布局死角 | **`1024–1279px` 视口下属性面板完全无法打开**：停靠态要求 `isWide (>=1280px)`，抽屉态要求 `!isDesktop (<1024px)`；主流 13"/14" 笔记本缩放下点「属性」按钮零响应 | `EditorLayout.tsx:58-59, 290, 342`；`EditorToolbar.tsx:118-122` |
| **E-P0-02** | 布局压溃 | **多栏并行可将中心预览+时间线压成 `0px`**：默认三栏 `280+300+320=900px`，在 `1280px` 下预览仅剩 `~368px`；拉宽 Agent 至 720px 或开启插件左右列时中心区坍缩消失 | `workspaceStore.ts:43-54`；`EditorLayout.tsx:233-245, 307-335` |
| **E-P0-03** | AI 断流 | **切 Copilot Tab 或收起 Dock 直接中止在途流式请求并断开全部 SSE**：`CopilotDock` 用 `switch` 卸载非活跃 Tab、`EditorLayout` 卸载 `<CopilotDock />`，触发 `AgentPanel.tsx:631` `cancelInFlight()` 中断进行中的对话/编辑流、强关 SSE、卸载待确认弹窗，且顶栏零状态提示 | `CopilotDock.tsx:43-76`；`EditorLayout.tsx:321`；`AgentPanel.tsx:625-631` |
| **E-P0-04** | SSE 错乱 | **思考流二次方文本复制 + React key 抖动**：`taskStore.ts:346-357` 原地覆写 `merged.seq = event.seq` 并将 `detail.delta` 拼成累积全量，而 `ThinkingDisclosure.tsx:61-67` 每次 `seq` 增长又把整个 `delta` 追加到 `prev.text`（导致 `"A"→"AAB"→"AABABC"` 错乱），同时变动的 `seq` 破坏 `EventFeed` `key={event.seq}` 与 `TraceInspector` 选中态；`round === undefined` 还会误合并不同轮次 | `taskStore.ts:344-359`；`ThinkingDisclosure.tsx:39-69`；`EventFeed.tsx:230` |
| **E-P0-05** | 审批死循环与绕过 | **高危审批三重漏洞**：① `CopilotTaskRunTab.tsx:546-576, 598` 从不检查是否已有 `approval_result`，且批准分支未将 `approvalId` 写入 `dismissed`，导致**批准后 `ExecPermissionDialog` 立刻无限重弹**；② `SessionTimeline.tsx:157-195` 用单次 `window.confirm` 绕过双段安全确认且刷新后已处理项按钮仍可点；③ `ExecPermissionDialog`、`ReviewPanel`、`draft-restore-banner` 均用 `z-50` 互相遮挡，且 `ReviewPanel`/`TimelineDiffView` 未锁定 `KeybindingEngine` | `CopilotTaskRunTab.tsx:546-576, 598`；`SessionTimeline.tsx:140-195`；`ExecPermissionDialog.tsx:56-62, 83`；`EditorLayout.tsx:350, 376` |
| **E-P0-06** | 提问劫持 | **`TaskQuestionCard` 数字快捷键劫持自由文本输入**：`<li onKeyDown>` 监听 `'1'..'9'` 直接提交对应选项，却**未判断 `e.target` 是否为 `<input>`**——用户在自由输入框键入 `"10秒"` 会瞬间误提交第 1 个选项；反而在输入框按 `Enter` 却无法提交 | `TaskQuestionCard.tsx:177-184, 210-229` |
| **E-P0-07** | SSE 引用与重连 | **SSE 底座双高危 Bug**：① `connectSseStream` 把 `since_seq` 写死在静态 `url` 字符串里，每次网络抖动重连都从初始 `since=0` 全量重放；且 `open()` 异步 `fetchSseToken()` 缺代际锁，并发 `reconnect()` 会泄漏双 `EventSource`；② `useSessionTimeline` `_subs` 只存数字不存 handle，首个订阅者卸载即强关所有订阅者的共享流 | `sseStream.ts:14, 41-45, 56-69, 80-90`；`useSessionTimeline.ts:21, 57-65, 128-132` |
| **E-P0-08** | 数据串流与丢参 | **切换项目泄漏 `taskStore` + `ReviewPanel` 漏传 5 参数 + `+` 菜单必坏**：① `/editor/A → /editor/B` 未重置 `taskStore` / `sessionTimelineStore`；② `ReviewPanel` 确认漏传 `creative_prompt`/`avoid`/`shot_floor`/`shot_cap`/`reasoning_effort` 且简报走了旧 `chat`；③ `CopilotTabBar` `+` 菜单打开工作区/文档 Tab 漏传 `projectId`，永远落入空态 | `EditorPage.tsx:211-224`；`ReviewPanel.tsx:147-188`；`CopilotTabBar.tsx:16-33` |
| **E-P0-09** | 撤销与锁轨 | **撤销窗口永久卡死 & 11 处锁轨绕过**：① `PropertiesPanel` 全局指针监听缺 `pointercancel`/`window.blur`，拖拽中断后静默丢弃后续所有撤销点；② `timelineStore` 中 `trim/rollingTrim/slip/slide/keyframe/group` 等 11 个动作未校验 `track.locked` | `PropertiesPanel.tsx:65-81`；`historyCoalesce.ts:19, 45-48, 62-64`；`timelineStore.ts:417, 514-645, 740-829` |
| **E-P0-10** | 交互失效 | **4 处核心可见 UI 失效**：① 默认「工作区」媒体树为纯只读文本，**无法拖拽/双击上轴**；② `HistoryPanel` 被工具栏 `overflow-x-auto` 裁切在 ~48px 高度内；③ `drawMarkers` 在不透明 `drawRuler` 前绘制导致标尺盖掉全部 Marker 与 MotionSpec 点；④ `capped` 终态在 `useTaskEvents`/`CopilotTaskRunTab` 漏判导致封顶任务不断重连且无法查看 `TaskArtifacts` | `WorkspaceMediaTree.tsx:194-203`；`EditorToolbar.tsx:575, 667`；`TimelineEngine.ts:268-274`；`useTaskEvents.ts:56`；`CopilotTaskRunTab.tsx:809, 946` |

### 2.2 P1 级核心架构、性能、布局与预览/时间线问题

#### A. 性能与渲染风暴
1. **播放期 60Hz 全树 React 重绘风暴**：`PreviewPanel.tsx:61`、`TimelinePanel.tsx:75`、`EditorToolbar.tsx:101`、`EditorLayout.tsx:401`（`StatusBar`）、`PropertiesPanel.tsx:1271,1663`、`MotionSpecOverlay.tsx:28` 直接订阅 `currentTimeSec`；打开 `HistoryPanel` 时还以 60Hz 重算 200 条快照摘要。
2. **闲置 rAF 空转 & 重复轮询**：`PreviewPanel.tsx:747` 暂停时仍 60fps 轮询 5 个 Store，`AudioLevelMeter` 暂停时继续 500ms 轮询；`EditorPage.tsx:468-491` 与 `L639-659` 同时跑两条 4s `projectApi.load` 轮询；`AgentPanel` 僵尸 `BottomBar`（`L1672-2054`）仍在跑 1Hz 计时器并拉取未用 `personaApi.listIds()`；`SupervisorLauncher` 若挂载会跑 60s 死轮询。
3. **画布闲置白屏 & 缩略图竞态**：`TimelineEngine.resize()` 与 `showDropFeedback()` 漏调 `requestRender()` 导致缩放后白屏；双 `ResizeObserver` 重复绑定；`renderers.ts:593-625` 同帧并发抢占单个 `thumbVideoEl` 造成多时间戳缩略图错帧；`hookFrameCounter` 未清理 `rVFC`。

#### B. 工具栏、面板与素材/属性体验
4. **顶栏与时间线栏拥挤且图标撞车**：`EditorToolbar` 单行 31 控件（2 个 `<Download>`、3 个 `<Film>`）；`TimelinePanel` 顶栏 23+ 按钮无溢出滚动（2 个 `<Scissors>`、裸色块入出点、弹出窗被 `overflow-hidden` 裁切）；顶栏与监视器重复传输区、顶栏与状态栏重复保存状态。
5. **属性面板 2,141 行滚动疲劳**：无分组 Tab、无折叠卡片；`sectionsForKind.ts` 仅接了 6/13 个区块；多选时上方批量卡与下方区块作用范围不一致；`PropertiesPanel.tsx:523` 裸 `fetch()` 漏带鉴权令牌与自定义 `apiUrl`；`MotionSpecSection` 选非 linear 缓动直接校验失败且缺参数输入，二次点 `+ 添加 keyframe` 静默无反应。
6. **左栏素材三套心智 & 切 Tab 丢工作**：`工作区`（默认但不能上轴）、旧 `素材库`（空态上传按钮因 `<input>` 只在工作区渲染而静默失效）、右栏 `workspace`（上传不同步左栏）；左栏 6 个 `flex-1` Tab 挤在 280px；切 Tab 卸载丢弃 `AI 匹配` 结果与 `配音` 音频；`DubView` `id`/`voice_id` 错配且缺持久化 URL；OS 拖放到时间线仍走旧 `/api/asset/upload`。

#### C. 预览、音频、时间线与快捷键正确性
7. **音画预览缺口**：视频自带音轨在预览永久静音；音频不乘全局 `playbackSpeed`（倍速下 80ms 反复抖动）；`>100%` 增益被钳制在 `1.0` 且淡入淡出未生效；波形未按 `source_offset_sec`/裁切切片；播放期 `prebuffer()` 永不触发；假立体声电平表（单声道奇偶下标拆分）；旋转手柄双倍旋转（`transformHandles.ts:126`）；画布点击选片丢弃返回值；`transition_in+out` 同设时入场被覆盖；层缓存冻结动效文字并被默认 Ken Burns 每帧击穿；蒙版羽化漏 `strokeStyle`；变速关键帧用瞬时速度而非积分导致减速倒跳。
8. **时间线与快捷键缺口**：轨道头无静音/锁定/隐藏直达图标且隐藏轨无视觉标识；缺纵向滚动条；`scrollToPlayhead()` 从未调用；右键菜单仅 4 项；EDL 导入循环读过期 `store` 重复建轨；`EditorPage` 写死 5s 自动保存未读 `autoSaveIntervalSec`，撤销回保存点仍标脏；`Shift+[` / `]` 键码永不匹配；禁止 `e.repeat` 导致无法长按步进/缩放；10 个时间线快捷键未进 `defaultBindings.ts`；J/K/L 仅单档 ±1×。

---

### 2.3 右侧 AI 副驾驶面板 & SSE 专项深度诊断（第二轮深挖）

针对右侧 `CopilotDock` 与全部 SSE 消费/渲染路径，共定位 **4 大类 22 项具体问题**：

#### 1) SSE 传输与帧解析协议层缺陷
- **`connectSseStream`（`sseStream.ts:14, 41-90`）**：
  - `url` 为静态字符串 → 每次断线重连仍用初始 `since_seq=0`，服务端被迫全量重放；
  - `open()` 中 `await fetchSseToken()` 无代际号且无 `try/catch` → 并发 `reconnect()` 泄漏双连接，网络波动时异常静默杀死重试循环；
  - `retries = 0` 仅在 `onmessage` 触发而非 `onopen`，服务端 `: ping` 注释心跳不触发 `onmessage`，长连接闲置重连会误耗尽重试次数；
  - 线性退避无抖动（jitter）；缺少**静默心跳超时检测（Stall Detector）**——TCP 半开或后端挂起时前端永远亮假 `"live"` 绿灯。
- **`ssePost.ts:33, 57-77` & `requirements.ts:39-102`（POST 流式对话）**：
  - 仅按 `\n\n` 分帧（遇到 `\r\n\r\n` 失效）、不合并同帧多行 `data:`、`done: true` 时丢弃未冲刷尾缓冲；
  - `ssePost` 用固定 **总时长 5 分钟超时** 而非**无数据空闲超时**，会误杀健康的长规划流；
  - `requirementsApi.streamChat` 复制了一套独立解析器、无任何超时/卡死检测、提前 `break` 时未调 `reader.cancel()` 泄漏流。
- **状态对账与历史窗口损坏（`taskStore.ts:248-369` & `sessionTimelineStore.ts:84-188`）**：
  - `taskStore.hydrateEvents` 在循环里对多达 **2,000 条历史事件逐条同步调用 `set()`**，引发严重卡顿；`sinceSeq=0` 遇服务端分页首条 `seq>1` 时误报 `seqGap`；重水合会覆写 `oldestLoadedSeq` 破坏向上翻页；
  - `loadEarlierEvents` 拼回的历史在**下一条实时 SSE 到达时立刻被 `.slice(-400)` 全部抹掉**；
  - `useTaskEvents` 完全未暴露连接状态（`loading/live/retry/down`）与 `onGiveUp`，断流 5 次后轨迹面板静默冻结、无任何提示与重连按钮；
  - `sessionTimelineStore` 每次 `chunk` 增量都浅拷贝整桶（最多 3,000 键）并触发 `SessionTimeline.tsx:517` `O(N log N)` 全量重排；淘汰超出 3,000 条的旧项时未置 `hasMore = true`；`useSessionTimeline.ts:93` 重试期间 REST 失败会把 `retry` 状态误盖为 `down`。

#### 2) SSE 实时渲染与流式阅读体验缺陷
- **连接态条被滚出视野且无重试入口**：`SessionTimeline.tsx:622-625` 把「重连中 / 连接已断开」放在滚动容器最顶部，聊几句后完全不可见；且只要 `items.length > 0`，断线后**没有任何手动「重连」按钮**（按钮只存在于空态 `L467`）。
- **思考流展示体验割裂**：`ThinkingRow`（`SessionTimeline.tsx:88-121`）的 `<pre max-h-60>` 流式输出时不自动滚底，超过 240px 后新字全在视野外；流式结束瞬间突然自动折叠造成剧烈跳动；`taskStore.ts:354` 静默 `.slice(-8000)` 截断思考开头却无截断提示。
- **自动滚底与上翻历史冲突**：旧对话视图无条件 `smooth` 滚底劫持用户阅读；`SessionTimeline.tsx:553-598` 滚到顶部时同时展开本地 `visible` 并请求网络，且本地展开未维持 `scrollTop` 锚点导致视野猛跳回顶部；缺少「回到底部 / 有新消息」悬浮按钮；同一列中 `ModelTurnRows`/`ToolCallRows` 倒序而 `EventFeed` 正序，时间方向矛盾。
- **运行中工具不可见 + 状态错标红**：`pairToolCalls`（`CopilotTaskRunTab.tsx:219-270`）仅在收到 `tool_result` 后才建行，**正在执行中的慢工具（渲染/转写/子代理）在列表里完全隐身**；`ToolCallRows` 用 `r.status !== 'ok'` 判失败，把 `dry_run` 与 `success` 误标成红色错误并计入 `counts.failed`。
- **高频全量重绘与 Markdown 抖动**：`SessionTimeline` 与 `EventFeed` 列表项均未 `React.memo` 也未虚拟化，每来一个 token 触发成百上千行重绘；`Markdown.tsx` 每 token 全文重解析，未闭合代码块/表格引发闪烁；`UsageRows` 的 `wall_sec` 不会实时跳秒。
- **信息信噪比低 & 不变量 #13 违规**：`CopilotTaskRunTab` 在 320px 窄栏堆叠 14+ 未折叠区块与三层嵌套滚动条（同一工具调用出现 3–4 次），多处裸露英文枚举（`thinking`/`narration`/`s.stage`/`run.status`/`risk=...`），缺少事件时间戳；`TaskFinishSummary.tsx:120,133`、`TaskQuestionCard.tsx:188`、`CopilotSubagentTab.tsx:198`、`CopilotTaskRunTab.tsx:713` 存在 4 处漏过 `asText()` 直接渲染接口字段的隐患。

#### 3) Copilot 子标签页与多 Tab 管理缺陷
- **子标签页残缺与失步**：
  - `CopilotTabBar` `+` 菜单打开工作区/文档必缺 `projectId`；
  - `CopilotStageTab` 在全仓**无任何入口可打开**，且缺刷新、缺 SSE 联动、缺竞态取消、切阶段不重置状态；
  - `CopilotDocsTab` 用 `.catch(() => [])` 吞掉全部网络错误（报错分支成死代码）、不响应 `doc_write`/`report` 事件、无当前选中高亮、Markdown 裸 `<pre>` 渲染；
  - `CopilotSubagentTab` 跨任务读全局 `runEvents`、切子代理不重置 `snapshot/error`、无实时工具流与追问/重放、`reportPath` 不可点击；`RunningSubagents` 任务运行中把刚失败的子代理立刻隐藏，无法第一时间排查；
  - `CopilotArtifactTab` 用一次性 `fetchSseToken()` 喂给 `<video>`/`<audio>`，HTML5 播放器 Range 拖动二次请求必 **401**；而 `TaskArtifacts` 预览媒体完全没带 token。
- **Tab 栏交互缺口**：达到 `MAX_TABS=8` 上限时 `openTab` 返回 `false` 却**零提示**；`+` 菜单点外部或按 `Esc` 关不掉；关闭当前 Tab 总是强制跳回 `requirements` 而非相邻 Tab；非活跃 Tab 无「运行中 / 待审批 / 报错」状态徽点。

#### 4) 交互控制与可观测性缺口
- `PlanPanel` 在 `CopilotTaskRunTab.tsx:858` 未传 `onStart`/`onReplan`，按钮可点但为空操作；
- `taskStore` 已记录 `injectedAt`/`injectedText` 插话回执，但 `TaskToolbar` 从未展示；`pause/resume/cancel/inject` 不置 `loading` 防连点；取消运行任务无二次确认；插话输入框和子会话追问输入框均不支持 `Enter` 提交；
- 停止生成（`cancelInFlight`）粗暴抹掉已流式输出的半段正文，替换成 `"已停止生成"`；
- `EventFeed` / `ToolCallRows` / `TraceInspector` 缺少搜索、仅看错误筛选、点击工具行直达检查器、复制 JSON/ID、导出轨迹与上/下条快捷切换；`TaskToolTrace` 在单阶段多尝试（`stages.length === 1`）时隐藏 attempt 选择器导致历史尝试不可见。

---

## 3. 目标架构设计

### 3.1 总体分层架构（Runtime 与 View 彻底解耦）

```mermaid
flowchart TB
    subgraph PageRuntime["EditorPage（项目生命周期 & Headless Runtime）"]
        Boot["useEditorProjectLoader（单次加载 + 全 Store 原子重置含 task/sessionTimeline）"]
        Save["useEditorPersistence（统一自动保存 / 读取 autoSaveIntervalSec / Draft / TabSync）"]
        AiRt["useEditorAiRuntime（Headless：统一 SSE 引擎 + 心跳卡死探测 + 单一增量时间线同步）"]
        KB["useEditorKeybindings（统一快捷键引擎 + 完整 57 项绑定表 + 分层 Modal Guard）"]
    end

    subgraph SseLayer["统一 SSE 传输与状态对账底座"]
        SseGet["connectSseStream v2（动态 URL 工厂 + 代际锁 + 指数抖动退避 + onopen 复位 + 静默心跳探测）"]
        SsePost["ssePost v2（CRLF/多行 data 规范解析 + 空闲超时 + EOF 冲刷 + reader.cancel）"]
        Stores["批量水合 taskStore & 增量索引 sessionTimelineStore（不变量 #15/#17/#21）"]
    end

    subgraph LayoutShell["EditorWorkspaceLayout（Adaptive Studio Workspace）"]
        Header["EditorHeader（≤12 控件：返回/项目名/撤销历史/工作区预设/文件菜单/AI 状态胶囊/导出）"]
        Left["LeftDock（统一素材中心：工作区 / AI 检索 / 配音 / 扩展，CSS 保活）"]
        Center["CenterStage（min-w >= 480px 硬保护：PreviewStage 含传输条 + TimelineWorkspace）"]
        Right["RightDock（>=1440px 双栏；1024-1439px 单栏双 Tab「属性 / AI 副驾驶」）"]
        Bar["EditorStatusBar（低频状态 + 独立 Timecode 叶子组件）"]
        Portals["UnifiedOverlayLayer（z-30 菜单 < z-40 抽屉/草稿 < z-50 审阅 < z-60 命令/快捷键 < z-70 高危授权）"]
    end

    AiRt --> SseLayer
    PageRuntime --> LayoutShell
```

### 3.2 模块拆解规划（消灭 8 大巨石文件）

| 原巨石文件 | 目标模块化结构 | 核心收益 |
|---|---|---|
| `EditorPage.tsx` (860L) | `EditorPage.tsx` (<200L 壳) + `useEditorProjectLoader.ts` + `useEditorPersistence.ts` + `useEditorAiRuntime.ts` | 清除 `globalThis.__cw_getProjectId` 与 23 字段 `pendingReqRef`；合并双 4s 轮询；切项目完整重置 `taskStore` / `sessionTimelineStore` |
| `PreviewPanel.tsx` (2,187L) | `PreviewPanel.tsx` + `engine/{compositor,playbackClock,audioEngine}.ts` + `components/{PreviewControls,TimecodeDisplay,TransformOverlay}.tsx` | 消除 60Hz React 全树重绘与闲置 rAF；承载 D1 收敛后的唯一传输控制条 |
| `PropertiesPanel.tsx` (2,141L) | `PropertiesPanel.tsx`（分标签壳）+ `sections/{Timing,TransformFx,Audio,TextStyle,MotionSpec,MgSpec,AnimationKeyframe,BatchEdit}Section.tsx` + `controls/NumericField.tsx` | 单文件 <300L；严格由 `sectionsForKind` 驱动；修复 `historyCoalesce` 与裸 `fetch` |
| `AgentPanel.tsx` (2,245L) | 按 D5 移除 382L 僵尸 `BottomBar` 与旧非统一栈；拆为 `RequirementsChatPane.tsx` + `ComposerBar.tsx` + 共享 `BriefCard.tsx` + `useRequirementsActions.ts` | 削减 ~800 行死代码；与 `ReviewPanel` 共享确认逻辑与 16 字段简报渲染 |
| `CopilotTaskRunTab.tsx` (950L) | `CopilotTaskRunTab.tsx`（简洁执行流默认视图）+ `sections/{LiveConnectionBar,UsageSummary,ActiveToolRows,ApprovalBanner,DegradationList}.tsx` + 按需展开 `TraceWorkbench` | 适配 320px 窄栏，消除 3–4× 重复区块与三重滚动条 |
| `EditorToolbar.tsx` (947L) | `EditorHeader.tsx` (<220L) + `io/{subtitleIO,edlIO,timelineJsonIO,proxyWorkflow}.ts` + `components/FileMediaMenu.tsx` | 按 D1 释放 ~35% 顶栏空间，控件从 31 降至 ≤12，零重复图标 |
| `TimelinePanel.tsx` + `TimelineEngine.ts` | `TimelineToolbar.tsx` + `TrackHeaderControls` + `engine/{viewport,dragController,markerController,dropHandler}.ts` | 修复白屏、Marker 遮盖、双 `ResizeObserver`、轨道头直达与 11 处锁轨漏洞 |

---

## 4. 详细功能与 UX 优化方案

### 4.1 布局重构：Adaptive Studio Workspace（落实 D1 / D2）

#### 1) 响应式断点矩阵（彻底消灭 `1024–1279px` 黑洞）
| 视口宽度 | 左侧素材栏 | 中心预览+时间线 | 右侧区域（属性 + AI 副驾驶） |
|---|---|---|---|
| **`>= 1440px`** | 停靠（默认 260px，上限 420px） | `flex-1 min-w-[520px]` 硬保护 | 支持 **属性（280px）+ AI 副驾驶（340px）** 双栏并排停靠，或单栏双 Tab（随预设切换） |
| **`1024px – 1439px`（D2）** | 停靠（默认 240px，可一键收起） | `flex-1 min-w-[480px]` 硬保护 | **单栏合并停靠（默认 300px）+ 顶部「属性 / AI 副驾驶」双 Tab**；点顶栏对应图标直接展开并切至对应 Tab |
| **`768px – 1023px`** | 滑出抽屉（`z-40`） | 独占全宽预览 + 时间线 | 滑出抽屉（`属性` / `AI 副驾驶`），点遮罩或 `Esc` 关闭 |
| **`< 768px`（只读预览）** | 隐藏 | 预览可正常播放/逐帧/查看只读时间线 | **保留返回首页、快速跳转、播放/暂停与设置入口可用**，仅禁用时间线编辑手势与编辑类快捷键 |

#### 2) 4 套一键工作区预设 + 动态限幅 + 插件槽位收编
- **4 套预设**：`AI 协作`（`/create` 启动默认：左栏收起 + 大预览 + 右栏 Copilot 380px）、`精剪`（打开已有项目默认：左栏 260px + 大预览 + 右栏属性 280px）、`双栏全开`（`>=1440px` 全停靠）、`专注预览`（全收起）；顶栏提供一键切换与「重置布局」。
- **动态限幅**：拖拽任一分隔条实时校验 `viewportWidth - sum(sidebars) >= 480px`，杜绝中心区坍缩。
- **插件槽位治理（不破坏 15 个冻结槽位）**：`editor.left-panel` / `editor.right-panel` 收编至左右 Dock 内嵌 Tab（不再硬挤无分隔条的新列）；`editor.bottom-panel` 收编至时间线顶部标签栏；全部编辑器槽位传入完整 `SlotVisibilityContext`（`hasTimeline`/`hasSelection`/`clipKind`/`playing`）并渲染 `SLOT_ICON_WHITELIST` 图标。
- **统一弹层 Portal 与 Z-Index 协议**：所有下拉/弹窗走 Portal 脱离 `overflow` 裁切（解决 `HistoryPanel`、时间线弹层裁切），统一接入 `useModalKeybindingGuard`；严格分层 `z-30`（菜单）< `z-40`（抽屉/草稿条）< `z-50`（审阅/导入预览）< `z-60`（命令面板/快捷键表）< `z-70`（`ExecPermissionDialog` 永久置顶）。

---

### 4.2 顶栏与状态栏瘦身（落实 D1）

1. **顶部 `EditorHeader`（≤12 控件，零重复图标）**：
   - **左区**：返回首页 + 项目名（点击内联重命名）+ 保存状态微点（保存中/未保存/已保存/失败重试）+ `Ctrl+K` 快速跳转胶囊。
   - **中区**：撤销 / 重做 + **历史下拉**（Portal）+ 工作区预设切换器。
   - **右区**：**`文件与媒体` 统一菜单**（收编 SRT 导入/导出、音频转字幕、EDL/FCPXML 导入/导出、JSON 导入/导出、生成全部代理、切换原片/代理，代理状态徽标外露）+ 插件工具栏按钮 + 4 个面板开关（其中 **AI 副驾驶按钮带实时运行呼吸灯、待审批/提问红点、Diff 就绪绿点**）+ 保存按钮（响应式 `isSaving`）+ 主色 **导出** CTA + 设置入口。
2. **传输控制单一真相（D1）**：播放/暂停、首尾跳转、逐帧、循环、倍速、音量、安全框、全屏与主时间码统一位于 **Preview 监视器下方控制条**；全站时间码统一由独立 `<TimecodeDisplay />` 叶子渲染，零外溢重绘。
3. **精简 `StatusBar`**：只订阅低频状态（轨/片段数、当前工具——补齐 i18n、循环区间、FPS/分辨率、AI 当前阶段简报），移除硬编码 `'zh-CN'` / `'Ready'` 与 60Hz `currentTimeSec` 订阅。

---

### 4.3 预览监视器、媒体管道与音频引擎升级

- **零闲置耗电 & 零 60Hz React 重绘**：`PreviewPanel` 暂停无交互时挂起 rAF、`AudioLevelMeter` 暂停即停表、清除无用 `snapGuides` React state。
- **画面交互与视觉保真**：修复旋转手柄 `2×rotation` Bug 与旋转后矩形碰撞检测、补齐垂直三分线吸附；接入 `resolveCanvasClickAction` 支持画布选片/取消；播放时隐藏手柄、选片立即重绘；移除误导性不可点击悬浮播放图标；关键帧片段拖手柄自动更新/插帧；修复 `transition_in+out` 冲突、动效文字旁路静态层缓存、Ken Burns 改合成矩阵变换、修复蒙版羽化 `strokeStyle`、支持 `image_fit` 与 `shape` 完整变换预览。
- **音频与媒体体验打通**：
  - 视频轨非静音且含音轨时允许通过 WebAudio 混音发声（解决视频预览静音）；
  - 音频速率按 `clip.speed * playbackSpeed` 同步，接入 WebAudio `GainNode` 支持 `0–200%` 增益与实时淡入/淡出；`ChannelSplitterNode` 实现真实左右声道电平表；
  - 播放时钟按 300ms 节流预热前方 5s 片段 `prebuffer()`；`MediaManager` 每素材串行化缩略图抽取队列并监听 `error`，`unregister()` 彻底取消 `rVFC` 与缓存；
  - 波形按 `[source_offset_sec, source_offset_sec + duration_sec * speed] / assetDuration` 精准切片；
  - 变速关键帧改为分段线性积分 $\int_0^t v(\tau)\,d\tau$，彻底消除减速倒跳。

---

### 4.4 时间线、Store 不变量与快捷键体系统一

- **时间线画布与交互**：精简工具栏（带溢出收纳、区分剃刀与分割图标、清晰 `I`/`O` 图标、区分版本快照与本地历史）；将 `drawMarkers`/`drawMotionSpecMarkers` 移至 `drawRuler` 之后；152px 轨道头直达静音/锁定/隐藏图标、隐藏轨斜纹标识、双击轨名重命名；新增纵向滚动条；接入播放期播放头自动跟随（`scrollToPlayhead()`，手动拖滚动条时暂退）；右键菜单补全剪切/复制/粘贴/复制属性/编组/禁用/加关键帧；修复多选跨轨锚点跳变、`Alt+Tab` 卡死 `altKeyHeld`、`resize()` 白屏；为 `Alt+修剪` 滚动编辑和 `Alt+拖增益` 提供光标与 HUD 读数。
- **Store & 历史加固**：`timelineStore` 补齐 11 处 `track.locked` 校验、左右裁切介质边界钳制、分组波纹删除选区清理与 EDL 建轨 Bug；`clipClipboard` 进响应式 Store 并统一 `deepCopyClip`；`EditorPage` 对齐 `timelineStore.isDirty`、读取 `settingsStore.autoSaveIntervalSec` 与 `maxUndoHistory`；补齐 Canvas 元数据/Marker/轨道状态/`MotionSpecSection.save()`/Bezier `onCommit` 撤销点，消除空操作撤销条目，修复 `historyStore.jumpTo` 标签错位与 `redoTo` 原子跳转。
- **快捷键统一**：修复 `Shift+[` / `]` 键码匹配、统一 3 处归一化与冲突检测、将 10 个时间线快捷键并入 `defaultBindings.ts`、开放步进/缩放/微调 `allowRepeat: true`、补 `Ctrl+Y` 重做、真 `zoomToFit` 与 J/K/L 多档变速（±1×/2×/4×/8×）。

---

### 4.5 左栏统一素材中心 & 右栏分标签属性检查器（落实 D4 / D5）

- **左栏统一素材中心（D5）**：
  - 6 Tab 精简为 4 Tab：`工作区`（默认） / `AI 检索` / `配音` / `扩展`；旧素材库收拢为工作区顶部「旧库只读迁移」折叠条/抽屉；
  - **`工作区` 完整生产力化**：支持缩略图预览、悬停抽帧/音频试听、类型/已上轴筛选、排序、整区 OS 拖放上传（统一 `workspaceApi.upload`，淘汰时间线拖放旧 `/api/asset/upload` 分叉）、**拖拽上轴 / 双击追加 / Shift+双击波纹插入**、请求代际防竞态；
  - 切 Tab 保持状态不销毁（保留 AI 检索结果与配音音频）；修 `AIMatchView` 嵌套 `<button>` 与拖拽硬编码 `kind: 'video'`；修 `DubView` `id`/`voice_id` 错配与刷新音频断链。
- **右栏分标签属性检查器（D4 保留嵌套/EQ 现状）**：
  - 严格由 `sectionsForKind` 驱动，顶部提供 2–4 个紧凑分段 Tab（`基础` / `画面与蒙版` / `动画与关键帧` / `文字与动效`）+ 记忆折叠态卡片；
  - 统一 `previewFidelity` 保真微徽标（修 `mgFidelity` 覆盖多片段标签）；清晰多选横幅 + `Mixed` 占位 + 「检视单个」切换；
  - 开放 `video` 蒙版编辑与 `text/caption/shape` 基础变换；补全 `clipAttributeClipboard`；关键帧支持属性行秒表打帧、秒/帧时间输入与统一缓动语义；修复 `MotionSpecSection` 非线性缓动参数表单、连续加帧与未保存提示；`PropertiesPanel.tsx:523` 改走 `getApiClient()`；嵌套序列与音频 EQ 按 D4 暂不改动。

---

### 4.6 右侧 AI 副驾驶面板与 SSE 实时流专项优化方案（核心升级）

#### 1) SSE 传输底座升级（`sseStream.ts` + `ssePost.ts` + 共享订阅层）

```mermaid
sequenceDiagram
    participant Page as useEditorAiRuntime (Page级常驻)
    participant SSE as connectSseStream v2
    participant REST as REST Hydrate (since_seq)
    participant Store as taskStore / sessionTimelineStore
    participant UI as CopilotDock (可自由折叠/切Tab)

    Page->>REST: 1. 首次水合 (since_seq=lastSeq) → 批量单次 set()
    REST-->>Store: hydrateBatch (无 2000 次重绘 / 无误报 seqGap)
    Page->>SSE: 2. 建流 url: () => streamUrl(id, store.lastSeq)
    Note over SSE: 校验代际 epoch + fetchSseToken(try/catch)<br/>onopen 重置 retries + 启动 30s 心跳静默监测
    SSE-->>Store: 3. 实时增量帧 (合并窗口 / 独立 thinking 缓存)
    Store-->>UI: 4. 仅活跃 Tab 局部重绘 (虚拟化/memo) + 顶栏徽章更新
    Note over SSE: 网络抖动 / 30s 无心跳
    SSE->>Store: link = 'retry' (吸顶连接条可见，不覆盖为 down)
    SSE->>REST: 5. 补拉断线窗口 (since_seq=最新 lastSeq)
    SSE->>SSE: 6. 指数退避+抖动，用动态 url() 携带最新 lastSeq 重连
    Note over SSE: 收到 task_end / status in [done,failed,cancelled,capped]
    SSE->>SSE: 7. 主动 close()，终态绝不重连
```

- **`connectSseStream v2`**：
  1. `url` 升级为 `string | (() => string)`，每次自动/手动重连实时读取最新 `lastSeq`/`latestSeq`，杜绝从 `since=0` 全量重放；
  2. 引入单调递增 `openEpoch` 代际锁 + `try/catch` 包装 `fetchSseToken()`（401 直接上报 `auth_error` 提示检查令牌，网络错进入正常重试，绝不静默死链或泄漏双 `EventSource`）；
  3. `onopen` 重置 `retries = 0`，采用指数退避 + 随机抖动（`1.5s → 3s → 6s → 12s → 20s`）；
  4. 新增 **静默心跳超时监测（默认 30s，支持 `: ping` 或服务端心跳帧续命）**：超时后状态切为 `stalled`（「流已静默 Xs，点击刷新同步」），不再亮假绿灯；
  5. 统一暴露 `linkState: 'idle' | 'loading' | 'live' | 'retry' | 'stalled' | 'down' | 'ended'` 至 `sessionTimelineStore` 与 `taskStore`（让 `CopilotTaskRunTab` 也有完整断线横幅与一键重连）。
- **`ssePost v2`（统一 `streamChat` 与 POST SSE）**：
  - `requirementsApi.streamChat` 复用统一 `ssePost` 解析器，规范支持 `\r\n\r\n` 与 `\n\n`、合并同帧多行 `data:`、`done: true` 冲刷 `TextDecoder` 尾缓冲、提前退出调用 `reader.cancel()`；
  - 将固定 5 分钟总超时改为 **90s 无数据空闲超时（Inactivity Timeout）**，长耗时规划不会误杀，真正卡死可及时感知。
- **共享流与 Store 健壮性**：
  - `useSessionTimeline` 对齐 `useTaskEvents` 的 `{ refs, handle, closed }` 记录模型（彻底消除首个订阅者卸载杀流 Bug），并修复 `onRetry` 期间 REST 失败误写 `down`；
  - `useTaskEvents._terminal()` 与 `CopilotTaskRunTab` 统一补齐 `'capped'` 终态；
  - `taskStore.hydrateEvents` 改为单次批量 `set()` 合并（2,000 次写入 → 1 次）；精准区分首次分页与真实断号（消除误报 `seqGap`）；保留用户手动 `loadEarlierEvents` 展开的历史，不再被下一条实时 SSE 的 `.slice(-400)` 抹掉；
  - `sessionTimelineStore` 维护已排序 `seqList` 与按 `seq` 索引的独立流式文本引用（单 token 更新复杂度从 `O(N log N)` 降至 `O(1)`），淘汰旧项同步置 `hasMore = true`；
  - 修复 `taskStore` 思考流合并 Bug：为思考块分配稳定的锚点 `seq`（`key` 恒定不变），增量追加到独立 `chunks` 缓冲并携带显式 `truncated` 标志，彻底根除 `ThinkingDisclosure` 二次方文本复制与 `TraceInspector` 选区丢失。

#### 2) SSE 实时展示与阅读体验重构
- **常驻吸顶连接状态条（Sticky Connection Pill）**：`SessionTimeline` 与 `CopilotTaskRunTab` 顶部均设固定吸顶微状态条（不随内容滚走）：
  - `live`（仅在任务运行期轻显绿点 + 实时跳秒 `elapsed`）；
  - `retry`（琥珀色「实时流重连中 · 第 N/5 次…」）；
  - `stalled`（提示「已静默 Xs」+「立即同步」）；
  - `down`（红色「实时流已断开」+ 无论是否有消息均展示的「重新连接」按钮）。
- **流式思考体验（Thinking Block v2）**：
  - 流式输出中 `<pre>` 自动粘底滚动（用户向上滚查看时自动暂停粘底）；
  - 思考结束后改为**平滑过渡或默认保留紧凑 3 行预览 + 展开按钮**，避免瞬间坍塌导致正文跳动；
  - 流式正文显示柔和打字光标，停止生成时**保留已输出的全部半段正文**并在末尾加「（已由你停止）」尾注（不再粗暴抹除重写）。
- **智能滚动管理（Smart Auto-Scroll）**：
  - 底部粘滞阈值（距离底边 `<= 32px` 自动跟底，用户上滑立即释放控制权），非底部时显示悬浮「回到底部 / N 条新动态 ↓」胶囊；
  - 向上滚动触顶时：**优先展开本地已缓存项并锁住 `scrollHeight` 锚点防跳动**，本地全部展开后再请求网络 `loadEarlier`；
  - `CopilotTaskRunTab` 统一采用时间正序（旧→新，最新在底并支持自动跟底），消除同页倒序/正序分裂。
- **高信噪比「运行中工具」与简洁执行视图**：
  - `pairToolCalls` 升级支持 **`running`（进行中）态**：收到 `tool_call` 立即展示带微旋转图标与实时耗时的运行行，收到 `tool_result` 原地更新为 `ok` / `dry_run`（中性灰标，不再误标红！）/ `error`；
  - `CopilotTaskRunTab` 默认采用**「简洁执行视图」**：顶部粘性控制条（含 `injectedText` 插话确认回执、动作按钮 `busy` 态、取消二次确认、实时跳秒耗时）→ 阶段进度条（显示耗时与成本）→ 待处理审批/提问置顶区 → 工具与子代理统一活动流 → 终态摘要与产物区；提供一键切换「专业追踪器（`TraceInspector` + 全量 `EventFeed`）」，彻底消除 320px 窄栏下的三重滚动条；
  - 全量补齐 4 处漏网的 `asText()` 防护（#13），统一所有原始英文枚举为人话 i18n 标签，每条关键事件/工具行展示相对时间（如 `+12.4s`）与悬停绝对时间；
  - `EventFeed` / `ToolCallRows` 新增关键词搜索、「仅看失败」筛选、点击行直达 `TraceInspector`、一键复制 JSON / `task_id` / `run_id`、一键导出 `.json`/`.log` 追踪记录，修复 `TaskToolTrace` 单阶段多尝试选择器被隐藏的问题。

#### 3) 审批、提问、子 Tab 与非盲审 Diff 修复（落实 D3 / D5）
- **安全审批闭环**：
  - `ApprovalRows` 先用 `approval_result` 过滤已决项，批准/拒绝提交成功后立即乐观标记已处理，根除 `ExecPermissionDialog` 无限重弹；过期审批禁用批准按钮；
  - `SessionTimeline` 审批按钮统一拉起 `ExecPermissionDialog`（绝不 `window.confirm` 绕行），并依据服务端状态锁定已决项。
- **提问卡交互修复**：`TaskQuestionCard` 数字热键严格忽略来自 `input`/`textarea`/`select` 的事件，自由文本输入框支持 `Enter` 提交，SSE `answer` 到达后立即覆写远端缓存状态；`SessionTimeline` 补齐超时倒计时与默认选项标识。
- **Copilot Tab 体系补齐**：
  - `CopilotDock` 内部保留 `requirements` / `trace` 常驻保活（CSS `hidden` 或状态上提），切 Tab 不丢草稿、不中断请求；
  - `CopilotTabBar` `+` 菜单自动注入当前 `projectId`（`CopilotDock` 也兜底读 `projectStore.projectId`），点击外部/`Esc` 关闭菜单，满 8 Tab 时给出 Toast 提示，关当前 Tab 切到相邻 Tab，背景 Tab 显示运行中/待办红点；
  - `StageRows` 点击阶段直达 `CopilotStageTab`（补齐刷新、竞态守卫、切阶段重置、Markdown 渲染）；`CopilotDocsTab` 不再吞错、监听 `doc_write`/`report` 自动刷新、高亮当前文档并渲染 Markdown；`CopilotSubagentTab` 校验 `activeTaskId === taskId`、补齐子代理实时工具流与可点击报告链接；`RunningSubagents` 保留最近失败的子代理芯片方便点击排障；
  - 媒体预览鉴权修复：`CopilotArtifactTab` 与 `TaskArtifacts` 的 `<video>`/`<audio>`/`<img>` 改用可复用的短效媒体票据或 Blob/受控媒体流 URL，彻底解决 HTML5 Range 请求二次 401；
  - `PlanPanel` 在 `CopilotTaskRunTab` 正确接入 `onStart`/`onReplan` 回调；`ReviewPanel` 共享 `BriefCard` 与 `confirmBrief`/`confirmPlan` 并加浮动工具栏边界钳制；彻底清除 `AgentPanel` 僵尸 `BottomBar` 与下线的 `SupervisorLauncher`（D5）。
- **非盲审 `TimelineDiffView`（D3）**：
  - 改为底部/侧栏非遮挡对比抽屉（高度可调、保留上方 Preview 监视器与时间线画布可见可操作），时间线画布同步以绿/琥珀/红描边高亮新增/修改/删除片段，点击 Diff 行自动将播放头定位至对应片段起点；
  - 展开展示每个修改字段的前后值（如 `起点: 4.0s → 5.2s`、`时长: 3.0s → 2.4s`），合并模式提供「全选 / 反选 / 按组勾选」，统一 `acceptAll` 与 `mergeTimeline` 的画布参数与轨道属性保留语义；
  - 对话框显式展示当前附加的选中片段/In-Out 区间胶囊，提供「针对选区编辑 / 普通对话」一键切换。

---

## 5. 分阶段实施路线图与验收指标

| 阶段 | 核心交付 | 验收指标（DoD） |
|---|---|---|
| **M0 · P0 止血、安全闭环与布局零死角** | ① 落 D2 修复 `1024–1439px` 右侧单栏双 Tab + 中心最小宽度 `480px` 硬保护；② 统一 Z-Index Portal 与 `useModalKeybindingGuard`（修 `HistoryPanel` 裁切、`ExecPermissionDialog` 永久置顶、修审批无限重弹与 `SessionTimeline` 走双确认）；③ 修 `TaskQuestionCard` 数字热键劫持输入、`CopilotTabBar` `+` 菜单 `projectId`、`PlanPanel` 空回调、`ReviewPanel` 漏传 5 参数、`capped` 终态；④ 修 `EditorPage` 切项目重置 `taskStore`/`sessionTimelineStore`、合并双 4s 轮询、读 `autoSaveIntervalSec`；⑤ 修 `historyCoalesce` 断触卡死、`timelineStore` 11 处锁轨、`drawMarkers` 遮盖、`transformHandles` 双倍旋转、`PropertiesPanel` 裸 `fetch` | 所有 P0 缺陷均配单测回归守卫；`1024 / 1280 / 1440px` 三档视口全功能可达；`tsc --noEmit` + 全量 Vitest 0 失败 |
| **M1 · SSE 底座加固与右侧 AI 副驾驶升级** | ① 升级 `connectSseStream v2`（动态 URL 工厂 / 代际锁 / 退避抖动 / 30s 心跳静默探测）与 `ssePost v2`（规范分帧 / 空闲超时 / `reader.cancel`）；② 修 `useSessionTimeline` 引用计数、`taskStore` 批量水合 + 保留翻页历史 + 修复思考流二次方错乱与 `seq` 抖动、`sessionTimelineStore` `O(1)` 增量更新；③ 抽离 `useEditorAiRuntime`（Headless），折叠 Dock 或切 Tab 零断流、顶栏 Bot 图标带实时状态与待办红点；④ 落 D5 清理 `AgentPanel` 僵尸 `BottomBar` 与 `SupervisorLauncher`，拆解 `AgentPanel` / `CopilotTaskRunTab`（默认简洁执行流 + 进行中工具行 + 吸顶连接条 + 智能滚底 + 仅看失败/复制/导出 + 补齐 4 处 `asText`）；⑤ 修 `CopilotStageTab` / `CopilotDocsTab` / `CopilotSubagentTab` / `CopilotArtifactTab` 媒体 Range 鉴权与非盲审 `TimelineDiffView`（D3） | 断网重连仅补发增量（不再 `since=0` 重放）；思考流 0 重复字；折叠/切 Tab 0 中断请求；`AgentPanel.tsx` <400L；Diff 审阅可同步拖动预览播放头；全仓 `check:i18n` 100% 对齐 |
| **M2 · 性能治理、预览/音频保真与时间线引擎重构** | ① 抽离独立 `<TimecodeDisplay />`，彻底消除播放期 60Hz React 全树重绘；② `PreviewPanel` 暂停挂起 rAF、`AudioLevelMeter` 暂停停表、拆解合成/时钟/音频模块；③ 打通视频原声预览、音频全局倍速同步、`GainNode` + 淡入淡出、真立体声表、播放期 `prebuffer`、缩略图串行队列、波形按裁切切片、变速关键帧积分；④ 修 `transition_in+out`、文字动效缓存、Ken Burns 缓存、蒙版羽化、画布点击选片；⑤ 修 `TimelineEngine` 白屏、双 `ResizeObserver`、补轨道头直达按钮/纵向滚动条/播放头自动跟随/完整右键菜单、统一 57 项快捷键与 `Shift+[` / `e.repeat` / JKL 多档变速 | 播放期 `EditorToolbar` / `TimelinePanel` / `PreviewPanel` / `PropertiesPanel` React render 降至 **0 次/秒**；空闲态 rAF **0 次/秒**；单测全覆盖音频倍速/波形切片/速度积分/锁轨/快捷键 |
| **M3 · 顶栏减负、工作区预设、素材中心与属性检查器重构** | ① 落 D1：`EditorHeader` 瘦身（≤12 控件 + 统一文件菜单 + 4 套工作区预设），传输控制收敛至 Preview 监视器下方，精简 `StatusBar`；② 插件左右/底栏槽位收编进侧栏/底栏 Tab 并传入完整 `SlotVisibilityContext`；③ 落 D5：统一左栏 4 Tab 素材中心，让 `工作区` 支持缩略图/筛选/排序/拖放上传/拖拽与双击上轴 + 切 Tab 保活；④ 拆解 `PropertiesPanel` 为分标签可折叠检查器、统一保真微徽标、清晰多选 `Mixed` 态、补视频蒙版/属性剪贴板/秒表打帧/MotionSpec 缓动表单（按 D4 保持嵌套序列与 EQ 现状） | 顶栏控件 ≤12、零图标撞车；工作区上传后 1 步拖拽即可上轴；属性面板平均滚动高度降低 ≥60%；15 个插件槽位、全部既有 `data-testid` 与 `check:i18n` 100% 绿灯 |
