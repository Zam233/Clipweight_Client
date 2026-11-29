# ClipWright / 帧艺 — 编辑器页面架构重构与体验优化 PRD

> **版本**：v1.0（Draft · 待确认裁定项）  
> **日期**：2026-11-29  
> **工作分支**：`ref/zam_frontend_refresh`  
> **关联文档**：
> - 首页 / 设置 / 全局导航重构 PRD：[frontpage-settings-and-navigation-refresh-prd-2026-11-28.md](frontpage-settings-and-navigation-refresh-prd-2026-11-28.md)
> - 预览与素材库底座 PRD：[frontend-preview-and-library-prd-2026-11-02.md](frontend-preview-and-library-prd-2026-11-02.md)
> - Agent 运行态与会话时间线 PRD：[agent-runtime-frontend-prd-2026-10-30.md](agent-runtime-frontend-prd-2026-10-30.md)

---

## 1. 背景与目标

### 1.1 背景
在完成首页（Studio Editorial）、独立创作台 `/create`、设置中心 `/settings`、全局命令面板 `Ctrl+K` 及全仓 3,312 keys 动态 i18n 后，外围页面已形成统一、流畅、现代的创作工作室体验。  
然而作为产品核心生产力承载面的**编辑器页面（`/editor/$projectId`）**，在经历多轮 Agent、预览、文字动效、插件系统快速迭代后，已积累了显著的**架构巨石债、高频渲染风暴、响应式断点黑洞、面板空间竞争、AI 交互割裂与预览/导出一致性缺口**。

经全量代码级审计（覆盖壳层、时间线、预览、媒体、属性、素材、插件槽位、AI/Copilot/Supervisor 与快捷键子系统），核心代码体量高度堆积在 7 个巨石文件中：

| 文件 | 行数 | 当前职责堆积 |
|---|---:|---|
| `src/features/agent/AgentPanel.tsx` | 2,245 | 需求对话、流式输出、意图卡、382 行僵尸 `BottomBar`、旧版非统一渲染栈、简报/规划书卡 |
| `src/features/preview/PreviewPanel.tsx` | 2,187 | React UI、3 个子组件、3 条 rAF 循环、指针拖拽、PNG 导出、完整 Canvas 2D 合成引擎 |
| `src/features/properties/PropertiesPanel.tsx` | 2,141 | 17 个内联子组件、MotionSpec 编辑器、MG 详情、动画预设、关键帧/贝塞尔、批量编辑 |
| `src/features/timeline/engine/TimelineEngine.ts` | 1,276 | 视口/滚动、10 种拖拽状态机、Marker CRUD、拖放碰撞策略、渲染调度 |
| `src/features/timeline/components/TimelinePanel.tsx` | 1,087 | 画布宿主、23+ 按钮工具栏、4 个内联弹出窗、OS 上传、版本历史、快捷键注册 |
| `src/features/timeline/components/EditorToolbar.tsx` | 947 | 31 个顶部控件、SRT/EDL/JSON 导入导出、转写、代理工作流、历史下拉宿主 |
| `src/pages/EditorPage.tsx` | 860 | 12 个 Store 初始化、23 字段 `pendingReqRef` 搬运、双 4s 轮询、多标签同步、草稿恢复 |

### 1.2 优化目标
1. **架构去巨石 & 运行态解耦**：拆解 7 个核心大文件，消除 60Hz React 重绘风暴与闲置 rAF 空转，把 AI/任务/SSE 生命周期从可视 Dock 面板中解耦为页面级 Headless Runtime。
2. **空间重分配 & 布局零死角**：修复 `1024–1279px` 属性面板黑洞，确保预览与时间线在任何桌面宽度下拥有不可压缩的最小工作区，引入场景化工作区预设，并重整顶部与时间线工具栏信息密度。
3. **体验顺滑 & 心智收敛**：打通「工作区即素材库」闭环（支持缩略图、预览与拖拽上轴）；属性面板分标签可折叠；AI 协作收口为“日常简洁流 + 按需专业追踪”，支持折叠不中断、带实时角标与非盲审 Diff 对比。
4. **工程正确性与预览/导出保真**：修复本轮审计发现的 20+ 处明确功能缺陷（旋转手柄双倍旋转、Marker 被标尺遮盖、视频无原声、音频倍速失步、`track.locked` 绕过、`capped` 终态漏判、`ReviewPanel` 确认丢参数、高危弹窗层级被遮挡等）。

### 1.3 非目标与必须守住的不变量（对齐 `AGENTS.md`）
- **不改后端接口契约**：以现有 REST/SSE 接口为准，所有导出能力缺口诚实标注保真度，不伪造未实现能力。
- **不破坏 15 个冻结插件槽位**（`src/features/plugins/slots.ts`）：保持 `usableContributions()`、`safePluginPath()` 与受控代理调用契约。
- **严格守住渲染与状态不变量**：模型/接口字段走 `asText`/`textList`（#13）；`taskStore` 按 `taskId` 原子切换（#15）；SSE 共享流严格引用计数与终态关闭（#17）；停止必须真中止并留痕（#20）；`capped` 为独立第三终态（#21）；预览保持绝对时钟 + 连续解码 + `mg_def` 安全白名单，严禁执行 `mg_html`（#22）；所有新增/改动 UI 文本 100% 接入 `src/locales/*.json`（D1）。

---

## 2. 问题全量诊断（带代码证据）

### 2.1 P0 级阻断性问题（交互损坏 / 数据或安全风险）

| 编号 | 维度 | 问题现象与根因 | 代码证据 |
|---|---|---|---|
| **E-P0-01** | 布局死角 | **`1024–1279px` 视口下属性面板完全无法打开**：停靠态要求 `isWide (>=1280px)`，抽屉态要求 `!isDesktop (<1024px)`；在最常见的 13"/14" 125%–150% DPI 笔记本视口中，点工具栏「属性」按钮无任何界面响应 | `EditorLayout.tsx:58-59, 290, 342`；`EditorToolbar.tsx:118-122` |
| **E-P0-02** | 布局压溃 | **多栏并行可将中心预览+时间线压成 `0px`**：默认三栏 `280+300+320=900px`，在 `1280px` 下预览仅剩 `~368px`；将 Agent 栏拉到触发分栏的 `720px`（上限 `1100px`）或插件激活 `editor.left/right-panel` 时，中心区 `min-w-0` 直接坍缩消失 | `workspaceStore.ts:43-54`；`EditorLayout.tsx:233-245, 307-335` |
| **E-P0-03** | AI 断流 | **收起 Copilot 面板直接卸载整棵 AI 树**：关闭 `panels.agent` 会中止在途请求、断开 `SessionTimeline` 与 `useTaskEvents` SSE（连带破坏事件驱动的时间线同步）、卸载正在等待确认的 `ExecPermissionDialog` / `TaskQuestionCard` / `TimelineDiffView`，且顶栏/状态栏零状态提示 | `EditorLayout.tsx:321`；`AgentPanel.tsx:631`；`useSessionTimeline.ts:128-132` |
| **E-P0-04** | 安全与层级 | **高危命令确认绕过 + `z-50` 弹窗遮挡**：① `SessionTimeline.ApprovalButtons` 用单次 `window.confirm` 绕过 `ExecPermissionDialog` 二次安全核验；② `ExecPermissionDialog`、`ReviewPanel`、`draft-restore-banner`、移动抽屉全用 `z-50`，后者在 DOM 更靠后可直接盖住高危授权弹窗；③ `ReviewPanel` 与 `TimelineDiffView` 未锁定 `KeybindingEngine`，背景单键快捷键照常改时间线 | `SessionTimeline.tsx:157-195`；`ExecPermissionDialog.tsx:83`；`EditorLayout.tsx:350, 376`；`EditorPage.tsx:839` |
| **E-P0-05** | 数据串流 | **切换项目泄漏 `taskStore` + `ReviewPanel` 确认静默丢参数**：① `/editor/A → /editor/B` 未重置 `taskStore` / `sessionTimelineStore`，导致 B 页展示并响应 A 的任务完成事件；② 从全屏 `ReviewPanel` 点「确认实施」漏传 `creative_prompt` / `creative_avoid` / `shot_floor_policy` / `shot_cap_policy` / `reasoning_effort`，确认简报还走了旧 `chat` 接口而非 `dispatchPlan` | `EditorPage.tsx:211-224`；`ReviewPanel.tsx:147-158, 172-188` |
| **E-P0-06** | 撤销损坏 | **撤销合并窗口卡死 & `track.locked` 绕过**：① `PropertiesPanel` 全局监听 `pointerdown/pointerup` 漏了 `pointercancel`/`window.blur`，拖拽中断后 `pointerIsDown` 永久为 `true`，该片段后续属性修改全部静默跳过撤销记录；② `timelineStore` 中 11 个方法（`trimClipStart/End`、`rollingTrim`、`slip/slide`、`add/removeKeyframe`、`group/ungroup` 等）未检查 `track.locked`，快捷键可直接修改锁定轨 | `PropertiesPanel.tsx:65-81`；`historyCoalesce.ts:19, 45-48, 62-64`；`timelineStore.ts:417, 514-645, 740-829` |
| **E-P0-07** | 交互失效 | **4 处核心可见 UI 失效**：① 默认落脚的「工作区」媒体树为纯只读文本行，**无法拖拽或双击加入时间线**；② `HistoryPanel` 在 `overflow-x-auto` 工具栏内被 CSS 裁切在 ~48px 高度内；③ 时间线 `drawMarkers` 在不透明 `drawRuler` 之前绘制，Marker 菱形/标签与 MotionSpec 点被标尺完全覆盖；④ `useSessionTimeline` 引用计数只存数字不存 handle，首个订阅者卸载即强关共享流 | `WorkspaceMediaTree.tsx:194-203`；`EditorToolbar.tsx:575, 667`；`TimelineEngine.ts:268-274`；`useSessionTimeline.ts:21, 128-132` |

### 2.2 P1 级核心架构、性能与体验问题

#### A. 性能与渲染风暴
1. **播放期 60Hz 全树 React 重绘风暴**：`PreviewPanel.tsx:61`、`TimelinePanel.tsx:75`、`EditorToolbar.tsx:101`、`EditorLayout.tsx:401`（`StatusBar`）、`PropertiesPanel.tsx:1271,1663`、`MotionSpecOverlay.tsx:28` 均直接订阅 `usePreviewStore(s => s.currentTimeSec)`。每帧播放不仅重绘上述数千行组件树，打开 `HistoryPanel` 时还以 60Hz 重算 200 条快照摘要（`HistoryPanel.tsx:143-202`）。
2. **闲置 rAF 永不挂起 & 双重 4s 轮询**：`PreviewPanel.tsx:747` 即使在暂停/空闲状态仍 60fps 轮询 5 个 Store，`AudioLevelMeter`（`L2151`）暂停时继续 500ms 轮询；`EditorPage.tsx:468-491` 与 `L639-659` 同时跑两条 4s `projectApi.load` 轮询，后者才调 `mediaManager.registerTimeline`；`AgentPanel` 的僵尸 `BottomBar`（`L1672-2054`）仍在跑 1s 计时器并拉取从未渲染的 `personaApi.listIds()`。
3. **画布闲置重绘漏触发 & 缩略图竞态**：`TimelineEngine.resize()`（`L147`）和 `showDropFeedback()`（`L117-121`）改 `dirty = true` 却未调 `requestRender()`，拖拽缩放窗口后时间线直接变白屏；`TimelinePanel` 与 `TimelineEngine` 对同一 DOM 挂了两个 `ResizeObserver`；`renderers.ts:593-625` 同帧并发抢占单个 `entry.thumbVideoEl` 导致多时间戳缩略图错帧，且 `hookFrameCounter`（`mediaManager.ts:182-198`）卸载后未取消 `rVFC`。

#### B. 工具栏、面板与视觉层级拥挤
4. **顶部与时间线工具栏严重超载**：`EditorToolbar` 单行挤入 31 个控件，出现 2 个完全相同的 `<Download>`（导出 SRT / 导出 EDL）、3 个 `<Film>`（Logo / 生成代理 / 切换时间线）；`TimelinePanel` 顶栏 23+ 按钮无 `overflow-x-auto` 导致窄屏右侧缩放控件直接出画，且出现 2 个 `<Scissors>`（剃刀工具 / 播放头分割）与无标签色块充当入出点按钮；顶栏与预览区重复放传输控制，顶栏与状态栏重复放保存状态。
5. **属性检查器严重滚动疲劳**：`PropertiesPanel` 2,141 行无分组 Tab、无折叠手风琴，单个文字/视频片段垂直堆叠 10+ 区块；`sectionsForKind.ts` 只控制了 6/13 个区块；6 种零散的“仅预览/导出不支持”提示（disabled select、隐藏 tooltip、先绿后红双 toast 等）；多选编辑时，上方批量卡和下方各区块有的改全部、有的只改第 1 个、字幕样式甚至改整条轨道未选中片段。
6. **素材面板三套心智 & 切 Tab 丢工作**：左栏 `工作区`（默认但不能上轴）、`素材库`（旧 `/api/asset/list`，空态上传按钮因 `<input>` 只在工作区渲染而静默失效）、右栏 Copilot `workspace`（另一套独立上传且不刷新左栏）；左栏 6 个 `flex-1` Tab 挤在 280px 内；切 Tab 直接卸载组件，丢失 `AI 匹配` 检索结果与 `配音` 刚合成的音频；OS 拖拽文件到时间线仍走旧 `/api/asset/upload`。
7. **AI 界面过度重叠 & Diff 盲审**：`SessionTimeline` / `CopilotTaskRunTab` / `AgentPanel` 旧栈 / 已下线 `SupervisorDrawer` 重复展示同一批工具调用、思考与子代理；默认 320px 宽栏塞进需要 `>=720px` 才分栏的 `CopilotTaskRunTab` 形成三层嵌套滚动条；切 Tab 直接卸载 `RequirementsView` 丢失输入与意图片段；`TimelineDiffView` 全屏遮挡预览与时间线、却只在内部留一个 `max-h-64` 小框且不显示字段变更前后值；选中片段时发送消息静默劫持为编辑指令且不提示活跃选区范围。

#### C. 预览、音频、时间线与快捷键功能缺陷
8. **预览画面与音频保真缺口**：
   - 视频自带音轨在预览中永久静音（`<video muted>` 且 `audioClips` 只扫 `audio/waveform` 轨）；
   - 音频播放忽略全局 `playbackSpeed` 与 `shuttleSpeed`（`0.5×`/`2×` 时音画失步卡顿），`>100%` 增益被钳制在 `1.0`，`audio_fade_in/out` 未生效；
   - 波形绘制忽略 `source_offset_sec` 与裁切（`renderers.ts:529-542` 永远画整段源音频）；
   - 预缓冲 `prebuffer()` 未在播放循环中触发，超前 3s 后的片段不预热；
   - 旋转手柄被二次旋转导致显示在 `2×rotation`（`transformHandles.ts:126`）；画布点击选片逻辑丢弃返回值（`PreviewPanel.tsx:547-550`）；播放时变换手柄不隐藏、选中片段不触发重绘；
   - 同时配 `transition_in` + `transition_out` 时入场动画被出场逻辑清零（`PreviewPanel.tsx:1020-1037`）；层缓存冻结动态文字且被默认开启的 Ken Burns 每帧击穿；蒙版羽化漏设 `strokeStyle` 画成实线；`image_fit`/`image_rect`/`shape` 变换在预览中被忽略；
   - 变速关键帧用瞬时速度而非积分，减速会倒放跳帧；嵌套序列预览递归抵消子片段偏移且不支持导出。
9. **编辑器核心功能细节缺陷**：
   - `capped` 终态在 `useTaskEvents.ts:56` 与 `CopilotTaskRunTab.tsx:809` 漏判 → 封顶任务无法显示 `TaskArtifacts` 且不停重连；
   - `CopilotTabBar.tsx:16-33` `+` 菜单打开工作区/文档 Tab 漏传 `projectId` → 必进空态；`PlanPanel` 在 `CopilotTaskRunTab.tsx:858` 未传 `onStart`/`onReplan`；
   - `EditorPage.tsx:529` 写死 5s 自动保存，未读取设置页的 `autoSaveIntervalSec`；`EditorPage.tsx:499` 在撤销回已保存状态时仍把 `dirtyRef` 置 `true`；`EditorToolbar.tsx:837` 保存按钮 `disabled` 读非响应式 `getState()`；`clipClipboard` 非响应式且工具栏粘贴为浅拷贝（带走 `group_id`）；
   - `Shift+[` / `Shift+]` 因 `e.key === '{'` 永远无法触发；全局禁止 `e.repeat` 导致方向键/缩放/修剪无法长按；10 个时间线快捷键不在 `defaultBindings.ts`；J/K/L 仅支持单档 ±1×；
   - 轨道头缺少静音/锁定/隐藏直达按钮（且隐藏轨无任何视觉标识）；无纵向滚动条；`scrollToPlayhead()` 已实现但从未调用；右键菜单仅 4 项；EDL 导入在循环内读过期 `store` 导致每片段建一条重复轨道；`PropertiesPanel.tsx:523` 用裸 `fetch()` 漏带 `CLIPWRIGHT_API_TOKEN` 与自定义 `apiUrl`。

---

## 3. 目标架构设计

### 3.1 总体分层架构（Runtime 与 View 解耦）

```mermaid
flowchart TB
    subgraph PageShell["EditorPage（项目生命周期 & Headless Runtime）"]
        Boot["useEditorProjectLoader（单次加载 + 完整 Store 重置 + 取消 23 字段搬运）"]
        Save["useEditorPersistence（统一自动保存 / autoSaveIntervalSec / Draft / TabSync）"]
        Air["useEditorAiRuntime（Headless：统一 SSE 订阅 + 唯一增量时间线同步 + 任务终态监听）"]
        KB["useEditorKeybindings（统一快捷键引擎 + Modal Guard + 完整绑定表）"]
    end

    subgraph LayoutShell["EditorWorkspaceLayout（自适应工作区壳层）"]
        Header["EditorHeader（精简 3 段顶栏 + 导入导出菜单 + AI 状态胶囊 + 工作区预设）"]
        Left["LeftDock（统一素材中心：工作区 / AI 检索 / 配音 / 插件扩展）"]
        Center["CenterStage（min-w >= 480px 硬保护：PreviewStage + TimelineWorkspace）"]
        Right["RightDock（>=1440px 可双栏；1024-1439px Tab 切换 Inspector / Copilot）"]
        Bar["EditorStatusBar（独立 Timecode 叶子 + 项目/AI/引擎轻态指示）"]
        Portals["UnifiedOverlayLayer（分层 z-index Portal：Popover < Drawer < Review/Diff < SecurityConfirm）"]
    end

    PageShell --> LayoutShell
```

### 3.2 模块拆解规划（消灭 7 大巨石文件）

| 原巨石文件 | 目标模块化结构 | 核心收益 |
|---|---|---|
| `EditorPage.tsx` (860L) | `EditorPage.tsx` (<200L 壳) + `useEditorProjectLoader.ts` + `useEditorPersistence.ts` + `useEditorAiRuntime.ts` | 移除 `globalThis.__cw_getProjectId` 与 23 字段 `pendingReqRef`（改由 `creationDraftStore` / 路由 state 传入启动意图）；合并双 4s 轮询为单一同步器；切项目彻底清理 `taskStore`/`sessionTimelineStore` |
| `PreviewPanel.tsx` (2,187L) | `PreviewPanel.tsx`（壳 + 独立 `<TimecodeReadout />`）+ `engine/compositor.ts` + `engine/playbackClock.ts` + `engine/audioEngine.ts` + `components/PreviewControls.tsx` + `components/TransformOverlay.tsx` | 彻底消除 60Hz React 重绘与闲置 rAF；清晰分离画布渲染、音频混音与交互 |
| `PropertiesPanel.tsx` (2,141L) | `PropertiesPanel.tsx`（壳 + 分组 Tab）+ `sections/{TimingSection,TransformFxSection,AudioSection,TextStyleSection,MotionSpecSection,MgSpecSection,AnimationKeyframeSection,BatchEditSection}.tsx` + `controls/NumericField.tsx` | 单文件 <300L；修复 `historyCoalesce`、统一数值输入与保真度徽标 |
| `AgentPanel.tsx` (2,245L) | 删除 382L 僵尸 `BottomBar` 与旧非统一渲染栈；拆为 `RequirementsChatPane.tsx` + `ComposerBar.tsx` + `BriefCard.tsx`（与 `ReviewPanel` 共享）+ `useRequirementsActions.ts` | 砍掉 ~800 行死代码；与 `ReviewPanel` 共用同一套 confirmBrief/confirmPlan 逻辑 |
| `CopilotTaskRunTab.tsx` (950L) | `CopilotTaskRunTab.tsx`（简洁执行流默认视图）+ `sections/{UsageSummary,ApprovalBanner,ToolCallTable,DegradationList}.tsx` + 可折叠专业 `TraceDrawer` | 消除 3–4× 重复展示，适配 320px 默认宽度 |
| `EditorToolbar.tsx` (947L) | `EditorHeader.tsx` (<220L) + `io/{subtitleIO,edlIO,timelineJsonIO,proxyWorkflow}.ts` + `components/ImportExportMenu.tsx` | 业务逻辑移出 JSX；顶栏从 31 控件压缩到 ≤12 个高辨识度入口 |
| `TimelinePanel.tsx` + `TimelineEngine.ts` | 拆出 `TimelineToolbar.tsx`、`TrackHeaderOverlay`（直达交互）、`engine/{viewport,dragController,markerController,dropHandler}.ts` | 修复白屏、Marker 遮盖、双 `ResizeObserver` 与锁轨漏洞 |

---

## 4. 详细功能与 UX 优化方案

### 4.1 布局重构：Adaptive Studio Workspace（解决空间竞争与断点黑洞）

#### 1) 响应式断点矩阵（彻底消灭 `1024–1279px` 黑洞）
| 视口宽度 | 左侧素材栏 | 中心预览+时间线 | 右侧区域（属性 + AI Copilot） |
|---|---|---|---|
| **`>= 1440px`（宽屏桌面）** | 停靠（默认 260px，上限 420px） | `flex-1 min-w-[520px]` 硬保护 | 支持 **Properties（280px）+ Copilot（340px）** 双栏停靠或合并为单栏 Tab（由工作区预设控制） |
| **`1024px – 1439px`（主流笔记本）** | 停靠（默认 240px，可一键收起） | `flex-1 min-w-[480px]` 硬保护 | **右侧单栏合并停靠（默认 300px）**，顶部提供 `属性` / `AI 副驾驶` 两个分段 Tab，点工具栏对应图标直接激活并切到对应 Tab；不再隐藏或消失 |
| **`768px – 1023px`（平板/半屏）** | 滑出抽屉（Overlay Drawer） | 独占全宽预览 + 时间线 | 滑出抽屉（`属性` / `AI 副驾驶`），点遮罩或 `Esc` 关闭 |
| **`< 768px`（窄屏只读预览）** | 隐藏 | 预览可正常播放/逐帧/查看时间线（只读），时间线编辑手势禁用 | **保留返回首页、快速跳转、播放/暂停与设置入口可用**，不再整条禁用 `EditorToolbar` |

#### 2) 4 套一键工作区预设（Workspace Presets）
在顶栏布局按钮下拉中提供一键切换 + 「重置默认布局」：
- **`AI 协作`（从 `/create` 进入默认）**：左栏收起 + 居中大预览/时间线 + 右栏 Copilot 展开（380px），属性按需选片切出。
- **`精剪`（打开已有项目默认）**：左栏工作区（260px）+ 大预览/时间线 + 右栏属性检查器（280px），Copilot 收起为顶栏带状态灯的入口。
- **`双栏全开`（>=1440px）**：左栏 + 中心 + 属性 + Copilot 全部停靠（受中心 `min-w-[520px]` 动态限幅）。
- **`专注预览`**：左右栏全收起，最大化节目监视器与时间线。

#### 3) 面板动态限幅与插件槽位收编
- **拖拽动态限幅**：`setPanelWidth` 结合当前窗口宽度计算剩余空间，保证中心区宽度永不低于 `480px`（超限时阻断继续拉宽或提示折叠对侧栏）。
- **插件槽位不新开孤立列**：
  - `editor.left-panel` 有贡献时，作为左侧 Dock 的原生扩展 Tab / 折叠区渲染（不再凭空多占 280px 列）；
  - `editor.right-panel` 有贡献时，作为右侧 Dock 的原生 Tab 渲染（修复死 divider 与无法关闭问题）；
  - `editor.bottom-panel` 收编至时间线顶部标签栏（激活 `workspaceStore` 既有 `activeBottomTab`），不再作为无控 200px 夹层挤压预览；
  - 统一向所有编辑器插件槽位传入真实 `SlotVisibilityContext`（`hasTimeline`、`hasSelection`、`clipKind`、`playing`），并渲染 `SLOT_ICON_WHITELIST` 图标。

#### 4) 统一弹层 Z-Index 分层与键盘锁
所有下拉/弹层统一使用 React Portal（渲染至 `document.body` 脱离 `overflow` 裁切），并执行严格层级协议与 `useModalKeybindingGuard`：
- `z-30`：菜单与浮层（`HistoryPanel`、导入导出菜单、`TrackManager`、`CanvasSettings`、`VersionHistory`、`TimelineContextMenu`、`MarkerRenameInput`、`CopilotTabBar` `+` 菜单）
- `z-40`：移动/平板侧边抽屉 + 底部 `draft-restore-banner`
- `z-50`：审阅覆盖层（`ReviewPanel`）与 `SrtImportPreview`
- `z-60`：全局命令面板（`CommandPalette`）与快捷键速查表
- `z-70`：安全与高危阻塞弹窗（`ExecPermissionDialog` 永远在最顶层，不可被任何界面遮挡）

---

### 4.2 顶部顶栏与状态栏重构（信息减负 + Studio Editorial 一致性）

1. **顶部 `EditorHeader` 瘦身为 3 段（≤12 控件，零图标撞车）**：
   - **左区（导航与项目身份）**：返回首页按钮 + 项目名（点击内联重命名）+ 保存状态微徽标（已保存 / 未保存黄点 / 保存中 / 点击重试）+ `Ctrl+K` 快捷搜索胶囊。
   - **中区（编辑与视图控制）**：撤销 / 重做 + **历史下拉**（Portal 渲染不再被裁切）+ 工作区预设切换器（`AI 协作 / 精剪 / 专注预览 / 重置布局`）。
   - **右区（文件、扩展、面板与导出）**：
     - **`文件 / 媒体` 统一菜单**（收编原 7 个难以区分的小图标）：导入字幕（SRT/VTT/ASS）、导出字幕（SRT）、音频转字幕、导入 EDL/FCPXML、导出 EDL、导入/导出时间线 JSON、代理媒体（生成全部代理 / 切换原片·代理，状态徽标外露）；
     - 插件工具栏按钮（`editor.toolbar` 带图标渲染）；
     - 4 个清晰的面板开关（素材 / 时间线 / 属性 / **AI 副驾驶（带运行呼吸灯、待确认/待回答红点与 Diff 就绪绿点）**）；
     - 保存按钮（响应式 `isSaving`）+ 主色 **导出** CTA 按钮 + 设置图标。
2. **传输控制单一真相**：播放 / 暂停 / 逐帧 / 首尾跳转 / 循环 / 播放速度 / 主时间码统一收敛在 **Preview 节目监视器控制条**，移除顶栏重复传输区；全站时间码读数抽离为独立 `<TimecodeDisplay />` 组件，零外溢重绘。
3. **精简 `StatusBar`**：只订阅低频状态（轨道/片段数、当前工具模式——修复 `toolLabel` 接入 i18n、循环区间、项目 FPS/分辨率、AI 当前阶段微摘要、动态版本号），移除硬编码 `'zh-CN'` 与 `'Ready'`，不订阅 60Hz `currentTimeSec`（时间码由独立叶子渲染）。

---

### 4.3 预览监视器、媒体管道与音频引擎升级

1. **彻底根除 60Hz 重绘与闲置耗电**：
   - `PreviewPanel` 暂停且无拖拽/无状态变更时**挂起 rAF**，仅在播放中、Store 相关切片变化、媒体就绪或指针交互时按需调度绘制；
   - `AudioLevelMeter` 仅在播放时运行，暂停即停；清除未使用的 `snapGuides` React state。
2. **修齐画布交互与视觉保真**：
   - 修复 `transformHandles.ts:126` 旋转手柄双倍旋转 Bug，身体碰撞检测改用旋转后多边形 `corners`，补齐垂直三分线吸附；
   - 接入 `resolveCanvasClickAction` 返回值，支持画布点击选片/空白取消选择；播放态自动隐藏变换手柄，选片变化立即重绘；移除误导性的不可点击居中悬浮播放图标；
   - 关键帧片段拖拽变换手柄时：若当前时刻有关键帧则更新该关键帧，否则在当前播放头插帧（不再被静态 `metadata.transform` 覆盖失效）；
   - 修复 `transition_in` + `transition_out` 同设时入场失效；动效文字/字幕旁路静态层缓存，Ken Burns 缩放改为合成阶段矩阵变换（不再每帧击穿离屏缓存）；修复蒙版羽化 `strokeStyle`；支持 `image_fit`（`contain`/`free`）与 `shape` 完整变换预览。
3. **打通完整音频与媒体体验**：
   - **视频原声预览**：视频轨非静音且含音轨时允许通过 WebAudio 混音输出（不再一刀切 `muted = true`）；
   - **倍速与增益一致**：音频播放速率使用 `clip.speed * playbackSpeed`（倒放/高速时按策略静音或降频，消除 80ms 抖动）；接入 WebAudio `GainNode` 支持 `0–200%` 增益及 `audio_fade_in_sec` / `audio_fade_out_sec` 实时淡入淡出；
   - **真实立体声电平表**：改用 `ChannelSplitterNode` 分别采集 L/R 声道；
   - **播放期预缓冲 & 缩略图串行队列**：在播放时钟中按 300ms 节流触发前方 5s 片段 `prebuffer()`；`MediaManager` 为每个素材维护 FIFO 缩略图抽取队列并监听 `error`，`unregister()` 严格清理 `rVFC` 与缓存句柄；
   - **波形精准切片**：`renderers.ts` 绘制波形时按 `[source_offset_sec, source_offset_sec + duration_sec * speed] / assetDuration` 截取峰值区间，裁切/分割后波形所见即所得；
   - **变速关键帧积分**：用分段线性积分 $\int_0^t v(\tau)\,d\tau$ 计算 `sourceT`，彻底消除减速倒跳，并在导出前提供清晰提示。

---

### 4.4 时间线交互、数据不变量与快捷键体系重构

1. **时间线工具栏与画布体验**：
   - 工具栏精简为紧凑单行（带自适应溢出收纳），区分「剃刀工具」与「在播放头分割」图标，入/出点使用明确 `I` / `O` 图标（替换裸色块），用「版本快照」图标区分本地撤销历史与服务端版本；
   - **修复 Marker 渲染层级**：`drawMarkers` / `drawMotionSpecMarkers` 移至 `drawRuler` 之后，确保标尺内 Marker 菱形、名称与 MotionSpec 点始终可见；
   - **轨道头直达控制**：在 152px 轨道头直接提供紧凑的 **静音（M）/ 锁定（🔒）/ 隐藏（👁）** 图标按钮与**隐藏态斜纹视觉指示**，支持双击轨道名重命名（接入既有 `renameTrack`）；
   - **画布可用性补齐**：新增纵向滚动条；接入播放期播放头自动跟随翻页（`scrollToPlayhead()`，支持用户手动拖动滚动条时暂退）；右键菜单补齐「剪切 / 复制 / 粘贴 / 复制片段 / 复制属性 / 粘贴属性 / 编组·解组 / 启用·禁用 / 添加关键帧 / 分割 / 删除 / 波纹删除」；修复多选纵向跨轨拖拽锚点跳变、Alt+Tab 卡住 `altKeyHeld`、`resize()` 白屏；
   - **透明化的高阶手势**：为 `Alt+修剪`（滚动编辑）提供专属双箭头光标与 HUD 提示；为 `Alt+拖动` 音频增益提供实时 `dB / %` 浮窗读数。
2. **Store 与历史不变量加固**：
   - `timelineStore` 全部 11 个缺守卫的变更动作补齐 `track.locked` 校验；裁切左边缘禁止小于 `source_offset_sec = 0`，右边缘参考 `mediaManager.getDuration()` 防止拉出黑帧；分组波纹删除同步清理组内所有 `selectedClipIds`；修复 EDL 导入重复建轨；
   - `clipClipboard` 迁移至响应式 Zustand store，工具栏粘贴与 `Ctrl+V` 共用 `deepCopyClip`（剥离 `group_id`）；
   - `EditorPage` 同步 `timelineStore.isDirty`（撤销回保存点不再误标脏），读取 `settingsStore.autoSaveIntervalSec`，并尊重 `settingsStore.maxUndoHistory`；
   - 补齐缺失撤销点（Canvas 元数据、Marker 增删改、轨道状态变更、`MotionSpecSection.save()`、Bezier 曲线拖拽结束 `onCommit`），消除无操作时的空撤销条目；修复 `historyStore.jumpTo` 标签错位与 `redoTo` 批量原子跳转。
3. **快捷键体系全面统一**：
   - 修复 `Shift+[` / `]` 键码归一化（兼容 `{` / `}` 与 `code: BracketLeft/BracketRight`），统一 `defaultBindings.ts`、`keybindingStore.ts`、`KeybindingEngine.ts` 三套归一化与冲突检测；
   - 将 `TimelinePanel` 中 10 个时间线快捷键并入 `defaultBindings.ts`（使设置页冷启动与速查表完整一致）；
   - 开放帧步进 / 缩放 / 帧微调的 `allowRepeat: true` 长按连续触发；补齐 `Ctrl+Y` 重做、真正的 `zoomToFit` 快捷键、J/K/L 多档变速（±1×/2×/4×/8×）；修复 `ShortcutCheatSheet` 重复 key 与语言响应。

---

### 4.5 素材中心与属性检查器重构

#### 1) 左栏：统一素材中心（终结三套割裂心智）
- **标签收拢为 4 项**：`工作区`（默认） / `AI 检索` / `配音` / `扩展`（插件），告别 6 Tab 挤压；保留「历史已用」作为工作区内的筛选芯片。
- **让「工作区」真正可用（对齐不变量 #22）**：
  - `WorkspaceMediaTree` 升级支持缩略图预览、悬停抽帧/音频试听、类型筛选芯片（视频/音频/图片/已上轴）、排序、**完整拖拽上轴 / 双击追加 / Shift+双击波纹插入**、整区 OS 文件拖放上传（2 GiB 校验 + 进度条 + 统一走 `workspaceApi.upload`，同时淘汰时间线拖放与旧入口的 `/api/asset/upload` 写入分叉）；
  - 旧素材库收拢为工作区顶部「旧库迁移（只读）」抽屉/横幅（保留只读回看与一键 SHA256 去重导入），消除空态死按钮；
  - 补齐 `WorkspaceMediaTree` 请求代际防竞态；`WorkspaceMaterialsPanel` 精简为面向 Agent 索引状态的轻面板并与 `assetStore.refreshCounter` 同步。
- **切 Tab 保持状态不销毁**：改用 CSS `hidden` 保活或将 `AIMatchView` 检索结果与 `DubView` 合成结果上移至 Store，切去其他 Tab 再回来不丢数据；修复 `AIMatchView` 嵌套 `<button>` 非法 DOM 与拖拽硬编码 `kind: 'video'`；修复 `DubView` `id` vs `voice_id` 错配与刷新后音频断链。

#### 2) 右栏：分标签 + 可折叠属性检查器
- **顶部紧凑分段 Tab + 可折叠卡片**：依据 `sectionsForKind(trackKind)` 严格驱动（修复当前只接了 6/13 的半吊子状态），按片段类型动态展示 2–4 个顶层 Tab（如：`基础` / `画面与蒙版` / `动画与关键帧` / `文字与动效`），每个子区块默认支持折叠并记住展开态，终结 2,141 行无尽滚动。
- **统一「保真度提示体系」**：在检查器顶部与预览监视器共用统一 `previewFidelity` 引擎（修复 `mgFidelity` 覆盖多片段标签 Bug），用一致的微徽标标出「仅预览生效」或「导出暂不支持」，不再使用 disabled 无解释控件或先绿后红双 Toast。
- **多选编辑语义清晰化**：多选 >1 片段时，顶部高亮「已选 N 个片段」横幅，仅展示真正支持批量的字段并显示混合值占位（`Mixed`），提供「切换检视单个片段」入口，彻底消除“部分字段改全部、部分只改第 1 个”的陷阱。
- **功能补齐**：
  - 给 `video` 片段开放蒙版编辑（解耦自 `ImageSection`）；`text`/`caption`/`shape` 开放基础 Transform；
  - 补全 `clipAttributeClipboard`（纳入 `transform` / `mask` / `keyframes`）；
  - 关键帧编辑器支持在属性行旁一键打帧（秒表开关）、直接编辑时间码（秒/帧而非 0..1 小数）、统一缓动归属语义、移除重复速度控件、Bezier 拖拽结束 `onCommit` 落撤销栈；
  - `MotionSpecSection` 补齐 `cubic-bezier`/`steps`/`spring` 参数输入、支持连续添加关键帧（自动寻找空位时间）、切片段时提示未保存草稿、去除重复 JSON 面板；
  - `PropertiesPanel.tsx:523` 改走 `getApiClient()` 携带本地鉴权令牌与自定义 `apiUrl`。

---

### 4.6 AI / Copilot 协作工作流重构

1. **Headless AI Runtime（折叠不中断 + 全局可感知）**：
   - 将 `useSessionTimeline`（修复 `_subs` 存储 `{ refs, handle }` 防止提前断流）、`useTaskEvents`（补齐 `'capped'` 终态）、单一时间线增量同步器提升至 `EditorPage` 层级；
   - `CopilotDock` 折叠时仅视觉隐藏或保留运行态，绝不中止在途对话、不断 SSE、不丢输入框草稿与待审意图片；
   - 顶栏「AI 副驾驶」按钮与状态栏实时展示运行状态（思考中/执行阶段名/待回答问题红点/高危命令待授权闪烁/新时间线 Diff 待审绿点），点击一键直达对应区块。
2. **精简 AI 界面层级（告别 3 层嵌套 Tab 与 4× 信息重复）**：
   - 清理 `AgentPanel` 382 行僵尸 `BottomBar`、未用旧管线 SSE 及死代码 `SupervisorLauncher` 60s 轮询；
   - `CopilotDock` 内部保留 3 个高频稳定入口：`对话`（默认，统一会话流 + 停止/继续控制）、`执行`（默认「简洁进度视图」：阶段卡 + 用量/预算 + 审批/提问 + 产物，提供「展开专业追踪器」切换至 `TraceInspector`）、`文档`（支持 Markdown 渲染而非裸 `<pre>`，并修复 `+` 菜单缺 `projectId` Bug）；
   - 修复 `CopilotTaskRunTab` 窄宽（320px）下固定宽度列溢出与三重滚动条，给 `PlanPanel` 接回 `onStart`/`onReplan` 回调；
   - 统一安全审批链路：`SessionTimeline` 中的高危审批一律唤起双段确认 `ExecPermissionDialog`，禁止 `window.confirm` 绕行；
   - `ReviewPanel` 与 `AgentPanel` 共用同一份 `BriefCard` 与 `confirmBrief`/`confirmPlan` Hook，补全 5 个缺失参数、给浮动批注栏加视口边界钳制、去掉只读 `PlanReviewPanel` 内的重复禁用按钮。
3. **非盲审 `TimelineDiffView` & 显式对话/选区模式**：
   - **非盲审 Diff 审阅**：提供「底部/侧栏非遮挡对比面板 + 时间线画布高亮新增/修改/删除片段 + 预览区可点击试看」模式（不再用全屏黑幕挡住视频画面）；每条修改展示具体字段的前后对比（如 `时长: 3.2s → 4.5s`）；合并模式增加全选/按组勾选，统一 `acceptAll` 与 `mergeTimeline` 对画布参数与轨道锁/静音状态的保留策略；
   - **显式编辑上下文**：当时间线有选中片段或区间（In/Out）时，在对话输入框上方清晰显示「已附加 N 个片段 / 区间 00:05–00:12」胶囊并允许**一键切换为普通对话**（不再强制静默劫持发送动作），超过 5 个片段折叠显示避免撑爆输入框。

---

## 5. 分阶段实施路线图与验收指标

| 阶段 | 核心交付 | 验收指标（DoD） |
|---|---|---|
| **M0 · P0 止血与正确性基线** | ① 修 `1024–1279px` 属性面板黑洞与中心区最小宽度硬保护；② 统一 Z-Index Portal 与 `useModalKeybindingGuard`（`HistoryPanel` 不再被裁切、`ExecPermissionDialog` 置顶、`SessionTimeline` 走双确认）；③ 修 `EditorPage` 切项目重置 `taskStore`、合并双 4s 轮询、读 `autoSaveIntervalSec`；④ 修 `ReviewPanel` 漏传 5 参数、`capped` 终态、`CopilotTabBar` `projectId`、`useSessionTimeline` 引用计数、`PropertiesPanel` 裸 `fetch` 与 `historyCoalesce` 卡死、`track.locked` 11 处守卫、`drawMarkers` 绘制顺序、`transformHandles` 双倍旋转 | 所有 P0 缺陷均有对应单测回归守卫；`1024px / 1280px / 1440px` 三档视口全功能可达；`tsc --noEmit` 与全量 Vitest 0 失败 |
| **M1 · 性能治理与引擎稳定性** | ① 抽离独立 `<TimecodeDisplay />` 彻底消除播放期 60Hz React 全树重绘；② `PreviewPanel` 暂停挂起 rAF、`AudioLevelMeter` 暂停停表；③ 拆解 `PreviewPanel.tsx` / `TimelineEngine.ts` 核心模块，修 `resize()` 白屏、双 `ResizeObserver`、缩略图串行队列、层缓存动效与 Ken Burns 击穿、`transition_in+out` 冲突；④ 音频打通视频原声、全局倍速同步、`GainNode` + 淡入淡出、波形裁切切片、变速关键帧积分 | 播放期 `EditorToolbar` / `TimelinePanel` / `PreviewPanel` / `PropertiesPanel` React render 次数降为 **0 次/秒**；空闲态 rAF 回调 **0 次/秒**；单测覆盖波形切片、速度积分、转场叠加与缩略图串行化 |
| **M2 · 编辑器布局、工具栏与素材/属性重构** | ① `EditorHeader` 瘦身（≤12 控件 + 统一文件菜单 + 4 套工作区预设）+ 传输控制收敛到监视器 + `StatusBar` 精简；② 插件 `left/right/bottom` 槽位收编进侧栏/底栏 Tab 并补齐 `SlotVisibilityContext`；③ 统一素材中心（工作区支持缩略图/筛选/拖放上传/拖拽上轴 + 切 Tab 保活）；④ 拆解 `PropertiesPanel` 为分标签可折叠检查器、统一保真度徽标、清晰多选态、补全视频蒙版/属性剪贴板/关键帧打帧/MotionSpec 缓动参数；⑤ 轨道头直达静音/锁定/隐藏 + 纵向滚动条 + 完整右键菜单 + 快捷键体系统一 | 顶栏控件数从 31 降至 ≤12、零重复图标；工作区上传后 1 步拖拽即可上轴；属性面板平均滚动高度降低 ≥60%；15 个插件槽位与所有 `data-testid` 契约 100% 保持兼容 |
| **M3 · AI 协作收敛与非盲审 Diff** | ① 抽离 `useEditorAiRuntime`（Headless SSE/任务监听），折叠 Dock 不中断请求/流并在顶栏展示运行态与待办徽章；② 删除 `AgentPanel` 僵尸 `BottomBar` 与死代码，拆解 `AgentPanel` 与 `CopilotTaskRunTab`（默认简洁视图 + 可展开专业追踪）；③ 重构 `TimelineDiffView` 为非遮挡对比模式（可见预览与时间线高亮 + 字段前后值）；④ 对话框显式展示选中片段/区间上下文并支持模式切换 | 折叠 Copilot 后任务继续跑、完成自动刷新时间线并高亮角标；`AgentPanel.tsx` 行数从 2,245 降至 <400；Diff 审阅可同步操作预览播放头；全仓 `check:i18n` 100% 对齐 |

---

## 6. 待确认的关键产品裁定项（供拍板）

在进入 Coding Plan 拆解之前，请确认以下 5 项设计决策：

1. **D1 · 顶部传输控制去重**：是否同意将「播放/逐帧/首尾跳转/主时间码」统一收敛至 **Preview 监视器下方控制条**，顶部 `EditorHeader` 专注「返回/项目名/撤销历史/工作区预设/导入导出/面板开关/保存与导出」？
   - *推荐*：收敛至监视器（符合 Premiere / DaVinci / 剪映直觉，立即释放顶栏 ~35% 宽度并根除重复维护）。
2. **D2 · `1024–1439px` 右侧栏形态**：主流笔记本宽度下，右侧采用 **单栏合并停靠（顶部 Tab 切「属性 / AI 副驾驶」）**，还是「默认单栏、点另一个时自动收起前一个」？
   - *推荐*：单栏合并停靠 + 顶部双 Tab（宽屏 `>=1440px` 仍支持双栏并排，切换无闪烁、中心预览永不被压扁）。
3. **D3 · `TimelineDiffView` 审阅体验**：改用 **底部/右侧非遮挡对比抽屉 + 时间线高亮 + 可边看预览边合并**，还是保留模态弹窗但在弹窗内嵌缩略对比？
   - *推荐*：非遮挡对比条/抽屉（剪辑用户必须看得到画面与时间线位置才能判断“接受还是重做”）。
4. **D4 · 嵌套序列（Nested Sequence）与音频 EQ 的近期策略**：目前后端导出尚不支持嵌套序列合成与 EQ 混音。本期是在编辑器中 **隐藏创建入口（对存量项目仍只读保留与展开）**，还是 **保留入口但加明显「实验性·导出暂不支持」前置确认与片段角标**？
   - *推荐*：保留存量兼容与展开能力，新建入口加显著实验性徽标或收进「实验性功能」开关，避免用户剪完导出时才发现片段消失。
5. **D5 · 旧 `SupervisorDrawer` / `SupervisorLauncher` 与旧 `AssetPanel`「素材库」Tab 的退场节奏**：
   - *推荐*：彻底移除已下线的 `SupervisorLauncher` 死轮询与 `AgentPanel` 僵尸 `BottomBar`；左栏合并「素材库」为「工作区」内的只读旧库迁移区（严格延续不变量 #22 的单一真相原则）。
