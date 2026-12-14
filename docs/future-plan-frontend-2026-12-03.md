# ClipWright 前端未来演进规划（Future Plan · Frontend）

- **文档日期**：2026-12-03（**最近进度更新：2026-12-14 · 全量对账：字幕生产 S3/S4 收口 → #16 / #8 完成；剩余 10 项待推进；#13 需求补强：纯口播视频自动剪成片（Harness 主导）**；本次对账分支：`feat/zam_full_harness_capability`）
- **所属分支**：`doc/zam_future_plan`（进度跟踪分支：`ref/zam_harness_engine_refined`，前序分支 `ref/zam_mature_agent_workflow_refined` 见前端 PR [#30](https://github.com/Zam233/Clipweight_Client/pull/30) / 后端 PR [#35](https://github.com/Zam233/Clipwright_Enigine/pull/35)）
- **配套后端规划**：[Clipwright_Enigine · 后端未来演进规划（2026-12-03）](https://github.com/Zam233/Clipwright_Enigine/blob/doc/zam_future_plan/docs/future-plan-backend-2026-12-03.md)（合入后长期链接：[`main`](https://github.com/Zam233/Clipwright_Enigine/blob/main/docs/future-plan-backend-2026-12-03.md)）
- **规划目标**：承接首页/编辑器/Provider/插件/SSE 重构完成后的新基线，将 11 项未来计划拆解为前端侧的 **UX 交互设计、组件与 Store 架构、插件插槽体系（SlotRegistry v2）与后端契约对接清单**，按优先级分阶段落地。

---

## 一、全局优先级与当前进度总览（2026-12-14 对账更新）

> 与后端规划保持同一优先级口径。状态说明：`✅ 已完成` / `🟡 部分落地` / `❌ 未开始`。
> 截至 2026-12-14 对账（代码核验，非仅凭历史勾选）：**已收口完成 10 项**（此前 R1–R4 的 #10 / #7 / #3 / #5 / #2 / #1 / #6、后端 #12 前端适配，加上字幕生产 S3/S4 的 **#16 / #8**）；当前 **10 项待推进**（6 项未开始 + 4 项部分落地），统一单列于文末 **§六**。
> 对账依据：前端 `feat/zam_full_harness_capability` 分支 `b01888c`（含字幕生产 S3/S4）与后端 `feat/zam_subtitle_production` 分支 `f13bc25` 的实际代码；`npx vitest run src/features/subtitles`（29 passed）与 `python -m pytest tests/test_subtitle_production_s1_s2.py -q`（8 passed）通过。

| 优先级 | 编号 | 计划项 | 当前状态 | 前端职责定位 | 已落地摘要 / 演进方向 | 建议里程碑 |
|---|---|---|---|---|---|---|
| **P0** | **#10** | 规划书细化（动画风格、配色、偏好字体、报价） | ✅ 已完成 | **前后端协同** | `ReviewPanel` 视觉总纲、WCAG 对比度实时校验、标题/字幕字体实时回退检测、`PlanReviewPanel` 单场 `style_override` 徽标与编辑器、`PATCH /plan` 保存与执行前报价条 | Phase 1 |
| **P0** | **#11** | 视频类型六元组合化（工具 + Skill + 素材库 + 视频/动画风格 + 提示词，彻底铲除量化参数） | ❌ 未开始 | **前后端协同** | 彻底移除数值量化表单，重构为六元组合编辑器（依赖后端 Type Bundle v2 API）。对账：`TypeDetailPage` 仍为 `shot_params` 数值表单，后端 `category_spec.py` 仍为 `ParamRule`/`PromptBundle` 旧结构 | Phase 1 |
| **P0** | **#13** | 真正 Harness 化创作入口（素材自动识别 + 主输入框复合内容 + 下置素材库/TTS插件/类型 + 纯口播视频自动剪成片） | ❌ 未开始 | **前后端协同** | 上传图/视/音/口播/口播原片自动识别回显；主输入框承接画面规划与口播稿；素材库、TTS 配音（前端提供接口、插件贡献 UI）、视频类型统一下置于主输入框下方；**新增**：纯口播原视频经 Harness Agent 主导剪辑决策（静音/口误/重说/停顿剔除与跳剪、原声保留、字幕时间重映射）自动剪成成片（禁止硬编码/固定链路，判断交模型、执行交插件能力、编排由主 Agent 自主决策）。对账：尚未实现（`CreatePage` 仍为分步向导，上传仅接收音频用于配音） | Phase 1 |
| **P0** | **#14** | Persona 六元组合化（彻底铲除量化参数）+ ChatForge 重构 | ❌ 未开始 | **前后端协同** | Persona 同源六元组合；ChatForge 支持对话 + 文档输入，由 LLM 自动生成/选择 Skill 并联动多选素材库/视频风格/动画风格/提示词 | Phase 1 |
| **P0** | **#15** | 新版《创作规划书》重构 + HTML 框架 / 可切换 CSS 视觉风格预览 | ❌ 未开始 | **前后端协同** | 左侧大纲（概览+分幕跳转）、基础要求、HTML 固定骨架 + 切换 CSS 实时预览视觉风格（含 16:9/9:16 与「+创建我的风格」）、可编辑分镜表（拆镜/并镜/换 MG/选材） | Phase 1 |
| **P0** | **#17** | 需求 Agent × 多结构 Agent 并行分幕规划并合入分镜表 | ❌ 未开始 | 前端协同 | 展示多结构 Agent 按幕并行规划分镜进度，合入后实时点亮新版规划书分幕大纲与分镜表 | Phase 1 |
| **P0** | **#7** | Subagent 工具补齐与主 Agent ↔ Subagent 关系补齐 | ✅ 已完成 | 前端配合 | `TaskRuns` 血缘树（`parent_run_id`/`scene_id`）与配额/缺键明细、`CopilotSubagentTab` 谱系/配额/无截断全文与复活追问、`taskStore` 子会话索引 | Phase 1 |
| **P0** | **#3** | Harness 工作流调整与优化 | ✅ 已完成 | 前端配合 | `TaskFinishSummary` 按幕状态展示已完成/待续跑并一键触发续跑（`CopilotTaskRunTab` → `AgentPanel` 闭环）、批注回执 SSE、`BudgetBar` 预算条 | Phase 1 |
| **P1** | **#16** | 规划书内嵌字幕与章节可视化设置 | ✅ 已完成 | **前后端协同** | `SubtitleChapterSettingsPanel`（规划书/编辑器共用）已接入 `ReviewPanel` 与编辑器「字幕」Tab：左侧实时预览（字幕/双语/关键词/逐字/章节，支持放大）、右侧完整字幕+章节控件与 WCAG/字体回退提示；后端 `SubtitleProductionConfig`/`ChapterProductionConfig` + 惰性生成永久留存 + ASS 渲染。对账：S3/S4 已落地（预览暂叠加 `visual_direction` 背景色，完整 CSS 主题待 #15） | Phase 2 |
| **P1** | **#19** | 主页面与副驾驶就近动态切换 Provider / 模型 / Reasoning Effort | 🟡 部分落地 | **前端主导** | 对账：副驾驶 `ComposerBar` 已有 Reasoning Effort 下拉（`reasoningEffort` → proceed `reasoning_effort`）；**尚无** Provider/模型就近切换，主创作入口无选择器，后端无会话级 provider/model 覆写接口 | Phase 2 |
| **P1** | **#20** | 编辑器状态栏实时运行遥测（Steps / Tokens / 平均 Token 速度） | ❌ 未开始 | **前端主导** | 编辑器底部 `StatusBar` 实时展示当前任务步数（steps）、累计 token 与平均速度（tok/s），严守 60 tok/s 零额外重绘红线。对账：`StatusBar` 仅有运行态/流健康/时间码，无 steps/tokens/tok/s；后端无 `tokens_per_sec` 遥测事件 | Phase 2 |
| **P1** | **#18** | Material / 需求 Agent 联网与 Headless Chrome 浏览器截图插件 | 🟡 部分落地 | 前端配合 | 素材来源卡片支持展示网页/截图溯源（URL/截图时间），Copilot 轨迹展示结构化浏览器操作与截屏缩略图。对账：后端已有 `web_search`/`web_fetch` 内置工具（`structure` 角色可选 web_search，`research` 角色可选 web_search+web_fetch；`material` 尚未开放，`requirements` 未接）；`plugins/headless_chrome` 仅服务动画渲染，**无** `browser_snapshot/act/screenshot` 插件与前端溯源/截屏预览 | Phase 2 |
| **P1** | **#8** | 编辑器字幕批量编辑样式、文字 | ✅ 已完成 | **前端主导** | `SubtitleStudioPanel`（虚拟滚动表格 + 导入导出 + 校对 Diff + 查找替换 + 合并/偏移 + 重切/重新对齐）、`BatchEditSection` 字幕批量样式（Mixed/整轨应用/跟随全局/剪贴板）、`batchOps` 纯函数与单次撤销；后端 `/subtitles/batch` 等接口已落地（S1–S4 测试通过） | Phase 2 |
| **P1** | **#5** | 前端 Agent Copilot 效果与功能优化 | ✅ 已完成 | **前端主导** | 预览框选批注、`SceneTeamBoard`、`ComposerBar` `@scene/@clip/@track` 延迟补全与快捷起手式、工具折叠、多图上传、`DeliverySummaryCard`、窄栏防折行/审批跳链/亮色对比度精修 | Phase 2 |
| **P1** | **#2** | 需求 Agent 细化 & 场景级 Subagent 团队 | ✅ 已完成 | 前端协同 | `SceneTeamBoard`、时间轴 18px 幕色带、`TimelineDiffView` 按幕分组、单幕重跑 API、配合后端需求前置探测与跨幕素材去重 | Phase 2 |
| **P1** | **#1** | 字幕功能可插拔化 | ✅ 已完成 | **前后端协同** | `useSubtitleCapabilities` 能力驱动门禁、`FileMediaMenu`/`TextStyleSection` 动态入口 + `503 capability_missing` 引导 + 插槽接入、`DubStep` 退役硬编码过渡兜底（不变量 #25）；原独立 `SubtitleToolsPage` 已在 S4 退场，入口收口到编辑器字幕工作台 | Phase 2 |
| **P1** | **#6** | 各个 Agent 提示词体系优化 | ✅ 已完成 | 前端轻配合 | `PluginsPanel` 接入 `/api/plugin/prompt-symbols` 5 层覆盖来源链双语徽章与只读预览；`ProvidersPage` 同步补齐 #12 动画双角色选模 | Phase 2 |
| **P2** | **#9** | 前端各个位置都允许插件注入（全域插槽化） | 🟡 仅增 2 槽（15→17） | **前端主导** | 对账：已新增 `preview.toolbar` 与 `subtitle.toolbar`（`SLOT_NAMES` 现 17 个），其余 20+ 全域插槽与开发者模式「高亮所有插件注入点」仍未开始 | Phase 3 |
| **P2** | **#4** | 动画效果专项升级（动效、布局与 CSS 风格统合） | 🟡 部分落地 | 前端协同 | 对账：`MotionSpecSection` 已支持 spring/cubic-bezier/steps 参数表单与贝塞尔预设，`mgRenderer` 已映射 linear/ease/back-out/elastic/bounce 曲线；但无 spring/stagger 物理预览、无 CSS 视觉主题联动（依赖 #15）、`mgFidelity` 无「一键后端高清预览渲染」 | Phase 3 |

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
- 当前 [slots.ts](../src/features/plugins/slots.ts) 冻结了 **17 个插槽**：`nav.primary`、`nav.settings`、`page`、`editor.left-panel`、`editor.right-panel`、`editor.bottom-panel`、`editor.toolbar`、`timeline.tool`、`timeline.context-menu`、`props.section`、`export.preset`、`settings.section`、`create.dub`、`preview.toolbar`、`subtitle.toolbar`、`app.overlay`、`shortcut`（2026-12-14 对账更新：已新增 `preview.toolbar` 与 `subtitle.toolbar`）。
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

## 六、未完成事项清单（单列汇总 · 2026-12-14 对账更新）

> 截至 2026-12-14，已完成 10 项（此前 R1–R4 的 **#10 / #7 / #3 / #5 / #2 / #1 / #6** 及后端 **#12** 双角色选模前端适配，加上字幕生产 S3/S4 的 **#16 / #8**）。
> 以下列出当前**全部 10 项待推进的前端事项**（6 项未开始 + 4 项部分落地），按优先级分块排期。

### A. P0 · 核心架构与创作体验重构（5 项）

1. **【P0 · #13】真正的 Harness 化创作入口重构（🟡 部分落地 · 首版实现 2026-12-14）**（PRD：[harness-creation-entry-prd-2026-12-14.md](./harness-creation-entry-prd-2026-12-14.md)；Coding Plan：[harness-creation-entry-coding-plan-2026-12-14.md](./harness-creation-entry-coding-plan-2026-12-14.md)）
   - **首版已落地（2026-12-14）**：新 `/create` Harness 入口（主输入框复合内容、多模态上传自动识别回显、下置素材库/视频类型/TTS Slot 配置栏；旧向导保留 `/create-legacy`）；后端素材识别服务 + 上传/识别 API/事件 + 复合输入模型解构；口播剪辑决策 `SpeechEditPlan` 契约、`speech_edit_apply` 插件能力（源内裁切/原声同步/字幕重映射/幂等 `dry_run`）、任务计划审阅 API 与前端 `SpeechEditPlanPanel`；主 Agent 提示词改为自主编排（移除固定阶段序列）并加自主守门测试。
   - **多模态素材自动识别回显**：用户上传图片、视频、音乐、口播音频、**纯口播原片视频**后，前端自动调用识别结果并以结构化标签/摘要回显（画面描述、分辨率、时长、BPM/情绪、口播转写片段），无需人工二次填表；
   - **主输入框复合内容承接**：主输入框直接支持混合输入画面规划、口播稿、选材约束、禁区规则与制作指令，由后端自动解构；
   - **核心配置收敛至主输入框正下方**：将 **素材库（多选）**、**TTS 配音（前端提供受控 Slot/协议接口，由配音插件贡献前端 UI 能力，宿主不写死厂商）**、**视频类型** 统一紧凑排布于主输入框下方，取代冗长的多步表单；
   - **纯口播视频自动剪成片（Harness 主导，禁止硬编码 / 纯链路实现）**：
     - **输入与识别**：上传单段带口播语音的原视频即可作为创作入口（无需另交文稿、无需 TTS 配音）；经由插件语义能力提供视频音轨抽取、ASR 转写与词级时间戳、静音/停顿检测、镜头/场景切点检测等识别结果，并以转写稿、口播结构与素材信息结构化回显（识别能力可替换/接管，遵守不变量 #11/#12/#19）；
     - **Agent 主导剪辑决策（Harness 负责判断）**：主 Agent 在 agent 循环中结合识别结果、用户指令与创作规划，经模型判断生成 **口播剪辑决策（EDL）**：逐句/逐段保留或删除（静音、停顿、口误、重说、口水词、重复句、跑题），并决定保留段落的顺序/拆分/合并与可选叠加（B-roll、字幕、花字、章节）；**判断必须交给模型**，不得在入口/管线中写死固定规则（如固定静音阈值）作为主路径；离线启发式只能作为插件内明确的降级回退并标注来源；
     - **能力执行落时间线**：主 Agent 通过语义能力调用（工具名由 `capabilities.py` 在调用时刻解析、插件声明 `supported_agents` 与 `capability`，不写死工具名或具体能力名）把 EDL 落到 `Timeline`：按保留片段对原视频视频轨与原声音频轨同步源内裁切、删除段形成跳剪、剪切点对齐语句边界、字幕按保留语音时间重映射对齐、音画保持同步；支持修改 EDL 后重放/重算；
     - **Harness 编排自主决策，禁止硬编码编排**：主 Agent 在 agent 循环中**根据用户需求、任务上下文/黑板与当前可用能力**自主决定下一步——是否派生子 Agent、派发哪些/多少个、调用哪些工具与能力、并发/串行/重试/收口顺序全部由主 Agent 运行时判断；子 Agent 职责与可用能力按运行时能力矩阵（`subagent_policy` + 插件 `supported_agents`）动态解析；**禁止在代码或提示词里写死阶段顺序（如 structure → edit → quality）、固定子 Agent 名单或固定调用序列**；不得新增写死的「口播自动剪辑」固定串行管线；插件增删/能力变化时编排随之自适应；
     - **缺失与降级**：识别或剪辑能力缺失/插件禁用时如实报告并给出启用引导（接口 503 `capability_missing`，Agent 侧跳过、改用其他可用能力或如实降级并留日志），不崩盘、不伪造结果；
     - **端到端验收**：单段口播原视频（无外部文稿、不依赖 TTS）→ 上传自动识别回显 → 主 Agent 经 harness 生成并执行（或确认后执行）口播粗剪 → 原声口播成片时间线 → 预览/渲染成片；要求成片语音连贯、删除段（静音/口误/重说）不残留、口型/音频/字幕严格同步、时间线可撤销可再编辑；并通过「替换/禁用某能力后 Agent 按能力矩阵真实降级或改用其他能力」「主 Agent 的派发对象/能力选择来自运行时决策（可从任务轨迹与子 run 血缘核验）、插件能力变化时编排自适应」的用例证明不是硬编码编排与流水线。
2. **【P0 · #11 深化】视频类型彻底六元组合化 UI 改版（零量化参数）**
   - `TypesPage` / `TypeDetailPage` / `TypeSpecEditor` **彻底铲除**既有数值量化参数表单，重构为 **「工具 + Skill + 素材库 + 视频风格（CSS）+ 动画风格 + 提示词」** 六元组合编辑器；
   - 主创作入口选型时清晰呈现该类型绑定的六元组合摘要。
3. **【P0 · #14 新增】Persona 六元组合化（零量化参数）+ ChatForge 重构**
   - `PersonaPage` / `PersonaDetailPage` 同步彻底移除数值量化参数，重构为与视频类型同源的「**工具 + Skill + 素材库 + 视频风格 + 动画风格 + 提示词**」六元组合视图；
   - **ChatForge（`PersonaForgePage` / `TypeForgePage`）全面重构**：支持自然语言对话 + 上传参考文档，由 LLM 自动生成/推荐对应 Skill，并在右侧联动可视化**多选勾选面板**（素材库、视频风格、动画风格、提示词、工具/Skill），一键保存为 Persona 或视频类型。
4. **【P0 · #15 新增】新版《创作规划书》重构 + HTML 固定骨架 / 可切换 CSS 视觉风格预览**
   - **全局信息架构（参照新设计稿）**：左侧固定大纲侧栏（`基础要求` / `视频风格` / `字幕与章节设置` / `视频节奏` / `分镜表` + 按幕 `A01..A17` 镜数快捷跳转锚点），底部悬浮「确认并开始制作」CTA；
   - **基础要求页**：结构化展示总预估消耗、片名/时长、成片要求（风格/组件套体/画幅 16:9 或 9:16/本片约定/选材要求与自带素材清单）、口播与主持人来源；
   - **视频风格页（HTML 框架 + CSS 切换方案）**：
     - 右侧 2×2 版式样张卡（KPI 大字卡、数据柱状图卡、3D/结构图卡、引用金句卡）由**固定 HTML 骨架**搭建，左侧风格列表支持**悬停实时预览、点击即切换整页 CSS 主题**、横屏 16:9 / 竖屏 9:16 切换与「`+ 创建我的风格`」；
     - 动画动效与布局本身仍由 LLM 负责，整体配色、字体、纹理与卡片边框风格则由选定的同一套 **CSS 视觉主题**统一决定（预览与成片渲染共用 CSS 主题，遵守不变量 #22 安全沙箱边界）；
   - **分镜表页**：顶部汇总分幕数 / 分镜数 / 平均镜长 / 预计时长与 MG 占比；每幕按镜头列出镜头号、类型标签（`B Roll` 等）、**可编辑口播列**（回车拆镜、开头退格合并到上一镜、上屏字幕独立修改与还原）、**画面与素材列**（`补全` 说明、`画面` 构图、`MG` 逻辑与添加/替换按钮、`素材需求` 卡片含预览/已取状态/来源标签与编辑入口）。
5. **【P0 · #17 新增】多结构 Agent 并行分幕规划可视化协同**
   - 确认创意简报后，Copilot 面板实时展示需求 Agent 派出的多个 `structure_agent` 按幕并行规划分镜的进度（每幕规划状态与产出镜数）；
   - 各幕分镜合入完成后自动点亮新版《创作规划书》的左侧分幕大纲与分镜表，支持逐幕审阅与局部修改。

### B. P1 · 规划书字幕、动态选模、遥测与剪辑生产力（3 项）

6. **【P1 · #19】主页面与副驾驶就近动态切换 Provider / 模型 / Reasoning Effort（🟡 部分落地）**
   - 不再强依赖进入「设置中心」修改当前模型与推理强度，在**主创作输入框附近**与**编辑器 AI 副驾驶输入框附近**提供轻量就近选择器；
   - 支持按 **Provider 分组**展示可用模型列表，并按所选模型动态呈现 `reasoning_effort` 档位切换，会话/任务级即时生效。
   - 对账现状：`ComposerBar` 已有 Reasoning Effort 下拉并随 proceed 传 `reasoning_effort`；Provider/模型选择器、主创作入口选择器、后端会话级 provider/model 覆写接口均未实现。
7. **【P1 · #20】编辑器底部状态栏实时运行遥测（Steps / Tokens / 平均 Token 速度）（❌ 未开始）**
   - 在 `EditorLayout` 底部 `StatusBar` 常驻展示当前 Agent 任务的实时运行指标：**已执行步数（`steps`）**、**累计 Token 数**、**平均 Token 速度（`tok/s`）**；
   - 采用独立轻订阅 + rAF/节流刷新，严格守住 `useEditorAiBadge.perf.test.tsx` 的 60 tok/s 零额外重绘红线。
   - 对账现状：`StatusBar` 仅有运行态/流健康/时间码；后端无 `tokens_per_sec` 遥测事件。
8. **【P1 · #18】Material / 需求 Agent 联网与 Headless Chrome 截图素材前端配合（🟡 部分落地）**
   - 素材面板与分镜表素材需求卡片支持展示来自网页抓取/Headless Chrome 截屏的溯源标签（来源 URL、截图时间、缩略图预览）；
   - Copilot 轨迹工具行对 `browser_snapshot` / `browser_act` / `browser_screenshot` 等浏览器工具调用提供清晰折叠摘要与截屏预览。
   - 对账现状：`web_search`/`web_fetch` 内置工具已存在；`subagent_policy` 中 `structure` 角色可选 `web_search`、`research` 角色可选 `web_search + web_fetch`，`material` 角色未开放、`requirements_agent` 未接入；`plugins/headless_chrome` 仅用于动画渲染，尚无浏览器操控/截图插件与前端溯源展示。

### C. P2 · 全域插槽化与动画效果专项升级（2 项）

9. **【P2 · #9】前端全域插件注入（SlotRegistry v2）（🟡 仅增 2 槽）**
    - 当前已扩容 `preview.toolbar` 与 `subtitle.toolbar`（15 → 17）；其余 20+ 高频位置待走契约评审并接入（首页卡片、创作向导主输入框下置插件槽、项目列表、监视器只读叠层、时间轴轨道头/片段角标/标尺菜单、Copilot 顶栏/输入栏/消息操作/扩展标签、字幕批量工作台、导出页、全局状态栏与命令面板）；
    - 补齐宿主受控写动作回调与开发者模式「高亮所有插件注入点」调试开关。
10. **【P2 · #4 深化】LLM 动画动效、布局与高保真预览专项优化（独立未来分支）（🟡 部分落地）**
    - 配合后端动画专项优化分支，升级 `mgRenderer.ts` / `motionSpecOverlay` 支持物理缓动曲线（spring / overshoot / stagger）、逐词动态文字、动态数据图表安全近似预览，并与 `#15` 的 **CSS 视觉主题** 保持视觉风格一致；
    - `mgFidelity` 差异弹窗提供「一键触发后端单场高清预览渲染」入口；`MgSpecSection` / `MotionSpecSection` 支持一键跟随规划书 CSS 主题令牌、动效强度滑块与缓动曲线图示预览。
    - 对账现状：`MotionSpecSection` 已支持 spring/cubic-bezier/steps 参数表单与贝塞尔预设，`mgRenderer` 已映射 linear/ease/back-out/elastic/bounce 曲线；但无 spring/stagger 物理预览、无 CSS 视觉主题联动（依赖 #15）、`mgFidelity` 无「一键后端高清预览渲染」。

### 归档：R1–R4 已收口完成项（2026-12-10）

- ✅ **#10**：`ReviewPanel` WCAG 对比度实时校验 + 标题/字幕字体实时回退检测、`PlanReviewPanel` 单场 `style_override` 徽标与编辑器（含 `EditorLayout` 无 `plan` 兜底装配）。
- ✅ **#7 & #3**：`TaskRuns` 血缘树/配额/缺键视图、`CopilotSubagentTab` 谱系与配额展示、`TaskFinishSummary` 分幕已完成/待续跑状态与一键续跑闭环（`CopilotTaskRunTab` → `AgentPanel`）。
- ✅ **#5 & #2**：`ComposerBar` `@scene/@clip/@track` 延迟补全 + 快捷起手式（含非流式回退路径 `context_refs` 透传）、亮色主题对比度（含 `tailwind-merge` 自定义字号 token 修复 `c28ab37`）、`CopilotTaskRunTab` 窄栏防折行与审批跳链。
- ✅ **#1**：`useSubtitleCapabilities` 能力探测门禁、`FileMediaMenu`/`TextStyleSection`/`SubtitleToolsPage` 动态门禁 + `503 capability_missing` 引导 + 插件插槽、`DubStep` 退役过渡期硬编码表单（不变量 #25）。
- ✅ **#6 & #12（前端适配）**：`PluginsPanel` 5 层提示词来源链双语徽章与只读预览；`ProvidersPage` 补齐 `animation_planner` / `animation_codegen` 双角色选模。

### 归档：字幕生产 S3/S4 已收口完成项（2026-12-14 对账）

- ✅ **#16**：字幕生产 PRD（`docs/subtitle-production-prd-2026-12-10.md`）S3/S4 已落地——`SubtitleChapterSettingsPanel`（规划书 `ReviewPanel` + 编辑器「字幕」Tab 共用，含预览点击放大）、`subtitleOverlayRenderer` 画布字幕/双语/关键词/逐字/章节预览、后端 `SubtitleProductionConfig`/`ChapterProductionConfig` 与 `services/subtitle_production.py` 惰性生成永久留存状态机、`render.py`/`subtitle_builtin` ASS 烧录。2026-12-14 复跑：前端 `src/features/subtitles` 29 passed；后端 `tests/test_subtitle_production_s1_s2.py` 8 passed。
- ✅ **#8**：`SubtitleStudioPanel`（虚拟滚动表格 + 导入导出 + 校对 Diff + 普通/正则查找替换 + 合并/时间偏移 + 重切/重新对齐 + 字幕插件插槽）、`BatchEditSection` 字幕批量样式（Mixed/整轨应用/跟随全局/剪贴板）、`batchOps.ts` 纯函数与单步撤销；后端 `/api/project/{id}/subtitles/batch` 等 10 条接口（S1/S2）。
- 备注：后端未来规划文档 `J:\Clipwright\docs\future-plan-backend-2026-12-03.md` 位于后端仓库（当前分支 `feat/zam_subtitle_production`），本次未同步更新，其中 #16/#8 仍显示旧状态。
