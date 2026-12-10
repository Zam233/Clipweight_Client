# ClipWright 前端未来演进规划（Future Plan · Frontend）

- **文档日期**：2026-12-03（**最近进度更新：2026-12-10 · R1–R4 全量收口**）
- **所属分支**：`doc/zam_future_plan`（进度跟踪分支：`ref/zam_harness_engine_refined`，前序分支 `ref/zam_mature_agent_workflow_refined` 见前端 PR [#30](https://github.com/Zam233/Clipweight_Client/pull/30) / 后端 PR [#35](https://github.com/Zam233/Clipwright_Enigine/pull/35)）
- **配套后端规划**：[Clipwright_Enigine · 后端未来演进规划（2026-12-03）](https://github.com/Zam233/Clipwright_Enigine/blob/doc/zam_future_plan/docs/future-plan-backend-2026-12-03.md)（合入后长期链接：[`main`](https://github.com/Zam233/Clipwright_Enigine/blob/main/docs/future-plan-backend-2026-12-03.md)）
- **规划目标**：承接首页/编辑器/Provider/插件/SSE 重构完成后的新基线，将 11 项未来计划拆解为前端侧的 **UX 交互设计、组件与 Store 架构、插件插槽体系（SlotRegistry v2）与后端契约对接清单**，按优先级分阶段落地。

---

## 一、全局优先级与当前进度总览（2026-12-10 更新）

> 与后端规划保持同一优先级口径。状态说明：`✅ 已完成` / `🟡 部分落地` / `❌ 未开始`。
> 截至 2026-12-10（M1–M4 + R1–R4 收口轮），**7 项前端侧规划项（#10 / #7 / #3 / #5 / #2 / #1 / #6）及后端 #12 前端双角色选模适配已全部收口完成**；当前剩余 **4 项未完成事项（#11 / #8 / #9 / #4）** 统一单列于文末 **§六**。

| 优先级 | 编号 | 计划项 | 当前状态 | 前端职责定位 | 已落地摘要（M1–M4 + R1–R4） | 建议里程碑 |
|---|---|---|---|---|---|---|
| **P0** | **#10** | 规划书细化（动画风格、配色、偏好字体、报价） | ✅ 已完成 | **前后端协同** | `ReviewPanel` 视觉总纲、WCAG 对比度实时校验、标题/字幕字体实时回退检测、`PlanReviewPanel` 单场 `style_override` 徽标与编辑器、`PATCH /plan` 保存与执行前报价条 | Phase 1 |
| **P0** | **#11** | 视频类型集合化（Skill + Tool + 风格指引，告别参数配置） | ❌ 未开始 | **前后端协同** | 尚未改造（依赖后端 Type Bundle API） | Phase 1 |
| **P0** | **#7** | Subagent 工具补齐与主 Agent ↔ Subagent 关系补齐 | ✅ 已完成 | 前端配合 | `TaskRuns` 血缘树（`parent_run_id`/`scene_id`）与配额/缺键明细、`CopilotSubagentTab` 谱系/配额/无截断全文与复活追问、`taskStore` 子会话索引 | Phase 1 |
| **P0** | **#3** | Harness 工作流调整与优化 | ✅ 已完成 | 前端配合 | `TaskFinishSummary` 按幕状态展示已完成/待续跑并一键触发续跑（`CopilotTaskRunTab` → `AgentPanel` 闭环）、批注回执 SSE、`BudgetBar` 预算条 | Phase 1 |
| **P1** | **#8** | 编辑器字幕批量编辑样式、文字 | ❌ 未开始 | **前端主导** | 尚未开发（高频剪辑生产力，下一阶段最优先前端项） | Phase 2 |
| **P1** | **#5** | 前端 Agent Copilot 效果与功能优化 | ✅ 已完成 | **前端主导** | 预览框选批注、`SceneTeamBoard`、`ComposerBar` `@scene/@clip/@track` 延迟补全与快捷起手式、工具折叠、多图上传、`DeliverySummaryCard`、窄栏防折行/审批跳链/亮色对比度精修 | Phase 2 |
| **P1** | **#2** | 需求 Agent 细化 & 场景级 Subagent 团队 | ✅ 已完成 | 前端协同 | `SceneTeamBoard`、时间轴 18px 幕色带、`TimelineDiffView` 按幕分组、单幕重跑 API、配合后端需求前置探测与跨幕素材去重 | Phase 2 |
| **P1** | **#1** | 字幕功能可插拔化 | ✅ 已完成 | **前后端协同** | `useSubtitleCapabilities` 能力驱动门禁、`FileMediaMenu`/`TextStyleSection`/`SubtitleToolsPage` 动态入口 + `503 capability_missing` 引导 + 插槽接入、`DubStep` 退役硬编码过渡兜底（不变量 #25） | Phase 2 |
| **P1** | **#6** | 各个 Agent 提示词体系优化 | ✅ 已完成 | 前端轻配合 | `PluginsPanel` 接入 `/api/plugin/prompt-symbols` 5 层覆盖来源链双语徽章与只读预览；`ProvidersPage` 同步补齐 #12 动画双角色选模 | Phase 2 |
| **P2** | **#9** | 前端各个位置都允许插件注入（全域插槽化） | ❌ 仅增 1 槽（15→16） | **前端主导** | 已新增 `preview.toolbar` 插槽，其余 20+ 全域插槽与高亮调试未开始 | Phase 3 |
| **P2** | **#4** | 动画效果升级 | 🟡 产物溯源已落地，渲染未升 | 前端协同 | `CopilotArtifactTab` 已支持 Stage A/B 产物标签与安全预览，`mgRenderer` 物理曲线/参数面板未开始 | Phase 3 |

---

## 二、P0 · 上游体验契约与信息架构升级（Phase 1）

### P0-1（#10）规划书细化：视觉/动效/配色/字体可视化审阅与微调

#### 现状与痛点
- 当前 [PlanReviewPanel.tsx](../src/features/plan/PlanReviewPanel.tsx) 与 `AgentPanel` 里的 `PlanCard` 以纯 Markdown + 基础场景表为主，用户在确认实施前**看不出成片会是什么配色、什么字体、什么动效风格**，只能等出片后返工。

#### 前端细化方案
1. **规划书视觉设计总纲卡片（`VisualDirectionCard`）**：
   - 在规划书卡片与全屏 `ReviewPanel` 顶部新增结构化视觉规范面板：
     - **配色板预览**：直观色块展示 `primary / secondary / accent / surface / caption` 配色组合及 WCAG 对比度提示；
     - **偏好字体预览**：直接用对应字体渲染样例标题与字幕预览条（缺失本机字体时显式标注回退字体）；
     - **动画风格标签**：展示动效流派、节奏强度与转场风格，支持一键查看示例说明；
     - **单场覆盖徽标**：分场列表中若某场有独立风格覆盖（`scene.style_override`），展示紧凑差异角标。
2. **确认前交互式轻量微调**：
   - 允许用户在审阅规划书时直接切换配色预设、更换偏好字体或调整动效强度，通过 `PATCH /api/requirements/{sid}/plan/visual-direction` 实时写回权威规划书，无需退回多轮文字对话反复描述。
3. **不变量守卫**：所有模型产出的配色/字体/风格字段统一过 `asText()` 渲染边界（不变量 #13），严禁把未校验字符串拼进 `dangerouslySetInnerHTML` 或不安全样式。

---

### P0-2（#11）视频类型集合化：重塑类型展示与制作器

#### 现状与痛点
- 当前 [TypesPage.tsx](../src/pages/admin/TypesPage.tsx)、[TypeDetailPage.tsx](../src/pages/admin/TypeDetailPage.tsx)、[TypeSpecEditor.tsx](../src/features/settings/TypeSpecEditor.tsx) 及 [CreatePage.tsx](../src/pages/CreatePage.tsx) 的视频类型展示仍带有大量底层数值参数表单，普通创作者看不懂也不敢改。

#### 前端细化方案
1. **类型详情与制作器改版（Type Bundle 视角）**：
   - 将「参数表」升级为三块清晰的集合视图：
     1. **预置技能集（Skills）**：展示该类型自带的技能芯片与触发职责，支持勾选增删；
     2. **语义能力与工具面（Capabilities）**：展示所需能力及当前是否已有插件提供（缺能力时给出跳转 `/plugins` 的快捷入口）；
     3. **风格指引与默认视觉令牌（Style Guide）**：结构化编辑叙事骨架、节奏指引、默认配色/字体/动效偏好。
2. **创作台（`/create`）选型体验升级**：
   - 选择视频类型时，在右侧启动摘要中清晰预告「本类型将启用哪些技能、默认视觉风格与动效倾向」，让创作者一眼看懂不同视频类型的真实差异。
3. **旧参数折叠兼容**：若后端仍返回历史兼容参数，收入折叠「旧版兼容参数（只读/已弃用）」区，避免干扰主流程。

---

### P0-3（#7 & #3 前端配合）Subagent 血缘、预算配额与收口可视化

1. **父子血缘与并发拓扑展示**：扩展 [TaskRuns.tsx](../src/features/task/TaskRuns.tsx) 与 [CopilotSubagentTab.tsx](../src/features/copilot/CopilotSubagentTab.tsx)，支持按 `parent_run_id` / `scene_id` 树状缩进展示主 ↔ 子 Agent 派发关系、各自配额消耗（轮次/工具数/金额）与单条 `needs[]` 缺键提示。
2. **分场收口与断点续跑提示**：扩展 [TaskFinishSummary.tsx](../src/features/task/TaskFinishSummary.tsx)，在 `capped` 或中断收口时按场景列出「已完成场景 / 待续跑场景」，点击「继续制作未完成部分」直接预填上下文续跑。

---

## 三、P1 · 剪辑生产力、Copilot 跃迁与字幕插件化（Phase 2）

### P1-1（#8）编辑器字幕批量编辑样式与文字（前端核心生产力）

#### 现状痛点
- 当前 [BatchEditSection.tsx](../src/features/properties/sections/BatchEditSection.tsx) 多选片段时仅支持 `speed`、`volume`、`opacity` 和时间平移，**完全不支持批量编辑字幕样式（字体/字号/颜色/描边/阴影/位置）**；
- 字幕文字只能逐条在时间轴上点击每个 `caption` 片段修改，长视频动辄上百条字幕，修改错别字、统一换行或调整全局字幕样式极其耗时。

#### 前端细化方案
1. **字幕批量样式编辑（增强 `BatchEditSection` + `TextStyleSection`）**：
   - 当多选片段全部（或筛选）为 `caption` / `text` 时，在属性检查器呈现完整的**批量样式区**（支持 `Mixed` 混合值占位，与 `BatchEditSection` 一致）：
     - 字体、字号、字重、主色、背景色、描边宽度与颜色、投影与发光、对齐方式、垂直安全位置（Y 偏移）；
     - 新增**「应用到整条字幕轨」**与**「同步规划书偏好样式（#10）」**一键操作，单次写入 `historyStore`（支持一次 `Ctrl+Z` 整批撤销）。
   - 同步补齐 [clipAttributeClipboard.ts](../src/features/properties/clipAttributeClipboard.ts) 对字幕样式属性的「复制样式 → 批量粘贴样式」。
2. **表格式「字幕批量文本编辑器」（`SubtitleBatchPanel`）**：
   - 在编辑器左栏或底栏新增专用的字幕列表工作台（与时间轴双向联动选中 + 播放头同步跳转）：
     - **行内快捷编辑**：虚拟滚动表格（`@tanstack/react-virtual`）列出全部字幕的序号、入点/出点、时长、字数、文本内容，支持 `Tab / Enter` 连续逐句校对；
     - **查找与批量替换**：支持普通文本与正则查找替换（全轨或选中范围），修改前预览命中条数；
     - **结构整理工具**：一键合并相邻短句、按字数上限智能拆行、批量清除/规整标点、全体时间戳整体偏移（±ms）；
     - **样式预设模板**：保存/复用常用字幕样式预设（如「知识区主字幕」「重点黄字高亮」「双语副字幕」）。

#### 关键落点与验收
- 落点：`src/features/properties/sections/BatchEditSection.tsx`、`src/features/subtitles/SubtitleBatchPanel.tsx`（新建）、`src/features/subtitles/batchOps.ts`（纯函数 + 单测）、`src/stores/timelineStore.ts`（批量更新单次入历史栈）。
- 验收：200 条字幕下批量改样式 / 查找替换耗时 < 100ms，支持单步 `Ctrl+Z` 完整回滚，且实时反映到预览画布与 SRT/ASS 导出。

---

### P1-2（#5 & #2 前端核心）Agent Copilot 体验升级与场景级 Subagent 团队视图

#### 现状基础
- 已完成全桌面端统一右侧单栏双 Tab（「属性 / AI 副驾驶」）、统一会话时间线、60 tok/s 高频流 rAF 合批与 O(1) 徽标索引、全局流健康态露出。

#### 前端细化方案
1. **场景级 Subagent 团队协作矩阵（`SceneTeamBoard`，承接 #2）**：
   - 当任务进入多场景并发制作时，在 Copilot 顶部与「轨迹」面板提供紧凑的**场景团队进度条 / 矩阵卡片**（例如 `场景 1 ✓ · 场景 2 制作中 · 场景 3 排队 · 场景 4 需确认`）；
   - 点击任意场景卡即可**钻取查看该 Scene Subagent 的独立思考、工具调用、产出片段预览**，支持针对单场执行「追问修订 / 单独重跑 / 定位到时间轴对应时段」。
2. **Copilot 交互与信息密度精修（#5）**：
   - **快捷上下文引用**：在 [ComposerBar.tsx](../src/features/agent/ComposerBar.tsx) 支持 `@场景3` / `@片段` / `@字幕轨` 显式引用上下文，减少自然语言歧义；
   - **流式思考与工具调用折叠分组**：连续多步同类工具调用自动折叠为「已完成 6 项素材检索（点击展开）」摘要组，避免长对话被碎工具行刷屏，同时保留完整排查入口；
   - **操作反馈与视觉精修**：补齐本次巡检发现的亮色主题主/危险按钮对比度、轨迹视图切换条窄栏 `whitespace-nowrap` 防折行、以及审批/提问卡片在折叠态下的精准角标跳转；
   - **快捷指令与模板**：空态与输入栏提供上下文感知的快捷建议（如「优化前 5 秒留存」「统一全片字幕风格」「补一段数据对比动效」）。
3. **保持 60 tok/s 性能红线**：所有新增场景矩阵与折叠分组状态均走增量索引与按场景局部订阅，守住 `useEditorAiBadge.perf.test.tsx` 的 0 额外重绘基线。

#### 关键落点与验收
- 落点：`src/features/copilot/SceneTeamBoard.tsx`（新建）、`src/features/copilot/CopilotTaskRunTab.tsx`、`src/features/sessionTimeline/SessionTimeline.tsx`、`src/features/agent/ComposerBar.tsx`、`src/stores/taskStore.ts`。
- 验收：多场景并发运行时界面不卡顿、可单场钻取与一键重跑、全套 SSE 与性能基准单测全绿。

---

### P1-3（#1 前端核心）字幕功能可插拔化

#### 现状与痛点
- 当前字幕导入/导出/转写入口硬编码在 [EditorToolbar.tsx](../src/features/timeline/components/EditorToolbar.tsx)（`FileMediaMenu`）、[SubtitleToolsPage.tsx](../src/pages/admin/SubtitleToolsPage.tsx) 与 `CreatePage` 中，新增第三方字幕能力（如双语翻译、智能校对、动态卡拉 OK 样式）必须改前端宿主代码。

#### 前端细化方案
1. **能力驱动的字幕入口**：
   - 前端通过 `/api/plugin/capabilities` 探测可用字幕能力（`subtitle_transcribe` / `subtitle_translate` / `subtitle_style` / `subtitle_export`），所有字幕按钮与操作菜单按能力动态呈现；
   - 能力未安装或被禁用时，优雅降级为可读引导（「未启用语音转写插件 → 前往插件市场/管理页启用」），不出现点击后 404/500 的死按钮。
2. **字幕专属插件插槽**：
   - 在 `SubtitleBatchPanel` 工具栏与 `TextStyleSection` / `FileMediaMenu` 字幕分区接入声明式 `<Slot />`，允许第三方字幕插件注入「一键双语翻译」「智能断句」「花字模板」等操作入口（遵循不变量 #25：文件上传与时间线写回仍由宿主受控执行，插件不直碰工作区路径与凭据）。
3. **对齐 `create.dub` 收尾（不变量 #25）**：在验证通过后按既定计划清理 `CreatePage` 03 配音与字幕步骤的过渡期内置兜底块，彻底实现「入口归插件」。

---

### P1-4（#6 前端轻配合）提示词体系可观测性

- 在插件工作台及管理端增强提示词符号面板（`/api/plugin/prompt-symbols`）：清晰展示每个 Agent 提示词当前的**四层叠加来源链**（`prompts.py` → Type Bundle → Persona → 插件覆盖）以及 `wired=true/false` 真实生效状态，便于排查提示词调优效果。

---

## 四、P2 · 全域插件注入与新一代动画预览（Phase 3）

### P2-1（#9）前端各个位置都允许插件注入（SlotRegistry v2 全域插槽化）

#### 现状盘点
- 当前 [slots.ts](../src/features/plugins/slots.ts) 冻结了 **15 个插槽**：`nav.primary`、`nav.settings`、`page`、`editor.left-panel`、`editor.right-panel`、`editor.bottom-panel`、`editor.toolbar`、`timeline.tool`、`timeline.context-menu`、`props.section`、`export.preset`、`settings.section`、`create.dub`、`app.overlay`、`shortcut`。
- 仍有多个高频页面与局部交互区尚未开放插件注入。

#### SlotRegistry v2 扩容清单（走正式契约评审）

| 页面 / 区域 | 新增 Slot 名称 | 注入形态 | 可用上下文（`SlotVisibilityContext`） |
|---|---|---|---|
| **首页总控台** | `home.cards` / `home.quick-actions` | 卡片 / 快捷入口 | `backendOnline` |
| **创作向导 (`/create`)** | `create.step` / `create.script-actions` / `create.materials` / `create.summary` | 步骤内容 / 工具按钮（对齐 `create.dub`） | `videoMode`, `hasScript`, `categoryId` |
| **项目列表 (`/projects`)** | `projects.toolbar` / `projects.card-action` | 按钮 / 卡片菜单项 | `projectId`, `projectStatus` |
| **编辑器监视器** | `preview.toolbar` / `preview.overlay-widget` | 监视器控制条按钮 / 只读诊断浮层 | `playing`, `hasSelection`, `clipKind`, `timeSec` |
| **编辑器时间轴** | `timeline.track-header` / `timeline.clip-badge` / `timeline.ruler-menu` | 轨道头按钮 / 片段角标 / 标尺菜单 | `trackKind`, `clipKind`, `hasSelection`, `locked` |
| **编辑器 AI 副驾驶** | `copilot.header` / `copilot.composer-action` / `copilot.message-action` / `copilot.tab` | 顶栏按钮 / 输入栏快捷动作 / 消息操作 / 扩展标签页 | `sessionStatus`, `taskStatus`, `hasActiveTask` |
| **字幕批量工作台** | `subtitle.toolbar` / `subtitle.style-preset` | 批量字幕工具 / 样式预设 | `selectedCaptionCount`, `hasCaptions` |
| **导出页 (`/export`)** | `export.section` / `export.post-action` | 导出参数分区 / 导出后动作（如自动发布/归档） | `exportFormat`, `exportStatus` |
| **全局状态栏 & 命令面板** | `statusbar.item` / `command.palette` | 紧凑状态胶囊 / `Ctrl+K` 命令条目 | `route`, `hasTimeline`, `backendOnline` |

#### 安全与工程护栏（绝不妥协）
1. **声明式优先 + 沙箱隔离**：所有新插槽继续复用 [PluginLayoutRenderer.tsx](../src/features/plugins/PluginLayoutRenderer.tsx)（白名单控件 + `SlotIcon` 白名单 + `evalVisibleWhen` 零 `eval`）与 [PluginBundleFrame.tsx](../src/features/plugins/PluginBundleFrame.tsx)（`sandbox="allow-scripts"` 受限 iframe），**严禁任何插件向主文档注入原始 HTML/JS**。
2. **宿主受控数据通道**：扩展 `Slot.optionSources` 与受控宿主动作回调（如 `insertClip` / `updateCaptions` / `openTab` / `sendCopilotPrompt`），插件只能声明意图与参数，由宿主校验权限后统一执行并入撤销栈。
3. **可观测与零崩盘**：每个 `<Slot />` 强制包裹在轻量错误边界内；在插件抽屉「贡献与影响」与开发者模式下提供「高亮显示所有插件注入点」开关，方便排查「哪个按钮来自哪个插件」。

---

### P2-2（#4 前端协同）动画效果升级与高保真预览

1. **预览渲染引擎升级（[mgRenderer.ts](../src/features/preview/mgRenderer.ts) & `motionSpecOverlay`）**：
   - 对齐后端新增的物理缓动曲线（spring / overshoot / stagger）、逐词动态文字、动态数据图表与高级转场，在 Canvas/DOM 安全层实现高保真近似预览（仍严禁执行 `metadata.mg_html` 或外链图片，遵守不变量 #22）；
   - 升级 `mgFidelity.ts` 差异检测报告：在「近似预览 · N 处差异」弹窗中逐项说明差异原因并提供「一键触发后端单场高清预览渲染」入口。
2. **动效与风格参数面板升级**：
   - 在 [MgSpecSection.tsx](../src/features/properties/sections/MgSpecSection.tsx) 与 [MotionSpecSection.tsx](../src/features/properties/sections/MotionSpecSection.tsx) 中增加可视化配色/字体一键跟随规划书令牌、动效强度滑块、缓动曲线图示预览，降低用户手调复杂 JSON 的门槛。

---

## 五、分阶段实施节奏与门禁标准

| 阶段 | 包含计划项 | 前端核心交付 | 必过门禁 |
|---|---|---|---|
| **Phase 1（P0）** | #10, #11, #7(配合), #3(配合) | 规划书 `VisualDirectionCard` 审阅与微调；Type Bundle 展示与制作器改造；Subagent 血缘与分场收口展示 | `typecheck` + `check:i18n` + 全仓单测 + `vite build` |
| **Phase 2（P1）** | #8, #5, #2(配合), #1, #6(配合) | 字幕批量样式编辑 + 虚拟化批量文本编辑器；Copilot `SceneTeamBoard` 场景团队矩阵与 `@引用`；字幕入口插件化与能力降级态 | 同上 + 200 条字幕批量编辑/回滚单测 + `useEditorAiBadge.perf.test.tsx` 0 额外重绘 |
| **Phase 3（P2）** | #9, #4(配合) | SlotRegistry v2 全域插槽接入 + 开发者模式插槽高亮；升级 `mgRenderer` 物理曲线/图表预览与动效参数面板 | 同上 + 全插槽安全沙箱与 `visibleWhen` 回归单测 + 暗/亮双主题多视口巡检 |

**全程必须守住的前端不变量（见 `AGENTS.md`）**：
- 不变量 #10/#15/#17：SSE-only、按 `taskId` 原子切源、单共享流引用计数；
- 不变量 #13：所有后端/模型/插件展示字段必须过 `asText` / `textList`；
- 不变量 #22：预览单一绝对时钟、解码池 ≤2 路、MG 仅消费结构化 `mg_def`；
- 不变量 #25/#26：插件声明式原语与白名单数据源，契约来自后端运行期接口；
- 100% i18n 对齐：所有新增 UI 文案必须同步补齐 `src/locales/zh.json` 与 `src/locales/en.json` 并通过 `npm run check:i18n`。

---

## 六、未完成事项清单（单列汇总 · 2026-12-10 R1–R4 收口后）

> 截至 2026-12-10，此前主干已落地的全部收口项（**#10 / #7 / #3 / #5 / #2 / #1 / #6** 及后端 **#12** 双角色选模前端适配）已在分支 `ref/zam_harness_engine_refined` 全部完成并验收通过。
> 以下仅保留当前**尚未完成**的 **4 项**前端事项，便于下一阶段直接排期推进。

### 尚未完成的功能模块（按优先级）

1. **【P0 · #11】视频类型集合化 UI 改版**（依赖后端 Type Bundle API）
   - `TypesPage` / `TypeDetailPage` / `TypeSpecEditor` 从旧参数表改造为「预置技能集 + 语义能力/工具面 + 风格指引与默认视觉令牌」三块集合视图，旧数值参数收入折叠兼容区；
   - `CreatePage` 选型摘要预告所选类型启用的技能、默认视觉风格与动效倾向。
2. **【P1 · #8】编辑器字幕批量编辑样式与文字（前端主导，可独立先行）**
   - `BatchEditSection` 支持多选 `caption/text` 批量修改字体/字号/配色/描边/阴影/位置（含 `Mixed` 占位、「应用到整条字幕轨」、「同步规划书偏好样式」、单次入撤销栈 `Ctrl+Z` 回滚）；
   - `clipAttributeClipboard` 补齐字幕样式复制与批量粘贴；
   - 新建虚拟滚动表格工作台 `SubtitleBatchPanel`：行内连续校对、普通/正则查找替换预览、合并短句/智能拆行/清标点/整体时间偏移、常用样式预设模板，并在该工作台工具栏同步挂接字幕插件插槽。
3. **【P2 · #9】前端全域插件注入（SlotRegistry v2）**
   - 当前仅扩容 1 个 `preview.toolbar`（15 → 16）；其余 20+ 高频位置待走契约评审并接入（首页卡片、创作向导各步骤、项目列表、监视器只读叠层、时间轴轨道头/片段角标/标尺菜单、Copilot 顶栏/输入栏/消息操作/扩展标签、字幕批量工作台、导出页、全局状态栏与命令面板）；
   - 补齐宿主受控写动作回调与开发者模式「高亮所有插件注入点」调试开关。
4. **【P2 · #4】动画效果高保真预览与参数面板升级**
   - 升级 `mgRenderer.ts` / `motionSpecOverlay` 支持物理缓动曲线（spring / overshoot / stagger）、逐词动态文字与动态数据图表安全近似预览；
   - `mgFidelity` 差异弹窗提供「一键触发后端单场高清预览渲染」入口；
   - `MgSpecSection` / `MotionSpecSection` 增加一键跟随规划书令牌、动效强度滑块与缓动曲线图示预览。

### 归档：R1–R4 已收口完成项（2026-12-10）

- ✅ **#10**：`ReviewPanel` WCAG 对比度实时校验 + 标题/字幕字体实时回退检测、`PlanReviewPanel` 单场 `style_override` 徽标与编辑器（含 `EditorLayout` 无 `plan` 兜底装配）。
- ✅ **#7 & #3**：`TaskRuns` 血缘树/配额/缺键视图、`CopilotSubagentTab` 谱系与配额展示、`TaskFinishSummary` 分幕已完成/待续跑状态与一键续跑闭环（`CopilotTaskRunTab` → `AgentPanel`）。
- ✅ **#5 & #2**：`ComposerBar` `@scene/@clip/@track` 延迟补全 + 快捷起手式（含非流式回退路径 `context_refs` 透传）、亮色主题对比度、`CopilotTaskRunTab` 窄栏防折行与审批跳链。
- ✅ **#1**：`useSubtitleCapabilities` 能力探测门禁、`FileMediaMenu`/`TextStyleSection`/`SubtitleToolsPage` 动态门禁 + `503 capability_missing` 引导 + 插件插槽、`DubStep` 退役过渡期硬编码表单（不变量 #25）。
- ✅ **#6 & #12（前端适配）**：`PluginsPanel` 5 层提示词来源链双语徽章与只读预览；`ProvidersPage` 补齐 `animation_planner` / `animation_codegen` 双角色选模。
