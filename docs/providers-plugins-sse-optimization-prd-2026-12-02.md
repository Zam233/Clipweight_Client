# Clipwright Provider 设置页、插件体系与编辑器 SSE 流全链路优化 PRD

- **文档版本**：v1.0
- **创建日期**：2026-12-02
- **适用分支**：`ref/zam_frontend_refresh`（`J:\Clipweight-Client`）
- **调研方式**：3 个专项审计子 Agent 对当前磁盘源码进行逐行静态核查，并经主 Agent 交叉验证关键 P0/P1 代码行。

---

## 1. 背景、审计范围与目标

在完成首页/设置页焕新与编辑器架构重构（M0–M3）后，我们对前端剩余最核心、直接影响日常配置与 AI 生产稳定性的三大链路进行了全面深度审计：

| 审计域 | 覆盖范围 | 关联核心不变量（`AGENTS.md`） |
|---|---|---|
| **域一 · Provider 设置页** | `src/pages/admin/ProvidersPage.tsx`、`src/services/api/providers.ts`、`src/services/api/client.ts`、`src/layouts/SettingsLayout.tsx`、`src/features/settings/settingsNav.ts` | `#13`（`asText` 边界）、`#24`（后端 `config_schema` 驱动、`secret` 掩码、`provider_meta`、未知控件/能力显式提示） |
| **域二 · 插件页与插件 UI 体系** | `src/pages/PluginsPage.tsx`、`src/features/settings/PluginsPanel.tsx`、`src/pages/PluginPage.tsx`、`src/components/ConfigValueInput.tsx`、`src/features/plugins/*`、`src/features/assets/PluginPanel.tsx`、`src/features/genui/contractSource.ts` | `#13`、`#24`、`#25`（`create.dub` 槽位契约）、`#26`（`display_spec` 契约拉取与失效广播） |
| **域三 · 编辑器 SSE 流全链路** | `src/services/api/{sse,sseStream,ssePost,requirements,textMotion}.ts`、`src/stores/{sessionTimelineStore,taskStore,agentStore}.ts`、`src/features/sessionTimeline/*`、`src/features/task/*`、`src/features/copilot/*`、`src/features/agent/*`、`src/pages/editor/useEditorAiRuntime.ts`、`src/features/workspace/WorkspaceMaterialsPanel.tsx` | `#10`（SSE-only）、`#13`、`#14`、`#15`（按 `taskId` 原子切换）、`#16`、`#17`（共享流引用计数与终态关闭）、`#20`（真实中止）、`#21`（`capped` 终态与 `escrow/closeout`） |

### 核心目标
1. **彻底清零 P0/P1 真实缺陷**：修复所有功能坏死、数据静默损毁、跨源/跨项目串台、死循环重连及渲染崩溃隐患。
2. **补齐架构契约一致性**：严格对齐 `AGENTS.md` 全部不变量，补齐 `display_spec` 解包、插件 `owner` 绑定、沙箱 `postMessage`、Schema 表单驱动与密钥掩码安全交互。
3. **重塑高频使用体验**：将 Provider 配置、插件治理、流式 AI 协作三个高信息密度页面/链路打磨至「所见即所得、出错可诊断、长流不卡顿、操作不丢稿」的 Studio Editorial 专业水准。

---

## 2. 全局审计发现总览

| 审计域 | P0（阻断/坏死） | P1（高危/竞态/违约） | P2（边缘/一致性） | 核心 UX 痛点 |
|---|---:|---:|---:|---|
| **Provider 设置页** | **3** | **6** | **8** | 多 Key 无法切主用、无脏态守卫、模型列表无搜索、错误信息吞掉后端 `detail` |
| **插件页与插件 UI** | **3** | **11** | **5** | 6 个碎片弹窗、2 态绿点掩盖异常、不显示插件名/权限/槽位影响、`dict/list` 无法打字 |
| **编辑器 SSE 流** | **3** | **12** | **5** | 统一流吞掉客户端报错/中止、5s 轮询覆盖流+误触发自动保存、200-EOF 死循环重连、静默误报 |
| **合计** | **9** | **29** | **18** | — |

### 9 项 P0 阻断缺陷速览
1. **Provider · B1**：模型重命名点勾号确认永远提交旧名字（`renameDraft` 未绑定到受控输入，`ProvidersPage.tsx:682,689`）。
2. **Provider · B2**：切类型 Tab（如 `LLM → TTS`）时 `startNew()` 读取上一 Tab 的 `providerOptions[0]`，导致跨类型污染且隐藏插件 Schema 表单（`ProvidersPage.tsx:130,154,383`）。
3. **Provider · B3**：角色绑定切换源时传 `''`，被 `model ?? enabled[0]?.id` 短路，永远无法自动回退到第一个启用模型（`ProvidersPage.tsx:342,796`）。
4. **插件 · P1**：`contractSource.ts:105-106` 未解包 `AxiosResponse.data`，导致生产环境所有 `display_spec` / GenUI 契约**永久返回空 Map（100% 不可渲染）**。
5. **插件 · P2**：编辑器左栏 `PluginPanel.tsx:131` 未传 `owner={pluginId}`，导致编辑器插件面板里**所有按钮点击必报 `missing_owner`**。
6. **插件 · P3**：`PluginBundleFrame.tsx:101` 向沙箱 iframe 回执传 `targetOrigin = 'null'`，在所有真实浏览器抛出 `DOMException` 被吞，**沙箱插件回执 100% 失败**。
7. **SSE · S1**：默认统一时间线模式下，客户端错误、`sendChat` 中止提示、`sendEdit`/`applyIntent`/上传回执全写入旧 `agentStore.requirementsMessages` 而界面只渲染 `SessionTimeline`，导致**报错与中止完全隐身**（`AgentPanel.tsx:495-565`）。
8. **SSE · S2**：`sseStream.ts:136` 在 `onopen` 无条件清零 `retries = 0`，服务端 200 正常 EOF 断流会触发**永不停止的 3s 重连 + 令牌签发 + REST 补水风暴**。
9. **SSE · S3**：切换项目不取消在途 `sendChat`/`sendEdit`/`applyIntent` 流，导致**项目 A 的流式内容/简报/规划书/任务泄漏写入项目 B**（`EditorPage.tsx:208-224`、`useRequirementsActions.ts:171-271`）。

---

## 3. 域一：Provider 设置页（`/settings/providers`）缺陷清单与优化方案

### 3.1 确认缺陷清单

| ID | 级别 | 问题摘要 | 源码位置 | 根因与影响 |
|---|---|---|---|---|
| **B1** | **P0** | 模型重命名确认按钮提交旧值 | `ProvidersPage.tsx:91-92, 680-696` | `<input defaultValue={...}>` 未绑定 `renameDraft`，`<Check>` 按钮仍传 `m.name \|\| m.id`，点确认丢弃用户输入。 |
| **B2** | **P0** | 切类型 Tab 发生跨类型 Provider 污染 | `ProvidersPage.tsx:44, 130, 152-157, 383` | `setKind(t.kind); startNew()` 同步读取旧闭包 `providerOptions[0]`；首次加载 `form.provider=''` 与视觉下拉不一致，导致 `schemaFor` 失效与跨类型请求。 |
| **B3** | **P0** | 角色绑定无法回退至首个启用模型 | `ProvidersPage.tsx:335-343, 795-797` | `bindRole(role, e.target.value, '')` 传入 `''`，`'' ?? enabled[0]?.id` 恒为 `''`，角色模型恒落空。 |
| **B4** | **P1** | 掩码密钥放进 `type="password"` 导致编辑损毁 | `ProvidersPage.tsx:534-538, 580-588` | 掩码 `'sk-a****'` 填入 `value` 遮挡 `placeholder`；追加粘贴仍含 `****` 被后端静默忽略；按一次退格变 `'sk-a***'` 保存后覆盖真实 Key！ |
| **B5** | **P1** | 保存后明文密钥残留内存与表单失步 | `ProvidersPage.tsx:159-185` | `save()` 未调用 `setForm(toForm(saved))`；`create` 成功但 `setModels` 失败时 `selectedId` 为空，重试会建重复源；更新源时无条件覆写后端模型列表。 |
| **B6** | **P1** | 异步竞态跨源覆盖与 UI 残留 | `ProvidersPage.tsx:87, 145-157, 208-369` | `fetchModels`/模型 CRUD 无请求代际与 `activeSourceId` 守卫，慢响应覆盖新选中源；切源未清 `fetchState`/`genErrors`/编辑态；`toggleModel` 失败无回滚；单字符串 `busy` 互相踩踏。 |
| **B7** | **P1** | 违反不变量 #24（Schema 控件/`provider_meta` 缺失） | `ProvidersPage.tsx:439, 468, 505-598`; `providers.ts:172-181, 264, 394-396` | 1) 忽略 `spec.type`，未知控件静默渲染为文本框；2) `config_schema` 为空时隐藏 `unknown_capability_keys`；3) 有声明 Schema 时内置字段未让位；4) `required`/`default` 未生效；5) 切 Provider 残留旧 `form.config`；6) 完全未用 `available.provider_meta` 渲染友好名称与 `local`/`env_key`。 |
| **B8** | **P1** | 违反不变量 #13（多处裸渲染后端字段） | `ProvidersPage.tsx:435, 439, 471, 500, 553-595, 701, 801, 815` | `src.name`、`caps.plugin_id`、`declared.plugin_id`、`spec.label`、`opt.label`、`m.id/name` 均未过 `asText()`，脏对象直接打崩页面。 |
| **B9** | **P1** | 11 处 `catch` 全部吞掉后端错误详情 | `ProvidersPage.tsx:118, 181, 202...365`; `client.ts:37-83` | `client.ts` 已整理 `err.userMessage`（401/422/400 `detail`），页面却全读 `e.message`（永远是 `"Request failed with status code 422"`）。 |
| **B10** | **P2** | 生成参数空白字符被提交为 `0`、浮点 `max_tokens` 静默取整 | `providers.ts:42-54` | 未 `.trim()`，输入 `" "` 转成 `Number(" ") === 0` 静默写入 `temperature: 0`。 |
| **B11** | **P2** | `timeoutSec` 非法值静默忽略且无法清空 | `providers.ts:397-398`; `ProvidersPage.tsx:509-512` | 非法输入不报错；清空已保存的 `timeout_sec` 被 omit 导致后端保留旧值。 |
| **B12** | **P2** | 测试失败与拉取模型失败用成功蓝条展示 | `ProvidersPage.tsx:223-228, 361-363` | 失败分支误调 `setNotice`（`role="status"`）而非 `setError`（`role="alert"`）。 |
| **B13** | **P2** | 原始 Markdown `**` 裸露与硬编码中英混排 | `ProvidersPage.tsx:227, 295, 377, 419, 439, 505, 553, 595, 611, 784`; `zh.json:1319, 1325` | 界面直出 `**覆盖**`，多处中文标点/英文硬编码与碎片化 i18n 拼接。 |
| **B14** | **P2** | 角色绑定下拉静默隐藏已失效/被禁用的模型或源 | `ProvidersPage.tsx:788-820` | 绑定目标被删或禁用后，下拉静默回退显示「用第一个启用模型」，无失效告警。 |
| **B15** | **P2** | 添加重复自定义模型静默抹掉名称与生成参数 | `ProvidersPage.tsx:238-254` | 未判重直接 `upsertModel({ id, name: id, enabled: true })`。 |
| **B16** | **P2** | 非 LLM 能力栏出现空 `"能力："` 且未展示上下文/并发 | `ProvidersPage.tsx:136-143, 475-504` | 仅硬编码 6 个 LLM 能力标志，忽略 `max_context_tokens`/`max_concurrency`/`generation_params`。 |
| **B17** | **P2** | 重复 Header 静默覆盖、`available.role_kinds` 未使用、旧错误不清 | `providers.ts:262, 380-384`; `ProvidersPage.tsx:187-319` | 动态类型不可见，重复 Header 静默丢弃，操作后顶部旧红条残留。 |

### 3.2 UX 痛点与体验优化设计

1. **安全密钥管理与多 Key 一键切主用**
   - **已保存密钥**：渲染为只读掩码芯片（明文可见掩码前缀如 `sk-a••••`，不再放进可编辑密码框），提供 3 个显式动作：**「设为当前使用 (↑)」**（置顶为第 1 条）、**「替换」**（弹出空密码框输入新 Key）、**「删除」**。
   - **新建/替换密钥**：空密码框 + 眼睛显隐切换，绝不混合掩码字符与新明文；保存成功后立即 `setForm(toForm(saved))` 清空内存明文。
2. **完整后端 Schema 表单组件 `<ProviderSchemaFields />` + `provider_meta` 集成**
   - 按 `spec.type` 精确分发控件：`string` / `secret(password)` / `int` / `float` / `number` / `bool(switch)` / `select(options)`；遇到未知 `type` 显示清晰可读错误提示（不静默降级）。
   - 遵循不变量 #24：有 `declared.config_schema` 时内置字段按声明让位（避免双套 Base URL/Key 冲突）；无 `config_schema` 时自动回落内置字段；无论 `config_schema` 是否为空，只要存在 `unknown_capability_keys` 均在表单底部显式列出。
   - 接入 `provider_meta[kind][id]` 展示人类可读名称、`本地运行` 标识及 `环境变量回退（如 OPENAI_API_KEY）` 提示；切 Provider 时自动清空旧 Provider 私有 `config` 键并填入新 Provider 的 `default` 值。
3. **脏态守卫 + 粘性保存条 + 就近反馈**
   - 基于 `toForm(selectedSource)` 精确计算 `isDirty`；切源、切 Tab、离开页面前存在未保存修改时弹出应用内确认（提供「保存并继续 / 放弃修改 / 取消」）。
   - 点击「测试连接」时若表单有未保存改动，提示「需先保存再测试」并提供「保存并测试」一键操作。
   - 将保存、测试、角色绑定反馈升级为 `toast()` + 左侧源列表内联状态圆点（上次测试通过/延迟 ms / 失败），不再让操作反馈消失在页面最顶部。
4. **可扩展模型目录与清晰角色绑定**
   - **两步引导**：未保存的新建源下方将模型目录置为清晰的 2 步提示卡片（「第 1 步：保存 Provider 源 → 第 2 步：拉取或添加模型」）。
   - **大规模目录增强**：支持按 ID/名称即时搜索、显示 `已启用 / 总计` 计数、一键全选/全不选、回车快捷添加自定义模型（判重提示）、启用开关改用语义化 `Switch`（替代易误解为「收藏」的星星图标）。
   - **角色关联与生成参数收敛**：在模型行展示「已绑定：主模型 / 视觉」徽标及「已配生成参数」标记；仅在 `kind === 'llm'` 或能力声明支持 `generation_params` 时显示温度/Top-P/Max Tokens 编辑；角色下拉中对已禁用/已删除的孤儿绑定显示红色告警项。
5. **高密度布局减负与跨页直达**
   - 进入各类型 Tab 自动选中该类型首个已有源（无源时才进入新建态），Tab 上展示源数量与未绑定角色提示点。
   - 将 `Timeout`、`Proxy`、`Custom Headers`、只读 `Source ID` 收纳进默认折叠的「高级配置」折叠区（显示已自定义项数量徽标）。
   - 补齐跨页快捷入口：无可用 Provider 时引导去 `/plugins`；覆盖提示中提供 `/settings/backend-config` 链接；扩充 `settingsNav.ts` 中 `providers` 搜索关键词（`tts/embedding/rerank/image/ollama/deepseek/语音/生图/嵌入`）。

### 3.3 验收标准（Provider 设置页）
- **AC-P1**：模型重命名点击 `<Check>` 与按 `Enter` 均正确提交新名称；空白名被阻止。
- **AC-P2**：在任意两个类型 Tab 间切换，新建态 `form.provider` 严格等于目标 Tab 首个可用 Provider，且对应 `config_schema` 正确渲染。
- **AC-P3**：角色绑定切到新源自动选中其首个启用模型；若原绑定模型被禁用/删除，界面展示显式告警而非静默空白。
- **AC-P4**：已保存密钥以只读掩码芯片展示，支持一键置顶切换主用 Key 与独立替换；保存后状态树不再残留明文 Key；编辑旧 Key 绝不出现 `sk-a***` 覆写事故。
- **AC-P5**：快速连续切源 + 并发触发 `fetchModels`/保存/测试，慢响应被代际锁丢弃，零跨源状态污染。
- **AC-P6**：所有后端 400/401/422 错误透出 `err.userMessage` / `detail`；所有 API 字段经 `asText()` 渲染；`config_schema` 未知控件类型与 `unknown_capability_keys` 均显式可见。
- **AC-P7**：支持 `isDirty` 离开守卫、模型目录搜索与批量启停、折叠高级项，1024px–1440px 下无横向溢出。

---

## 4. 域二：插件页与插件 UI 体系（`/plugins` + 宿主插槽）缺陷清单与优化方案

### 4.1 确认缺陷清单

| ID | 级别 | 问题摘要 | 源码位置 | 根因与影响 |
|---|---|---|---|---|
| **P1** | **P0** | `display_spec` / GenUI 契约生产环境永久失效 | `src/features/genui/contractSource.ts:80-89, 105-107` | `getApiClient().get(...)` 返回 `AxiosResponse`，未解包 `.data` 即传给 `contractsFromResponse`，恒返回并缓存空 `Map`（30s），生产环境所有 GenUI 卡片无法渲染。 |
| **P2** | **P0** | 编辑器左栏 `PluginPanel` 所有按钮点击必败 | `src/features/assets/PluginPanel.tsx:131`; `executePluginAction.ts:80-87` | `<PluginLayoutRenderer layout={layout} />` 漏传 `owner={pluginId}` / `stateKey` / `contributionId`，任何动作均返回 `missing_owner`。 |
| **P3** | **P0** | `PluginBundleFrame` 沙箱 `postMessage` 回执 100% 抛错 | `src/features/plugins/PluginBundleFrame.tsx:24, 98-105` | 传 `targetOrigin = 'null'` 违反 HTML 规范，Chromium/Firefox/Safari 全抛 `DOMException` 被吞，沙箱脚本永远收不到宿主回执。 |
| **P4** | **P1** | 插件配置 `dict` / `list` 字段无法打字编辑 | `src/components/ConfigValueInput.tsx:94-108` | 受控 `<textarea>` 无本地草稿缓冲，输入任意中间态非法 JSON 即 `JSON.parse` 抛错并回弹旧值。 |
| **P5** | **P1** | 保存/重置插件配置不失效插槽也不刷新状态 | `src/features/settings/PluginsPanel.tsx:297-342` | `saveConfig` / `deleteConfig` 未调 `invalidatePluginSlots()` 与 `load()`，填完缺失 API Key 后 `declaredOnly` 告警与宿主槽位仍卡旧状态，且无成功提示/重置确认。 |
| **P6** | **P1** | 插件配置 `secret` 字段明文显示 + YAML 序列化损坏 | `PluginsPanel.tsx:557-561, 843-866`; `ConfigValueInput.tsx:9-16, 110-119` | `ConfigValueInput` 无 `secret` 密码框支持；手写 `buildConfigYaml` 未转义换行/反斜杠，且会输出字面 `undefined`。 |
| **P7** | **P1** | `PluginPage` 过滤条件与渲染字段错位 | `src/pages/PluginPage.tsx:28-31, 75-85` | 过滤读 `payload.layout`，渲染读顶层 `page.layout`，导致两种合法格式分别出现 404 或「无布局内容」。 |
| **P8** | **P1** | `usePluginUI` 不兼容新版 `slots[].layout.widgets` | `src/features/plugins/usePluginUI.ts:28` | 只认旧 `data.widgets`，新版多槽位插件在编辑器 `PluginPanel` 中显示为空。 |
| **P9** | **P1** | `PluginPanel` 渲染 2 个不存在的裸 i18n Key | `src/features/assets/PluginPanel.tsx:118, 126` | `feat_assets.k_f8d72643` 与 `feat_assets.k_f74e84dd` 在词典中不存在，界面直接显示键名。 |
| **P10** | **P1** | `PluginLayoutRenderer` 空键污染、未种默认值、StrictMode 隐患 | `src/features/plugins/PluginLayoutRenderer.tsx:120-133, 178, 205, 253, 310` | `[action.errorKey \|\| '']: null` 污染 `state[""]`（干扰 `create.dub` 判断）；`defaultValue` 与 `select` 首项未入 `state` 致 `${key}` 发空串；渲染期改 ref 与每次击键全量 `JSON.stringify`。 |
| **P11** | **P1** | `TimelinePanel` 缺 `SlotVisibilityContext`；`CreatePage` 未用 `usableContributions` | `TimelinePanel.tsx:376-377`; `CreatePage.tsx:175, 595`; `DubStep.tsx:80-177` | 时间线插件工具/右键菜单带 `visibleWhen` 时恒不可见；`create.dub` 若贡献不可用，内置配音被藏且插槽为空，用户失去全部配音入口。 |
| **P12** | **P1** | 不变量 #13 违规与空值崩溃点 | `PluginsPanel.tsx:372, 400, 479, 548-674, 725-730`; `AppOverlayHost.tsx:78-140`; `pluginModel.ts:11, 33-39` | `.toUpperCase()` / `.length` 无判空；多处接口文本裸进 JSX；`pluginModel` 用 `String()` 产生 `[object Object]` 且丢弃 `has_ui`。 |
| **P13** | **P1** | 竞态与缓存失效漏洞 | `contractSource.ts:91-136`; `PluginsPanel.tsx:121-287`; `useInstallableDependency.ts:218-248`; `usePluginSlots.ts:164-184` | `contractSource` 缺代际号；配置/预览弹窗无竞态取消；`readInstallableDependency` 每渲染建新对象触发重复 probe；`usePluginSlots` 切换 `slot` prop 不重置列表。 |
| **P14** | **P1** | `PluginBundleFrame` 首帧发无鉴权请求且 403 iframe 滞留 | `PluginBundleFrame.tsx:63-79, 135, 143-146` | `html === null` 时 `<iframe src>` 立即发裸请求；`denied === true` 仍渲染 403 iframe 盒子；`useEffect` 漏 `title` 依赖。 |
| **P15** | **P2** | `toggle()` 吞掉自己抛出的具体错误原因 | `PluginsPanel.tsx:221-241` | `catch` 忽略 `e.message`，只展示笼统「操作失败」。 |
| **P16** | **P2** | `clearErrors()` 不更新头部错误数且静默吞网络失败 | `PluginsPanel.tsx:80-108` | 清空后头部仍显示 `· N 错误`，离线/401 伪装成「0 错误 / 0 贡献」。 |
| **P17** | **P2** | React `key` 与 DOM `id` 多处冲突 | `Slot.tsx:49-60`; `AppOverlayHost.tsx:179`; `PluginLayoutRenderer.tsx:259-445` | 裸 `c.id` 与静态 `key="spinner"` / `id="plui-${key}"` 在多插件共存时冲突。 |
| **P18** | **P2** | `readOnly` 预览不禁用表单控件 + 3 处硬编码中文 + `file` 清除不同步 | `PluginLayoutRenderer.tsx:265-380, 316, 524, 528`; `CreatePage.tsx:225-234` | 预览窗内输入框仍可编辑；宿主清音频与插件 `file` 控件状态脱节。 |
| **P19** | **P2** | 结构细节缺口（`PluginPage` 闪现 404、弹窗缺 Escape/键盘锁、多 Overlay 堆叠、图标白名单断层） | `PluginPage.tsx:57-70`; `PluginsPanel.tsx:504-529, 792-820`; `AppOverlayHost.tsx:51-58`; `AppSidebar.tsx:240`; `SettingsLayout.tsx:31` | 直达插件页首屏闪 404；自检与启停共用 `busyId`；多 `app.overlay` 叠层且按 Esc 全关；38 个白名单图标仅解析少数。 |

### 4.2 信息架构与体验重构设计（`/plugins`）

1. **全宽现代工作台与搜索筛选**
   - 统一列表宽度至容器全宽 `max-w-[1200px]`（消除 380px 右侧死白），支持双列卡片或主从分栏视图。
   - **顶部紧凑 KPI 摘要条**：`已启用 / 总插件`、系统健康总态徽标、活跃错误计数（点击直达全局错误抽屉）、已注册贡献与提示词覆盖数；主操作收拢为 `刷新`、`全部加载`、`全局诊断`。
   - **搜索与状态筛选栏**：按插件名称 / ID / 描述搜索 + 状态分段胶囊（`全部 / 已启用 / 未启用 / 异常·告警 / 缺依赖`）+ 类型筛选。
2. **统一 5 态生命周期徽标 + 人类可读名称**
   - 卡片主标题展示 `p.name`（人类可读名称），次行展示 monospace `p.id` + `v{version}` + 来源/类型徽标。
   - 用 5 态语义徽标取代二元 `ACTIVE / OFF`：**`正常启用`**（绿）、**`已降级`**（琥珀：缺配置或存在 `declaredOnly` 能力）、**`异常`**（红：加载错误/运行错误/签名校验失败）、**`缺依赖`**（橙）、**`未启用`**（灰）。
   - 明确区分 `未签名（本地开发）` 与 `签名校验失败（风险拦截）`。
3. **单插件 5-Tab 详情抽屉（取代 6 个碎片弹窗）**
   - 点击插件卡片或「管理」打开右侧抽屉（或展开详情工作区），内含 5 个结构化 Tab，彻底消除跨弹窗反复手输 `plugin_id`：
     1. **概览（Overview）**：描述、状态、签名验签详情、依赖清单（缺失项给安装/配置指引）、Hook/Agent 摘要；仅当插件实际注册了 `<id>_doctor` 能力时才显示「运行自检」按钮，并以结构化清单展示自检结果。
     2. **配置（Config）**：基于 `config_schema` 渲染；`secret: true` 走密码框+掩码语义；`dict`/`list` 升级为带本地草稿缓冲 + 实时 JSON 语法错误提示的编辑器；支持脏态提示、恢复默认二次确认、保存后自动触发 `invalidatePluginSlots()` + `load()` + 成功 Toast。
     3. **贡献与影响（Contributions & Slots）**：自动按 `owner = p.id` 预过滤，分组展示该插件注入的 UI 槽位（带中文挂载点说明，如「创作页 · 03 配音」「编辑器 · 左栏扩展」）、原子能力/工具、提示词覆盖（带 `wired` 生效态）、导出预设、`display_spec` 契约，并按槽位分 Tab 提供严格只读的 UI 预览。
     4. **权限与安全（Permissions）**：接入 `pluginApi.permissions()` 与 `pluginApi.capabilities()`，可视化呈现已授予权限、受限范围及沙箱模式状态。
     5. **错误日志（Errors）**：自动按当前 `plugin_id` 过滤，展示阶段标签、可读时间、可展开/一键复制的堆栈，并提供「清空此插件错误」按钮且同步刷新头部计数。
4. **安全交互升级与宿主一致性**
   - 用统一样式的应用内确认弹窗（含 `role="dialog"`、`aria-modal="true"`、`Escape` 关闭与 `useModalKeybindingGuard`）取代阻塞式原生 `window.confirm`（卸载、重置配置、插件写操作确认），清晰列出插件名、动作意图与影响范围。
   - `AppOverlayHost` 改为 FIFO 队列，同一时刻仅弹出一个 `app.overlay` 浮层。
   - 抽取统一 `SlotIcon` 解析器覆盖 `SLOT_ICON_WHITELIST` 全部 38 个图标，供 `nav.primary` / `nav.settings` / `timeline.tool` 共享。

### 4.3 验收标准（插件页与插件 UI）
- **AC-L1**：`fetchDisplaySpecContracts()` 正确解包 `AxiosResponse.data`，生产环境简报卡/规划书卡的 `display_spec` 正常渲染，且插件禁用后立即失效（带代际锁防旧响应覆盖）。
- **AC-L2**：编辑器左栏 `PluginPanel` 支持新版 `slots[].layout.widgets`、无裸 i18n 键、所有按钮传入完整 `owner/stateKey/contributionId` 可正常触发动作。
- **AC-L3**：`PluginBundleFrame` 使用 `postMessage(payload, '*')` 正常回执，鉴权拉取完成前不发裸 iframe GET，拒绝态展示清晰提示卡片。
- **AC-L4**：插件配置 `dict`/`list` 字段可顺畅编辑且非法 JSON 显示内联提示；`secret` 字段走掩码密码输入；保存/重置配置后立即触发插槽失效、状态刷新与 Toast 反馈。
- **AC-L5**：`PluginPage` 同时兼容顶层 `layout` 与 `payload.layout`，且加载中显示骨架态不闪现 404；`TimelinePanel` 与 `CreatePage` 正确执行 `SlotVisibilityContext` 与 `usableContributions`。
- **AC-L6**：`/plugins` 页面全宽对齐，具备搜索/状态筛选、5 态徽标、5-Tab 单插件详情抽屉与零 `asText` 违约。
- **AC-L7**：全部弹窗支持 `Escape` 与键盘锁；`app.overlay` 队列化不叠层；无原生 `window.confirm` 阻断。

---

## 5. 域三：编辑器 SSE 流全链路缺陷清单与优化方案

### 5.1 确认缺陷清单

| ID | 级别 | 问题摘要 | 源码位置 | 根因与影响 |
|---|---|---|---|---|
| **S1** | **P0** | 统一时间线模式下客户端报错、中止与编辑回执全部隐身 | `AgentPanel.tsx:495-565`; `useRequirementsActions.ts:275-290, 377-486, 554-674` | 默认 `unified=true` 只渲染 `SessionTimeline`，而所有客户端错误、`sendChat` 停止提示、`sendEdit`/`applyIntent`/上传结果只写 `agentStore.requirementsMessages`，用户完全看不到失败或反馈。 |
| **S2** | **P0** | SSE 200-EOF 触发无限 3s 重连与 REST 补水风暴 | `sseStream.ts:134-140, 159-168`; `useTaskEvents.ts:113-118`; `useSessionTimeline.ts:140-145` | `onopen` 无条件清零 `retries = 0`，服务端 200 正常断开时 `retries` 永不到上限，触发无限重连 + 令牌请求 + REST 拉取。 |
| **S3** | **P0** | 切项目不中止在途流式对话，项目 A 数据污染项目 B | `EditorPage.tsx:208-224`; `useRequirementsActions.ts:31-42, 171-271`; `useRequirementsAutoStart.ts:94-112`; `useEditorAiRuntime.ts:79-100` | 切项目未调 `cancelSessionInFlight()`，流回调与 `projectApi.load(pid)` 均未校验当前 `projectId/sessionId`，慢响应写入新项目。 |
| **S4** | **P1** | `pipeline_running` 期间 5s 轮询覆盖 SSE 实时流并每 5s 触发工程保存 | `AgentPanel.tsx:282-309`; `sessionTimelineStore.ts:160`; `EditorPage.tsx:564-576` | `if (!changed && !s?.production_plan)` 恒不成立 → 每 5s 以新引用重写 `plan` 触发 `PUT /api/project`，并从 `since_seq=0` 暴力覆盖 `sessionTimelineStore` 中的实时增量与终态项。 |
| **S5** | **P1** | `task_end` 将 `capped` 误判为 `failed` 且 `usage/closeout/escrow` 冻结 | `taskStore.ts:97-110, 232-248`; `useTaskEvents.ts:106-108`; `useEditorAiRuntime.ts:71-72` | 忽略 `detail.status`/`terminal_reason`，`gate:...` 被判 `failed`（同时阻断自动重载时间线）；终态不拉 `taskApi.get(taskId)` 导致账单/收口报告/托管余额永不更新。 |
| **S6** | **P1** | 恢复暂停/取消的任务后 SSE 流永不重开 | `useTaskEvents.ts:46-52, 106-108, 143`; `taskStore.ts:506-516` | `task_end` 关流置 `ended`，点 Resume 时 `taskId` 未变不重跑 `useEffect`，且 `_terminal()` 仍看到末尾旧 `task_end` 会瞬间再关流。 |
| **S7** | **P1** | 后台 `useTaskEvents` 订阅跨任务污染 `streamLink` | `useTaskEvents.ts:96-130`; `CopilotSubagentTab.tsx:70` | 仅 `onOpen` 校验 `activeTaskId === taskId`，其余 `onRetry/onStall/onGiveUp/onAuthError` 直接覆盖全局 `streamLink`。 |
| **S8** | **P1** | `streamChat` 部分流式失败/EOF 后自动回退导致消息双发 | `useRequirementsActions.ts:228-230`; `useRequirementsAutoStart.ts:93-112` | 已收到部分 delta 或服务端已落库用户消息时，EOF/异常仍回退调用 `requirementsApi.chat`，重复发送同一轮对话。 |
| **S9** | **P1** | 90s 流式空闲超时被误判为用户主动停止 | `requirements.ts:59-62`; `useRequirementsActions.ts:273-274` | `idleController.abort()` 抛出 `AbortError`，被统一归类为 `"已停止生成"`，掩盖服务端卡死超时。 |
| **S10** | **P1** | 未连通先标 `'live'` + 慢 REST `pull` 失败踩回 `'live'` | `useSessionTimeline.ts:102-121, 140-145`; `useTaskEvents.ts:93-94` | 发请求前即设 `'live'`；`onRetry` 触发的慢 `pull()` 无代际取消，SSE 恢复 `'live'` 后慢 `pull` 失败又把状态打回 `'retry'`。 |
| **S11** | **P1** | `WorkspaceMaterialsPanel` 扫描后泄漏 SSE 且用静态 `since` | `WorkspaceMaterialsPanel.tsx:173-228` | `scan()` 结束 `finally` 未关流；`url` 用静态字符串重连重复回放旧事件；缺切项目代际校验。 |
| **S12** | **P1** | `textMotion` SSE 缺 `apiBase()`，切片段串台覆盖 MotionSpec 草稿 | `textMotion.ts:167`; `MotionSpecSection.tsx:98-112, 133-150` | 硬编码相对路径在自定义后端地址下失效；切片段未关旧 `authorStream`，片段 A 生成完成覆盖片段 B 草稿。 |
| **S13** | **P1** | `SessionTimeline` 向上展开滚动锚点失效 + 满 3000 条死循环分页 | `SessionTimeline.tsx:670-703, 734-738, 786-789`; `sessionTimelineStore.ts:85-95, 162` | `headSeq` 锚在 store 头部而非 `shown[0].seq`；加载更早按钮同时扩本地窗口又发网络请求；达 `MAX_ITEMS_PER_SESSION` 后 `capBucket` 删掉刚拉回的旧项并重置 `hasMore=true`。 |
| **S14** | **P1** | `useEditorAiBadge()` 每 token 触发 3× O(N) 全桶扫描与顶栏重绘 | `useEditorAiRuntime.ts:146-220`; `sessionTimelineStore.ts:247-251` | 每帧 `chunk` 浅拷贝 3,000 键桶，`EditorToolbar`/`EditorLayout`/`CopilotTabBar` 三个订阅者每 token 重跑全表扫描（60 tok/s ≈ 180 次全扫/秒）。 |
| **S15** | **P1** | 多处任务/规划/轨迹组件缺少 `asText` 或数字守卫 | `PlanPanel.tsx:101-151`; `AgentPanel.tsx:135,399`; `TaskRunDetail.tsx:85-105`; `TaskFinishSummary.tsx:97`; `TaskRuns.tsx:122-124`; `TaskToolTrace.tsx:78`; `CopilotSubagentTab.tsx:218-223`; `LogPanel.tsx:69` | 模型输出直进 JSX 或 `escrow.*` 直接 `.toFixed(4)`、`res.reply` 直接 `.split('\n')`，脏值直接崩溃。 |
| **S16** | **P2** | `ssePost` 预中止未拦截、`onEvent` 抛错泄漏流、`fetchSseToken` 吞 401 | `ssePost.ts:37, 112-113, 139-140, 166-168`; `requirements.ts:53, 128-130` | 流读取未放进 `try/finally { reader.cancel() }`；`requirements.ts` 吞令牌 401 发裸请求。 |
| **S17** | **P2** | `taskStore` 实时流缺口不检测、历史 thinking 不合并、截断文案差 50 倍 | `taskStore.ts:23, 189-209, 318-320, 415-468`; `ThinkingDisclosure.tsx:16, 42-46, 85-88` | `taskStore` 8,000 字截断而 UI 写 400,000 字；`loadEarlierEvents` 塞入未合并思考碎块；跨轮次思考拼接无分隔符；`load()` 可能覆盖 SSE 刚折叠的 `task_end`。 |
| **S18** | **P2** | 切会话不重置 `SessionTimeline` 局部状态；`EmptyState` 漏 `stalled` | `AgentPanel.tsx:497`; `SessionTimeline.tsx:581-614, 672-685` | 未加 `key={requirementsSessionId}`；空会话处于 `stalled` 时显示「暂无记录」且无重试按钮。 |
| **S19** | **P2** | `stopRunningTask` 无视 `stopped=false` 硬设 `plan_ready` | `useRequirementsActions.ts:139-142` | 规划期或无活任务时仍强切 `plan_ready`，违背不变量 #20。 |
| **S20** | **P2** | 其他交互与渲染瑕疵 | `AgentPanel.tsx:399-402`; `LiveStreamBanner.tsx:58-60`; `useEditorAiRuntime.ts:109-120`; `CopilotTaskRunTab.tsx:418,836,869,1004,1064`; `TaskRuns.tsx:49-67`; `ComposerBar.tsx:277` | 非统一模式自动滚动劫持；空闲/暂停态误报 `stalled`；`TaskArtifacts` 渲染两遍；`ComposerBar` 回车残留换行；`confirmBrief/Plan` 重复实现；`TaskRuns` 扫全量 `events` 而非 `runEvents`。 |

### 5.2 架构韧性、性能与流式体验设计

1. **传输层稳健化（`sseStream v2.1` + 统一 `ssePost`）**
   - **防 200-EOF 死循环**：`sseStream` 仅在收到真实消息帧（`onmessage`）或连接稳定存活超过 `5,000ms` 后才清零 `retries = 0`，避免 200 立即断开导致无限 3s 重连与 REST 风暴。
   - **精准连接态与静默判定**：连接初始保持 `loading/connecting`，仅在 `onopen` 后置 `live`；对空闲会话、`paused`/`waiting_user`/终态任务抑制 `stalled` 告警；在活跃运行期触发 `onStall` 时先执行一次静默 REST 增量探针，确无新事件后再展示「连接静默 · 一键重连」横幅。
   - **统一 POST SSE 底座**：`requirementsApi.streamChat` 复用升级后的 `streamPostSse`，补齐预中止检测、`finally { await reader.cancel() }` 防流泄漏、区分 `StreamTimeoutError`（明确提示「生成超时，请重试」）与用户 `AbortError`（提示「已停止生成」）；只要已收到任意流式字节/delta，**严禁**自动回退 `requirementsApi.chat` 双发消息。
2. **状态同步、终态完备与全链路取消守卫**
   - **统一时间线客户端通知通道**：在 `SessionTimeline` 底部/消息区提供统一的本地瞬态通知槽（或向 `sessionTimelineStore` 注入本地客户端条目），确保 `sendChat` 错误/超时/中止、`sendEdit`/`applyIntent` 回执、上传反馈在默认统一模式下 100% 可见且可一键重试。
   - **终态 `capped` 精准识别与自动补水**：`taskStore` 优先读 `detail.status`（`done | capped | failed | cancelled | paused`）与 `terminal_reason`；收到 `task_end` 时自动执行一次保序 `taskApi.get(taskId)`（保留现有 `finish.completed/unfinished` 不被空数组覆盖），刷新 `usage`、`closeout`、`escrow`、`blocker_code`。
   - **恢复即重连 + 按 `taskId` 隔离**：`taskStore.streamLink` 改按 `taskId` 索引（或所有 `useTaskEvents` 回调严格校验 `activeTaskId === taskId`）；任务从 `paused/cancelled` 恢复为 `running` 时自增重连代际并清除旧终态阻断，自动重开 SSE。
   - **修复 5s 轮询风暴与全链路切项目取消**：`AgentPanel` 仅在 SSE 非 `live` 时从 `lastSeq`（而非 `0`）增量补水，且 `setBrief`/`setPlan` 做深等/hash 守卫，彻底消除每 5s 触发工程保存；`sessionTimelineStore.hydrate` 绝不将 `done` 项降级为 `streaming` 或截短已流出的长内容；切项目立即调用 `cancelSessionInFlight()`，全链路异步 `await` 后校验 `projectId/sessionId/clipId`；关闭 `WorkspaceMaterialsPanel` 扫描结束后的 SSE 并将 `url` 改为动态函数；`textMotion` 接入 `apiBase()` 并在 `clip.id` 变更时关闭旧流。
3. **60 tok/s 高频流性能优化**
   - **rAF 帧级合批**：`sessionTimelineStore` 与 `taskStore` 对高频 `chunk` / `thinking` 增量按 `seq` 暂存并在单个 `requestAnimationFrame`（~16ms）内合批提交一次状态更新，避免每 token 浅拷贝 3,000 键对象。
   - **增量 O(1) 徽标索引**：在 `sessionTimelineStore` 与 `taskStore` 维护轻量增量集合（`pendingApprovalIds`、`pendingQuestionIds`、`latestStage`），仅在对应类型事件到达时变更引用，`useEditorAiBadge()` 彻底解耦 `chunk` 流，消除 180 次/秒全桶扫描与顶栏重绘。
   - **渲染与长列表优化**：`SessionTimeline` 绑定 `key={requirementsSessionId}`，锚点改盯 `shown[0].seq` 并在 `MAX_ITEMS_PER_SESSION` 时正确止停分页；`Markdown` 对流式内容按已完成块 + 尾部活跃块分片缓存；`EventFeed` 增加窗口化渲染、移除嵌套双滚动条、补充粘性自动滚底与「跳至最新」按钮。
4. **全局流式健康态与可读性**
   - 在 `EditorToolbar` / `StatusBar` 露出 `aiBadge.streamLink`：当副驾驶折叠或停在属性 Tab 时，若流进入 `retry` / `stalled` / `down`，顶栏/状态栏立即显示紧凑琥珀/红点徽标与一键重连入口。
   - `LiveStreamBanner` 计时器锚定至服务端 `task.created_at` / `pipelineStartedAt`（重连/切换面板不再归零），并在 `sessionTimelineStore` 中持久/透传 `retryCount`。
   - 统一 `taskStore` 与 `ThinkingDisclosure` 思考截断上限与提示文案，修复跨轮次思考拼接分隔符。

### 5.3 验收标准（编辑器 SSE 流）
- **AC-S1**：默认统一时间线模式下，网络失败、90s 超时、点击停止、对话式编辑、上传文件均有明确可见消息/通知；超时与用户主动停止文案明确区分；部分流式输出后断流绝不重复发同一条用户消息。
- **AC-S2**：模拟服务端 200-EOF 断流，`sseStream` 达到 `maxRetries`（5 次）后稳定停止并触发 `onGiveUp`，无无限 3s 重连风暴。
- **AC-S3**：切换项目/切换片段时在途 `streamChat`/`authorStream`/工程加载全部中止或丢弃，零跨项目/跨片段数据串台；`WorkspaceMaterialsPanel` 扫描完成后 SSE 连接数为 0。
- **AC-S4**：`pipeline_running` 期间 SSE 正常处于 `live` 时，5s 轮询不触发 `PUT /api/project`，不从 `seq=0` 覆盖在流条目。
- **AC-S5**：任务软着陆 `capped` 正确展示 `capped` 终态与 `usage / closeout / escrow`，并触发时间线刷新；暂停/取消任务点 Resume 后 SSE 立即恢复实时推送。
- **AC-S6**：后台子 Agent Tab 订阅旧 `taskId` 不影响当前主任务的 `LiveStreamBanner` 状态；空闲/暂停态 30s 后不误报黄条 `stalled`。
- **AC-S7**：高频流式输出（60 tok/s）下 `EditorToolbar` 重渲染次数为 0（仅在 `stage`/审批/提问/连接态变化时更新）；`SessionTimeline` 向上展开平滑保位，长事件流流畅无双滚动条。
- **AC-S8**：零 `asText` 违约，畸形模型/事件对象不引起任何面板白屏。

---

## 6. 跨模块共性规范与守卫纪律

1. **统一错误提取工具 `extractApiErrorMessage(err, fallback)`**：按 `err.userMessage → err.response.data.detail → err.message → fallback` 优先级读取，在 Provider、插件、编辑器流全量替换裸 `e.message`。
2. **严守不变量 #13（`asText` 边界）**：所有模型输出、接口返回、插件 manifest、SSE 事件 `detail` 均强制经 `asText()` / `textList()` 渲染，并补齐专项脏数据回归单测。
3. **废弃原生 `window.confirm`**：复用统一 `<ConfirmDialog />`（挂载于 `Z_SECURITY` / `Z_COMMAND`，接入 `useModalKeybindingGuard` 与 `Escape`），提升交互一致性与可测试性。
4. **100% i18n 双语对齐**：移除全部硬编码中英文与字面 `**` Markdown，补齐所有新增文案至 `zh.json` & `en.json`，每次提交通过 `npm run check:i18n`。

---

## 7. 分阶段实施里程碑建议

| 里程碑 | 目标 | 核心内容 |
|---|---|---|
| **M0 · P0 止血** | 清零全部 9 项 P0 阻断缺陷 | Provider B1–B3；插件 `contractSource` 解包、`PluginPanel` `owner`、`PluginBundleFrame` `postMessage`；SSE 统一流错误回显、200-EOF 防死循环、切项目流中止 |
| **M1 · 契约与流式韧性** | 清零三大域核心 P1 缺陷与不变量违约 | Provider 密钥芯片化 + Schema 完整渲染 + 请求代际锁 + `extractApiErrorMessage`；插件 `ConfigValueInput` 草稿/掩码 + 保存失效联动 + `PluginPage`/`usePluginUI`/`PluginLayoutRenderer` 修复；SSE `capped` 终态补水 + Resume 重连 + 5s 轮询修复 + 统一 `ssePost` + 副流清理 |
| **M2 · 信息架构与体验升级** | 落地高价值交互体验重构 | `/settings/providers` 脏态守卫 + 可搜索模型目录 + 折叠高级项；`/plugins` 全宽 KPI/筛选 + 5 态徽标 + 5-Tab 单插件详情抽屉 + 应用内确认弹窗；编辑器顶栏/状态栏流健康露出 + `LiveStreamBanner` 锚定计时 + `EventFeed` 滚动体验 |
| **M3 · 高频性能与全量验收** | 压测高频流、补齐单测与全量门禁 | `chunk` rAF 合批 + 增量 O(1) `useEditorAiBadge` + 增量 Markdown + 脏数据单测；全仓 `typecheck` / `check:i18n` / `vitest` / `vite build` 绿灯与实机巡检 |

---

## 8. 待确认产品决策（D1–D4）

在进入 Coding Plan 拆包施工前，请确认以下 4 项产品取舍：

1. **D1 · Provider 多 Key 切换交互**
   - **推荐**：已保存 Key 以只读掩码芯片展示，支持 **「设为当前 (↑) / 替换 / 删除」**，彻底杜绝误编掩码导致密钥被覆盖；
   - 备选：保留密码输入框但默认留空、仅在 `placeholder` 显示掩码（仍增加「设为当前」按钮）。
2. **D2 · 插件页（`/plugins`）详情呈现形态**
   - **推荐**：**右侧 5-Tab 详情抽屉**（点击卡片打开 `概览 / 配置 / 贡献与影响 / 权限与安全 / 错误日志`），保留主列表扫视上下文，彻底取代现有 6 个碎片弹窗；
   - 备选：保留弹窗形态，仅合并为单插件多 Tab 居中模态框。
3. **D3 · 插件页中 `self-check`（自检）按钮显示策略**
   - **推荐**：**按能力动态显示**——仅当该插件声明/注册了 `<id>_doctor` 工具时才展示「运行自检」按钮，避免对无自检能力的插件点出报错弹窗；
   - 备选：始终显示但未提供 `_doctor` 时置灰并 tooltip 说明。
4. **D4 · 统一时间线模式下客户端报错/中止/上传回执的承载方式**
   - **推荐**：**注入本地瞬态时间线条目**（带本地标识、时间戳与「重试 / 忽略」动作，切会话自动清理），让对话上下文与失败/中止原因保持严格时间线一致；
   - 备选：在 `ComposerBar` 上方展示固定顶部/底部提示条（不进入时间线流）。
