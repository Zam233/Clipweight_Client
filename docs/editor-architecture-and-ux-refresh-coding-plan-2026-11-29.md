# ClipWright / 帧艺 — 编辑器页面架构重构与体验优化 Coding Plan

> **版本**：v1.0  
> **日期**：2026-11-29  
> **对应 PRD**：[editor-architecture-and-ux-refresh-prd-2026-11-29.md](editor-architecture-and-ux-refresh-prd-2026-11-29.md)（v1.1，D1–D5 已冻结）  
> **工作分支**：`ref/zam_frontend_refresh`（接续 `53e3d68`）  
> **已冻结裁定**：
> - **D1**：播放/逐帧/首尾跳转/主时间码统一收敛至 Preview 监视器下方控制条
> - **D2**：`1024–1439px` 右侧单栏合并停靠 + 顶部「属性 / AI 副驾驶」双 Tab；`>=1440px` 支持双栏并排
> - **D3**：`TimelineDiffView` 改为非遮挡对比抽屉 + 时间线画布高亮
> - **D4**：嵌套序列与音频 EQ **暂不改动**
> - **D5**：彻底移除 `SupervisorLauncher` 死轮询与 `AgentPanel` 僵尸 `BottomBar`；旧「素材库」收拢为「工作区」内只读旧库迁移入口

---

## 0. 执行纪律与全局门禁

1. **原子提交**：每完成 1 个工作包（WP），立即运行该 WP 对应的门禁校验，全绿后执行一次原子 `git commit`（只显式暂存变更文件，不触碰工作区中既有的 3 个未跟踪外部文件）。
2. **每 WP 必跑门禁**：
   ```powershell
   npm run typecheck && npm run check:i18n && npx vitest run <受影响测试集>
   ```
   每完成一个里程碑（M0 / M1 / M2 / M3），追加全量回归：
   ```powershell
   npm run typecheck && npm run check:i18n && npm run test && npm run build
   ```
3. **绝对不可破坏的红线（对齐 `AGENTS.md`）**：
   - 不增删/改名 15 个冻结插件槽位（`src/features/plugins/slots.ts`），保持 `usableContributions()` 与 `executePluginAction` 受控代理边界；
   - 新增/改写面向用户的 UI 文本 **100% 写入 `src/locales/zh.json` & `src/locales/en.json`**，严禁引入硬编码中文；
   - 模型/接口/事件字段一律走 `asText` / `textList`（#13）；
   - `taskStore` 保持按 `taskId` 原子切换与请求代际丢弃（#15）；SSE 共享流遵守引用计数与终态主动关闭（#17）；`capped` 作为独立第三终态（#21）；预览严禁执行 `mg_html`（#22）；
   - 所有既有 `data-testid` 保持向后兼容；拆解 `AgentPanel.tsx` 时同步维护 2 个源码约束测试（`AgentPanel.creativePrompt.test.ts`、`AgentPanel.shotFloor.test.ts`），断言不减一条。

---

## 1. 里程碑与工作包总览（4 阶段 · 15 个 WP）

```mermaid
flowchart LR
    M0["M0: P0 止血与布局安全<br/>WP-0.1 ~ WP-0.4"] --> M1["M1: SSE 底座与 AI 副驾驶升级<br/>WP-1.1 ~ WP-1.4"]
    M1 --> M2["M2: 性能治理与音画/时间线引擎<br/>WP-2.1 ~ WP-2.3"]
    M2 --> M3["M3: 顶栏/工作区/素材/属性重构<br/>WP-3.1 ~ WP-3.4"]
```

| 阶段 | WP | 主题 | 主要产出 | 预计影响规模 |
|---|---|---|---|---|
| **M0** | **WP-0.1** | 布局黑洞修复与动态限幅（D2） | 修复 `1024–1439px` 右侧单栏双 Tab、中心 `min-w-[480px]` 硬保护、窄屏 `<768px` 保留导航/播放 | 3 文件 + 单测 |
| | **WP-0.2** | 统一 Portal / Z-Index 协议与键盘锁 | `OverlayPortal`、Z-Index 分层常量、`HistoryPanel`/时间线弹层防裁切、`ReviewPanel`/`TimelineDiffView`/`CheatSheet` 键盘锁 | 7 文件 + 单测 |
| | **WP-0.3** | AI 审批/提问/确认/终态 P0 修复 | 修审批无限重弹、`SessionTimeline` 走双确认、`TaskQuestionCard` 数字键劫持、`ReviewPanel` 漏传 5 参数、`+` 菜单 `projectId`、`PlanPanel` 回调、`capped` 终态、4 处 `asText` | 10 文件 + 单测 |
| | **WP-0.4** | 编辑器核心状态与数据正确性止血 | `EditorPage` 重置 `taskStore`/`sessionTimelineStore` + 合并双 4s 轮询 + 读 `autoSaveIntervalSec` + 对齐 `isDirty`；`historyCoalesce`；`timelineStore` 11 处锁轨；EDL 建轨；`drawMarkers` 顺序 + `resize` 白屏；旋转手柄；`PropertiesPanel` 裸 `fetch` | 10 文件 + 单测 |
| **M1** | **WP-1.1** | SSE 传输底座升级（`sseStream v2` + `ssePost v2`） | 动态 URL 工厂、代际锁、`fetchSseToken` 容错、`onopen` 复位、指数抖动退避、30s 心跳静默探测；统一规范分帧、空闲超时、`reader.cancel` | 4 文件 + 单测 |
| | **WP-1.2** | `useSessionTimeline` / `useTaskEvents` / Store 对账重构 | `_subs` 引用计数修复、`taskStore` 单次批量水合 + 翻页历史保活 + 思考流稳定锚点（根除二次方错乱）、`sessionTimelineStore` `O(1)` 增量更新、统一 `linkState` | 4 文件 + 单测 |
| | **WP-1.3** | Headless AI Runtime & 清理僵尸模块（D5） | 抽离 `useEditorAiRuntime`（折叠/切 Tab 零断流 + 顶栏/状态栏实时徽章）；删除 `AgentPanel` 382L 僵尸 `BottomBar` 与 `SupervisorLauncher` 死轮询，拆解 `AgentPanel.tsx` | 9 文件 + 单测 |
| | **WP-1.4** | 右侧 AI 副驾驶 SSE 展示、子 Tab 与非盲审 Diff（D3） | 吸顶连接状态条、智能粘底与悬浮回底、思考块跟底防坍塌、`pairToolCalls` 运行中态 + `dry_run` 修正、简洁/专业视图切换、搜/筛/复制/导出、子 Tab & 媒体鉴权修复、非盲审 `TimelineDiffView`、显式选区模式切换 | 15 文件 + 单测 |
| **M2** | **WP-2.1** | 根除 60Hz 重绘风暴 & 闲置 rAF + 拆解预览 | 独立 `<TimecodeDisplay />` 叶子（移除 6 处顶层 `currentTimeSec` 订阅）、`PreviewPanel` 暂停挂起 rAF、`AudioLevelMeter` 停表、清 `snapGuides`、拆解 `compositor`/`playbackClock`/`audioEngine`/`TransformOverlay` | 10 文件 + 单测 |
| | **WP-2.2** | 预览视觉保真与音频引擎升级 | 视频原声预览、音频全局倍速同步、`GainNode` 0–200% + 淡入淡出、真立体声表、播放期 `prebuffer`、缩略图串行队列 + `rVFC` 清理、波形切片、变速关键帧积分、`transition_in+out`/缓存/羽化/画布选片修复 | 9 文件 + 单测 |
| | **WP-2.3** | 时间线交互、历史精度与快捷键体系统一 | 拆解 `TimelineEngine`/`TimelinePanel`、去双 `ResizeObserver`、轨道头直达图标/重命名、纵向滚动条、播放头跟随、完整右键菜单、`clipClipboard` 响应式 Store、缺失撤销点与 `historyStore` 修复、统一 57 项快捷键 + `Shift+[` + `repeat` + JKL 多档 | 12 文件 + 单测 |
| **M3** | **WP-3.1** | 顶栏减负、监视器传输条、工作区预设与插件收编（D1） | `EditorHeader` ≤12 控件 + `FileMediaMenu` + 4 套工作区预设 + `PreviewControls` 唯一传输条 + `StatusBar` 精简；插件 `left/right/bottom` 收编至 Dock/底栏 Tab + 补全 `SlotVisibilityContext` 与图标 | 9 文件 + 单测 |
| | **WP-3.2** | 左栏统一素材中心（D5） | 4 Tab（`工作区/AI 检索/配音/扩展`）、旧库只读迁移区、`WorkspaceMediaTree` 缩略图/试听/筛选/排序/拖放上传/拖拽双击上轴 + CSS 保活；修 `AIMatchView` / `DubView`；统一 `workspaceApi.upload` | 8 文件 + 单测 |
| | **WP-3.3** | 右栏分标签可折叠属性检查器（D4 保留嵌套/EQ） | 拆解 `PropertiesPanel.tsx` 为 `sections/*`、严格由 `sectionsForKind` 驱动、2–4 分段 Tab + 记忆折叠态、统一 `previewFidelity` 徽标、清晰多选 `Mixed`、视频蒙版/文本变换/完整剪贴板/秒表打帧/`MotionSpec` 缓动参数表单 | 12 文件 + 单测 |
| | **WP-3.4** | 全量回归、i18n 收口与台账更新 | 全仓 `typecheck` + `check:i18n` + 全量 Vitest + `npm run build` + 浏览器冒烟验证（1024/1280/1440px）+ 更新本文台账 | 汇总验收 |

---

## 2. 逐工作包详细实施方案

---

### 阶段 M0：P0 止血、安全闭环与布局零死角

#### WP-0.1 · 响应式布局黑洞修复与动态限幅（落实 D2）
- **修改文件**：
  - `src/stores/workspaceStore.ts`
  - `src/layouts/EditorLayout.tsx`
  - `src/features/timeline/components/EditorToolbar.tsx`
  - `src/layouts/EditorLayout.test.tsx`
  - `src/locales/zh.json`、`src/locales/en.json`
- **实现要点**：
  1. `workspaceStore.ts`：
     - 新增 `rightActiveTab: 'properties' | 'agent'`（默认 `'agent'`）与 `setRightActiveTab(tab)`；
     - `setPanelWidth(panel, width, viewportWidth?)` 引入中心最小宽度硬保护（`CENTER_MIN_WIDTH = 480`）：若新宽度导致 `viewportWidth - otherVisibleSidebars - width < 480`，自动钳制到最大安全值，绝不把 Preview + Timeline 压扁；
     - 调整 `DEFAULT_PANEL_WIDTHS` 为 `{ assets: 260, properties: 280, agent: 340 }`（`PANEL_WIDTH_LIMITS.agent` 上限仍支持宽屏拉宽，但实时受 `viewportWidth` 约束）。
  2. `EditorLayout.tsx`：
     - 断点调整为三档桌面阈值：`isNarrow = <768px`，`isDesktop = >=1024px`，`isDualRight = >=1440px`；
     - **`1024px – 1439px`（D2 核心）**：当 `panels.properties || panels.agent` 时，右侧渲染**单个停靠容器**（宽度取对应宽度，受中心 `min-w-[480px]` 约束），顶部展示简洁分段 Tab「属性 / AI 副驾驶」，内容区按 `rightActiveTab` 展示（采用 `hidden` 避免切 Tab 卸载状态！）；
     - **`>= 1440px`**：保留双栏停靠能力，同时给中心列设置 `min-w-[480px]`；
     - **`< 768px`**：不再整条 `pointer-events-none` 禁用 `EditorToolbar`，仅禁用编辑/剪辑类动作按钮，保留「返回首页 / 快速跳转 / 播放 / 设置」可用，并调整 `KeybindingEngine.setReadOnly` 放行 `Space` / `ArrowLeft` / `ArrowRight` / `Ctrl+/`。
  3. `EditorToolbar.tsx`：`handlePanelToggle('properties' | 'agent')` 在 `1024–1439px` 下自动打开右侧单栏并切换到对应 `rightActiveTab`（若当前已是该 Tab 且展开，则收起右栏）。
- **验证**：
  - `EditorLayout.test.tsx` 新增用例：模拟 `1024px`、`1200px`、`1440px`、`700px` 四种视口，断言 `1024–1279px` 点击属性按钮可稳定显示 `PropertiesPanel`，且拖拽分隔条时中心区不坍缩。
  - 命令：`npm run typecheck && npm run check:i18n && npx vitest run src/layouts/EditorLayout.test.tsx src/features/timeline/components/EditorToolbar.test.tsx`

---

#### WP-0.2 · 统一 Portal / Z-Index 分层协议与 Modal 键盘锁
- **新增文件**：
  - `src/components/ui/zIndex.ts`（统一导出 `Z_POPOVER = 30`、`Z_DRAWER = 40`、`Z_REVIEW = 50`、`Z_COMMAND = 60`、`Z_SECURITY = 70`）
  - `src/components/ui/AnchoredPortal.tsx`（通用 `createPortal(..., document.body)` 锚点浮层容器，自动跟随 trigger 坐标并做左右/底边视口钳制 + 点击外部/`Esc` 关闭 + 可选 `useModalKeybindingGuard`）
- **修改文件**：
  - `src/features/history/HistoryPanel.tsx`（改用 `AnchoredPortal`，彻底摆脱 `EditorToolbar` `overflow-x-auto` 裁切）
  - `src/features/timeline/components/TimelinePanel.tsx`（`TrackManagerDropdown`、`CanvasSettingsPopover`、`VersionHistoryPopover`、`MarkerRenameInput` 改用 `AnchoredPortal` + `Esc` 关闭 + `useModalKeybindingGuard`，修复 `overflow-hidden` 裁切与右边缘溢出）
  - `src/features/timeline/components/TimelineContextMenu.tsx`（接入 `useModalKeybindingGuard` 与视口边界钳制）
  - `src/features/agent/ReviewPanel.tsx`（挂载 `useModalKeybindingGuard(true)`；浮动批注工具栏 `toolbarPos` 增设 `Math.max(12, Math.min(window.innerWidth - width - 12, ...))` 钳制）
  - `src/features/agent/TimelineDiffView.tsx`（挂载 `useModalKeybindingGuard(true)`）
  - `src/features/supervisor/ExecPermissionDialog.tsx`（层级提升至 `z-[70]`，永久高于抽屉/审阅/命令面板；`expiresMs <= 0` 时禁用批准按钮）
  - `src/pages/EditorPage.tsx`（`cheatSheetOpen` 改用 `useModalKeybindingGuard(cheatSheetOpen)`，修复初始 `false` 时破坏 `modalDepth` 计数）
- **验证**：
  - `npx vitest run src/features/history/HistoryPanel.test.tsx src/features/agent/ReviewPanel.test.tsx src/features/agent/TimelineDiffView.test.tsx src/features/supervisor/ src/pages/EditorPage.test.tsx`

---

#### WP-0.3 · AI 审批 / 提问 / 确认 / 终态 P0 修复（安全与功能止血）
- **修改文件**：
  - `src/features/copilot/CopilotTaskRunTab.tsx`
    1. `ApprovalRows`：先扫描 `events` 中所有 `approval_result` 构造 `resolvedIds: Set<string>`，过滤 `pending`；点击批准/拒绝成功后立即将 `approvalId` 加入 `dismissed`，根除 `ExecPermissionDialog` 无限重弹；
    2. `terminal` 判定补入 `'capped'`（对齐 `taskStore.ts:107`），确保封顶任务正常渲染 `TaskArtifacts`、停止 `TaskToolTrace` 轮询并禁用过期追问按钮；
    3. `<PlanPanel>` 正确传入 `onStart`（调 `useTaskStore.getState().start()`）与 `onReplan`（调 `useTaskStore.getState().replan()`）；
    4. 修复 `L713` 裸渲染 `{detail}` → `{asText(detail)}`（不变量 #13）。
  - `src/features/task/useTaskEvents.ts`：`_terminal()` 补入 `'capped'`。
  - `src/features/sessionTimeline/SessionTimeline.tsx`：
    1. `ApprovalButtons` 不再使用 `window.confirm`，统一打开 `ExecPermissionDialog`（或受控内联双段确认组件）完成命令查看、路径审查与 `critical` 双勾选；
    2. 按服务端 `item.state` / `result` 锁定已决审批项，刷新后不再渲染可点击按钮；
    3. `QuestionActions` 补齐 `deadline_at` 倒计时与 `default_option_id` 标识。
  - `src/features/task/TaskQuestionCard.tsx`：
    1. `<li onKeyDown>` 首行增加输入框保护：`if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;`（彻底修复打字输入数字误提交选项）；
    2. 自由文本 `<input>` 支持 `Enter` 提交；
    3. SSE `answer` 事件优先覆盖初始 `remote` 列表（已答问题不再复活）；
    4. `L188` `{q.question}` → `{asText(q.question)}`；仅存在未过期的 `deadline_at` 问题时才启动 1Hz 计时器。
  - `src/features/task/TaskFinishSummary.tsx`（`L120, 133` `{asText(item)}`）、`src/features/copilot/CopilotSubagentTab.tsx`（`L198` `{asText(snapshot.last_output)}`）。
  - `src/features/copilot/CopilotTabBar.tsx` & `CopilotDock.tsx`：`+` 菜单 `addTab()` 注入 `payload: { projectId: useProjectStore.getState().projectId }`，`CopilotDock` 也兜底读取 `useProjectStore((s) => s.projectId)`；`+` 菜单补点击外部/`Esc` 关闭；超过 `MAX_TABS=8` 时弹 Toast 提示。
  - `src/features/agent/ReviewPanel.tsx` & `src/features/agent/confirmActions.ts`（新增共享模块）：抽离 `AgentPanel` 与 `ReviewPanel` 共用的 `confirmBriefAction`（统一走 `dispatchPlan`）与 `confirmPlanAction`（补齐 `creative_prompt`、`creative_avoid`、`shot_floor_policy`、`shot_cap_policy`、`reasoning_effort` 5 个参数），并移除只读 `PlanReviewPanel` 中的重复禁用确认按钮。
- **验证**：
  - 为审批防重弹、数字键不劫持输入、`capped` 展示产物、`+` 菜单带 `projectId`、`ReviewPanel` 传 5 参数分别补充单测。
  - 命令：`npm run typecheck && npm run check:i18n && npx vitest run src/features/copilot/ src/features/task/ src/features/sessionTimeline/ src/features/agent/ReviewPanel.test.tsx`

---

#### WP-0.4 · 编辑器核心状态与数据正确性止血
- **修改文件**：
  - `src/pages/EditorPage.tsx`：
    1. 项目切换重置块（`L211–224`）补齐 `useTaskStore.getState().reset()` 与 `useSessionTimelineStore.getState().reset()`（防止跨项目串台）；
    2. **删除重复的 4s 轮询**（合并 `L468–491` 与 `L639–659` 为单一 `syncTimelineFromProject`，保证调用 `mediaManager.registerTimeline(tl)`，并用含片段起止/时长的轻量指纹替代仅比数量）；
    3. 自动保存防抖从写死 `5000` 改为读取 `Math.max(5, useSettingsStore.getState().autoSaveIntervalSec) * 1000`；
    4. `dirtyRef.current` 与 `useTimelineStore.getState().isDirty` 对齐（撤销回已保存快照时 `dirtyRef.current = false`，消除无效自动保存与离开拦截）。
  - `src/features/properties/historyCoalesce.ts` & `src/features/properties/PropertiesPanel.tsx`：
    1. 全局指针监听补充 `pointercancel` 与 `window.blur` 复位 `pointerIsDown` 与 `openWindows`；`clearHistoryCoalesce()` 同步清空 `openWindows`；
    2. `PropertiesPanel.tsx:523` 裸 `fetch('/api/text-animation/style-packs')` 改用 `getApiClient().get('/api/text-animation/style-packs')`（自动携带 `CLIPWRIGHT_API_TOKEN` 与自定义 `apiUrl`）。
  - `src/stores/timelineStore.ts`：
    1. 为 `trimClipStart`、`trimClipEnd`、`rollingTrim`、`slipClip`、`slideClip`、`updateTrackClips`、`addKeyframe`、`removeKeyframe`、`groupClips`、`ungroupClips`、`rippleInsert` 全部 11 个变更动作补齐 `track.locked` 守卫；
    2. `rippleDelete` 同步清理分组内所有被删片段的 `selectedClipIds`；
    3. `trimClipStart` 禁止拉到 `source_offset_sec < 0`（防止冻结第 0 帧）。
  - `src/features/timeline/components/EditorToolbar.tsx`：修复 EDL 导入 `L417–425` 在循环内每次取 `useTimelineStore.getState()`，杜绝重复建轨；保存按钮 `disabled` 改用响应式 `useProjectStore((s) => s.isSaving)`。
  - `src/features/timeline/engine/TimelineEngine.ts`：
    1. `drawMarkers()` 与 `drawMotionSpecMarkers()` 移至 `drawRuler()` 之后，彻底解决标尺覆盖 Marker；
    2. `resize()` 与 `showDropFeedback()` 定时器内补调 `this.requestRender()`，消灭缩放白屏；
    3. 补充 `window.blur` 监听释放 `altKeyHeld`；修复多选纵向拖拽锚点取点击片段而非 `Map` 首项。
  - `src/features/preview/transformHandles.ts`：修复 `L126` 旋转手柄二次旋转 Bug（`topMid` 已旋转，只需沿已旋转法向量偏移 `ROTATE_OFFSET` 即可），体碰撞检测改用旋转后 `corners` 点在多边形判定，补齐水平三分线吸附 `yCandidates`。
- **验证**：
  - 补充对应回归单测（`timelineStore.test.ts` 锁轨守卫、`transformHandles.test.ts` 旋转手柄角度、`TimelineEngine.markers.test.ts` 绘制层级、`EditorPage.test.tsx` 跨项目重置 `taskStore`）。
  - 命令：`npm run typecheck && npm run check:i18n && npx vitest run src/pages/EditorPage.test.tsx src/stores/timelineStore.test.ts src/features/timeline/ src/features/preview/transformHandles.test.ts src/features/properties/historyCoalesce.test.ts`

---

### 阶段 M1：SSE 底座加固与右侧 AI 副驾驶升级

#### WP-1.1 · SSE 传输底座升级（`sseStream v2` + `ssePost v2`）
- **修改文件**：
  - `src/services/api/sseStream.ts`
  - `src/services/api/sse.ts`
  - `src/services/api/ssePost.ts`
  - `src/services/api/requirements.ts`
  - `src/services/api/sseStream.reconnect.test.ts`、`src/services/api/ssePost.test.ts`
- **实现要点**：
  1. `connectSseStream(opts)` 升级：
     - `url: string | (() => string)`：每次 `open()` 动态计算 URL，确保断线重连携带最新 `since_seq`；
     - `let openEpoch = 0;`：每次 `open()` / `reconnect()` / `close()` 递增代际，在 `await fetchSseToken()` 归来后校验 `epoch === openEpoch && !closed`，彻底杜绝双 `EventSource` 泄漏；
     - `try/catch` 包装 `fetchSseToken()`：区分 401 鉴权失败（触发 `onAuthError`）与瞬时网络错（转入退避重试，不再静默死链）；
     - `es.onopen` 重置 `retries = 0` 并回调 `onOpen?.()`；
     - 退避策略改为 **指数退避 + 抖动**：`Math.min(20_000, base * 2^(retries-1)) * (0.85 + Math.random() * 0.3)`；
     - 内置 **静默心跳超时监测**（`stallTimeoutMs = 30_000`）：每次 `onopen`/`onmessage` 刷新计时器，超时回调 `onStall?.(silentSec)`（收到下一帧自动恢复 `onOpen`）。
  2. `ssePost` 升级与统一：
     - 新增符合 WHATWG SSE 规范的增量帧解析器 `createSseFrameParser`：兼容 `\r\n\r\n` 与 `\n\n`、合并同帧多行 `data:`、`done: true` 冲刷 `TextDecoder` 尾缓冲；
     - 超时由固定总时长改为 **无数据空闲超时（默认 90s，每收到 chunk 重置定时器）**；提前 `break` 必须 `await reader.cancel().catch(() => {})`；
     - `requirementsApi.streamChat` 复用 `ssePost` 帧解析器，消除重复手写解析与流泄漏。
- **验证**：
  - 扩充 `sseStream.reconnect.test.ts`（动态 URL 携带最新 `since_seq`、并发 `reconnect` 不建双连接、`fetchSseToken` 异常仍重试、30s 静默触发 `onStall`）与 `ssePost.test.ts`（CRLF 分帧、多行 `data:`、EOF 尾帧、空闲超时刷新）。
  - 命令：`npm run typecheck && npx vitest run src/services/api/sseStream.reconnect.test.ts src/services/api/ssePost.test.ts src/services/api/requirements.test.ts`

---

#### WP-1.2 · `useSessionTimeline` / `useTaskEvents` 与 Store 状态对账重构
- **修改文件**：
  - `src/features/sessionTimeline/useSessionTimeline.ts`
  - `src/features/task/useTaskEvents.ts`
  - `src/stores/taskStore.ts`
  - `src/stores/sessionTimelineStore.ts`
  - `src/features/sessionTimeline/useSessionTimeline.subs.test.tsx`、`src/stores/taskStore.test.ts`、`src/stores/sessionTimelineStore.test.ts`
- **实现要点**：
  1. `useSessionTimeline.ts`：
     - 将 `_subs` 升级为 `Map<string, { refs: number; handle: SseStreamHandle | null; closed: boolean }>`（与 `useTaskEvents` 同结构），最后一个订阅者卸载才关闭流；
     - `url: () => requirementsApi.timelineStreamUrl(sessionId, useSessionTimelineStore.getState().latestSeq[sessionId] ?? 0)`；
     - `onRetry` 内 REST 补拉失败时不再把 `'retry'` 覆盖为 `'down'`；接入 `onStall` 写入 `link = 'stalled'`。
  2. `useTaskEvents.ts` & `taskStore.ts`：
     - `taskStore` 新增 `streamLink: 'idle' | 'loading' | 'live' | 'retry' | 'stalled' | 'down' | 'ended'`、`streamRetryCount`、`streamError` 及 `reconnectStream()` 触发计数；`useTaskEvents` 接入 `url: () => taskApi.eventsStreamUrl(taskId, useTaskStore.getState().lastSeq)`、`onOpen`/`onRetry`/`onStall`/`onGiveUp`；
     - **批量水合**：`hydrateEvents` 在内存中一次性合并去重、排序并执行单次 `set(...)`，告别 2,000 次同步 `set()`；
     - **修复 `seqGap` 与 `oldestLoadedSeq`**：`sinceSeq === 0` 窗口起始 `seq > 1` 视为正常后端分页而非 `seqGap`（仅当 `hasMore` 且窗口内部存在不连续跳号时才标记 `seqGap`，`loadEarlierEvents` 补齐后自动清除）；重水合不再覆写已更小的 `oldestLoadedSeq`；
     - **保护用户手动翻页的历史**：`taskStore` 记录 `historyExpanded: boolean`（`loadEarlierEvents` 置 `true`），实时事件到达时若用户已展开历史，提高保留上限（或仅在未展开时按 400 窗口裁剪），不再一收新帧就把刚翻出的历史抹空；
     - **根除思考流二次方错乱与 `seq` 抖动**：`thinking` 事件合并保留首个事件的稳定 `seq` 作为 `id`/`key`（新增 `lastSeq` 字段记录最新序号，不改写主 `seq`），且 `round === undefined` 时仅当紧邻前一条同为 `thinking` 且无其他事件插入才合并；记录 `truncated: boolean` 标志，并同步更新 `ThinkingDisclosure.tsx` 按稳定 `seq` 直接读取聚合文本而非二次拼接！
  3. `sessionTimelineStore.ts`：
     - 维护 `orderedSeqs: Record<string, number[]>` 与 `bySession`，`chunk` 增量更新仅替换单条 item 引用而不重排整个 `seq` 列表（单 token 复杂度从 `O(N log N)` 降至 `O(1)`）；
     - `capBucket` 淘汰超限旧项时同步设置 `hasMore[sessionId] = true`；`snapshot` 走 `upsert` 且保留 `archivedUntil`。
- **验证**：
  - 新增单测覆盖：首个订阅者卸载不断流、`hydrateEvents` 单次批量合并、思考流连续 5 次 delta 输出线性正确无重复、`loadEarlierEvents` 后再来 SSE 历史不被抹除。
  - 命令：`npm run typecheck && npm run check:i18n && npx vitest run src/features/sessionTimeline/ src/stores/taskStore.test.ts src/stores/taskStore.switching.test.ts src/stores/sessionTimelineStore.test.ts src/features/copilot/EventPresentation.test.tsx`

---

#### WP-1.3 · Headless AI Runtime 与僵尸模块彻底清理（落实 D5）
- **新增文件**：
  - `src/pages/editor/useEditorAiRuntime.ts`（在 `EditorPage` 层级常驻运行：`useSessionTimeline(sessionId)`、`useTaskEvents(taskId)`、合并后的单一时间线增量同步器、任务终态刷新；衍生聚合状态 `aiBadge: { running, stage, pendingApprovals, pendingQuestions, diffReady, streamLink }` 供顶栏与状态栏消费）
  - `src/features/agent/BriefCard.tsx`（抽离共享 16 字段简报卡，供对话与 `ReviewPanel` 共用）
  - `src/features/agent/ComposerBar.tsx`（抽离独立输入栏：含选区/In-Out 胶囊、显式「选区编辑 / 普通对话」切换、附件上传、停止/发送，修复点击发送按钮重置 `textarea.style.height = 'auto'`）
  - `src/features/agent/useRequirementsActions.ts`（抽离 `sendChat`/`sendEdit`/`confirmBrief`/`confirmPlan`/`stopTask` 与 AbortController 管理——生命周期挂在 store/runtime 上，**不再因 `RequirementsView` 卸载而取消在途请求**）
- **修改/删除文件**：
  - `src/pages/EditorPage.tsx`（挂载 `useEditorAiRuntime()`，移除 `globalThis.__cw_getProjectId` 改由 `projectStore` 显式传参，将 23 字段 `pendingReqRef` 收拢为 `creationDraftStore.consumePendingLaunch(projectId)`）
  - `src/features/agent/AgentPanel.tsx`（**按 D5 删除 382 行僵尸 `BottomBar`、已下线旧管线 SSE、未用 `PHASE_LABELS`/`demoPlanMarkdown` 等死代码**，瘦身至 <400 行；停止生成时保留已流式输出的半段正文并附加「已停止」尾注）
  - `src/features/supervisor/SupervisorLauncher.tsx`（**按 D5 删除死轮询与空挂载**；确认无活跃挂载点并清理冗余引用）
  - `src/features/copilot/CopilotDock.tsx`（`requirements` 与 `trace` 两个固定 Tab 改用 CSS `hidden` 保活，切 Tab 零状态丢失、零重连；`EditorLayout` 折叠 `panels.agent` 时通过 CSS `hidden` 保留运行态或交由 `useEditorAiRuntime` 承接）
  - `src/features/agent/AgentPanel.creativePrompt.test.ts` & `AgentPanel.shotFloor.test.ts`（若 `init`/`proceed` 移入 `useRequirementsActions.ts`，同步更新两测的文件读取路径并**保留 100% 断言**）
- **验证**：
  - `npm run typecheck && npm run check:i18n && npx vitest run src/features/agent/ src/features/copilot/CopilotDock.test.tsx src/pages/EditorPage.test.tsx`

---

#### WP-1.4 · 右侧 AI 副驾驶 SSE 展示、子 Tab 与非盲审 Diff 升级（落实 D3）
- **新增文件**：
  - `src/features/copilot/LiveStreamBanner.tsx`（吸顶常驻连接状态条：支持 `live + 实时跳秒`、`retry + 次数`、`stalled + 立即同步`、`down + 手动重连`）
  - `src/features/copilot/CopilotSimpleRunView.tsx`（`CopilotTaskRunTab` 默认简洁执行视图：粘性控制条 + 插话回执 + 阶段进度含成本 + 待办审批/提问 + 进行中/已完成工具活动流 + 产物）
- **修改文件**：
  - `src/features/sessionTimeline/SessionTimeline.tsx`：
    1. 顶部接入固定吸顶 `LiveStreamBanner`（不再随内容滚走，非空态也可一键重连）；
    2. 重写滚屏逻辑：仅当 `scrollHeight - scrollTop - clientHeight <= 32` 时粘底；非底部展示悬浮「回到底部 ↓」胶囊；触顶先展开本地 `visible` 并锁住 `scrollHeight` 锚点，本地展开完毕后再请求网络 `loadEarlier`；
    3. `ThinkingRow` 流式时 `<pre>` 自动粘底（用户上滚即停），流式结束平滑收敛为 3 行预览 + 展开按钮；
    4. `Row` / `ThinkingRow` / `ApprovalRow` 全部包裹 `React.memo` 稳定回调；非正文项展示相对时间戳；
    5. 修复 `Markdown.tsx` 对未闭合代码块/表格的流式容错渲染。
  - `src/features/copilot/CopilotTaskRunTab.tsx` & `src/features/task/TaskToolbar.tsx` & `src/features/task/EventFeed.tsx` & `src/features/copilot/TraceInspector.tsx` & `src/features/task/TaskToolTrace.tsx`：
    1. `pairToolCalls` 支持 **`running` 进行中工具行**（收到 `tool_call` 即展示带微旋转与实时耗时的行）；修复 `dry_run` / `success` 不再被标成红色失败；
    2. `CopilotTaskRunTab` 默认展示简洁视图，点击「专业追踪」切换至 `TraceInspector` + `EventFeed`（统一时间正序、单层滚动无三重嵌套、切 `taskId` 自动重置 `selectedSeq`）；
    3. `TaskToolbar` 展示 `injectedText` 插话确认提示、为 `pause/resume/cancel/inject` 接入独立 `actionBusy` 防连点、取消运行任务增加二次确认、插话框支持 `Enter` 提交；
    4. `EventFeed` & `ToolCallRows` 新增关键词搜索、「仅看失败」筛选、点击工具行直达 `TraceInspector`、一键复制 JSON / `task_id` / `run_id` 与导出 `.json` 日志；
    5. `TaskToolTrace` 修复单阶段多尝试隐藏 attempt 选择器 Bug（改为 `attempts.length > 1` 判断）；`TaskRuns` 追问框支持 `Enter` 提交且终态只读。
  - `src/features/copilot/CopilotTabBar.tsx` & `src/stores/copilotStore.ts`：关闭当前 Tab 切换至相邻 Tab；背景 Tab 显示运行中绿点/待办红点；`StageRows` 点击直达 `CopilotStageTab`。
  - `src/features/copilot/CopilotStageTab.tsx`、`CopilotDocsTab.tsx`、`CopilotSubagentTab.tsx`、`RunningSubagents.tsx`、`CopilotArtifactTab.tsx`、`TaskArtifacts.tsx`：
    1. `CopilotStageTab` 补齐刷新、请求代际防竞态、切阶段重置状态、Markdown 渲染；
    2. `CopilotDocsTab` 不再 `.catch(() => [])` 吞错、监听 `doc_write`/`report` 自动刷新、选中项高亮、Markdown 渲染；
    3. `CopilotSubagentTab` 校验 `activeTaskId === taskId`、切子代理重置状态、接入子代理实时工具流与可点击报告链接；`RunningSubagents` 保留失败子代理芯片便于排障；
    4. `CopilotArtifactTab` & `TaskArtifacts` 修复媒体 Range 401（图片/视频/音频预览通过带鉴权头拉取 Blob URL 或可复用媒体流端点，并展示加载态与 `.md` Markdown 渲染）。
  - `src/features/agent/TimelineDiffView.tsx` & `src/features/agent/timelineDiff.ts`（**D3 非遮挡对比**）：
    1. 从 `fixed inset-0` 全屏黑幕重构为挂载于中心区底部/时间线上方的**可调高度非遮挡对比抽屉**（上方 Preview 与时间线画布全程可见可拖动播放头）；
    2. 在时间线画布上对 Diff 中的新增（绿）/修改（琥珀）/删除（红）片段绘制高亮描边，点击 Diff 条目自动 seek 播放头到该片段；
    3. 修改行展开前后字段值对比；合并模式提供全选/按组勾选；统一 `acceptAll` 与 `mergeTimeline` 保留画布参数与轨道锁/静音/隐藏状态。
- **验证**：
  - `npm run typecheck && npm run check:i18n && npx vitest run src/features/copilot/ src/features/sessionTimeline/ src/features/task/ src/features/agent/TimelineDiffView.test.tsx src/features/agent/timelineDiff.test.ts`

---

### 阶段 M2：性能治理、预览/音频保真与时间线引擎重构

#### WP-2.1 · 根除 60Hz React 重绘风暴 & 闲置 rAF + 拆解预览模块
- **新增文件**：
  - `src/features/preview/components/TimecodeDisplay.tsx`（独立叶子组件，唯二订阅 `currentTimeSec` 的 React 节点之一，支持时间码/帧号切换）
  - `src/features/preview/engine/compositor.ts`（从 `PreviewPanel.tsx` 拆出 Canvas 2D 合成、`drawClipToPreview`、`paintClipContent`、`applyMaskClip`、`transitionGeometry`、`drawCover`）
  - `src/features/preview/engine/playbackClock.ts`（绝对时间锚点时钟 + 播放循环）
  - `src/features/preview/engine/audioEngine.ts`（音频同步与 WebAudio 管理）
  - `src/features/preview/components/TransformOverlay.tsx`（变换手柄绘制与指针交互）
- **修改文件**：
  - `src/features/preview/PreviewPanel.tsx`（瘦身至 <500 行；移除根级 `currentTimeSec` 订阅与未用 `snapGuides` React state；**暂停/闲置时挂起 rAF**，由 `timelineStore`/`selectionStore`/`previewStore(playing,currentTimeSec,zoom)`/`mediaManager` 变化按需调度单帧绘制；`AudioLevelMeter` 暂停即停止 `setInterval`；移除误导性不可点击居中播放图标）
  - `src/features/timeline/components/TimelinePanel.tsx`、`EditorToolbar.tsx`、`EditorLayout.tsx`（`StatusBar`）、`PropertiesPanel.tsx`（`AnimationSection`/`KeyframeEditor`）、`MotionSpecOverlay.tsx`：移除根级 60Hz `currentTimeSec` 订阅（需要展示时间码处换用 `<TimecodeDisplay />`；仅在事件回调中读 `usePreviewStore.getState().currentTimeSec`；`MotionSpecOverlay` 播放态不订阅 `currentTimeSec`）
- **验证**：
  - 新增渲染计数单测：模拟连续 60 次 `setCurrentTime(...)`，断言 `EditorToolbar` / `TimelinePanel` / `PreviewPanel` render 次数为 0；空闲态 `requestAnimationFrame` 回调数为 0。
  - 命令：`npm run typecheck && npm run check:i18n && npx vitest run src/features/preview/ src/features/timeline/components/EditorToolbar.test.tsx src/layouts/EditorLayout.test.tsx`

---

#### WP-2.2 · 预览视觉保真与完整音频引擎升级
- **修改文件**：
  - `src/features/preview/engine/audioEngine.ts` & `src/services/media/mediaManager.ts`：
    1. **视频原声预览**：视频轨非静音时通过 WebAudio `MediaElementAudioSourceNode`（或可控静音策略）输出视频内嵌音频，静音轨/全局静音时置零；
    2. **倍速与增益**：`el.playbackRate = clip.speed * globalPlaybackSpeed`（倒放/超范围倍速时安全静音避免 80ms 抖动）；接入 `GainNode` 支持 `0–200%` 增益及 `audio_fade_in_sec`/`audio_fade_out_sec` 实时线性包络；
    3. **真实立体声电平表**：`ChannelSplitterNode(2)` 分别接 L/R `AnalyserNode`；
    4. **播放期 `prebuffer`**（300ms 节流预热前方 5s 视频片段）；
    5. **缩略图串行队列 & 资源回收**：每素材维护串行 `thumbQueue`，监听 `error` 清理占位符；`unregister()` 取消 `requestVideoFrameCallback` 并清理 `presentedFrames`/`frozenIds`/`activeKey`。
  - `src/features/preview/engine/compositor.ts` & `src/features/preview/PreviewPanel.tsx`：
    1. 修复 `transition_in` + `transition_out` 同设时入场被覆盖；
    2. 动效文字/字幕旁路静态离屏缓存；Ken Burns 缩放移至合成矩阵阶段（不再每帧击穿 48-entry LRU）；
    3. 修复 `applyMaskClip` 羽化漏设 `strokeStyle`；支持 `image_fit`（`contain`/`free`）与 `image_rect`；`shape` 片段遵循 `clip.shape` 与完整变换矩阵；
    4. 接入 `resolveCanvasClickAction` 返回值实现画布点击选片/取消；播放时自动隐藏变换手柄，选片变更立即触发重绘；关键帧片段拖手柄自动更新或插帧；
    5. 变速关键帧改为分段线性积分 `integrateSpeed(keyframes, localT)` 计算 `sourceT`，消除减速倒跳。
  - `src/features/timeline/engine/renderers.ts`：波形绘制按 `[source_offset_sec, source_offset_sec + duration_sec * speed] / assetDuration` 精准截取峰值切片。
- **验证**：
  - 新增单测覆盖：波形裁切切片、变速关键帧积分单调性、`transition_in+out` 叠加、Ken Burns 不击穿缓存、缩略图串行队列不串帧。
  - 命令：`npm run typecheck && npx vitest run src/features/preview/ src/services/media/mediaManager.test.ts`

---

#### WP-2.3 · 时间线交互、历史精度与快捷键体系统一
- **新增文件**：
  - `src/stores/clipboardStore.ts`（响应式剪辑剪贴板 Store，取代非响应式 `clipClipboard` 全局对象，提供 `copyClips` / `pasteClips` 统一走 `deepCopyClip` 并剥离 `group_id`）
  - `src/features/timeline/engine/{viewport,dragController,markerController}.ts`（拆解 1,276 行 `TimelineEngine.ts`）
  - `src/features/timeline/components/TimelineToolbar.tsx`（从 `TimelinePanel.tsx` 拆出紧凑带溢出的时间线工具栏）
- **修改文件**：
  - `src/features/timeline/engine/TimelineEngine.ts` & `renderers.ts` & `TimelinePanel.tsx`：
    1. 移除 `TimelinePanel` 重复的 `ResizeObserver`（仅保留引擎内单一观察者）；精细化 4 个 Store 订阅 selector 避免无关状态重绘；
    2. 152px 轨道头支持直接点击 **静音（M）/ 锁定（🔒）/ 隐藏（👁）** 图标与双击轨名重命名（接入 `renameTrack`），隐藏轨绘制斜纹指示；
    3. 绘制右侧纵向滚动条支持多轨滚览；播放期启用播放头自动跟随翻页（`scrollToPlayhead()`，用户手动滚条时暂退）；
    4. `TimelineContextMenu` 补全剪切/复制/粘贴/复制片段/复制属性/粘贴属性/编组·解组/启用·禁用/加关键帧；
    5. `Alt+修剪` 滚动编辑显示专属光标与 HUD；`Alt+拖音频增益` 显示实时 `dB / %` 浮窗；「添加轨道」条补齐 `shape`/`waveform`；时间线工具栏区分剃刀/分割图标、使用清晰 `I`/`O` 与版本快照图标。
  - `src/stores/historyStore.ts` & `src/features/history/labels.ts`：
    1. `historyStore` 读取 `settingsStore.maxUndoHistory`；修复 `jumpTo` 标签错位；`redoTo` 改为单次原子状态切换（不再循环 N 次 `setTimeline`）；
    2. 补齐 Canvas 元数据、Marker 增删改、轨道状态变更、`MotionSpecSection.save()`、Bezier `onCommit` 撤销点；消除选中片段不在播放头下或锁轨时的空撤销条目；补全 `labels.ts` 缺失的 5 个动作文案。
  - `src/features/keyboard/{defaultBindings,keybindingStore,KeybindingEngine,useGlobalKeybindings,ShortcutCheatSheet}.ts(x)`：
    1. 统一 3 处组合键归一化与冲突检测；修复 `Shift+[` / `Shift+]`（匹配 `{`/`}` 与 `e.code`）；
    2. 将 `TimelinePanel` 10 个时间线快捷键并入 `defaultBindings.ts`（总计 57 项，设置页冷启动完整可见可改绑）；
    3. 开放步进/缩放/微调 `allowRepeat: true`；新增 `Ctrl+Y` 重做、真 `zoomToFit` 快捷键、J/K/L 多档变速（`±1× / ±2× / ±4× / ±8×`）；修复 `ShortcutCheatSheet` key 冲突、`backspace` 显示与语言联动。
- **验证**：
  - `npm run typecheck && npm run check:i18n && npx vitest run src/features/timeline/ src/features/keyboard/ src/stores/historyStore.test.ts src/features/history/`

---

### 阶段 M3：顶栏减负、工作区预设、素材中心与属性检查器重构

#### WP-3.1 · 顶栏减负、监视器传输条、工作区预设与插件收编（落实 D1）
- **新增文件**：
  - `src/features/timeline/io/{subtitleIO,edlIO,timelineJsonIO,proxyWorkflow}.ts`（将 `EditorToolbar` 450+ 行 IO 业务拆为纯模块）
  - `src/features/timeline/components/FileMediaMenu.tsx`（统一收纳 SRT/EDL/JSON 导入导出、音频转字幕、代理生成/切换的清晰菜单）
  - `src/features/preview/components/PreviewControls.tsx`（承接 D1 唯一传输控制条：首尾/逐帧/播放/倍速/循环/音量/安全框/连续播放/性能诊断/截图/全屏 + 主 `<TimecodeDisplay />`）
- **修改文件**：
  - `src/stores/workspaceStore.ts`：新增 `applyPreset('ai' | 'edit' | 'dual' | 'focus')` 与 `activePreset`；激活既有 `activeBottomTab` 用于时间线/插件底栏切换。
  - `src/features/timeline/components/EditorToolbar.tsx`：瘦身为精简 3 段 `EditorHeader`（≤12 控件，零重复图标；移除重复传输控制与重复保存文字；加入工作区预设下拉与「重置布局」；AI 副驾驶按钮消费 `aiBadge` 展示呼吸灯/待办红点/Diff 绿点；更新代理提示文案与真实行为一致）。
  - `src/layouts/EditorLayout.tsx`：
    1. 收编 `editor.left-panel` 到左栏 Tab、`editor.right-panel` 到右栏 Tab、`editor.bottom-panel` 到时间线顶部 Tab（彻底消除无控孤立插件列与死 divider）；
    2. 向所有编辑器插件槽位传入真实 `SlotVisibilityContext`（`hasTimeline`、`hasSelection`、`clipKind`、`playing`）；`EditorToolbar` 与 `TimelinePanel` 渲染插件 `SLOT_ICON_WHITELIST` 图标；
    3. 精简 `StatusBar`（补齐 `toolLabel` i18n、移除硬编码 `'zh-CN'` 与 `'Ready'`、接入轻量 AI 当前阶段摘要）。
- **验证**：
  - `npm run typecheck && npm run check:i18n && npx vitest run src/features/timeline/components/EditorToolbar.test.tsx src/layouts/EditorLayout.test.tsx src/features/plugins/`

---

#### WP-3.2 · 左栏统一素材中心（落实 D5）
- **修改文件**：
  - `src/stores/assetStore.ts`（持久化 `searchResults`、`activeFilterKind`、`sortBy`，清理死字段；默认 `activeTab: 'workspace'`）
  - `src/features/assets/AssetPanel.tsx`：
    1. 收拢为 4 个清晰一级 Tab：`工作区` / `AI 检索` / `配音` / `扩展`（在 260px 宽度下排版舒展不挤压）；
    2. 改用 CSS `hidden` 保活 Tab 内容，切换不丢失 `AI 检索` 结果与 `配音` 音频；
    3. 修复 `AIMatchView` 嵌套 `<button>` 非法 DOM 与拖拽硬编码 `kind: 'video'`（补齐正确 `kind`/`url`/`local_path`）；
    4. 修复旧 `History` 删除误调后端 `assetApi.remove`；移除空态失效上传按钮。
  - `src/features/assets/WorkspaceMediaTree.tsx`：
    1. **完整生产力化**：展示文件缩略图/时长/类型图标、悬停视频抽帧或点击音频试听、类型筛选芯片（全部/视频/音频/图片/已上轴）、排序切换；
    2. 支持 **拖拽上轴 / 双击追加 / Shift+双击波纹插入**（复用统一 `insertMediaClip` helper）；
    3. 整区支持 OS 文件拖放上传（2 GiB 校验 + 进度条 + 统一 `workspaceApi.upload`）+ 请求代际防竞态；
    4. 按 D5 将原「旧素材库」收拢为顶部的「旧库迁移（只读）」可展开区（展示只读清单 + 一键 SHA256 去重导入）。
  - `src/features/assets/DubView.tsx`：修复 `v.id` vs `v.voice_id` 错配，支持多段配音逐段试听，入轴写入持久化 `metadata.url` 防刷新断链。
  - `src/features/assets/PluginPanel.tsx`：订阅 `onPluginSlotsInvalidated`，消除重复滚动层。
  - `src/features/workspace/WorkspaceMaterialsPanel.tsx`：上传同步触发 `assetStore.bumpRefresh()` 与 `mediaManager.registerFile`；移除死函数 `fmtSize`，超 50 项展示明确截断/展开提示。
  - `src/features/timeline/components/TimelinePanel.tsx`：OS 拖放文件到时间线统一改走 `workspaceApi.upload`（带进度提示，多文件依次顺排不再重叠在同一坐标）。
- **验证**：
  - `npm run typecheck && npm run check:i18n && npx vitest run src/features/assets/ src/features/workspace/`

---

#### WP-3.3 · 右栏分标签可折叠属性检查器（落实 D4：嵌套/EQ 暂不改动）
- **新增文件**：
  - `src/features/properties/controls/NumericField.tsx`（统一替代 3 套重复数值输入 `NumberInput`/`KfNumberInput`/`BatchEdit` 输入，正确支持负号与小数输入）
  - `src/features/properties/controls/CollapsibleSection.tsx`（可折叠卡片 + 记住折叠态）
  - `src/features/properties/sections/{TimingSection,TransformFxSection,AudioSection,TextStyleSection,MotionSpecSection,MgSpecSection,AnimationKeyframeSection,BatchEditSection}.tsx`
- **修改文件**：
  - `src/features/properties/sectionsForKind.ts`：完整覆盖全部 13 个 SectionId，开放 `video` 片段的 `mask` 与 `text`/`caption`/`shape` 的基础 `transform`；定义按片段类型生成的 2–4 个顶层分组 Tab（`基础` / `画面与蒙版` / `动画与关键帧` / `文字与动效`）。
  - `src/features/properties/PropertiesPanel.tsx`：瘦身至 <300 行（壳 + 顶部分段 Tab + 多选模式切换）；多选 >1 片段时默认进入清晰多选视图（显示混合值 `Mixed` 占位，所有控件统一作用于全部选中片段），并提供「单选检视第 1 个片段」切换开关；保持嵌套序列与音频 EQ 现有 UI 不变（D4）。
  - `src/features/properties/BezierCurveEditor.tsx`：新增 `onCommit` 回调并在 `pointerup` 时触发撤销入栈。
  - `src/features/properties/clipAttributeClipboard.ts`：补全 `transform` / `mask_*` / `image_rect` / `shape` / `keyframes` 复制粘贴。
  - `src/features/properties/sections/AnimationKeyframeSection.tsx`：合并 `AnimationSection` 与 `KeyframeEditor` 消除割裂；缓存后端动画预设（不再每次选片重拉 3 接口）；在属性行旁增加秒表打帧按钮；支持直接编辑秒/帧时间戳；移除重复 `speed` 输入控件；统一缓动归属语义。
  - `src/features/properties/sections/MotionSpecSection.tsx`：补齐 `cubic-bezier`/`steps`/`spring` 参数表单，连续点 `+ 添加 keyframe` 自动寻找空闲时间点，切片段时提示未保存草稿，合并重复 JSON 面板。
  - `src/features/preview/previewFidelity.ts` & `src/features/preview/mgFidelity.ts`：修复 `mgFidelity` 覆盖多片段标签 Bug，与检查器共享统一内联保真度微徽标。
- **验证**：
  - `npm run typecheck && npm run check:i18n && npx vitest run src/features/properties/ src/features/preview/previewFidelity.test.ts`

---

#### WP-3.4 · 全量回归验收、浏览器实机巡检与文档收口
- **执行门禁**：
  1. `npm run typecheck` — 0 错误
  2. `npm run check:i18n` — `zh.json` & `en.json` 100% 对齐，无空值/缺键/残留硬编码中文
  3. `npm run test` — 全仓测试 100% 通过（0 失败）
  4. `npm run build` — 生产构建绿灯，确认 `en-*.js` 独立异步 chunk 正常拆分
  5. 浏览器实机多视口冒烟（`1024×768`、`1280×800`、`1440×900` 暗色/亮色 + 中/英文）：验证右栏双 Tab、工作区预设、工作区拖拽上轴、属性分标签、顶栏菜单、HistoryPanel 弹出不裁切与 AI 副驾驶无缝切换。
  6. 更新本文 §4 实施进度台账并提交。

---

## 3. 关键风险与防回归清单

| 风险点 | 触发场景 | 缓解与守卫策略 |
|---|---|---|
| **2 个 `readFileSync` 源码约束单测** | WP-1.3 拆解 `AgentPanel.tsx` 时，移动 `requirementsApi.init` / `proceed` 调用点 | 在 WP-1.3 同一提交内同步更新 `AgentPanel.creativePrompt.test.ts` 与 `AgentPanel.shotFloor.test.ts` 的路径指向，**零删减断言** |
| **拆解 `PreviewPanel` / `PropertiesPanel` 引发既有测试 import 失效** | 单测从原路径导入工具函数（如 `compositeOrder` / `previewFidelity` / `sectionsForKind`） | 所有被测导出符号在原文件保留 re-export 或在同 WP 内同步对齐测试 |
| **SSE 改动影响 `sseStream.reconnect.test.ts` 与 `useSessionTimeline.subs.test.tsx`** | 升级动态 `url()`、代际锁与引用计数后，旧测试可能 mock 同步 `EventSource` | `url` 兼容 `string | (() => string)`，向后兼容全部既有调用方；先跑原有 SSE 测试再追加新用例 |
| **D1 移除顶栏传输按钮可能影响 `EditorToolbar.test.tsx`** | 既有单测查找顶栏内的按钮或模拟点击 | 实施 WP-3.1 前先逐行核对 `EditorToolbar.test.tsx`，仅移动传输区并在 `PreviewControls.test.tsx` 承接对应断言 |
| **D4 边界漂移** | 重构 `PropertiesPanel` 时误改嵌套序列或音频 EQ 入口 | 在 WP-3.3 代码评审清单明确锁定：保留嵌套序列按钮、双 Toast 提示与禁用态 EQ 下拉现状 |
| **新增 UI 文本遗漏 `en.json` 或 `zh.json`** | 新建 `LiveStreamBanner` / `FileMediaMenu` / 工作区预设标签 | 每个 WP 提交前必跑 `npm run check:i18n` |

---

## 4. 实施进度台账

| 工作包 | 状态 | 对应提交 | 验证结果 |
|---|---|---|---|
| 基线确认（PRD v1.1 + Coding Plan v1.0） | 已完成 | `53e3d68` / `50c168c` | 分支 `ref/zam_frontend_refresh` 干净，全量基线 187 suites / 1471 passed |
| WP-0.1 · 布局黑洞修复与动态限幅（D2） | 已完成 | `4c91785` | `1024–1439px` 单栏双 Tab、中心 480px 限幅与 `<768px` 导航放行通过 |
| WP-0.2 · 统一 Portal / Z-Index 协议与键盘锁 | 已完成 | `692182a` | `zIndex.ts` + `AnchoredPortal` + 全弹层端口化与 Modal 键盘锁通过 |
| WP-0.3 · AI 审批 / 提问 / 确认 / 终态 P0 修复 | 已完成 | `4233a37` | 审批/提问/capped/`asText` 与统一 `ReviewPanel` 确认收口通过 |
| WP-0.4 · 编辑器核心状态与数据正确性止血 | 已完成 | `334fcb4` / `a304825` | 切项目 store 重置、锁轨全量守卫、Marker 层级与变换手柄修复通过 |
| WP-1.1 · SSE 传输底座升级（`sseStream v2` + `ssePost v2`） | 已完成 | `e247ee1` | 动态 `url()`、`openEpoch`、退避抖动、30s `onStall` 与 WHATWG 帧解析通过 |
| WP-1.2 · `useSessionTimeline` / `useTaskEvents` / Store 对账重构 | 已完成 | `014c1ba` | 共享订阅、`orderedSeqs` O(1) 索引、批量水合与 `ThinkingDisclosure` 通过 |
| WP-1.3 · Headless AI Runtime & 清理僵尸模块（D5） | 已完成 | `6b6f6c4` | `useEditorAiRuntime` + `useEditorAiBadge`，清理 `BottomBar` 与 60s 轮询通过 |
| WP-1.4 · 右侧 AI 副驾驶 SSE 展示、子 Tab 与非盲审 Diff（D3） | 已完成 | `5ddbe03` / `d38a5ba` / `23e76f4` | `LiveStreamBanner` / 简洁流式视图 / D3 非遮挡对比抽屉与画布差异高亮通过（M1 全门禁 190 suites / 1501 passed） |
| WP-2.1 · 根除 60Hz 重绘风暴 & 闲置 rAF + 拆解预览 | 已完成 | `31ab33d` | `PreviewPanel` 2187→489 行、零 60Hz 父级重绘、闲置 0 rAF（`PreviewPanel.perf60hz.test.tsx` 通过） |
| WP-2.2 · 预览视觉保真与音频引擎升级 | 已完成 | `1381cbc` | 视频原生音轨、0–200% WebAudio 立体声/淡入淡出、串行缩略图、全图形与画布点选（`PreviewWP22.test.ts` 通过） |
| WP-2.3 · 时间线交互、历史精度与快捷键体系统一 | 已完成 | `1570c8e` | 响应式剪贴板、`historyStore.jumpTo` 修复、57 项快捷键与 J/K/L 变速、垂直滚动条与轨头直控（M2 全门禁 193 suites / 1514 passed） |
| WP-3.1 · 顶栏减负、监视器传输条、工作区预设与插件收编（D1） | 已完成 | `5f0542e` | `PreviewControls`（D1 唯一传输条）、`EditorHeader` ≤12 控件、`FileMediaMenu`、4 工作区预设与底栏插件收编通过 |
| WP-3.2 · 左栏统一素材中心（D5） | 已完成 | `eebdf92` | 左栏 4-Tab 保活、工作区筛选/排序/试听/拖拽上轴/旧库只读迁移区、`DubView` 修复与时间线 OS 拖放统一通过 |
| WP-3.3 · 右栏分标签可折叠属性检查器（D4 保留嵌套/EQ） | 已完成 | `9911f5d` | `PropertiesPanel` 2149→298 行、分标签可折叠检查器、`NumericField`、`Mixed` 多选与秒表打帧通过（严格保留 D4 嵌套/EQ 现状） |
| WP-3.4 · 全量回归验收、实机巡检与台账收口 | 已完成 | 本次提交 | `tsc --noEmit` 0 错误；`check:i18n` 3392 键 100% 对齐；全仓 **194/194 suites / 1521 passed (0 failed)**；`vite build` 绿灯（`en-BfBNYXbK.js` 独立异步 chunk 139.47 kB） |
