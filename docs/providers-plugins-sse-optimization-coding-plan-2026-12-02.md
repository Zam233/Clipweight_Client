# ClipWright / 帧艺 — Provider 设置页、插件体系与编辑器 SSE 流全链路优化 Coding Plan

> **版本**：v1.0  
> **日期**：2026-12-02  
> **对应 PRD**：[providers-plugins-sse-optimization-prd-2026-12-02.md](providers-plugins-sse-optimization-prd-2026-12-02.md)（v1.0）  
> **工作分支**：`ref/zam_frontend_refresh`（接续 `0d15fc5`）  
> **默认采用产品裁定（PRD §8 推荐方案，开工前可按需覆盖）**：
> - **D1**：Provider 已保存密钥以**只读掩码芯片**展示，提供「设为当前 (↑) / 替换 / 删除」，杜绝密码框内编辑掩码导致密钥覆写或静默丢弃；
> - **D2**：`/plugins` 页面升级为全宽列表 + **右侧 5-Tab 单插件详情抽屉**（`概览 / 配置 / 贡献与影响 / 权限与安全 / 错误日志`），取代 6 个碎片弹窗；
> - **D3**：插件「运行自检」按钮**按能力动态显示**（仅当该插件注册了 `<id>_doctor` 工具时展示）；
> - **D4**：统一时间线模式下，客户端错误、停止提示、对话式编辑/上传回执以**本地瞬态时间线条目**注入时间线（带重试/忽略动作，切会话自动清理）。

---

## 0. 执行纪律与全局门禁

1. **原子提交**：每完成 1 个工作包（WP），立即执行该 WP 的定向门禁校验，全绿后执行一次原子 `git commit`（只显式 `git add` 本 WP 变更文件，绝不提交工作区中既有的 3 个外部未跟踪文件）。
2. **每 WP 必跑门禁**：
   ```powershell
   npm run typecheck && npm run check:i18n && npx vitest run <受影响测试集>
   ```
   每完成一个里程碑（M0 / M1 / M2 / M3），追加全量门禁：
   ```powershell
   npm run typecheck && npm run check:i18n && npm run test && npm run build
   ```
3. **不可破坏的架构红线（对齐 `AGENTS.md`）**：
   - 不增删/改名 15 个冻结插件槽位（`src/features/plugins/slots.ts`），保持受控代理 `executePluginAction` 与沙箱授权门禁；
   - 全部新增/改动 UI 文案 **100% 同步写入 `src/locales/zh.json` 与 `src/locales/en.json`**，严禁硬编码中英文或字面 Markdown `**`；
   - 所有模型输出、后端接口字段、插件 manifest 与 SSE `detail` 一律经 `asText` / `textList` 渲染（#13）；
   - Provider 表单严格按后端 `config_schema` 与 `provider_meta` 驱动，禁止写死厂商分支（#24）；
   - `taskStore` 按 `taskId` 原子切换（#15），SSE 遵守引用计数与终态关流（#17），`capped` 独立第三终态（#21），「停止」走真实后端中止（#20），`display_spec` 契约严守双道闸（#26）；
   - 同步维护既有单测契约（特别是 `contractSource.test.ts`、`ProvidersPage.test.tsx`、`PluginsPage.test.tsx`、`PluginBundleFrame.test.tsx`、`sseStream.reconnect.test.ts`、`AgentPanel.test.tsx`、`AgentPanel.creativePrompt.test.ts`、`AgentPanel.shotFloor.test.ts`），**零删减安全断言**。

---

## 1. 里程碑与工作包总览（4 阶段 · 12 个 WP）

```mermaid
flowchart LR
    M0["M0: 公共基建与 9 项 P0 止血<br/>WP-0.1 ~ WP-0.3"] --> M1["M1: 核心契约、状态同步与流式韧性<br/>WP-1.1 ~ WP-1.4"]
    M1 --> M2["M2: 信息架构重构与交互精修<br/>WP-2.1 ~ WP-2.3"]
    M2 --> M3["M3: 高频流性能优化与全量验收<br/>WP-3.1 ~ WP-3.2"]
```

| 阶段 | WP | 主题 | 覆盖 PRD 缺陷/特性 | 预计规模 |
|---|---|---|---|---|
| **M0** | **WP-0.1** | 公共基建 + Provider P0 止血 | `extractApiErrorMessage`、`<ConfirmDialog />`、B1/B2/B3 | 5 文件 + 单测 |
| | **WP-0.2** | 插件体系 P0 止血 | P1（`contractSource` 解包）、P2（`PluginPanel` `owner` + P8/P9）、P3（`PluginBundleFrame` `postMessage` + P14） | 7 文件 + 单测 |
| | **WP-0.3** | 编辑器 SSE P0 止血 | S1（统一时间线本地错误/中止回显 D4）、S2（`sseStream` 200-EOF 防死循环）、S3（切项目中止在途流与加载校验） | 7 文件 + 单测 |
| **M1** | **WP-1.1** | Provider 密钥芯片化、Schema 合规与竞态修复 | D1 密钥管理、B4–B17（`ProviderSchemaFields`、`provider_meta`、代际锁、粒度 `busy`、`asText`、错误透出、参数校验） | 7 文件 + 单测 |
| | **WP-1.2** | 插件配置编辑、缓存失效与宿主插槽一致性 | P4–P7、P10–P13、P15–P19（`ConfigValueInput` 草稿/掩码、安全 YAML、配置失效刷新、`PluginPage`、`PluginLayoutRenderer`、`TimelinePanel`/`CreatePage`/`AppOverlayHost`/`SlotIcon`） | 12 文件 + 单测 |
| | **WP-1.3** | 编辑器 SSE 传输层统一与副流收口 | S8/S9/S10/S11/S12/S16（统一 `ssePost`、超时 vs 取消区分、禁部分流双发、未连不标 `live`、`WorkspaceMaterialsPanel` 关流、`textMotion` `apiBase` & 切片段关流） | 8 文件 + 单测 |
| | **WP-1.4** | 任务终态 `capped`、Resume 重连、5s 轮询与渲染安全 | S4/S5/S6/S7/S15/S17/S19（`capped` 识别+终态补水、Resume 重开流、按 `taskId` 隔离 `streamLink`、修 5s 轮询风暴、`stopRunningTask`、8 处 `asText`/数字守卫） | 13 文件 + 单测 |
| **M2** | **WP-2.1** | Provider 设置页 UX 焕新 | 脏态守卫 +「保存并测试」、`toast()` + 源列表状态、两步引导、可搜索/批量模型目录、角色孤儿告警、折叠高级项、跨页引导与 ARIA | 6 文件 + 单测 |
| | **WP-2.2** | 插件页全宽工作台与 5-Tab 详情抽屉（D2/D3） | 全宽布局 + KPI 条 + 搜索筛选、人类名 + 5 态徽标、`<PluginDetailDrawer />` 5 Tab（概览/配置/贡献/权限/错误）、`<ConfirmDialog />` 替换 `window.confirm` | 9 文件 + 单测 |
| | **WP-2.3** | 编辑器流式健康态露出与时间线/副驾驶交互打磨 | S13/S18/S20（顶栏/状态栏 `streamLink` 徽标与重连、`LiveStreamBanner` 锚定计时+空闲免误报、`SessionTimeline` 锚点与分页止停、`EventFeed` 去双滚动+滚底、`ComposerBar` 回车、统一 `confirmActions`） | 10 文件 + 单测 |
| **M3** | **WP-3.1** | 60 tok/s 高频流性能优化 | S14（`chunk`/`thinking` rAF 合批、增量 O(1) `useEditorAiBadge`、分片缓存 `Markdown`、`EventFeed` 窗口化、停用无用 `setLiveReasoning`、单次 `mergeCallRows`）+ 性能单测 | 8 文件 + 单测 |
| | **WP-3.2** | 全仓回归门禁、多视口实机巡检与台账收口 | 全仓 `typecheck` + `check:i18n` + 全量 Vitest + `vite build` + 实机巡检截图验证 + 更新 §4 台账 | 验收收口 |

---

## 2. 逐工作包详细实施方案

---

### 阶段 M0：公共基建与 9 项 P0 阻断缺陷止血

#### WP-0.1 · 公共基建 + Provider 设置页 P0 止血（B1 / B2 / B3）
- **新增文件**：
  - `src/services/api/errorMessage.ts`：统一导出 `extractApiErrorMessage(err: unknown, fallback: string): string`，按 `err.userMessage → response.data.detail（字符串或数组首项）→ err.message → fallback` 提取，避免 400/401/422 被 Axios 通用英文文案吞掉。
  - `src/components/ui/ConfirmDialog.tsx`：基于 `Z_SECURITY` + `useModalKeybindingGuard` + `Escape` 关闭的轻量应用内确认弹窗组件（支持 `variant: 'danger' | 'primary'`、`confirmLabel`、`cancelLabel`、`detail`），后续供 Provider、插件页与 `executePluginAction` 统一复用。
- **修改文件**：
  - `src/pages/admin/ProvidersPage.tsx`：
    1. **修复 B1**：模型重命名 `<input>` 改为受控 `value={renameDraft} onChange={(e) => setRenameDraft(e.target.value)}`；`<Check>` 与 `Enter` 均提交 `renameDraft.trim()`，空白名直接阻止或回退。
    2. **修复 B2**：`startNew(targetKind?: ProviderKind)` 支持显式传入目标 `kind`，从 `providersForKind(available, targetKind ?? kind)[0] ?? ''` 取默认 Provider；首次 `available` 加载完成且处于未修改的新建态时，自动将空 `form.provider` 同步为当前 `kind` 的首个 Provider。
    3. **修复 B3**：角色源下拉 `onChange` 改为 `void bindRole(role, e.target.value, undefined)`；当 `sourceId === ''` 时显式解绑传 `''`，否则由 `model ?? enabled[0]?.id ?? ''` 正常回退到首个启用模型。
  - `src/pages/admin/ProvidersPage.test.tsx`：补充 B1（点 `<Check>` 提交新名）、B2（`LLM → TTS` 切 Tab 后 `form.provider` 与 Schema 切换正确）、B3（绑定带启用模型的源自动选中首模型）回归用例。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/pages/admin/ProvidersPage.test.tsx src/services/api/providers.test.ts
  ```

---

#### WP-0.2 · 插件体系 P0 止血（P1 / P2 / P3 + P8 / P9 / P14）
- **修改文件**：
  - `src/features/genui/contractSource.ts` & `src/features/genui/contractSource.test.ts`：
    1. **修复 P1**：`fetchDisplaySpecContracts()` 改为 `const { data } = await getApiClient().get('/api/plugin/contributions?kind=display_spec')`，同时兼容后端或旧桩直返对象形态（`contractsFromResponse(data ?? raw)`）；
    2. 新增模块级 `generation` 代际锁（与 `usePluginSlots.ts` 同口径），`onPluginSlotsInvalidated` 触发时递增 `generation`、清空 `cache` 并通知订阅组件立即置空 `new Map()`，防止禁用前的在途响应回写覆盖；
    3. 同步修正 `contractSource.test.ts` mock 为真实 `AxiosResponse` 结构 `{ data: response }` 并追加代际竞态单测。
  - `src/features/assets/PluginPanel.tsx` & `src/features/plugins/usePluginUI.ts`：
    1. **修复 P2**：`PluginTabView` 渲染 `<PluginLayoutRenderer layout={layout} owner={pluginId} stateKey={`${pluginId}:panel`} contributionId={`${pluginId}_panel`} />`；
    2. **修复 P8**：`usePluginUI` 同时兼容旧 `data.widgets` 与新版 `data.slots[].layout.widgets`（与 `PluginsPanel` 预览口径统一）；
    3. **修复 P9**：将不存在的 `feat_assets.k_f8d72643` / `feat_assets.k_f74e84dd` 替换为有效双语键（写入 `zh.json` / `en.json`）。
  - `src/features/plugins/PluginBundleFrame.tsx` & `src/features/plugins/PluginBundleFrame.test.tsx`：
    1. **修复 P3**：沙箱回执 `reply()` 将 `postMessage(payload, SANDBOX_ORIGIN)` 修正为 `postMessage(payload, '*')`（直接投递到已校验 `e.source === ref.current.contentWindow` 的沙箱句柄）；
    2. **修复 P14**：拉取鉴权 HTML 完成前展示加载骨架态，不再渲染 `<iframe src=...>` 发无鉴权裸 GET；`denied === true` 时展示清晰只读提示卡并隐藏破损 iframe；补齐 `title` 至 `useEffect` 依赖数组；更新单测覆盖真实 `'*'` 回执与加载/拒绝态。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/features/genui/ src/features/plugins/PluginBundleFrame.test.tsx src/features/assets/
  ```

---

#### WP-0.3 · 编辑器 SSE P0 止血（S1 / S2 / S3）
- **修改文件**：
  - `src/services/api/sseStream.ts` & `src/services/api/sseStream.reconnect.test.ts`：
    1. **修复 S2**：移除 `nextEs.onopen` 中无条件 `retries = 0`；仅在收到真实消息帧（`onmessage`）或连接稳定存活达到 `STABLE_OPEN_MS = 5000` 后才重置 `retries = 0`；新增单测模拟服务端 200-EOF 连续断开，断言第 5 次后触发 `onGiveUp` 且停止重连。
  - `src/stores/sessionTimelineStore.ts`、`src/features/sessionTimeline/SessionTimeline.tsx`、`src/features/agent/useRequirementsActions.ts`、`src/features/agent/AgentPanel.tsx`：
    1. **修复 S1（落实 D4）**：在 `sessionTimelineStore` 新增按 `sessionId` 隔离的 `localNoticesBySession: Record<string, LocalTimelineNotice[]>`（支持 `kind: 'error' | 'info' | 'stopped' | 'reply'`、`text`、`ts`、`retryText?`）及 `pushLocalNotice` / `dismissLocalNotice` / `clearLocalNotices`；
    2. `useRequirementsActions.ts` 在 `sendChat` 失败/中止、`sendEdit` / `applyIntent` 回复、`confirmBrief`/`confirmPlan` 失败、`handleUploadFile` 回执时，同步向当前 `sessionId` 写入本地瞬态条目；
    3. `SessionTimeline.tsx` 在消息流尾部渲染当前会话的本地条目（含可点击「重试」与「忽略」按钮），切会话时自动清理。
  - `src/pages/EditorPage.tsx`、`src/features/agent/useRequirementsAutoStart.ts`、`src/pages/editor/useEditorAiRuntime.ts`：
    1. **修复 S3**：`EditorPage.tsx` 切换 `projectId` 时立即调用 `cancelSessionInFlight()` 终止所有在途 `sendChat`/`sendEdit`/`applyIntent` 流；
    2. `useRequirementsActions.ts` 所有流回调及 `await` 后校验当前 `projectId` 与 `requirementsSessionId` 未变更；`useRequirementsAutoStart.ts` 接入 `AbortController` 并在卸载/切项目时 `abort()`；
    3. `useEditorAiRuntime.ts` 在 `projectApi.load(pid)` `await` 返回后校验 `useProjectStore.getState().projectId === pid` 再写入 `timelineStore`。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/services/api/sseStream.reconnect.test.ts src/features/sessionTimeline/ src/features/agent/AgentPanel.test.tsx src/features/agent/useRequirementsAutoStart.audit.test.tsx
  ```
- **M0 里程碑全量门禁**：`npm run typecheck && npm run check:i18n && npm run test && npm run build`。

---

### 阶段 M1：核心契约、状态同步与流式韧性

#### WP-1.1 · Provider 密钥芯片化、Schema 合规与竞态修复（D1 + B4–B17）
- **新增文件**：
  - `src/features/providers/ProviderSecretKeys.tsx`：落实 **D1**，将已保存的掩码密钥渲染为只读芯片（可见前缀如 `sk-a••••`），支持「设为当前使用 (↑)」一键置顶、「替换」（展开独立空密码框 + 眼睛显隐）、「删除」与「添加备用 Key」，彻底隔离掩码与明文输入。
  - `src/features/providers/ProviderSchemaFields.tsx`：严格落实不变量 #24，支持 `string / secret(password) / int / float / number / bool / select` 全控件分发，渲染未知 `spec.type` 的显式错误提示，支持 `default` 自动填充与 `required` 校验，独立渲染 `unknown_capability_keys`（即使 `config_schema` 为空也展示）。
- **修改文件**：
  - `src/services/api/providers.ts` & `src/services/api/providers.test.ts`：
    1. **修复 B10/B11**：生成参数解析先 `.trim()`（空白串视为未设，不再误成 `0`），浮点 `max_tokens` 报显式整数校验错；`timeoutSec` 校验正数（非法报错，清空已保存超时值时显式传 `timeout_sec: null`）；重复 Header 键给出显式校验提示。
    2. 导出 `validateProviderForm(form, declaredSchema)` 供提交前统一校验。
  - `src/pages/admin/ProvidersPage.tsx` & `src/pages/admin/ProvidersPage.test.tsx`：
    1. **修复 B4/B5**：接入 `ProviderSecretKeys`；`save()` 成功后立刻 `setForm(toForm(saved))` 清除内存明文；`create()` 成功即落 `setSelectedId(saved.id)` 防重试建重源；编辑已有源不再无条件覆盖 `setModels`；
    2. **修复 B6**：引入 `activeSourceRef` + 每操作请求代际号 + `busyKeys: Set<string>`；切源/新建重置全部瞬态（`fetchState`/`editingModel`/`editingGeneration`/`genErrors`/`newModel`）；`toggleModel` 失败回滚；
    3. **修复 B7/B8/B9/B12/B13/B15/B16/B17**：接入 `ProviderSchemaFields`（有 Schema 时内置字段按声明让位；切 Provider 清旧 `form.config` 并种 `default`）；用 `available.provider_meta` 渲染人类可读名称与 `local`/`env_key` 提示；全量接入 `asText()` 与 `extractApiErrorMessage()`；失败分支统一走 `setError` / 错误样式；添加自定义模型先判重；能力行展示 `max_context_tokens`/`max_concurrency` 且非 LLM 无空标签；动态兼容 `available.role_kinds`；清理全部字面 `**` 与硬编码标点/中英文。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/pages/admin/ProvidersPage.test.tsx src/services/api/providers.test.ts
  ```

---

#### WP-1.2 · 插件配置编辑、缓存失效与宿主插槽一致性（P4–P7 / P10–P13 / P15–P19）
- **新增文件**：
  - `src/features/plugins/SlotIcon.tsx`：统一解析 `SLOT_ICON_WHITELIST` 全部 38 个图标，替代 `AppSidebar` / `SettingsLayout` / `TimelinePanel` 各自残缺映射。
- **修改文件**：
  - `src/components/ConfigValueInput.tsx`：
    - **修复 P4/P6**：为 `dict`/`list` 增加本地草稿缓冲 state + 实时 JSON 语法错误提示（合法时才触发 `onChange`，不再击键回弹）；新增 `secret?: boolean` 属性渲染密码框 + 眼睛显隐切换。
  - `src/features/settings/PluginsPanel.tsx`：
    - **修复 P5/P6/P12/P13/P15/P16**：重写 `buildConfigYaml`（安全转义 `\n`/`\r`/`\t`/`\`/`"`，过滤 `undefined`）；`saveConfig`/`deleteConfig` 成功后立即调用 `invalidatePluginSlots()` + `await load()` + `toast()`；`load`/`openConfig`/`openPreview` 补请求代际锁；`toggle()` 改用 `extractApiErrorMessage` 不吞自身错误；`clearErrors()` 同步刷新 `health.errors_total` 且显式报错；所有 `.toUpperCase()` / `.length` 判空并全量过 `asText()`；拆分 `selfCheckBusyId` 避免启停开关误转圈。
  - `src/pages/PluginPage.tsx` & `src/features/plugins/usePluginSlots.ts`：
    - **修复 P7/P13/P19**：`PluginPage` 统一 `const layout = page.layout ?? page.payload?.layout`（过滤与渲染一致）；`usePluginSlots` 暴露 `loading` 并在 `slot`/`kind` 变更时重置本地列表，消除直达插件页首屏闪现 404。
  - `src/features/plugins/PluginLayoutRenderer.tsx` & `PluginLayoutRenderer.test.tsx`：
    - **修复 P10/P17/P18**：移除 `[action.errorKey || '']: null` 空键写入并补 `safeStateKey`；初始化时将各控件 `defaultValue` 与 `select` 首项种入初始 `state`；改用 `useMemo` 计算布局签名且把重置移出渲染期；`readOnly` 禁用全部输入控件；唯一前缀化 DOM `id` 与 React `key`；清理 3 处硬编码中文。
  - `src/features/plugins/Slot.tsx`、`AppOverlayHost.tsx`、`useInstallableDependency.ts`、`pluginModel.ts`、`src/layouts/EditorLayout.tsx`、`src/features/timeline/components/TimelinePanel.tsx`、`src/pages/CreatePage.tsx`、`src/features/creation/DubStep.tsx`：
    - **修复 P11/P12/P13/P17/P19**：`TimelinePanel` 传入真实 `SlotVisibilityContext`；`CreatePage` 用 `usableContributions` 判定 `hasDubPluginSlot` 并双向同步 `file` 清除；`AppOverlayHost` 全量 `asText` + `useMemo` 稳定依赖配置（止住重复 probe）+ FIFO 队列一次只弹一个浮层；`pluginModel` 用 `asText` 并保留 `has_ui`；`EditorLayout` 对齐 `Slot.tsx` 的 bundle 判定；`Slot`/`AppOverlayHost` key 改为 `${owner}:${id}`；`AppSidebar`/`SettingsLayout`/`TimelinePanel` 接入 `SlotIcon`。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/features/plugins/ src/pages/admin/PluginsPage.test.tsx src/layouts/EditorLayout.test.tsx
  ```

---

#### WP-1.3 · 编辑器 SSE 传输层统一与副流收口（S8 / S9 / S10 / S11 / S12 / S16）
- **修改文件**：
  - `src/services/api/ssePost.ts` & `src/services/api/ssePost.test.ts`：
    - **修复 S9/S16**：导出具名 `StreamTimeoutError` 区分空闲超时与外部用户取消；进函数立即检查 `options.signal?.aborted`；用 `try / finally { await reader.cancel().catch(() => {}); }` 保证 `onEvent` 抛错或提前退出零连接泄漏；保留 SSE `event:` 类型字段与空白字符串载荷。
  - `src/services/api/requirements.ts` & `src/services/api/requirements.test.ts`：
    - **修复 S9/S16**：将 `streamChat` 复用统一 `streamPostSse`（消除两套并行解析逻辑）；`fetchSseToken` 透传 `signal` 并开启 `{ throwOnAuthOrNetwork: true }` 不静默吞 401。
  - `src/features/agent/useRequirementsActions.ts` & `src/features/agent/useRequirementsAutoStart.ts`：
    - **修复 S8/S9**：追踪 `receivedAnyChunk`，一旦收到任意流式字节/delta，EOF 或异常**严禁**回退调用 `requirementsApi.chat` 造成双发；区分 `StreamTimeoutError`（「服务端响应超时，请点击重试」）与用户主动 `AbortError`（「已停止生成」）。
  - `src/features/sessionTimeline/useSessionTimeline.ts` & `src/features/task/useTaskEvents.ts`：
    - **修复 S10**：移除连前乐观置 `'live'`（保持 `'loading'` 直到 `onopen`）；初始拉取失败不立刻被 `'retry'` 覆盖；为 `onRetry` 触发的 REST `pull` 加代际/取消守卫，防止 SSE 恢复 `'live'` 后慢 `pull` 失败把状态踩回 `'retry'`。
  - `src/features/workspace/WorkspaceMaterialsPanel.tsx` & `src/services/api/textMotion.ts` & `src/features/properties/sections/MotionSpecSection.tsx`：
    - **修复 S11/S12**：`WorkspaceMaterialsPanel` `scan()` 结束 `finally` 主动关闭 SSE、`url` 改动态函数 `() => workspaceApi.eventsStreamUrl(projectId, lastSeqRef.current)`、`scan`/`upload` 加 `reloadGenRef` 校验；`textMotion.ts` 用 `apiBase()` 拼接 `watchAuthor` URL；`MotionSpecSection` 切换 `clip.id` 时立即关闭旧 `authorStream` 并重置 `authorState`。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/services/api/ssePost.test.ts src/services/api/requirements.test.ts src/services/api/textMotion.test.ts src/features/workspace/ src/features/sessionTimeline/useSessionTimeline.subs.test.tsx
  ```

---

#### WP-1.4 · 任务终态 `capped`、Resume 重连、5s 轮询修复与渲染安全（S4 / S5 / S6 / S7 / S15 / S17 / S19）
- **修改文件**：
  - `src/stores/taskStore.ts` & `src/features/task/useTaskEvents.ts` & `src/features/copilot/ThinkingDisclosure.tsx`：
    1. **修复 S5**：`task_end` 折叠优先读 `detail.status`（`done | capped | failed | cancelled | paused`）与 `detail.terminal_reason`，不再把 `gate:...` 软着陆 `capped` 误判为 `failed`；收到 `task_end` 后触发一次保序 `taskApi.get(taskId)` 补水 `usage / closeout / escrow / blocker_code`（保留已有非空 `finish.completed/unfinished` 不被空数组覆盖）；
    2. **修复 S6**：`taskStore.resume(taskId)` 将任务切回 `running` 时自增 `streamReconnectTick` 并标记跳过旧 `task_end` 终态阻断，使 `useTaskEvents` 立即重连；
    3. **修复 S7**：`useTaskEvents` 全部回调（`onOpen`/`onMessage`/`onRetry`/`onStall`/`onAuthError`/`onGiveUp`）均严格校验 `useTaskStore.getState().activeTaskId === taskId`，防止后台子 Agent Tab 覆盖主任务连接态；
    4. **修复 S17**：`applyEvent` 实时检测 `event.seq > lastSeq + 1` 缺口；`loadEarlierEvents` 复用思考合并逻辑并遵守 `MAX_EXPANDED_TASK_EVENTS`；非切换 `load()` 不覆盖 SSE 刚落地的更新终态；对齐 `taskStore` 与 `ThinkingDisclosure` 的截断阈值与多轮思考分隔符，且 `_foldOneEvent` 兼容 `detail.text`。
  - `src/features/agent/AgentPanel.tsx` & `src/stores/sessionTimelineStore.ts` & `src/features/agent/useRequirementsActions.ts`：
    1. **修复 S4**：5s 轮询中对 `creative_brief`/`production_plan` 做内容签名比对（内容未变不调 `setBrief`/`setPlan`，彻底消除每 5s 误触发 `PUT /api/project`）；仅当 `sessionTimelineStore` 连接态非 `'live'` 时才按 `latestSeq` 增量拉取（严禁从 `0` 暴力覆写）；`sessionTimelineStore.hydrate` 绝不把已有 `state: 'done'` 降级回 `'streaming'`，也不截短正在流式增长的条目；
    2. **修复 S19**：`stopRunningTask` 仅在 `res.stopped === true` 时依 `res.status` 回写会话状态，不再无条件硬设 `plan_ready`。
  - `src/features/task/PlanPanel.tsx`、`TaskRunDetail.tsx`、`TaskFinishSummary.tsx`、`TaskRuns.tsx`、`TaskToolTrace.tsx`、`src/features/copilot/CopilotSubagentTab.tsx`、`src/features/agent/LogPanel.tsx`、`src/features/agent/AgentPanel.tsx`：
    - **修复 S15**：全部裸渲染模型/事件字段统一过 `asText()`；`TaskFinishSummary` 所有 `escrow.*` 数值加 `typeof === 'number' && Number.isFinite(...)` 守卫；`res.reply` 强转安全字符串再进 `Markdown`；`TaskRuns` 改为消费 `s.runEvents` 并加 `taskId` 过期响应守卫。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/features/task/ src/features/copilot/ src/features/agent/AgentPanel.test.tsx src/features/sessionTimeline/
  ```
- **M1 里程碑全量门禁**：`npm run typecheck && npm run check:i18n && npm run test && npm run build`。

---

### 阶段 M2：高频页面信息架构重构与交互精修

#### WP-2.1 · Provider 设置页 UX 焕新
- **修改文件**：
  - `src/pages/admin/ProvidersPage.tsx`（可按需拆出 `src/features/providers/ModelCatalogSection.tsx`、`RoleBindingsSection.tsx` 保持主页面清爽）
  - `src/features/settings/settingsNav.ts`
  - `src/locales/zh.json`、`src/locales/en.json`
  - `src/pages/admin/ProvidersPage.test.tsx`
- **实现要点**：
  1. **脏态守卫 + 粘性保存条**：对比当前 `form` 与 `toForm(selectedSource)` 实时计算 `isDirty`；切源/切 Tab 遇未保存修改弹 `<ConfirmDialog />`；点击「测试连接」遇未保存改动提供「保存并测试」；保存/测试/绑定统一通过 `toast()` 就近反馈，左侧源卡片附上次测试状态徽标（通过 + 延迟 ms / 失败）。
  2. **Tab 默认体验与高级项折叠**：切换 Tab 自动选中该类型首个已有源（无源时进入新建态）；Tab 上显示源计数；将 `Timeout`、`Proxy`、`Custom Headers`、只读 `Source ID` 收进可折叠「高级配置」并显示已覆盖项数；无可用 Provider 时引导去 `/plugins`，覆盖说明直达 `/settings/backend-config`；扩充 `settingsNav.ts` `providers` 关键词。
  3. **可扩展模型目录与清晰角色绑定**：未保存源显示清晰 2 步提示卡片；模型目录增加即时搜索框、`已启用 / 总计` 计数、批量启用/禁用、回车添加、`Switch` 语义开关、「已绑定角色 / 已配生成参数」内联徽标；生成参数仅对 `llm` 或声明 `generation_params` 的源显示；角色下拉对失效/被禁用绑定渲染显式告警项（修复 B14）；补齐 `role="tablist"` / `aria-current` / `aria-pressed` / 表单 `aria-label` 与响应式 `flex-wrap`。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/pages/admin/ProvidersPage.test.tsx src/features/settings/
  ```

---

#### WP-2.2 · 插件页全宽工作台与 5-Tab 详情抽屉（落实 D2 + D3）
- **新增文件**：
  - `src/features/settings/PluginDetailDrawer.tsx`：右侧单插件 5-Tab 详情抽屉（**概览** / **配置** / **贡献与影响** / **权限与安全** / **错误日志**），内置 `Escape` 快捷键与 `useModalKeybindingGuard`，彻底取代原 6 个碎片弹窗。
  - `src/features/settings/pluginStatus.ts`：统一 5 态生命周期判定纯函数（`active` 正常启用 / `degraded` 降级缺配置 / `error` 异常或签名校验失败 / `missing_deps` 缺依赖 / `disabled` 未启用）与签名状态区分（已验证 / 未签名 / 校验失败）。
- **修改文件**：
  - `src/features/settings/PluginsPanel.tsx`、`src/pages/PluginsPage.tsx`：
    1. 统一主列表与头部为 `max-w-[1200px]` 全宽布局，顶部收拢为 **KPI 摘要条**（已启用/总计、总健康、活跃错误快捷入口、贡献与提示词计数）+ **搜索与 5 态筛选胶囊** + 精简操作组；
    2. 卡片主标题展示 `p.name`（次行 `p.id` + `v{version}` + 类型），展示 5 态语义徽标、签名告警与缺依赖摘要；
    3. 点击卡片打开 `<PluginDetailDrawer />`：
       - **概览**：签名详情、依赖清单、Hooks/Agents、按 **D3** 仅当注册 `<id>_doctor` 时展示「运行自检」与结构化结果；
       - **配置**：带掩码密码框 + 草稿 JSON 编辑器 + 脏态提示 + `<ConfirmDialog />` 确认恢复默认 + 保存即时刷新；
       - **贡献与影响**：自动按 `owner=p.id` 过滤，按插槽中文名/工具/提示词/导出预设/`display_spec` 分组，并按槽位分 Tab 提供只读 UI 预览；
       - **权限与安全**：接入 `pluginApi.permissions()` 与 `pluginApi.capabilities()`；
       - **错误日志**：按当前插件过滤，支持展开/一键复制堆栈与「清空此插件错误」。
    4. 全面以 `<ConfirmDialog />` 替代 `PluginsPanel` 卸载/重置确认与 `executePluginAction.ts`（或保留受控确认回调）中的原生 `window.confirm`；清理孤儿文件 `src/pages/admin/PluginsPage.tsx`（若无测试或路由引用，确认后再移或保留薄重定向）。
  - `src/pages/admin/PluginsPage.test.tsx` & `src/locales/zh.json`、`src/locales/en.json`：更新并补齐 5 态徽标、搜索筛选、5-Tab 抽屉、配置刷新与确认弹窗单测。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/pages/admin/PluginsPage.test.tsx src/features/plugins/
  ```

---

#### WP-2.3 · 编辑器流式健康态露出与时间线/副驾驶交互打磨（S13 / S18 / S20）
- **修改文件**：
  - `src/features/timeline/components/EditorToolbar.tsx`、`src/layouts/EditorLayout.tsx`、`src/features/copilot/CopilotTabBar.tsx`：
    - 消费 `aiBadge.streamLink`：当副驾驶折叠或未处于流视图，且 `streamLink` 为 `retry / stalled / down` 时，在顶栏 AI 按钮 / 状态栏显示紧凑状态徽标与一键重连动作。
  - `src/features/copilot/LiveStreamBanner.tsx`、`src/stores/sessionTimelineStore.ts`：
    - 计时器锚定至任务/会话真实启动时间戳（重连/切换面板不再归零）；在 `sessionTimelineStore` 中保存并向 `LiveStreamBanner` 透传 `retryCount`；在空闲会话与 `paused`/`waiting_user`/终态任务时抑制 `stalled` 误报黄条。
  - `src/features/agent/AgentPanel.tsx`、`src/features/sessionTimeline/SessionTimeline.tsx`、`src/features/agent/ComposerBar.tsx`、`src/features/agent/useRequirementsActions.ts`：
    - **修复 S13/S18/S20**：给 `<SessionTimeline key={requirementsSessionId} />` 绑定 `key`；`prependAnchor` 改为锚定 `shown[0].seq` 并将 `visible` 纳入 `useLayoutEffect` 依赖；点击「加载更早」优先展开本地隐藏项再请求网络；到达 `MAX_ITEMS_PER_SESSION` 时停止继续分页不再死循环；`EmptyState` 覆盖 `link === 'stalled'` 展示重试按钮；非统一模式滚动增加 `stickBottom` 判断且在统一模式短路；`ComposerBar` Enter 提交补 `e.preventDefault()`；`confirmBrief`/`confirmPlan` 统一复用 `confirmActions.ts` 消除重复实现。
  - `src/features/copilot/CopilotTaskRunTab.tsx`、`src/features/task/EventFeed.tsx`、`src/pages/editor/useEditorAiRuntime.ts`：
    - **修复 S20**：移除 `simple` 视图中重复渲染的第二个 `<TaskArtifacts />`；消除嵌套双滚动容器，`EventFeed` 增加粘性自动滚底与「跳至最新」按钮；默认事件选择在用户手动点选前持续跟随最新事件；`useEditorAiRuntime` 扫描整批新增事件触发时间线刷新并在切 `taskId` 时重置 `lastTimelineEventRef`。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/features/copilot/ src/features/sessionTimeline/ src/features/task/ src/features/agent/ src/features/timeline/components/EditorToolbar.test.tsx
  ```
- **M2 里程碑全量门禁**：`npm run typecheck && npm run check:i18n && npm run test && npm run build`。

---

### 阶段 M3：高频流性能优化与全量验收

#### WP-3.1 · 60 tok/s 高频流性能优化（S14 + 渲染性能治理）
- **修改文件**：
  - `src/stores/sessionTimelineStore.ts` & `src/stores/taskStore.ts`：
    1. **帧级 rAF 合批**：新增轻量 `chunk` / `thinking` 增量缓冲区，同帧内多条高频 delta 合并为单次 `requestAnimationFrame`（测试环境降级同步或可显式 `flush`）提交，避免每 token 浅拷贝 3,000 键对象；
    2. **O(1) 增量徽标索引**：在 `sessionTimelineStore` 与 `taskStore` 中直接维护 `pendingApprovalIds`、`pendingQuestionIds`、`latestStage` 等轻量字段（仅在 `approval/question/answer/step_start/task_end` 帧变更引用，`chunk` 帧零触碰）。
  - `src/pages/editor/useEditorAiRuntime.ts`：
    - **修复 S14**：`useEditorAiBadge()` 改为直接订阅增量计数/阶段字段，彻底移除每 token 3× `Object.values(bySession)` 全桶扫描与 `EditorToolbar` 高频重绘。
  - `src/features/agent/Markdown.tsx`（或对应组件路径）、`src/features/task/EventFeed.tsx`、`src/features/copilot/CopilotTaskRunTab.tsx`、`src/features/agent/useRequirementsActions.ts`：
    - `Markdown` 按已完成段落块缓存 + 仅重解析尾部活跃块，配合 `React.memo` 消除长文流式闪烁；
    - `EventFeed` 引入窗口化切片（默认渲染最新 200 条 + 展开更早），避免 4,000 条 DOM 卡顿；
    - 统一模式下跳过无用的 `setLiveReasoning`；`CopilotTaskRunTab` 单次 `useMemo` 计算 `mergeCallRows(events)` 并下传 `ToolCallRows`。
  - **新增单测**：`src/pages/editor/useEditorAiBadge.perf.test.tsx`（模拟 60 帧连续 `chunk` delta，断言 `useEditorAiBadge` 订阅组件重渲染次数为 `0`）。
- **验证**：
  ```powershell
  npm run typecheck && npm run check:i18n && npx vitest run src/pages/editor/ src/features/sessionTimeline/ src/features/copilot/ src/features/task/
  ```

---

#### WP-3.2 · 全量回归验收、多视口实机巡检与台账收口
- **执行门禁**：
  1. `npm run typecheck` — **0 错误**；
  2. `npm run check:i18n` — `zh.json` & `en.json` **100% 对齐**，零空值/缺键/硬编码；
  3. `npm run test` — **全仓测试 100% 通过（0 失败）**；
  4. `npm run build` — **生产构建绿灯**，`en-*.js` 独立异步 chunk 正常拆分；
  5. **浏览器多视口实机巡检**（`1280×800` / `1440×900` 暗色 + 亮色）：巡检 `/settings/providers`（密钥芯片、Schema 表单、模型搜索、高级折叠）、`/plugins`（全宽 KPI、5 态徽标、5-Tab 详情抽屉、草稿 JSON 配置）、`/editor/proj_demo_preview`（顶栏流健康态、统一时间线错误/中止回显与副驾驶布局）；
  6. 更新本文 §4 实施进度台账并原子提交。

---

## 3. 关键风险与防回归清单

| 风险点 | 触发场景 | 缓解与守卫策略 |
|---|---|---|
| **`contractSource.test.ts` 旧 mock 缺 `{ data }`** | WP-0.2 修复 `AxiosResponse.data` 解包后旧测试失败 | 同提交同步升级测试 mock 为真实 `{ data: response }`，且 `contractsFromResponse` 仅认 `payload.contributions` 不猜字段 |
| **`ProvidersPage.test.tsx` 依赖旧密码框或旧文案** | WP-0.1/WP-1.1 升级密钥为只读掩码芯片、重命名受控后 | 保留既有关键 `data-testid`（如 `rename-${m.id}`），并在同 WP 更新对应交互测试 |
| **rAF 合批影响同步断言单测** | WP-3.1 对 `chunk`/`thinking` 做 rAF 合批，若测试在 `applyFrame` 后同步读 store | 提供 `flushPendingChunks()` 并在非浏览器/无 rAF 或测试配置下支持可控立即刷新，同时用 `vi.useFakeTimers()` 专项验证合批行为 |
| **`AgentPanel` 2 个源码约束单测** | WP-0.3/WP-2.3 调整 `AgentPanel.tsx` / `useRequirementsActions.ts` | 修改后必跑 `AgentPanel.creativePrompt.test.ts` 与 `AgentPanel.shotFloor.test.ts`，零删减断言 |
| **`executePluginAction` 确认弹窗异步化** | WP-2.2 用应用内 `<ConfirmDialog />` 替换同步 `window.confirm` | 通过轻量全局 `requestConfirm(...) => Promise<boolean>` 桥接组件挂在 `App` 层，测试环境保留可控 mock 入口，确保 `PluginLayoutRenderer.test.tsx` / `PluginBundleFrame.test.tsx` 全绿 |
| **3 个既有未跟踪文件误入提交** | 每次 `git commit` | 严禁 `git add -A` / `git add .`，一律显式列出本 WP 变更文件路径 |

---

## 4. 实施进度台账

| 工作包 | 状态 | 对应提交 | 验证结果 |
|---|---|---|---|
| 基线确认（PRD v1.0 + Coding Plan v1.0） | 已完成 | `829914b` | PRD 与 Coding Plan 已落盘 |
| WP-0.1 · 公共基建 + Provider P0 止血（B1–B3） | 已完成 | `f5dbaad` | `errorMessage.ts` / `ConfirmDialog.tsx` + Provider P0 修复通过 |
| WP-0.2 · 插件体系 P0 止血（P1–P3 / P8 / P9 / P14） | 已完成 | `25a1aec` | `display_spec` 解包、`PluginPanel` owner/stateKey、沙箱 `postMessage` 通过 |
| WP-0.3 · 编辑器 SSE P0 止血（S1–S3 / D4） | 已完成 | `d2f425d` | 200-EOF 5s 稳定期、`localNotices` 统一回显、切项目中止流通过；M0 门禁全绿 |
| WP-1.1 · Provider 密钥芯片化、Schema 合规与竞态修复（D1） | 已完成 | `aca5780` | 48/48 单测通过（含 `WP11.test.tsx`） |
| WP-1.2 · 插件配置编辑、缓存失效与宿主插槽一致性 | 已完成 | `13e240a`、`ce324d3` | 119/119 单测通过（含 `WP12.test.tsx` 与 `PluginPage.test.tsx` mock 对齐） |
| WP-1.3 · 编辑器 SSE 传输层统一与副流收口 | 已完成 | `4b8373c` | 43/43 单测通过（POST SSE 统一、防双发、链接态与副流收口） |
| WP-1.4 · 任务终态 `capped`、Resume 重连、5s 轮询与渲染安全 | 已完成 | `d33380a` | 225/225 单测通过（含 `WP14.test.ts`）；M1 全仓 198/198 测试 + build 全绿 |
| WP-2.1 · Provider 设置页 UX 焕新 | 已完成 | `f56598e` | 50/50 单测通过（脏态守卫、高级折叠、模型搜索/批量与孤儿角色告警） |
| WP-2.2 · 插件页全宽工作台与 5-Tab 详情抽屉（D2/D3） | 已完成 | `4341fca` | 109/109 单测通过（全宽 KPI、5 态筛选、5-Tab 抽屉、按需自检） |
| WP-2.3 · 编辑器流式健康态露出与时间线/副驾驶交互打磨 | 已完成 | `ea55042` | 33/33 文件 255 单测通过；M2 全仓测试 + `vite build`（7.97s）全绿 |
| WP-3.1 · 60 tok/s 高频流性能优化（S14） | 已完成 | `969ce7f` | 49/49 文件 444 单测通过（含 `useEditorAiBadge.perf.test.tsx` 0 额外重绘验证） |
| WP-3.2 · 全仓回归门禁与台账收口 | 已完成 | 本提交 | `typecheck` 0 错、`check:i18n` 3,500/3,500 键对齐、199/199 测试文件（1,552 用例）0 失败、`vite build` 8.12s 通过（`en-*.js` 独立拆分） |
