# 首页重构、设置页优化、全站无缝切换与 i18n 动态语言包 Coding Plan

> **配套 PRD**：[frontpage-settings-and-navigation-refresh-prd-2026-11-28.md](frontpage-settings-and-navigation-refresh-prd-2026-11-28.md)（v1.1 已裁定定稿）  
> **日期**：2026-11-28  
> **工作分支**：`ref/zam_forntpage_refresh`（基于 `fix/zam_timeline_history@7e42d3e`）  
> **工作目录**：`J:\Clipweight-Client`（纯前端变更，不改后端契约）

---

## 0. 执行总则与质量门禁

1. **增量可回退提交**：按工作包（WP）小步提交，每个提交必须可独立通过 `npm run typecheck` 与受影响单测，绝不把大改攒成单个不可审查的巨型 commit。
2. **基线先绿再动工**：M0 开工前先跑一次基线验证（`npm run typecheck`、`npm run test`、`npm run build`），记录原始通过数作为回归红线。
3. **测试先行与不变量护栏**：
   - 保持 `AGENTS.md` 全部不变量：15 个冻结插件插槽（`slots.ts`）、`create.dub` 宿主上传接管、`asText`/`textList` 渲染边界、`authToken` 仅驻留内存不落盘、Provider Schema 驱动无厂商硬编码。
   - 保留全部既有 `data-testid`（拆出 `CreatePage` 时同步迁移对应测试用例，不靠删测试或 `.skip` 变绿）。
   - `HomePage.test.tsx` 等既有单测若直接 `render(<Page />)` 且未包路由或异步 `initI18n()`，必须确保 `src/i18n` 在导入时同步预置默认 `zh` 兜底资源，保证单测零额外样板、零裸 key。
4. **每阶段收尾门禁**：
   ```powershell
   npm run typecheck
   npm run test
   npm run build
   ```
   每次 `npm run build` 需核对 `dist/assets/` 中语言 JSON 确实按独立异步 chunk 拆分产出（确认动态加载生效）。

---

## 1. 关键架构与文件拓扑规划

### 1.1 新增 / 调整核心文件一览

```text
src/
├── locales/                              # [新增] 独立语言包目录（每语言独立 JSON）
│   ├── zh.json                           # 简体中文全量 UI 文本（主源 & fallbackLng）
│   └── en.json                           # English 同构语言包（按需动态加载）
├── i18n/                                 # [新增] 国际化引擎与动态加载器
│   ├── index.ts                          # i18next 实例、import.meta.glob 动态加载、initI18n、loadAndSwitchLanguage、t()
│   ├── types.ts                          # LocaleCode、AVAILABLE_LOCALES 注册表
│   └── i18n.test.ts                      # 动态加载、持久化、回退、zh/en 键一致性测试
├── stores/
│   ├── healthStore.ts                    # [新增] 全局单例后端健康与组件状态 store（取代重复轮询）
│   ├── creationDraftStore.ts             # [新增] 「开始创作」跨页草稿 store（+ sessionStorage 文本草稿）
│   └── settingsStore.ts                  # [修改] theme 支持 system/dark/light；language 持久化与 i18n 联动；autoSaveIntervalSec setter 与 resetEditorPrefs
├── layouts/
│   ├── AppShellLayout.tsx                # [新增] 持久主工作台外壳（AppSidebar + 局部 Suspense + 内容微过渡 + ErrorBoundary）
│   ├── AppSidebar.tsx                    # [新增] 统一可折叠主侧栏（3 分组 + nav.primary + 引擎健康胶囊 + 活跃项目返回 + Ctrl+K 入口）
│   ├── SettingsLayout.tsx                # [新增] 持久设置中心二级布局（5 分组 + 插件扩展组 + 全局设置搜索）
│   ├── StandardLayout.tsx                # [修改] <a href="/"> → TanStack Router <Link to="/">，兼容 ExportPage 等调用
│   └── AppShellLayout.test.tsx           # [新增] 外壳稳定性、无硬刷新、侧栏折叠与活跃项目返回测试
├── features/
│   ├── creation/                         # [扩展] 拆解原 1821 行 HomePage 中的创作向导
│   │   ├── ScriptStep.tsx                # 01 选题、选题建议、文案、智能预判卡
│   │   ├── StyleStep.tsx                 # 02 人格 Pill + 视频类型网格（含失败重试）
│   │   ├── DubStep.tsx                   # 03 配音与字幕（完整保留 create.dub 插件让位与宿主上传回执）
│   │   ├── AdvancedOptionsAccordion.tsx  # 折叠式高级项（工作区 / 素材源 / 镜头上下限 / dry-run + 自定义徽章）
│   │   └── LaunchpadSidebar.tsx          # 右栏 Sticky Launchpad（实时摘要 / 启动按钮 / 引擎就绪度 / 折叠工作流说明）
│   ├── settings/
│   │   ├── settingsNav.ts                # [新增] 单一事实来源：5 分组导航 + 关键词索引 + /types /plugins 直达 + 补回 script-tools/scheduler
│   │   ├── consoleNav.ts                 # [保留兼容] 从 settingsNav 派生导出，不破坏历史引用
│   │   ├── PreferencesPanel.tsx          # [重构] 拆分为 Connection / Appearance / Editor / Keybindings / Usage 子分区，补齐令牌/四态诊断/完整偏好/快捷键冲突检测
│   │   └── SettingsSearchIndex.ts        # [新增] 设置项级关键词检索索引（供设置侧栏搜索与 Ctrl+K 共用）
│   └── keyboard/
│       ├── defaultBindings.ts            # [新增] 独立默认快捷键元数据表（冷启动即在设置页可见）
│       ├── KeybindingEngine.ts           # [修改] 合并 defaultBindings 与实时注册表，新增冲突检测工具 findConflicts()
│       └── useGlobalKeybindings.ts       # [修改] 从 defaultBindings 引用元信息，消除重复定义
├── components/
│   └── shared/
│       ├── ProjectCard.tsx               # [升级] Studio Editorial 16:9 精致卡片（去齿孔、统一列宽、柔和悬停操作）
│       └── CommandPalette.tsx            # [新增] 全局 Ctrl+K 命令面板（页面/设置项/最近项目/快捷动作）
├── pages/
│   ├── HomePage.tsx                      # [重构] 精简为纯「创作总控台」（Quick-Start + 3 启动卡 + 最近项目 + 资产盘点条）
│   ├── CreatePage.tsx                    # [新增] 独立 `/create` 路由页（左栏渐进表单 + 右栏 Sticky Launchpad）
│   ├── SettingsPage.tsx                  # [重构] 本机偏好页（挂载于 SettingsLayout，支持 ?section= 定位高亮与插件 settings.section）
│   ├── TypesPage.tsx                     # [新增] 规范直达 `/types` 独立页（复用 TypeCatalogPanel + 跳转类型制作器）
│   ├── PluginsPage.tsx                   # [新增] 规范直达 `/plugins` 独立页（复用 PluginsPanel）
│   └── admin/*                           # [改造] 移除各子页内重复包裹的 <ConsoleShell>，由 SettingsLayout 统一承载
└── router.tsx                            # [重构] 嵌套 Layout 路由 + /settings/types & /settings/plugins 重定向 + defaultPreload:'intent' + 局部 pending
```

---

## 2. 分阶段工作包拆解（M0 → M5）

### 阶段 M0：i18n 动态语言包底座与 Store 升级

#### WP-0.1 · 建立 `src/locales/` 与动态加载引擎 `src/i18n/`
- **新增文件**：
  - `src/locales/zh.json`、`src/locales/en.json`
  - `src/i18n/types.ts`、`src/i18n/index.ts`
- **实现要点**：
  1. `src/i18n/types.ts` 定义 `LocaleCode = 'zh' | 'en'`、`AVAILABLE_LOCALES` 元数据数组（`{ code, label, nativeLabel }`）。
  2. `src/i18n/index.ts` 使用 Vite `import.meta.glob<{ default: Record<string, unknown> }>('../locales/*.json')` 动态注册所有语言包：
     - `en.json`（及后续任何新增 `<lang>.json`）严格走动态 `import()` 异步加载，Vite 打包为独立 chunk；
     - `zh.json` 通过静态兜底导入作为 `fallbackLng: 'zh'`（或仅在 `NODE_ENV === 'test'` 同步注入、生产同样走动态加载 + `main.tsx` 启动前 `await initI18n(savedLang)`）。**推荐**：`zh.json` 作为默认兜底同步注册（体积小且杜绝任何首屏/单测裸 key），`en.json` 及后续全部扩展语言 100% 动态 `import()` 懒加载，同时 `zh.json` 也可经统一 loader 重新加载/热替换；若未来需要连 `zh` 也按需加载，只需切一行 `initI18n()` 即可。
     - 对外暴露 `initI18n(lang)`、`loadAndSwitchLanguage(lang)`、`isLocaleLoaded(lang)`、`t()` 与 `useTranslation`。
  3. 切换语言时同步设置 `document.documentElement.lang = lang`；动态加载失败时保留原语言、抛出可读错误由调用方 toast 提示。
- **验证**：`src/i18n/i18n.test.ts` 覆盖默认加载、`en` 动态按需加载与缓存复用、缺失键自动回退 `zh`、无效语言码拒绝、`zh.json` 与 `en.json` 全量叶节点键集合严格一致校验。

#### WP-0.2 · `settingsStore` 增强（语言持久化、主题三态、保存间隔、一键重置）
- **修改文件**：`src/stores/settingsStore.ts`、`src/stores/settingsStore.test.ts`、`src/main.tsx`
- **实现要点**：
  1. `theme` 扩展为 `'system' | 'dark' | 'light'`（读取旧缓存 `'dark' | 'light'` 完全兼容；`'system'` 实时监听 `prefers-color-scheme` 变化并切换 `document.documentElement` class）。
  2. `language` 持久化写入 `editorPrefs.language`（默认 `'zh'`），`setLanguage(lang)` 触发 `loadAndSwitchLanguage(lang)`；提供 `languageLoading: boolean` 状态供 UI 反馈。
  3. 补齐 `setAutoSaveIntervalSec(sec)`（范围 10–300s，持久化）与 `resetEditorPrefs()`（仅重置编辑器/外观偏好，不动 `apiBaseUrl` 与内存态 `authToken`）。
  4. 再次确认 `authToken` 绝不进入任何 `savePref(...)` 持久化路径。
  5. `src/main.tsx` 启动时按 `useSettingsStore.getState().language` 调用 `await initI18n(lang)` 后渲染 `<App />`（带失败兜底，不阻塞挂载）。
- **验证**：`npx vitest run src/stores/settingsStore.test.ts src/i18n/i18n.test.ts`。

---

### 阶段 M1：持久外壳、统一设置框架与无缝切换底座

#### WP-1.1 · 全局单例健康 Store（`useHealthStore`）与创作草稿 Store（`useCreationDraftStore`）
- **新增文件**：
  - `src/stores/healthStore.ts`（含 `src/stores/healthStore.test.ts`）
  - `src/stores/creationDraftStore.ts`（含 `src/stores/creationDraftStore.test.ts`）
- **修改文件**：`src/pages/useBackendHealth.ts`（保留原导出的纯函数 `buildHealthComponents` / `componentTone` / `EXPECTED_CONTRACT_VERSION`，并将 `useBackendHealthDetail` 委托给 `useHealthStore`，避免破坏既有消费者与单测桩）。
- **实现要点**：
  1. `healthStore` 维护唯一引用计数轮询器（30s 心跳），支持 `refreshNow()` 返回延迟 `latencyMs` 与结构化四态诊断（`ok / auth_error / contract_mismatch / offline`），供 `AppSidebar`、`CreatePage`、`SettingsPage` 共享。
  2. `creationDraftStore` 托管全部创作表单字段（`topic`, `script`, `personaId`, `pluginId`, `creativePrompt`, `creativeAvoid`, `splitMode`, `voicePick`, `autoDubPref`, `cutOnBeat`, `beatBpm`, `audio`, `selectedSources`, `wsRootChoice`, `wsAutoIndex`, `wsVision`, `dryRun`, `shotFloorPolicy`, `shotCapPolicy`, `durationOverride`），文本类字段同步写 `sessionStorage`（key: `cw_creation_draft_v1`，不含二进制/凭据），提供 `hasDraft()` 判定（供侧栏红点与清空按钮使用）和 `resetDraft()`。
- **验证**：单测验证跨组件订阅只发一次 `/health`、草稿跨卸载保留与 `resetDraft()` 清空。

#### WP-1.2 · `AppShellLayout` + `AppSidebar` + 活跃项目返回 + 消除硬刷新
- **新增文件**：
  - `src/layouts/AppSidebar.tsx`
  - `src/layouts/AppShellLayout.tsx`
  - `src/layouts/AppShellLayout.test.tsx`
- **修改文件**：
  - `src/layouts/StandardLayout.tsx`（`<a href="/">` → `<Link to="/">`，并支持 `backTo` prop）
  - `src/pages/EditorPage.tsx`（`:807, :824` `window.location.href = '/'` → `navigate({ to: '/' })`）
  - `src/styles/globals.css`（新增 `.cw-route-enter` 轻量内容入场动画，配合 `@media (prefers-reduced-motion: reduce)`）
- **实现要点**：
  1. `AppSidebar` 完整落实 PRD §4.2 信息架构：
     - 顶部：品牌 Logo + 折叠按钮（状态持久化至 `localPrefs`；`≥1280px` 进入 `/settings/*` 或 `/pipeline-admin` 时自动临时折叠为 `64px` 图标轨，离开设置域恢复用户偏好）；
     - 快捷区：主按钮「开始创作」（`/create`，有未提交草稿时显示微弱蓝点）+「`Ctrl+K` 快速跳转」触发条；
     - 导航分组：**工作台**（首页 `/`、我的项目 `/projects`）、**创作资产**（视频类型 `/types`、创作人格 `/persona`、音色库 `/voice`、插件扩展 `/plugins` + `nav.primary` 插件项，沿用 `usableContributions` & `safePluginPath`）；
     - 底部固定区：**返回编辑胶囊**（当 `projectStore.projectId` 非空且当前不在 `/editor/*` 时显示，支持 `×` 隐藏）、**紧凑引擎状态胶囊**（点开 Radix Popover 显示 5 项组件健康与一键刷新/去设置）、设置（`/settings`）、帮助（`/help`）。
  2. 所有导航链接使用 TanStack Router `<Link preload="intent">`，实现悬停预加载。
  3. `AppShellLayout` 内部将 `<Suspense fallback={<ContentSkeleton />}>` 与 `<ErrorBoundary>` 包裹在 `<Outlet />` 内容区，确保切换页面时侧栏永不卸载、永不闪烁。
  4. 所有 UI 文案原生走 `t('nav.*')` / `t('common.*')`。

#### WP-1.3 · `SettingsLayout` + 统一导航源 `settingsNav.ts` + 移除控制台子页独立 `ConsoleShell`
- **新增文件**：
  - `src/features/settings/settingsNav.ts`（单一事实来源，含 5 大分组、每项 `to / labelKey / descKey / code / icon / keywords / isStandalone`）
  - `src/features/settings/SettingsSearchIndex.ts`（索引全部本机偏好卡片/设置行关键词 + 控制台子页关键词）
  - `src/layouts/SettingsLayout.tsx`
  - `src/pages/TypesPage.tsx`（规范 `/types` 页：页头 + 快捷跳 `/settings/type-maker` + `<TypeCatalogPanel />`）
  - `src/pages/PluginsPage.tsx`（规范 `/plugins` 页：页头 + `<PluginsPanel />`）
- **修改文件**：
  - `src/features/settings/consoleNav.ts`（改为从 `settingsNav.ts` 派生 `CONSOLE_NAV`，保持导出签名兼容）
  - `src/pages/admin/*.tsx`（批量移除页面内 `<ConsoleShell>` 包装，保留 `<ConsoleHeading>` 与 `<StatusPill>`；将 `ConsoleShell.tsx` 降级为纯导出原语文件或透传容器，防止外部/测试单测直接渲染某 admin 页报错——**关键技巧**：把 `ConsoleShell` 改为检查上下文 `useContext(InsideSettingsLayoutContext)`，若已在 `SettingsLayout` 内则直接渲染 `<>{children}</>`，独立单测直接 render 某 admin 页时仍优雅渲染，**零破坏全部既有 `admin/*.test.tsx`**！）
- **实现要点**：
  1. `settingsNav.ts` 补齐 2 个遗漏路由：`/settings/script-tools`（脚本工具）归入「媒体与工具」、`/settings/scheduler`（定时调度）归入「运维与自动化」。
  2. 「插件管理」与「视频类型总览」在设置侧栏中直接 `<Link to="/plugins">` / `<Link to="/types">`，贯彻裁定 D2。
  3. `nav.settings` 插件贡献项追加在底部「插件扩展」组，无贡献时不渲染分组标题。
  4. 左侧搜索框支持中英文/代码即时过滤；命中本机偏好具体项时，展示直达条目，点击跳转到 `/settings?section=<sec>&highlight=<field>` 并平滑滚动高亮。

#### WP-1.4 · `router.tsx` 嵌套布局路由重构与独立外围页接入 `AppShellLayout`
- **修改文件**：
  - `src/router.tsx`
  - `src/pages/ProjectsPage.tsx`、`src/pages/VoicePage.tsx`、`src/pages/PersonaPage.tsx`、`src/pages/PersonaDetailPage.tsx`、`src/pages/PersonaForgePage.tsx`、`src/pages/HelpPage.tsx`、`src/pages/PluginPage.tsx`
- **实现要点**：
  1. `router.tsx` 重构为 PRD §3.1 嵌套路由树：
     - `appShellRoute`（id: `'app-shell'`, component: `AppShellLayout`）作为工作台所有页面的父路由；
     - `settingsLayoutRoute`（id: `'settings-layout'`, getParentRoute: `() => appShellRoute`, component: `SettingsLayout`）作为 `/settings`、`/settings/*` 与 `/pipeline-admin` 的父路由；
     - `/types` → `TypesPage`，`/plugins` → `PluginsPage`；
     - `/settings/types` → `beforeLoad: () => { throw redirect({ to: '/types' }); }`；
     - `/settings/plugins` → `beforeLoad: () => { throw redirect({ to: '/plugins' }); }`；
     - `createRouter({ routeTree, defaultPreload: 'intent', defaultPreloadDelay: 50, defaultPendingMs: 180, defaultPendingMinMs: 250 })`。
  2. `ProjectsPage`、`VoicePage`、`PersonaPage`、`HelpPage`、`PluginPage` 移除各自重复的「返回工作台」孤立壳与顶部全宽返回栏，适配 `AppShellLayout` 内容区滚动容器（注意 `VoicePage` 的 `embedded` 弹窗模式保持原样不变！）。
- **验证**：
  - `AppShellLayout.test.tsx` 验证跨页切换时 `AppSidebar` 与 `SettingsLayout` 侧栏 DOM 实例不卸载；
  - 验证 `/settings/types` → `/types`、`/settings/plugins` → `/plugins` 重定向；
  - 全局 grep 确认除 `ErrorBoundary.tsx` 兜底外无 `<a href="/">` 或 `window.location.href = '/'`。

---

### 阶段 M2：首页与「开始创作」重构（Studio Editorial 质感精修）

#### WP-2.1 · Studio Editorial 视觉精修（`globals.css` + `ProjectCard`）
- **修改文件**：`src/styles/globals.css`、`src/components/shared/ProjectCard.tsx`
- **实现要点**：
  1. 精修 `.light` 亮色表面变量（底色 `#F8F9FC`、卡片 `#FFFFFF`、悬停 `#F1F3F9`、清晰边框 `#E2E5EE`），确保暗/亮双主题对比度一致；补充 `.cw-surface-card`、`.cw-tabular` 与柔和环境漫射工具类。
  2. 重构 `ProjectCard.tsx`：
     - 移除 `featured` 6 列 / 3 列不等宽逻辑，外层由网格控制统一 `aspect-video` 16:9 卡片；
     - 移除胶片齿孔装饰条，升级为无框 16:9 封面 + 底部轻渐变 + 左上类型色点徽标 + 右下等宽时长角标；
     - 保留全部既有交互（点击打开、重命名、移动文件夹、标签增删、刷新封面、复制、导出归档、软删除二次确认）和 `asText` 边界。
- **验证**：`npm run test` 确认 `globals.test.ts` 与项目卡片相关测试全绿。

#### WP-2.2 · 重构首页总控台（`HomePage.tsx`）
- **修改文件**：`src/pages/HomePage.tsx`、`src/pages/HomePage.test.tsx`
- **实现要点**：
  1. 移除原 6 个伪 Tab 状态、`HomeSidebar`、`Backdrop` 网格噪点、重复 Hero 与底部编辑器快捷键页脚；`HomePage.tsx` 精简至 ~300 行。
  2. 实现三大区块（PRD §4.3）：
     - **Quick-Start Hero**：精简标题 + **Quick-Start 选题输入栏**（输入回车写入 `creationDraftStore.setTopic(val)` 并 `navigate({ to: '/create' })`，符合裁定 D4）+ 3 张紧凑启动入口卡（AI 引导制作 `/create`、空白时间轴 `openBlank`、从模板开始 `TemplateGallery`）；
     - **最近项目**：标题行内置轻量搜索框 + 排序切换（最近编辑 / 名称）+「全部项目 →」；整齐 16:9 响应式网格展示最近 8 项；加载态用 `SkeletonCardGrid`（绝不闪「演示数据」）；空态分场景引导；
     - **创作资产盘点条（Studio Overview Strip）**：4 个紧凑入口卡（视频类型数 → `/types`、创作人格数 → `/persona`、克隆音色数 → `/voice`、已启用插件数 → `/plugins`），后台静默并行拉取，失败显示 `—`。
  3. 保留 `guardNotice`（`sessionStorage.cw_guard_notice`）展示与 `openBlank` 的 F-05 离线与 `allowDemoFallback` 校验。
  4. 全部文案接入 `t('home.*')`。

#### WP-2.3 · 独立「开始创作」工作台（`CreatePage.tsx` 与步骤子组件）
- **新增文件**：
  - `src/pages/CreatePage.tsx`
  - `src/features/creation/ScriptStep.tsx`
  - `src/features/creation/StyleStep.tsx`
  - `src/features/creation/DubStep.tsx`
  - `src/features/creation/AdvancedOptionsAccordion.tsx`
  - `src/features/creation/LaunchpadSidebar.tsx`
  - `src/pages/CreatePage.test.tsx`（承接并扩展原 `HomePage.test.tsx` 中所有创作表单用例）
- **实现要点**：
  1. 页面数据全部绑定 `useCreationDraftStore`，切去 `/persona/forge`、`/voice`、`/settings/providers` 后返回，已填内容零丢失，且重新进入时静默刷新人格/类型/音色列表。
  2. 左栏 4 核心步骤 + 折叠式「高级制作选项」（工作区、素材源、镜头下限/上限 D23、`dry-run`），折叠头实时展示非默认配置摘要徽章。
  3. 右栏 `LaunchpadSidebar`（`lg:sticky lg:top-6`）：实时步骤完成状态、预估时长、字幕段数、三态配音摘要（`data-testid="launch-summary-dub"`）、类型摘要（`data-testid="launch-summary-type"`）、主启动按钮与错误区、共享 `useHealthStore` 的紧凑组件芯片（异常项带直达 `/settings/providers` 或 `/settings/backend-config` 链接）、折叠式 4 步流程说明。
  4. **严格守住全部既有契约**：`create.dub` 插槽（`optionSources` + `onValuesChange` 稳定引用 + 宿主 `File` 上传与回执）、F-01~F-11 全部规则、全部既有 `data-testid`。
  5. 全部文案接入 `t('create.*')`。
- **验证**：`npx vitest run src/pages/HomePage.test.tsx src/pages/CreatePage.test.tsx src/pages/HomePage.splitScript.test.ts`。

---

### 阶段 M3：设置中心功能补齐与体验优化

#### WP-3.1 · 独立默认快捷键注册表与冲突检测
- **新增文件**：`src/features/keyboard/defaultBindings.ts`
- **修改文件**：`src/features/keyboard/KeybindingEngine.ts`、`src/features/keyboard/useGlobalKeybindings.ts`、`src/features/keyboard/KeybindingEngine.test.ts`
- **实现要点**：
  1. 将 `useGlobalKeybindings.ts` 中全部快捷键静态元信息（`id, defaultCombo, labelKey, categoryKey`）抽离至 `DEFAULT_KEYBINDINGS` 数组。
  2. `KeybindingEngine.listAllWithDefaults()` 合并默认表与运行时动态注册项（含插件贡献快捷键），设置页消费此方法——**无需先打开编辑器，冷启动即可见全部快捷键**。
  3. 新增 `findKeybindingConflicts(targetId, candidateCombo)`：按归一化修饰键+主键比对所有生效绑定，返回冲突动作列表。
- **验证**：单测验证冷启动非空列表、自定义覆盖优先级、冲突精准命中与恢复默认。

#### WP-3.2 · `PreferencesPanel` 与 `SettingsPage` 功能全面补齐
- **修改文件**：`src/pages/SettingsPage.tsx`、`src/features/settings/PreferencesPanel.tsx`
- **新增测试**：`src/features/settings/PreferencesPanel.test.tsx`
- **实现要点**：
  1. 支持 URL 查询参数 `?section=connection|appearance|editor|keybindings|usage` 与 `&highlight=<key>`，命中后自动滚动到目标分区并触发短时主色描边高亮。
  2. **连接与状态**：
     - API 地址 +「恢复默认（同源）」按钮；
     - **新增本地 API 令牌输入框**（`type="password"` + 显隐切换 + 清空；写入 `settingsStore.setAuthToken`；安全提示文案；绝不写 `localStorage`）；
     - 升级「测试连接」：并行/串联探测 `/health` 与鉴权检查，输出四态徽标（在线+耗时 ms / 401 令牌不匹配 / 协议版本不匹配 / 离线）+ 5 项组件状态芯片。
  3. **外观与体验**：
     - 主题三态分段控件（跟随系统 / 暗色 / 亮色）；
     - **语言切换**：从 `AVAILABLE_LOCALES` 渲染，点击调用 `settingsStore.setLanguage(code)` 触发动态 JSON 加载并展示加载微态，全站即时刷新语言。
  4. **编辑器与时间轴**：
     - 常用：帧率预设（24/25/30/60）+ 滑块、分辨率（1080p/4K/竖屏 9:16/方形 1:1）、启用吸附与阈值、自动保存与间隔（15s/30s/60s/120s）；
     - 进阶（可折叠）：网格吸附与步长、标尺帧标记、预览连续解码播放（`previewContinuousPlayback`）、预览性能诊断（`showPerfPanel`）、离线演示回退（`allowDemoFallback`）；
     - 底部「恢复默认本机偏好」（二次确认）。
  5. **快捷键自定义**：分类 Tab + 搜索框 + 录制冲突检测（冲突时行内提供「替换并清空原动作 / 取消」）。
  6. **用量与素材源**：用量增加刷新按钮与「查看管线监控 →」；素材源增加「前往后端配置 →」；末段保留 `<Slot name="settings.section" />`（无贡献零占位）。
  7. `SettingsPage` 移除旧的 17 张 `ConsoleEntriesPanel` 卡片墙（全部控制台入口已收拢至持久左侧 `SettingsLayout`）。
- **验证**：`PreferencesPanel.test.tsx` 重点断言：① 输入令牌后 `useSettingsStore.getState().authToken` 更新且 `localStorage` 无明文；② 切换 `en` 动态加载英文 JSON 并更新页面文字；③ 冷启动展示完整快捷键并触发冲突提示；④ 401 / 离线 / 正常四态诊断正确渲染。

---

### 阶段 M4：全局命令面板（`Ctrl+K`）与编辑器双向衔接

#### WP-4.1 · 全局命令面板 `CommandPalette`
- **新增文件**：`src/components/shared/CommandPalette.tsx`、`src/components/shared/CommandPalette.test.tsx`
- **修改文件**：`src/router.tsx`（挂载在 `rootRoute`）、`src/features/timeline/components/EditorToolbar.tsx`（顶栏新增轻量的「快速切换 / 设置」入口按钮）
- **实现要点**：
  1. 全局监听 `Ctrl+K` / `Cmd+K`（编辑器内焦点在输入框时可配置不拦截或仅拦截非编辑态；打开时通知 `keybindingEngine.setModalOpen(true)` 防止误触编辑器单键快捷键）。
  2. 4 组检索结果（支持当前语言标题 + 英文代码 + 关键词匹配）：
     - 页面跳转（首页、开始创作、项目、类型、人格、音色、插件、帮助、全部 19 个设置/控制台页）
     - 具体设置项（来自 `SettingsSearchIndex`，回车直达 `/settings?section=...&highlight=...`）
     - 最近项目（懒加载最近 5 条，回车进 `/editor/$projectId`）
     - 快捷动作（切换暗/亮主题、切换语言、测试后端连接、新建空白项目）
  3. 完整键盘导航（`↑/↓/Enter/Esc`）与焦点恢复。
- **验证**：`CommandPalette.test.tsx` 覆盖快捷键唤起、搜索过滤（搜“令牌”“PROV”“帧率”）、键盘选中跳转、`Esc` 关闭。

---

### 阶段 M5：全仓剩余 UI 文本迁移至 `src/locales/` 与全量回归收口

为落实裁定 D1（“将所有的文本迁移到一个独立文件夹的独立 JSON 中”），在 M0–M4 所有新写/重构代码已 100% 走 `t(...)` 的基础上，将仓库其余页面与组件的硬编码 UI 文本分 4 个可控子批次收口至 `src/locales/zh.json` & `src/locales/en.json`：

| 子包 | 覆盖目录 / 文件 | 目标语言域 |
|---|---|---|
| **WP-5.1** | 外围业务页：`ProjectsPage`, `VoicePage`, `PersonaPage`, `PersonaDetailPage`, `PersonaForgePage`, `HelpPage`, `PluginPage`, `ExportPage`, `NotFoundView`, `RouteErrorFallback`, `ErrorBoundary` | `projects`, `voice`, `persona`, `help`, `plugins`, `export`, `errors` |
| **WP-5.2** | 设置与系统控制台子页：`src/pages/admin/*.tsx`（18 个管理页）及 `src/features/settings/*.tsx`（`PersonaGalleryPanel`, `TypeCatalogPanel`, `TypeSpecEditor`, `PluginsPanel`, `RenderOpsSection`） | `admin`, `types`, `plugins`, `settings` |
| **WP-5.3** | 编辑器核心界面与通用组件：`EditorPage`, `EditorLayout`, `EditorToolbar`, `AssetPanel`, `PreviewPanel`, `TimelinePanel`, `PropertiesPanel`, `HistoryPanel`, `ShortcutCheatSheet`, `WorkspaceMaterialsPanel`, `TemplateGallery`, `ChatForgeDrawer`, `CreativePromptField`, `src/components/ui/*` | `editor`, `timeline`, `preview`, `properties`, `assets`, `common` |
| **WP-5.4** | Agent / Copilot / Supervisor / Task / Pipeline / GenUI / Animation 面板文案 + 全仓巡检测试 | `agent`, `copilot`, `supervisor`, `task`, `pipeline`, `animation` |

- **迁移纪律**：
  1. 只迁移**面向用户的静态 UI 文本**（标题、标签、按钮、占位符、提示语、空态、前端校验错误）；不改写后端 API 返回字段、代码日志 `console.warn`、正则模式及 `data-testid`。
  2. 每完成一个子包，立即补齐 `src/locales/zh.json` 与 `src/locales/en.json` 对应键，并运行受影响单测 + `i18n.test.ts` 键一致性校验，确保 `zh`/`en` 100% 对齐、既有中文断言测试全部保持绿色。
  3. WP-5.4 新增自动化静态检查脚本（`scripts/check-i18n-keys.mjs` 或 Vitest 用例），校验：
     - `zh.json` 与 `en.json` 键集合完全一致、无空串；
     - `src/locales/*.json` 无损坏 JSON、构建产物中语言包独立分块。

---

## 3. 风险点与应对策略

| 风险 | 影响 | 缓解措施 |
|---|---|---|
| **拆分 `HomePage.tsx` 导致既有 492 行 `HomePage.test.tsx` 大面积断言失效** | 回归成本高、易漏掉 F-01~F-12 既有修复 | 在 WP-2.2/2.3 将原 `HomePage.test.tsx` 拆分为 `HomePage.test.tsx`（总控台用例）+ `CreatePage.test.tsx`（原全部创作步骤/F-01~F-12 用例），逐条对齐保留 `data-testid`，零删用例 |
| **admin 单测直接 `render(<ProvidersPage />)` 不经过 `SettingsLayout`** | 移除 `<ConsoleShell>` 后单测可能缺少上下文 | `ConsoleShell` 采用 Context 感知透传：在 `SettingsLayout` 内透传 `children`，独立单测渲染时仍可正常输出内容 |
| **i18n 异步加载导致首屏或单测闪出裸 key** | 视觉闪烁 / 既有单测按中文文本查询失败 | `zh.json` 同步兜底注册，`main.tsx` 在挂载前 `await initI18n(savedLang)`；非默认语言（`en.json` 等）纯异步按需 chunk 加载 |
| **M5 全仓文本迁移体量大（159+ 特性文件）** | 一次性修改易引入语法或测试回归 | 明确划分为 WP-5.1～5.4 四个独立可合并批次，每批单独跑 `typecheck` + 对应目录单测 + 键一致性校验 |
| **TanStack Router 嵌套路由 `useParams` 路径 ID 变更** | 详情页如 `PersonaDetailPage` / `TypeDetailPage` / `PluginPage` `useParams({ from })` 报错 | 改造 `router.tsx` 时统一核对所有 `useParams({ from: ... })`（路径字符串不变，仅父路由为 pathless layout，需用单测与 `typecheck` 逐一确认） |

---

## 4. 实施进度台账（2026-11-28 实录）

| 工作包 | 状态 | 对应提交 | 验证结果 |
|---|---|---|---|
| 基线确认 | 已完成 | `1d217c6` | `tsc --noEmit` 通过 · 180 文件 / 1454 passed（5 skipped） |
| WP-0.1 & WP-0.2 · i18n 动态语言包底座 + `settingsStore` 升级 | 已完成 | `bc5d28e` | `i18n.test.ts` + `settingsStore.test.ts` 16/16 passed；`dist/assets/en-*.js` 独立异步 chunk |
| WP-1.1 · `healthStore` & `creationDraftStore` | 已完成 | `b40881c`、`ea45a73` | `healthStore.test.ts` + `creationDraftStore.test.ts` + `useBackendHealth.test.tsx` 16/16 passed |
| WP-1.2 ~ WP-1.4 · `AppShellLayout` / `SettingsLayout` / 嵌套路由 / 去硬刷新 | 已完成 | `2c70ea9` | `AppShellLayout.test.tsx` 5/5 passed；全站除 `ErrorBoundary` 兜底外 0 处硬刷新 |
| WP-2.1 ~ WP-2.3 · Studio Editorial 首页、16:9 `ProjectCard`、独立 `/create` 启动台 | 已完成 | `2e8db3e` | `HomePage.test.tsx` + `CreatePage.test.tsx` + `splitScript` 26/26 passed |
| WP-3.1 ~ WP-3.2 · 快捷键冷启动与冲突检测 + 设置中心功能补齐 | 已完成 | `b08029e` | `PreferencesPanel.test.tsx` + `KeybindingEngine.test.ts` 17/17 passed |
| WP-4.1 · 全局 `Ctrl+K` 命令面板与编辑器衔接 | 已完成 | `13e66f3` | `CommandPalette.test.tsx` + `EditorToolbar.test.tsx` 15/15 passed |
| WP-5.1 · 外围业务页与错误边界文本迁入 `src/locales/` + 静态巡检脚本 | 已完成 | `0ee5d18`、`ea45a73`、`871e930` | `check-i18n` 455 keys 对齐；新增 `npm run check:i18n` |
| WP-5.1b & WP-5.2a · 其余外围页面与 `features/settings/*` 面板全量外置 | 已完成 | `2b0b94b` | 23 文件 +538 keys（总 993 keys）；33 文件 / 237 passed |
| WP-5.2b · 管理控制台 20 页（`pages/admin/*`）全量外置 | 已完成 | `19a4ee1` | 20 文件 +570 keys（总 1563 keys）；11 文件 / 95 passed |
| WP-5.3 · 编辑器核心与素材/属性/时间线/预览/通用组件全量外置 | 已完成 | `a76a7cd` | 36 文件 +743 keys（总 2306 keys）；66 文件 / 439 passed |
| WP-5.4 · Agent / Copilot / Supervisor / Task / Pipeline / Plan / GenUI / Plugins / 核心服务全量外置 | 已完成 | `4812a51` | 79 文件 +893 keys（总 3199 keys）；90 文件 / 825 passed |
| WP-5.5 · 残余快捷键表 / HTTP 状态错误 / 嵌套模板收口与全量回归验收 | 已完成 | `97e4ab7` | 33 文件 +113 keys（**总 3,312 keys** 100% 对齐，全仓残留硬编码 UI 文本 0 处）；`tsc --noEmit` 通过；**187 文件 / 1471 passed（5 skipped）**；`npm run build` 成功（`dist/assets/en-BmIBLrsr.js` 独立异步 chunk 136.76 kB / gzip 57.11 kB） |
