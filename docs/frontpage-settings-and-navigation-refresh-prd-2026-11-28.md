# 首页重构、设置页优化与全站无缝切换 PRD

> **版本**：v1.1（已裁定定稿）  
> **日期**：2026-11-28  
> **分支**：`ref/zam_forntpage_refresh`  
> **配套计划**：[Coding Plan](frontpage-settings-and-navigation-refresh-coding-plan-2026-11-28.md)  
> **范围**：前端 `J:\Clipweight-Client\src`（i18n 动态语言包底座、路由壳、首页工作台、开始创作页、设置中心与系统控制台、跨页导航体验）  
> **说明**：本文所有现状分析均基于当前分支代码逐行核实，附具体文件与行号证据；指标与方案为待执行的验收契约。

---

## 0. 结论摘要

| 维度 | 做什么 | 不做什么 |
|---|---|---|
| **首页与创作页** | 以 **Studio Editorial** 质感精修首页为「创作总控台」（Quick-Start 选题直达栏回车预填并无缝进入 `/create`）；将 `HomePage.tsx`（1821 行）拆分为独立路由 `/` 与 `/create`；「开始创作」改为左栏渐进表单 + 右栏粘性实时启动台（Sticky Launchpad） | 不改动后端项目/工作区/管线 API 契约；不移除 `create.dub` 插件插槽或任何已实现的创作参数；不改变任务/会话状态机 |
| **设置中心** | 合并首页设置 Tab、`/settings` 与 `ConsoleShell` 为统一两栏「设置中心」；管理页分组归类并补回 2 个孤儿入口；「视频类型」「插件管理」统一走独立直达 `/types`、`/plugins`（旧 `/settings/types`、`/settings/plugins` 重定向）；加入设置全局搜索；补齐本地 API 令牌输入、组件级诊断、缺失的编辑器/预览偏好、离线可用且带冲突检测的快捷键面板 | 不重写各控制台子页（如 `ProvidersPage`、`BackendConfigPage`）的内部业务逻辑；不把 `authToken` 落盘到 `localStorage`；不硬编码任何模型厂商字段 |
| **页面无缝切换** | 基于 TanStack Router 嵌套布局路由引入持久 `AppShellLayout` 与 `SettingsLayout`；清除全站 SPA 硬刷新；实现悬停预加载（`intent`）+ 局部骨架 Suspense + 轻量过渡；跨页持久化创作草稿与活跃编辑器快速往返；新增全局命令面板 `Ctrl+K` | 不改变 `/editor/$projectId` 与 `/export/$projectId` 的全屏专注剪辑布局；不引入重型动画库或破坏 `prefers-reduced-motion` |
| **i18n 动态语言包** | **保留语言开关**；建立独立语言目录 `src/locales/`，将全站前端 UI 文本迁移至独立语言 JSON（`zh.json` 为主源、`en.json` 为动态加载示例/英文基础包），支持按需动态加载语言 JSON、持久化语言偏好、缺失 key 自动回退默认语言 | 不翻译后端动态生成的业务数据/模型输出；不改动后端接口字段名或 `data-testid` |

---

## 1. 现状代码审计与核心痛点

### 1.1 首页与「开始创作」现状问题

| 编号 | 痛点 | 代码证据 | 用户影响 |
|---|---|---|---|
| **H-01** | **单文件巨石与隐形伪 Tab** | `src/pages/HomePage.tsx`（共 1821 行），第 47、120 行用局部 `useState<HomeTab>('home')` 承载 `home / types / personas / plugins / create / settings` 6 个完整视图 | URL 永远停在 `/`：刷新丢当前 Tab、浏览器前进/后退无效、无法书签或链接直达 `/create` |
| **H-02** | **首页空旷且缺乏状态感知** | `HomePage.tsx:766-842` 仅含 Hero + 3 个按钮 + 最近项目；后端组件健康状态被埋在 `create` Tab 右下角（`:1541-1613`） | 进首页看不到引擎/LLM/FFmpeg 是否就绪、看不到人格/类型/音色/插件资产概览，也无法在首页快速搜索项目 |
| **H-03** | **「开始创作」超长单列、主次不分** | `HomePage.tsx:913-1512` 将 01 稿件、02 风格、素材源、03 配音字幕、04 工作区、05 创作提示词、06 启动 + dry-run + 镜头上下限全部平铺展开 | 首屏需滚动 3–4 屏才能点「开始创作」按钮；高阶参数干扰新手；右侧 `WORKFLOW` 静态图（`:1515-1539`）占 5/12 黄金宽位，滑出后右侧大片留白 |
| **H-04** | **重复标题与历史残留未清** | `HomePage.tsx:770-779` 与 `:917-926` 重复渲染完全相同的 Hero 标题；`:1619-1629` 页脚仍展示编辑器快捷键（`空格=播放/暂停` 等） | 信息冗余，首页出现与当前页面毫无关系的剪辑器快捷键提示（审计 F-12 尚未完全收口） |
| **H-05** | **侧栏分组失衡 & 视觉风格偏早期原型** | `HomeSidebar`（`:1670-1760`）固定 236px 不可折叠；把「类型/人格/插件」放上部 Tab，却把同属核心资产的「我的项目」「音色库」塞在底部且点击会跳出外壳；背景为 56px 网格 + 固定双色光晕（`:1791-1812`）；`ProjectCard.tsx:58,191-200` `featured` 占 6 列其余占 3 列，且带胶片齿孔装饰 | 导航心智割裂；项目少时网格排版失衡；整体质感偏向早期线框原型，未达当代专业视频创作工具水准 |

### 1.2 设置页与系统控制台现状问题

| 编号 | 痛点 | 代码证据 | 用户影响 |
|---|---|---|---|
| **S-01** | **三套设置界面割裂** | ① 首页 `settings` Tab（`HomePage.tsx:876-910`）仅展示残缺 `PreferencesPanel` + 前 8 个控制台按钮；② `/settings`（`SettingsPage.tsx:19-48`）纵向堆叠 8 张偏好卡 + 17 张入口大卡；③ `/settings/*`（`ConsoleShell.tsx`）另起一套 190px 控制室侧栏 | 同一「设置」概念有 3 种截然不同的布局与信息密度，来回跳转迷失方向 |
| **S-02** | **17+ 控制台入口完全扁平无分类、无搜索，且存在 2 个孤儿页面** | `src/features/settings/consoleNav.ts:26-44` 平铺 17 项无分组；`src/router.tsx:44-46,193-206` 已注册 `ScriptToolsPage`（`/settings/script-tools`）与 `SchedulerPage`（`/settings/scheduler`），但 `CONSOLE_NAV` 未收录 | 查找目标配置扫描成本极高；脚本工具与定时调度页面用户无任何导航入口可达 |
| **S-03** | **缺少本地 API 令牌（`CLIPWRIGHT_API_TOKEN`）输入框（P0 缺口）** | `src/services/api/client.ts:38-39` 401 报错明确引导用户前往「设置 → 后端连接」核对 API 令牌，`settingsStore.ts:8,164` 也已实现内存态 `authToken`，但 `PreferencesPanel.tsx:120-140` 只有 `API 地址` 输入框 | 后端启用 `CLIPWRIGHT_API_TOKEN` 时，前端用户在设置页找不到填令牌的地方，直接卡死 401 |
| **S-04** | **连接诊断过浅** | `PreferencesPanel.tsx:72-80,131-138` 测试连接仅显示「引擎在线 / 无法连接」 | 无法区分网络不通、401 令牌错误、协议版本不匹配或某个子组件（LLM/FFmpeg/DB）异常 |
| **S-05** | **存在“假开关”与已实现却未暴露的偏好项** | ① `PreferencesPanel.tsx:176-190` 界面语言切换调用 `setLanguage`，但 `settingsStore.ts:162` 既不持久化，全仓也无任何 `i18next`/`useTranslation` 消费，属完全无效的假按钮；② `settingsStore.ts` 中已持久化/实现的 `snapToGrid`、`snapGridSec`、`previewContinuousPlayback`、`showPerfPanel`、`autoSaveIntervalSec` 均无设置页 UI | 用户切换英文毫无变化产生挫败感；预览连续播放、网格吸附、性能诊断等已有能力无法在设置页调控 |
| **S-06** | **快捷键设置页冷启动为空且缺冲突检测** | `PreferencesPanel.tsx:284-287` 依赖 `keybindingEngine.list()`，未先打开编辑器时显示「暂无已注册的快捷键」；录制组合键时不检查冲突、无搜索筛选 | 用户刚进应用想看或改快捷键是一片空白；容易误绑冲突快捷键 |

### 1.3 页面切换割裂与性能/状态痛点

| 编号 | 痛点 | 代码证据 | 用户影响 |
|---|---|---|---|
| **N-01** | **SPA 内存在硬刷新跳转（清空内存态）** | `src/layouts/StandardLayout.tsx:19-26` 返回按钮使用原生 `<a href="/">`；`src/pages/EditorPage.tsx:807,824` 使用 `window.location.href = '/'` | 从设置页/导出页/帮助页/插件页点返回会整页 reload：**直接清空内存态 `authToken`、中断 SSE、白屏重加载全部 JS** |
| **N-02** | **4 套独立外壳切换造成严重布局跳变** | `HomeSidebar`（236px）vs `ProjectsPage`/`VoicePage`/`PersonaPage`（无侧栏独立顶栏）vs `StandardLayout`（无侧栏简易头）vs `ConsoleShell`（190px 另一套侧栏） | 切页时整个应用框架消失又重建，毫无一体化桌面级产品的连贯感 |
| **N-03** | **控制台子页切换导致 `ConsoleShell` 整壳卸载重建** | `src/router.tsx:164-312` 所有 `/settings/*` 为 `rootRoute` 平级路由，每个子页各自包裹 `<ConsoleShell>` | 每点一次控制台菜单项，外壳卸载重挂、重新请求 `healthApi.check()`、`uptime` 归零、左栏滚动条跳回顶部 |
| **N-04** | **顶层 `<Suspense>` 导致懒加载整屏闪白/转圈** | `src/router.tsx:82-86` 将 `<Suspense fallback={<RouteFallback />}>` 挂在 `rootRoute` 最外层 | 首次切换任何懒加载页面时，连侧栏与顶栏一起被全屏居中旋转菊花取代，视觉断裂感强 |
| **N-05** | **无路由预加载机制** | `src/router.tsx:366` `createRouter({ routeTree })` 未配置 `defaultPreload` | 每次点击导航都临时下载 chunk，产生明显延迟 |
| **N-06** | **创作表单跨页状态蒸发** | `HomePage.tsx:140-219` 所有创作表单状态均为组件局部 `useState` | 用户在「开始创作」写了一半文案，点击「+ 新建人格」或去「音色库」克隆音色，回来后已填内容全部丢失 |
| **N-07** | **编辑器与外围页面缺少双向快捷上下文** | 从 `/editor/$projectId` 切出至设置/音色/人格页后，找不到「一键返回正在编辑的项目」入口 | 改完模型密钥或克隆完音色后，还要重新回首页/项目列表再找刚才的项目打开 |

---

## 2. 不可破坏的核心不变量（约束红线）

本轮重构必须 100% 遵守 [AGENTS.md](../AGENTS.md) 确立的系统不变量：

1. **插件插槽契约冻结**：保持 `src/features/plugins/slots.ts` 的 15 个已冻结 `SlotName` 不变（不擅自新增 slot）。完整承接 `nav.primary`、`nav.settings`、`settings.section`、`create.dub`、`page`、`app.overlay` 等插槽，严格沿用 `usableContributions()` 与 `safePluginPath()` 白名单过滤。
2. **`create.dub` 配音插件让位与上传归宿主**：`create.dub` 有插件贡献时内置配音控件让位，宿主通过 `optionSources` 注入白名单数据源（`voices`），通过 `onValuesChange` 稳定引用回填表单，并由宿主接管 `File` 上传执行与回执（不向插件暴露上传 API/凭据）。
3. **Provider Schema 驱动与元数据下发**：`ProvidersPage`、`VoicePage` 等页面继续完全由 `/api/providers/schemas` 与 `/api/providers/available` 的 `provider_meta` 驱动，禁止任何按厂商名硬编码的分支。
4. **渲染安全边界**：所有展示模型输出、接口响应、事件 `detail` 的文本必须继续通过 `src/lib/render.ts` 的 `asText` / `textList`。
5. **本地令牌安全边界**：`authToken`（对应后端 `CLIPWRIGHT_API_TOKEN`）**仅驻留内存**，绝不写入 `localStorage` / `sessionStorage` / Cookie，且日志与错误提示不得回显令牌明文。
6. **既有路由向后兼容**：所有既有 URL（`/`、`/projects`、`/voice`、`/persona`、`/persona/$personaId`、`/persona/forge`、`/settings`、`/settings/*`、`/pipeline-admin`、`/help`、`/plugin/$pageId`、`/editor/$projectId`、`/export/$projectId`）均须保持可直接访问，不破坏外部链接与 E2E 用例。
7. **SSE 与任务终态语义不变**：任务切换、共享 SSE 引用计数、停止/收口/`capped` 逻辑保持原样；仅在架构上确保外围切页不再因硬刷新误杀会话。
8. **关键可测性标记兼容**：保留 `topic-suggest`、`topic-ideas`、`ws-root-select`、`launch-summary-dub`、`launch-summary-type`、`shot-floor-policy`、`shot-cap-policy`、`health-components`、`health-contract-mismatch`、`audio-upload-note` 等既有 `data-testid`。

---

## 3. 模块一：统一应用外壳与页面无缝切换架构

### 3.1 嵌套布局路由体系（Nested Persistent Layouts）

将 `src/router.tsx` 的扁平路由重构为**两级持久布局路由 + 全屏沉浸域**：

```text
rootRoute (Router Root: 全局命令面板监听 + 仅兜底 ErrorBoundary)
├── appShellLayout (Pathless Layout — 持久主侧栏 AppSidebar + 内容过渡容器)
│   ├── /                         → HomePage（创作总控台）
│   ├── /create                   → CreatePage（开始创作工作台，独立真实 URL）
│   ├── /projects                 → ProjectsPage（我的项目，嵌入主壳不再丢失侧栏）
│   ├── /persona                  → PersonaPage（人格库）
│   ├── /persona/$personaId       → PersonaDetailPage
│   ├── /persona/forge            → PersonaForgePage
│   ├── /voice                    → VoicePage（音色库）
│   ├── /types                    → TypeCatalogPage（规范唯一入口：类型总览，独立直达）
│   ├── /plugins                  → PluginsPage（规范唯一入口：插件管理，独立直达）
│   ├── /help                     → HelpPage（帮助与快捷键手册）
│   ├── /plugin/$pageId           → PluginPage（插件声明式页面）
│   └── settingsLayout (Pathless/Prefix Layout — 持久设置二级侧栏 + 设置全局搜索)
│       ├── /settings                     → SettingsGeneralPage（本机偏好：连接/外观/时间轴/快捷键/用量）
│       ├── /settings/providers           → ProvidersPage
│       ├── /settings/models              → ModelsPage
│       ├── /settings/supervisor          → SupervisorAdminPage
│       ├── /settings/backend-config      → BackendConfigPage
│       ├── /settings/plugins             → redirect → /plugins（历史 URL 兼容重定向）
│       ├── /settings/tools               → ToolsPage
│       ├── /settings/types               → redirect → /types（历史 URL 兼容重定向）
│       ├── /settings/type-maker          → TypeMakerPage
│       ├── /settings/type-maker/forge    → TypeForgePage
│       ├── /settings/type-maker/$typeId  → TypeDetailPage
│       ├── /settings/templates           → TemplatesPage
│       ├── /settings/fonts               → FontsPage
│       ├── /settings/preprocess          → PreprocessPage
│       ├── /settings/subtitle-tools      → SubtitleToolsPage
│       ├── /settings/script-tools        → ScriptToolsPage（★ 补回导航）
│       ├── /settings/mg-preview          → MgPreviewPage
│       ├── /settings/video-editor        → VideoEditorPage
│       ├── /pipeline-admin               → PipelineAdminPage（保持原 URL，归入运维组）
│       ├── /settings/scheduler           → SchedulerPage（★ 补回导航）
│       ├── /settings/webhooks            → WebhooksPage
│       └── /settings/learning            → LearningPage
├── /editor/$projectId            → EditorPage（全屏沉浸式剪辑工作台）
└── /export/$projectId            → ExportPage（全屏沉浸式导出控制台，顶栏走 SPA 导航）
```

> **设计要点**：
> - `AppShellLayout` 挂载后，用户在「首页 ↔ 开始创作 ↔ 我的项目 ↔ 人格 ↔ 音色 ↔ 类型 ↔ 插件 ↔ 设置 ↔ 帮助」任意往返时，**主侧栏绝不卸载、不重绘、不闪烁**。
> - `SettingsLayout` 嵌套在 `AppShellLayout` 内（进入设置域时主侧栏自动紧凑化或保留轻量返回，避免双宽侧栏挤压视口——见 §3.4 响应式策略），在 20 个设置/控制台子页之间切换时，**二级导航栏与搜索框绝不卸载，滚动位置完整保留**。
> - 原 `ConsoleShell` 作为遗留外壳逐步退役（保留导出的 `ConsoleHeading`、`StatusPill` 公共排版原语供各子页复用）。

### 3.2 消除硬刷新、闪屏与切页延迟

1. **全站零 SPA 硬刷新**：
   - 将 `StandardLayout.tsx:19-26` 的 `<a href="/">` 替换为 TanStack Router `<Link to="/">`（支持返回上一页或明确指向 `/`）；
   - 将 `EditorPage.tsx:807,824` 的 `window.location.href = '/'` 替换为 `navigate({ to: '/' })`；
   - `ErrorBoundary.tsx` 的硬刷新仅作崩溃兜底保留，不参与正常导航。
2. **局部 Suspense + 防闪烁延迟（Pending Threshold）**：
   - 移除 `rootRoute` 外层的全屏 `<Suspense fallback={<RouteFallback />}>`，将 `<Suspense>` 下沉至 `AppShellLayout` 与 `SettingsLayout` 的 `<Outlet />` 内容区；
   - 在 `createRouter` 中配置：
     - `defaultPreload: 'intent'`（鼠标悬停或键盘 focus 导航链接时提前预加载懒加载 chunk）；
     - `defaultPreloadDelay: 50`（50ms 意图防抖，避免鼠标快速划过触发多余请求）；
     - `defaultPendingMs: 180` 与 `defaultPendingMinMs: 250`（180ms 内加载完成不显示任何 loading 骨架，超过则平滑展示内容区骨架屏，杜绝瞬闪）。
3. **统一微过渡动效（Micro-transition）**：
   - `<Outlet />` 内容容器在路由变更时执行轻量淡入上移（`opacity: 0→1`, `translateY: 4px→0`, `140ms var(--ease-emphasized-decelerate)`）；
   - 不对侧栏、顶栏做动画，保证锚点稳定；
   - `@media (prefers-reduced-motion: reduce)` 下自动禁用位移动画。
4. **全局单例健康状态（`useHealthStore`）**：
   - 将 `useBackendHealthDetail` 的轮询提升为全局单例 store（全应用仅 1 个 30s 定时器，监听 `apiBaseUrl` 与手动刷新触发），首页、创作页、侧栏状态灯、设置中心实时共享同一份健康快照，切页不再重复发 `/health` 请求，也不会每次进控制台归零。

### 3.3 跨页状态连续性与快捷跳转

1. **创作表单跨页持久化（`useCreationDraftStore`）**：
   - 将原 `HomePage` 内的表单状态（`topic`, `script`, `personaId`, `pluginId`, `creativePrompt`, `creativeAvoid`, `splitMode`, `voicePick`, `autoDubPref`, `cutOnBeat`, `beatBpm`, `audio`, `selectedSources`, `wsRootChoice`, `wsAutoIndex`, `wsVision`, `dryRun`, `shotFloorPolicy`, `shotCapPolicy`, `durationOverride`）迁入 Zustand store（同步写入 `sessionStorage` 文本草稿，排除二进制/凭据，仅在 `launch()` 创建项目成功后或用户点击「重置表单」时清空）。
   - **典型闭环**：在 `/create` 写完 500 字文案 → 点「+ 新建人格」去 `/persona/forge` → 或去 `/voice` 克隆音色 → 或去 `/settings/providers` 配完 API Key → 返回 `/create`，**全部已填内容原封不动，并自动刷新最新的人格/音色列表**。
2. **活跃编辑器上下文返回胶囊**：
   - 当 `projectStore.projectId` 存在且用户从 `/editor/$projectId` 切到外围页面（如去设置页改模型、去音色库克隆音色）时，在 `AppSidebar` 底部状态区常驻一枚高亮胶囊：**「返回编辑：\<项目名\>」**（带 `×` 可收起）。点击瞬回 `/editor/$projectId`，形成「编辑 ↔ 设置/资产」无缝闭环。
   - 在 `EditorToolbar` 左上角增加轻量的「工作台菜单」或「快速设置」入口（不破坏现有返回按钮），支持从编辑器直达设置或唤起命令面板。
3. **全局命令面板（Quick Switcher，`Ctrl+K` / `Cmd+K`）**：
   - 挂载在 `rootRoute` 级，任何页面均可按 `Ctrl+K`（macOS `Cmd+K`）唤起（编辑器的文本输入态下不抢焦点）；
   - 支持拼音/中文/英文代码（如 `PROV`、`LLM`、`HOOK`）模糊检索：
     - **页面跳转**：首页、开始创作、我的项目、人格库、音色库、类型、插件、全部 20 个设置与控制台子页；
     - **具体设置项**：搜“令牌”“帧率”“主题”“吸附”“快捷键”“连续播放”直接跳转到设置页并高亮定位对应卡片；
     - **最近项目**：展示最近 5 个项目，回车直进 `/editor/$projectId`；
     - **快捷动作**：新建 AI 制作、新建空白项目、切换暗/亮主题、测试后端连接。
   - 纯键盘操作（`↑/↓` 移动、`Enter` 执行、`Esc` 关闭）。

### 3.4 侧栏协调与响应式规则

| 视口宽度 | 主侧栏 `AppSidebar` | 设置二级栏 `SettingsSidebar` |
|---|---|---|
| `≥ 1280px`（宽屏桌面） | 普通页面默认展开 `228px`（可手动折叠至 `64px` 图标轨）；**进入 `/settings/*` 时自动折叠为 `64px` 图标轨**，把空间让给设置二级栏 + 内容区 | 固定展示 `232px`（含搜索 + 5 组导航） |
| `1024px – 1279px`（标准桌面） | 默认 `64px` 图标轨（悬停 Tooltip 显示名称，可临时展开） | 固定展示 `216px` |
| `< 1024px`（窄屏/平板） | 收起为顶部 48px 精简导航条 + 左侧滑出抽屉 | 设置页内改为顶部可展开分组选择条 / 抽屉 |

---

## 4. 模块二：首页布局与视觉风格重构

### 4.1 视觉风格定位：Studio Editorial（专业工作室质感）

在延续 ClipWright 的 **Material You 动态色彩语义（`--cw-*`）+ Premiere Pro 专业工具基因** 的基础上，做四项显性质感升级：

1. **克制的层次表面（Surface Elevation）替代噪声背景**：
   - 移除 `HomePage.tsx:1791-1812` 的 56px 全屏网格线与强对比双色球背景；
   - 改用纯色深阶基底（暗色 `#0E101A` / 亮色 `#F8F9FC`）+ 顶边极柔和的单一主色调环境漫射（opacity ≤ 0.06），靠 `surface-container-low` / `surface-container` / `surface-container-high` 三级明度差与 1px 低饱和描边（`outline-variant/25`）建立精致层级。
2. **更清晰的排版标尺与等宽数据规范**：
   - 统一中文标题字重与行高（`tracking-tight`），压缩首页冗余的英文全大写装饰 kicker（保留克制的小标签）；
   - 所有时长、轨道数、字数、Token 数、延迟 ms 强制启用 `font-mono tabular-nums`，杜绝数字跳动。
3. **升级项目卡片（`ProjectCard`）**：
   - 取消 `featured` 首个项目占 6 列、其余占 3 列的失衡写法，首页与项目页统一采用整齐的 **16:9 响应式网格**（宽屏 4 列 / 中屏 3 列 / 小屏 2 列）；
   - 去掉旧式胶片齿孔装饰（`ProjectCard.tsx:191-200`），改为干净的无框封面 + 底部轻渐变遮罩 + 右下角半透明时长标签 + 左上角类型色点徽标；无封面时使用细腻的抽象色调渐变 + 居中图标；
   - 悬停时柔和显现快捷操作（继续编辑、复制、软删除），移除激进的 `-translate-y-1` 大幅弹跳，改为精致的边框提亮 + 细腻阴影过渡。
4. **双主题精致度对齐**：
   - 同步打磨 `.light` 亮色主题下的卡片边界、阴影与输入控件对比度（消除当前亮色模式下卡片与底色反差弱、输入框边缘模糊的问题）。

### 4.2 统一主侧栏 `AppSidebar` 信息架构

```text
┌───────────────────────────┐
│ [Logo] 帧艺 CLIPWRIGHT [◀] │  ← 品牌 + 一键折叠图标轨
├───────────────────────────┤
│ [+ 开始创作]               │  ← 主强调入口（直达 /create，若草稿未完成显示小圆点）
│ [⌘K 快速跳转...]           │  ← 命令面板触发条
├───────────────────────────┤
│ 工作台                     │
│  · 首页          /        │
│  · 我的项目      /projects │
│                           │
│ 创作资产                   │
│  · 视频类型      /types    │
│  · 创作人格      /persona  │
│  · 音色库        /voice    │
│  · 插件扩展      /plugins  │
│  · (插件 nav.primary 项)   │
├───────────────────────────┤
│ [▶ 返回编辑：项目名    ×] │  ← 仅存在活跃编辑会话时显示
│ ● 引擎就绪 · 5/5 组件  [↗] │  ← 点击展开组件健康浮层（LLM/DB/FFmpeg/HF/Queue）
│  · 设置          /settings │
│  · 帮助          /help     │
└───────────────────────────┘
```

- **收益**：彻底消除「类型/人格/插件在上、项目/音色在下且跳出外壳」的分裂感；引擎健康状态全局随时可见（红/黄异常一目了然），无需进入创作页再翻找。

### 4.3 首页工作台（`/`）布局设计

首页定位从「静态宣传页」重构为「**零摩擦启动 + 项目总控台**」，内容区最大宽度 `1280px`、居中留白舒适：

1. **区块 A：顶部快捷创作区（Quick-Start Hero）**
   - 精简标题（单行/双行紧凑呈现，不再占满半屏）+ 右侧轻量状态条（实时连接状态，加载中不闪「演示数据」，离线且未开回退时明确提示连接状态）；
   - **快捷选题启动栏（Command Bar）**：内置单行输入框（占位符：`输入一个视频选题或想法，回车进入制作向导…`）+ 右侧主按钮「开始创作 →」；输入文字回车后自动写入 `creationDraftStore.topic` 并无缝进入 `/create`；
   - **下方紧凑快捷启动卡（3 列横排）**：
     - **AI 引导制作**（进入 `/create`，带一句清晰引导）
     - **空白时间轴**（直接 `openBlank`，遵循 F-05 离线与 `allowDemoFallback` 校验）
     - **从模板开始**（打开 `TemplateGallery`）
2. **区块 B：最近项目（Recent Projects）**
   - 标题行带：**轻量即时搜索框**（按项目名/类型本地过滤）+ **排序切换**（最近编辑 / 名称）+「全部项目（N）→」链接；
   - 默认展示最近 8 个项目（整齐 16:9 网格）；加载中渲染与卡片等高的 `SkeletonCardGrid`（解决 F-12 闪烁）；
   - 空状态分场景展示：「还没有项目 → 立即创建」或「后端未连接 → 前往设置检查连接」。
3. **区块 C：创作能力盘点条（Studio Overview Strip）**
   - 4 个紧凑数字入口卡（一行 4 列）：**视频类型（N 种）**、**创作人格（N 个）**、**克隆音色（N 个）**、**已启用插件（N 个）**；
   - 后台静默拉取计数（失败显示 `—` 不阻塞首屏），点击直接无刷新切至对应资产页，直观展现整个工作台的就绪资产。
4. **移除首页底栏的编辑器快捷键条**（彻底解决 F-12）。

### 4.4 「开始创作」工作台（`/create`）布局重构

从 `HomePage.tsx` 彻底独立为 `src/pages/CreatePage.tsx`，拆分为清晰子组件，解决超长单列表单痛点：

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ 新建制作                                    [从模板套用] [清空草稿]      │
├───────────────────────────────────────────┬─────────────────────────────┤
│ 左栏：渐进式制作表单（~62% 宽）             │ 右栏：Sticky Launchpad（~38%）│
│                                           │ （position: sticky; top: 24）│
│ ┌─ 01 选题与文案 ───────────────────────┐ │ ┌─ 制作摘要 ──────────────┐ │
│ │ > 选题输入框          [选题建议]      │ │ │ ✓ 01 稿件  128字        │ │
│ │ 文案 Textarea (自动高度/可调)          │ │ │ ○ 02 风格  使用默认     │ │
│ │ [智能预判推荐卡 (按需浮现)]            │ │ │ ✓ 03 配音  自动配音(…)  │ │
│ └──────────────────────────────────────┘ │ │                           │ │
│ ┌─ 02 风格与类型 ───────────────────────┐ │ │ 预估时长  ≈ 01:30         │ │
│ │ 创作人格 Pill 组        [+ 新建人格]   │ │ │ 字幕段数  12 段           │ │
│ │ 视频类型 紧凑卡片网格 (含失败重试)     │ │ │ 配音模式  自动配音(小艺)  │ │
│ └──────────────────────────────────────┘ │ │ 视频类型  知识区长片      │ │
│ ┌─ 03 配音与字幕 ───────────────────────┐ │ │ 高级配置  2 项自定义      │ │
│ │ <Slot name="create.dub" /> 或内置控件  │ │ ├─────────────────────────┤ │
│ │ 上传回执区（宿主统一渲染）             │ │ │ [ ✨ 开始创作      → ]  │ │
│ │ 字幕切分规则 + 踩点剪辑 + 切分预览     │ │ │ [空白编辑器] [从模板]   │ │
│ └──────────────────────────────────────┘ │ └─────────────────────────┘ │
│ ┌─ 04 创作提示词（可选）────────────────┐ │ ┌─ 引擎就绪检查 ──────────┐ │
│ │ CreativePromptField + ChatForge 入口  │ │ │ ● 在线 localhost:8080   │ │
│ └──────────────────────────────────────┘ │ │ [DB✓][LLM✓][FF✓][HF✓]   │ │
│ ┌─ ▸ 高级制作选项（默认折叠 · 0项自定义）┐ │ │ 异常项直达 [去配置 →]   │ │
│ │ · 工作区（自动索引/视觉解读/父目录）   │ │ └─────────────────────────┘ │
│ │ · 素材源限定                          │ │ ┌─ ▸ 制作流程说明（折叠）─┐ │
│ │ · 镜头节奏策略（下限 / 上限）          │ │ │ 需求规划→生成→审阅→导出 │ │
│ │ · 仅预览模式（dry-run）               │ │ └─────────────────────────┘ │
│ └──────────────────────────────────────┘ │                             │
└───────────────────────────────────────────┴─────────────────────────────┘
```

**关键改进点**：
- **首屏直达启动**：无论左栏滚到第几步，右栏 Sticky Launchpad 始终保持可见，实时反馈每一步校验状态与预估时长/字幕/配音摘要，用户填完选题后可随时点击「开始创作」。
- **渐进式披露（Progressive Disclosure）**：把工作区父目录/索引/视觉开关、素材源筛选、镜头上下限（D23）、`dry-run` 收进可展开的「高级制作选项」手风琴；当任意高级项偏离默认值时，折叠头上直接亮出徽章（如 `dry-run · 指定 2 个素材源`），既简洁又不隐瞒配置。
- **零功能退化**：完整保留 F-01～F-11 已修复的全部业务规则（插件音色优先、新建态不显示旧项目素材、文稿预判代际号防竞态、三态配音摘要、离线与 `allowDemoFallback` 守卫、工作区创建失败 toast、类型加载失败重试按钮、`loop` 禁用态等）。
- **单文件解耦**：`CreatePage.tsx` 拆分为 `ScriptStep`、`StyleStep`、`DubStep`、`AdvancedOptionsAccordion`、`LaunchpadSidebar` 等独立组件，每个文件控制在 200–300 行以内。

---

## 5. 模块三：设置页布局与功能全面优化

### 5.1 统一设置中心架构（`SettingsLayout`）

彻底结束「首页残缺设置 Tab + `/settings` 超长卡片墙 + `ConsoleShell` 17 项平铺」的三轨分裂，收口为统一的两栏设置中心：

#### 左侧分组导航（单一事实来源 `src/features/settings/settingsNav.ts`）

顶部内置**设置全局搜索框**（支持搜索导航标题、英文代码、以及**各子页与本机偏好内部的具体设置项关键词**）。下设 5 个内核分组 + 1 个插件扩展分组：

| 分组 | 导航项 | 路由 | 对应原状态 / 改进 |
|---|---|---|---|
| **一、本机偏好** | 连接与状态 | `/settings`（锚点/子区 `connection`） | 新增 API 令牌输入 + 组件级诊断 + 延迟 |
| | 外观与体验 | `/settings?section=appearance` | 暗色 / 亮色 / 跟随系统；真实接线的语言切换（动态加载 JSON） |
| | 编辑器与时间轴 | `/settings?section=editor` | 补全帧率预设、分辨率、网格吸附、保存间隔、连续播放、性能诊断、演示回退 |
| | 快捷键 | `/settings?section=keybindings` | 离线即有完整默认表 + 搜索/分类 + 冲突检测 |
| | 用量与素材源 | `/settings?section=usage` | 刷新按钮 + 快捷跳转管线监控/后端配置 |
| **二、AI 与模型** | 模型提供商 | `/settings/providers` | 保留 schema 驱动表单，去独立 `ConsoleShell` |
| | 模型测试 | `/settings/models` | 同上 |
| | 调度中枢 | `/settings/supervisor` | 同上 |
| | 后端配置 | `/settings/backend-config` | 同上 |
| **三、创作与扩展** | 插件管理 | `/plugins`（直达独立页） | 与主侧栏统一走 `/plugins`；`/settings/plugins` 自动重定向 |
| | 工具与技能 | `/settings/tools` | 去独立 `ConsoleShell` |
| | 视频类型总览 | `/types`（直达独立页） | 与主侧栏统一走 `/types`；`/settings/types` 自动重定向 |
| | 类型制作器 | `/settings/type-maker` | 包含 `/forge` 与 `/$typeId` 子路由面包屑 |
| | 模板管理 | `/settings/templates` | 去独立 `ConsoleShell` |
| | 字体配置 | `/settings/fonts` | 去独立 `ConsoleShell` |
| **四、媒体与工具** | 素材预处理 | `/settings/preprocess` | 去独立 `ConsoleShell` |
| | 字幕与转写 | `/settings/subtitle-tools` | 去独立 `ConsoleShell` |
| | 脚本工具 | `/settings/script-tools` | **★ 补回孤儿路由入口** |
| | MG 预览 | `/settings/mg-preview` | 去独立 `ConsoleShell` |
| | 视频编辑器调试 | `/settings/video-editor` | 去独立 `ConsoleShell` |
| **五、运维与自动化** | 管线监控 | `/pipeline-admin` | 保留既有 URL，纳入统一设置壳 |
| | 定时调度 | `/settings/scheduler` | **★ 补回孤儿路由入口** |
| | Webhook | `/settings/webhooks` | 去独立 `ConsoleShell` |
| | 学习训练 | `/settings/learning` | 去独立 `ConsoleShell` |
| **六、插件扩展** | `nav.settings` 贡献页 | 动态路由（`safePluginPath`） | 无贡献时不渲染该分组标题 |
| | `settings.section` 分区 | 挂载于「本机偏好」末段或独立「插件设置」子区 | 固定排在内核设置之后，避免挤占本机偏好 |

> **导航体验优化**：
> - 本机偏好页（`/settings`）不再在底部重复堆砌 17 张系统控制台大卡片——全部控制台入口已经整齐分类在左侧持久导航栏中，点击即瞬切！
> - 设置搜索框输入关键词（例如输入 `token`、`密钥`、`fps`、`字幕`、`cron`）时：
>   - 实时过滤左侧导航，并高亮匹配的子页或偏好分组；
>   - 若命中本机偏好具体项，点击直接跳转 `/settings` 并滚动定位、短时高亮对应设置行。

### 5.2 本机偏好功能补齐与体验打磨

#### 1. 后端连接与本地鉴权（P0 补齐）
- **API 地址**：支持输入后端地址、`onBlur`/点击应用重置 `resetApiClient()`，新增「恢复默认（同源）」按钮；展示当前实际生效地址。
- **本地 API 令牌（`CLIPWRIGHT_API_TOKEN`）**：
  - 新增密码型输入框 + 显隐切换眼睛图标 + 「清空」按钮；
  - 写入 `settingsStore.setAuthToken(v.trim() || null)`，**严格只驻留内存、不写 `localStorage`**；
  - 旁附明确提示：`与后端 CLIPWRIGHT_API_TOKEN 一致；出于本地安全仅保存在当前标签页内存中，刷新页面后需重新输入`；
  - 令牌变更后可直接点「测试连接」验证是否通过鉴权。
- **增强版连通性与组件诊断**：
  - 点击「测试连接」同时探测 `/health` 与一个需要鉴权的轻量只读端点（如 `/api/project/list` 或健康检查回执），清晰呈现四态结果：
    1. **在线且鉴权通过**（显示 HTTP 耗时 ms + 5 项组件状态芯片：`数据库 / 大模型 / FFmpeg / HTML 渲染 / 渲染队列`）；
    2. **在线但鉴权失败（401）**（明确提示令牌缺失或不匹配，焦点可直达令牌输入框）；
    3. **协议版本不匹配**（复用 `contractMismatch` 警示）；
    4. **后端不可达**（给出本地默认端口 `8080` 与 `scripts/start.ps1` 启动排查提示）。

#### 2. 外观与体验
- **主题三态**：`跟随系统` / `暗色（推荐）` / `亮色`。在 `settingsStore` 中支持存储 `'system' | 'dark' | 'light'`（向后兼容旧的 `'dark' | 'light'` 持久化值），选择 `system` 时监听 `window.matchMedia('(prefers-color-scheme: light)')` 实时响应系统切换。
- **界面语言（真实接线 + 动态加载 JSON）**：保留语言开关并持久化到 `editorPrefs.language`；切换语言时调用 `loadAndSwitchLanguage(lang)` 按需动态加载 `src/locales/<lang>.json`（见 §6 国际化底座），切换过程给出轻加载状态，失败时回滚并 toast 提示。

#### 3. 编辑器、时间轴与预览偏好（补齐 store 既有能力）
分成「常用默认值」与「进阶与实验选项（可折叠）」两块，避免表单过载：
- **常用默认值**：
  - 默认帧率：快捷预设按钮（`24 / 25 / 30 / 60 fps`）+ 精确滑块；
  - 默认分辨率：`1080p (16:9)` / `4K (16:9)` / `竖屏 (9:16)` / `方形 (1:1)`；
  - 启用吸附（开关）+ 吸附阈值滑块（仅启用吸附时可调）；
  - 自动保存（开关）+ 自动保存间隔选择（`15s / 30s / 60s / 120s`，补齐 `setAutoSaveIntervalSec` 并持久化）。
- **进阶与实验选项**：
  - 网格吸附（`snapToGrid`）+ 网格步长秒数（`snapGridSec`）；
  - 标尺显示帧标记（`showFramesInRuler`）；
  - 预览连续解码播放（`previewContinuousPlayback`，附清晰说明：新引擎连续解码 / 关闭回退逐帧 seek）；
  - 预览性能诊断叠加层（`showPerfPanel`）；
  - 后端离线演示回退（`allowDemoFallback`，标注「仅本地体验用，生产保持关闭」）。
- **底部安全操作**：新增「恢复本机默认偏好」按钮（`window.confirm` 二次确认，仅重置 `editorPrefs`，不动后端配置与 API 地址）。

#### 4. 快捷键自定义升级
- **独立默认快捷键注册表**：将编辑器快捷键元数据（`id / category / label / defaultCombo`）抽离至共享常量 `src/features/keyboard/defaultBindings.ts`，`KeybindingEngine` 初始化即加载默认表；用户即使从未打开过编辑器，进设置页也能看到完整、分类清晰的快捷键列表并进行修改。
- **搜索与分类筛选**：支持按动作名/按键组合搜索，以及按分类标签（`全部 / 传输控制 / 时间轴编辑 / 视图导航 / 通用`）筛选。
- **冲突检测**：录制新组合键时检查是否已被其他动作占用；若冲突，行内弹出明确提示（「与『分割片段』冲突」），提供「替换原绑定（原动作清空）」或「取消」两个清晰选项，杜绝静默覆盖。

#### 5. 用量统计与素材源优化
- **用量统计**：新增右上角手动刷新按钮、离线友好空态、以及「查看管线运行明细 →」跳转链接（直达 `/pipeline-admin`）。
- **素材源**：展示已注册素材源列表、刷新按钮，以及「配置外部素材密钥 →」直达链接（直达 `/settings/backend-config`）。

---

## 6. 模块四：国际化底座与语言 JSON 动态加载（i18n Foundation）

为彻底消除“假语言开关”并为多语言扩展打好工程地基，将全站前端 UI 文案统一收口至独立语言目录并实现按需动态加载。

### 6.1 目录结构与语言包规范

```text
src/
├── locales/               # 独立语言包文件夹（每语言一个独立 JSON，Vite 自动分包）
│   ├── zh.json            # 简体中文（主源 / fallbackLng，全量 UI 文本）
│   └── en.json            # English（与 zh.json 同构键集，支持按需动态加载）
└── i18n/
    ├── index.ts           # i18next 实例初始化、import.meta.glob 动态加载器、loadAndSwitchLanguage()
    ├── types.ts           # 可用语言注册表（LocaleMeta）与键类型声明
    └── i18n.test.ts       # 动态加载、语言切换持久化、回退与 zh/en 键对齐校验
```

### 6.2 键命名域规范（Domain Namespaces）

单语言独立 JSON 内部采用清晰的一级功能域嵌套，避免扁平键冲突：

- `common`（确认/取消/保存/刷新/加载中/返回/清空/删除等高频通用词）
- `nav`（主侧栏分组与导航项、设置中心 5 大分组、活跃项目返回、引擎状态胶囊）
- `command`（`Ctrl+K` 命令面板搜索占位符、分组名、快捷动作）
- `home`（首页总控台 Hero、Quick-Start 栏、最近项目、资产盘点条、空态）
- `create`（`/create` 步进标题、稿件/选题建议/预判卡、风格/类型、配音字幕、创作提示词、高级选项、Sticky Launchpad 摘要与校验提示）
- `settings`（本机偏好各卡片、连接四态诊断、令牌安全说明、主题/语言、编辑器与预览偏好、快捷键录制与冲突提示、用量与素材源）
- `projects` / `persona` / `voice` / `types` / `plugins` / `help` / `admin` / `editor` / `export` / `agent` / `errors`（全站其余业务页与编辑器特性模块）

### 6.3 动态加载与防闪烁机制

1. **自动发现与按需分块加载**：通过 Vite `import.meta.glob<LocaleModule>('../locales/*.json')` 注册语言加载器，构建时每个 `<lang>.json` 自动产出独立 chunk；新增一门语言（如 `ja.json`）只需放入 `src/locales/` 并在语言元数据表登记即可。
2. **首屏零裸 key**：应用启动（`main.tsx`）先执行 `await initI18n(initialLang)` 加载已持久化的目标语言 JSON 后再挂载 React 根节点；同时内联/预置 `zh` 作为兜底策略（测试环境直接同步可用，保障既有 Vitest 单测不出现未初始化裸 key）。
3. **运行时动态切换**：
   - `settingsStore.setLanguage(lang)` 触发 `loadAndSwitchLanguage(lang)`：
     1. 若 `i18n.hasResourceBundle(lang, 'translation')` 为 false，则异步 `await loader()` 加载 `src/locales/<lang>.json` 并注入 `i18n.addResourceBundle(lang, 'translation', data, true, true)`；
     2. 调用 `await i18n.changeLanguage(lang)`；
     3. 同步更新 `document.documentElement.lang` 并持久化 `language` 至 `editorPrefs`；
     4. 加载失败时保留原语言并弹出可读 toast，绝不白屏或显示裸 key。
4. **回退与变量插值**：`fallbackLng: 'zh'`，统一使用 `i18next` 标准 `{{var}}` 插值（如 `共 {{count}} 个项目`）；严格不翻译后端返回的业务内容（项目名、人格名、模型输出、报错 `detail`）。
5. **分批全量迁移策略**：
   - **批次 1（随 M0–M4 同步原生零硬编码）**：`AppShellLayout`、`AppSidebar`、`SettingsLayout`、`HomePage`、`CreatePage` 及步骤组件、`ProjectCard`、`SettingsPage`、`PreferencesPanel`、`CommandPalette`、`defaultBindings`、`StandardLayout` 等所有本次新建/重构文件 100% 走 `t(...)`，同时补齐完整 `zh.json` + `en.json` 译文。
   - **批次 2（M5 全仓收口）**：按模块分批迁移剩余页面与组件（`ProjectsPage`、`VoicePage`、`Persona*`、`HelpPage`、`PluginPage`、`ExportPage`、`pages/admin/*`、`features/*`、`components/*`）的硬编码中文 UI 文本至 `src/locales/zh.json`（及对应 `en.json`），并补充自动化静态巡检测试保证无遗漏。

---

## 7. 交互细节、边界条件与降级策略

| 场景 | 预期行为 |
|---|---|
| **后端完全离线** | 首页与设置页首屏不阻塞、不闪「演示数据」；侧栏状态胶囊标红「离线」，点击浮层提示检查后端；设置页「测试连接」明确给出离线说明；创作页点「开始创作/空项目」严格遵守 `allowDemoFallback` 开关 |
| **后端开启 API 令牌但前端未填** | 全局接口 401 提示附带快捷跳转「去填写令牌」；进入设置中心「连接与状态」后输入令牌即生效，且在 SPA 内任意切页（首页/项目/编辑器/设置）绝不丢失内存态令牌 |
| **慢网络下切换懒加载子页** | 180ms 内切完无任何 loading；超过 180ms 仅在内容区展示轻骨架屏，主侧栏与设置导航栏保持可随时点选其他页面中断当前导航 |
| **某单个页面运行时崩溃** | 由 `AppShellLayout` / `SettingsLayout` 内容区局部 `ErrorBoundary` 兜底，主侧栏与设置侧栏仍可正常点击切换到其他健康页面 |
| **语言 JSON 加载失败或缺键** | 动态加载失败回滚原语言并 toast 提示；目标语言缺失某个 key 时自动 fallback 到 `zh.json`，绝不向用户展示裸 key |
| **插件贡献加载失败 / 无插件** | `nav.primary`、`nav.settings`、`settings.section` 零渲染不留空标题；`create.dub` 自动回退内置配音控件；`PluginPage` 找不到页面时在 `AppShellLayout` 内给出清晰空态与返回按钮 |
| **键盘与无障碍** | 侧栏导航、设置分组、命令面板支持完整键盘导航（`Tab` / 方向键 / `Enter` / `Esc`）；所有图标轨按钮带 `aria-label` 与 Tooltip；尊重 `prefers-reduced-motion` |

---

## 8. 分阶段实施路线图与验收标准

详细任务拆解、文件级改动清单、测试与门禁见配套 [Coding Plan](frontpage-settings-and-navigation-refresh-coding-plan-2026-11-28.md)。

### 里程碑拆分

| 阶段 | 核心交付 | 预计改动范围 |
|---|---|---|
| **M0 · i18n 动态语言包底座** | ① `src/locales/zh.json` & `en.json` 独立文件夹结构；② `src/i18n/`（`i18next` + `react-i18next` + `import.meta.glob` 动态加载器 + `loadAndSwitchLanguage`）；③ `settingsStore.language` 持久化与主题三态支持；④ `main.tsx` 启动集成与键对齐单测 | `src/locales/*`, `src/i18n/*`, `src/main.tsx`, `src/stores/settingsStore.ts` |
| **M1 · 持久外壳与无缝切换底座** | ① `AppShellLayout` + `AppSidebar`（支持折叠、`nav.primary`、健康胶囊、活跃项目返回）；② `SettingsLayout` + `settingsNav.ts`（5 组 + 2 孤儿路由补回 + 搜索 + `/types` & `/plugins` 直达）；③ `router.tsx` 嵌套路由改造 + `/settings/types` & `/settings/plugins` 重定向 + `defaultPreload: 'intent'` + 局部 Suspense + 轻量过渡；④ 清除 `StandardLayout` 与 `EditorPage` 全部硬刷新；⑤ `useHealthStore` 全局单例 + `useCreationDraftStore` 跨页草稿保持 | `router.tsx`, `layouts/`, `stores/`, `pages/admin/*`（移除独立 `ConsoleShell` 包裹）, `ProjectsPage`, `VoicePage`, `PersonaPage`, `HelpPage`, `PluginPage` |
| **M2 · 首页与「开始创作」重构（Studio Editorial）** | ① 拆分 `HomePage.tsx` 为 `HomePage.tsx`（总控台）与 `CreatePage.tsx`（含步骤子组件 + Sticky Launchpad + 高级折叠）；② 升级 `ProjectCard`（统一 16:9 网格、去齿孔、精致悬停）与 `globals.css` 质感细节；③ 新增首页 Quick-Start 输入栏（回车预填选题无缝进 `/create`）、内联项目搜索排序、创作资产盘点条；④ 移除首页编辑器快捷键页脚 | `pages/HomePage.tsx`, `pages/CreatePage.tsx`, `features/creation/*`, `components/shared/ProjectCard.tsx`, `styles/globals.css` |
| **M3 · 设置中心功能补齐** | ① 「后端连接」补齐内存态 `authToken` 输入框与四态组件级诊断；② 外观三态主题（含跟随系统）与真实动态加载语言切换；③ 编辑器/时间轴/预览完整偏好（含保存间隔、网格吸附、连续播放、性能面板、恢复默认）；④ 抽离 `defaultBindings.ts` 让快捷键冷启动可见，新增搜索、分类与冲突检测；⑤ 用量与素材源增强；⑥ 移除残缺的旧首页设置 Tab | `pages/SettingsPage.tsx`, `features/settings/*`, `features/keyboard/*`, `stores/settingsStore.ts` |
| **M4 · 命令面板与编辑器双向衔接** | ① 全局 `Ctrl+K` 命令面板（页面/设置项/最近项目/快捷动作，支持中英文检索）；② 编辑器顶栏无缝衔接入口；③ 核心链路单测与双主题视觉验收 | `components/shared/CommandPalette.tsx`, `EditorToolbar.tsx` |
| **M5 · 全仓剩余文本迁移至 `src/locales/` 与全量回归** | ① 分批迁移其余页面与特性组件的硬编码 UI 文本到 `src/locales/zh.json` & `en.json`；② 键完整性与动态分包验证；③ 全量 `typecheck` / `test` / `build` 与 E2E 回归 | `src/pages/*`, `src/features/*`, `src/components/*`, `src/locales/*` |

### 可量化验收标准（Definition of Done）

| 验收项 | 达标口径 | 验证方式 |
|---|---|---|
| **i18n 动态语言包** | ① 全站 UI 文本收敛于 `src/locales/*.json`；② 切换语言时通过异步动态加载按需拉取目标 JSON chunk（首次不加载未选语言包），切换即刻生效且刷新持久化；③ `zh.json` 与 `en.json` 键结构校验通过、缺键回退不露裸 key | Vitest 单测 + `vite build` 产物 chunk 检查 + 浏览器 Network 验证 |
| **零 SPA 硬刷新** | 除崩溃兜底外，全站无任何内部 `<a href="/">` 或 `window.location.href` 跳转；输入内存态 `authToken` 后在首页/项目/类型/插件/设置/控制台/帮助/音色/人格之间连续切换 10 次，`authToken` 始终保持不丢失 | 代码 grep 审查 + 集成/E2E 测试 |
| **零外壳卸载跳变** | 在 `AppShellLayout` 下任意切页，主侧栏 DOM 节点保持同一实例（不重挂）；在设置中心各子页间切换，二级导航栏不重挂、滚动位置不变、不重发 `/health`；`/settings/types` 与 `/settings/plugins` 无缝重定向到 `/types`、`/plugins` | Vitest DOM 实例稳定性测试 + Network 抓包 |
| **跨页草稿保留** | 在 `/create` 输入选题与文案后跳转 `/voice` 或 `/persona/forge` 再返回 `/create`，所有表单字段 100% 保留；成功创建项目后自动清空 | 单元测试 + E2E 用例 |
| **首屏启动效率** | 1280×800 桌面视口下：首页无需滚动即可看到 Quick-Start 输入栏（回车带选题进 `/create`）、3 个启动入口与第一排最近项目；`/create` 无需滚动即可在右栏看到「开始创作」主按钮与实时摘要 | 浏览器实测（1280×800 与 1440×900） |
| **设置页功能闭环** | ① 本地 API 令牌可输入/显隐/清空，发送请求自动带 `Authorization: Bearer ...`，且 `localStorage` 中无令牌明文；② `/settings/script-tools` 与 `/settings/scheduler` 可经侧栏直接访问；③ 未打开编辑器直接进设置页可查看、搜索、修改快捷键并触发冲突提示；④ 设置搜索输入关键词能秒级定位设置项与子页 | Vitest 单测 + 人工走查 |
| **插件与既有契约不退化** | `nav.primary`、`nav.settings`、`settings.section`、`create.dub` 全部既有单测通过；`npm run typecheck`、`npm run test`、`npm run build` 全部通过 | CI / 本地命令全绿 |

---

## 9. 已确认的产品裁定（Frozen Decisions · 2026-11-28）

以下 4 项产品决策已由负责人拍板冻结，作为后续 Coding Plan 与开发的唯一依据：

1. **D1 · 语言开关与 i18n 准备**：**保留语言开关**，将所有前端 UI 文本迁移到独立文件夹的独立 JSON（`src/locales/zh.json`、`src/locales/en.json`），并基于 `i18next` + Vite 动态导入支持语言 JSON 按需动态加载与持久化，为完整多语言生态做好准备。
2. **D2 · 类型与插件路径**：**统一走独立直达 `/types`、`/plugins`**；主侧栏与设置中心导航均直接指向 `/types`、`/plugins`，旧路径 `/settings/types`、`/settings/plugins` 保留兼容重定向，全站唯一页面实例。
3. **D3 · 首页视觉风格**：采用 **Studio Editorial 质感精修**——保留 ClipWright 蓝紫专业暗色基因，去网格噪点、强化表面层级与 1px 细腻边框、统一 16:9 精致项目卡片并打磨双主题一致性。
4. **D4 · 首页 Quick-Start 回车行为**：输入选题回车**预填选题并无缝进入 `/create`**，由用户在创作工作台确认/补充后再启动，不跳过确认直接触发管线。
