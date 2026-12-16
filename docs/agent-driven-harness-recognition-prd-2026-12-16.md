# Clipwright 主 Agent 驱动多模态识别与口播决策 PRD

> **文档状态**：需求已对齐，待确认开工选项  
> **日期**：2026-12-16  
> **配套实施计划**：[agent-driven-harness-recognition-coding-plan-2026-12-16.md](agent-driven-harness-recognition-coding-plan-2026-12-16.md)  
> **适用仓库**：双仓协同 — 后端 `J:\Clipwright`（FastAPI / AgentKernel / ToolRegistry）+ 前端 `J:\Clipweight-Client`（React / Vite / Zustand）  
> **关联规范**：`docs/harness-entry-ui-polish-prd-2026-12-15.md`、`AGENTS.md` 不变量 #11 / #12 / #13 / #14 / #15 / #18 / #19 / #20 / #23 / #25

---

## 1. 需求定位与架构纠偏

### 1.1 原始需求（已确认）

1. **严格守住「真 Harness」启动边界**
   - 在 `/create` 创作台点击 `+`（或拖入/粘贴）添加本地素材时，**仅做浏览器本地暂存与轻量预览**，严禁提前创建项目、上传文件、触发识别或在前端预先做完口播判断。
   - **只有在用户点击「发送」之后，Harness 才真正启动**；后续所有多模态素材识别、内容理解与业务决策全部交由**主 Agent** 自主驱动完成。
2. **多模态识别与「口播免配音」归属主 Agent**
   - 创作台保留现有的旗舰布局：居中 Slogan、一体化多模态输入框、素材库多选、TTS 配音选择、4×3 视频类型封面卡片。
   - 对齐原图批注：**「选择 TTS 配音（如果上传的资源中有口播就不需要，Harness 开动后自动识别资源中是否有口播）」**——点击发送唤醒主 Agent 后，由主 Agent 自己调用识别能力判断上传资源是否含口播原声、画面是什么，并据此自主决定是否免除 TTS 配音（同时允许用户按需覆盖）。

### 1.2 现状代码 5 处核心偏差（双仓审计结论）

| 编号 | 偏差归类 | 现状代码位置 | 违背点与后果 |
|---|---|---|---|
| **D1** | **发前即建项目并上传** | `J:\Clipweight-Client\src\features\harness-entry\HarnessEntryPage.tsx` (`handleFiles` L372–399、`uploadDubFile` L430–459) | 点 `+` / 拖放素材 / 选配音音频立刻调用 `ensureDraftWorkspace()` + `workspaceApi.upload()`，未点发送即在磁盘生成草稿项目并建立 SSE/轮询。 |
| **D2** | **后端上传钩子强跑识别** | `J:\Clipwright\clipwright\api\workspace.py` (`upload_material` L442–455) | `POST /api/workspace/{project_id}/materials` 写盘后无条件执行 `scan_and_index` + `rec_mod.submit_recognition`，将识别写死在 HTTP 上传通道，而非主 Agent 编排。 |
| **D3** | **前端硬编码「口播→免配音」** | `J:\Clipweight-Client\src\features\harness-entry\HarnessEntryPage.tsx` (L202–208, L530–540) | 在 `/create` 组件内直接用 `a.recognition?.audio?.has_speech === true` 关闭 `voiceId` 与 `autoDub`，违背不变量 #19（判断交给模型、能力交给插件）。 |
| **D4** | **主 Agent 工具面缺少识别能力** | `J:\Clipwright\clipwright\services\recognition.py`、`clipwright\tool\` | `recognition.py` 仅由 API 路由调用，**未封装为 `BaseTool` / 语义能力挂上主 Agent 工具面（`surface.py`）**，主 Agent 无法主动触发识别、选择模态或读取结构化识别详情。 |
| **D5** | **发后首轮绕过主 Agent + 2 个真实 Bug** | `src\features\agent\useRequirementsAutoStart.ts` (L41)、`clipwright\services\requirements_service.py` (L1357, L4124) | ① `useRequirementsAutoStart` L41 判 `if (!topicNow && !intakeNow) return;`，**纯上传口播视频（0 字输入）点发送后静默不启动**；<br>② 首轮走无工具的 `_handle_gathering()` 聊天而非主 Agent `AgentKernel`；<br>③ `dispatch_plan_task()` L4124 用 `workspace_name` 而非 `project_id` 定位工作区，且未透传 `source_assets` / `intake` / `tts_preference`。 |

---

## 2. 产品原则与不变量约束

1. **发前零副作用**：`/create` 上选文件、拖放、粘贴、选配音文件 **0 次** 后端项目/工作区/上传/识别/SSE 请求。
2. **识别由主 Agent 自主调度（不变量 #11 / #12 / #19）**：多模态识别通过自声明权限档位与语义能力名（`asset_recognize`、`asset_recognition_read`）的工具暴露给主 Agent；`capability_matrix.TIER_MAP` 保持为空；内部各项子能力（`media_probe` / `vision_score` / `audio_extract` / `transcribe` / `speech_activity` / `scene_detect` / `bpm_detect`）仍经 `capabilities.resolve()` 解析，可被插件接管。
3. **口播免配音由主 Agent 裁决（不变量 #19）**：`/create` 只采集用户配音偏好（`tts_preference`）；主 Agent 识别完素材后结合真实 `has_speech` 事实与用户偏好，调用 `set_audio_strategy` 落账并向用户透明汇报，用户可一键覆盖。
4. **可随时中止且不重复烧钱（不变量 #18 / #20 / #21）**：首轮识别与规划作为真实 `AgentKernel` 任务运行，编辑器「停止」按钮可真中止协程；后续「确认实施（`proceed`）」通过 `seed_blackboard` 与工作区 `reports/recognition/*.json` / `reports/audio-strategy.json` 复用已有成果，绝不二次识别或误配音。
5. **提示词与插件槽位守恒（不变量 #23 / #25）**：新增主 Agent 提示词统一收口在 `clipwright/prompts/`；`/create` 配音入口继续保持 `<Slot name="create.dub" optionSources={dubOptionSources} />`，宿主负责把选中的本地配音 `File` 延后至「发送」时上传。

---

## 3. 端到端业务流程

```mermaid
sequenceDiagram
    actor User as 创作者
    participant Create as /create 创作台<br/>(纯本地暂存)
    participant API as Project & Workspace API
    participant Editor as /editor/$projectId<br/>(Copilot + 工作区素材面板)
    participant Agent as 主 Agent Harness<br/>(AgentKernel)
    participant Tools as 语义能力工具层<br/>(asset_recognize / audio_strategy_set)

    Note over User,Create: 阶段 1 · 纯本地暂存（零后端请求）
    User->>Create: 输入想法 + [+]/拖放/粘贴素材 + 选素材库/TTS偏好/视频类型
    Create-->>User: 即时渲染本地缩略图附件条 + 「发送后由主 Agent 自动识别」提示

    Note over User,API: 阶段 2 · 点击「发送」（原子初始化 + 原始文件落盘）
    User->>Create: 点击「↑ 发送」（支持纯文字 / 纯素材 / 混合）
    Create->>API: POST /api/projects + POST /api/workspace (auto_index=false, vision=false)
    Create->>API: 并发上传素材与暂存配音文件<br/>POST /api/workspace/{pid}/materials?auto_index=false&auto_recognize=false
    API-->>Create: 返回原始资产清单 (asset_id, rel_path, kind, status="unrecognized")
    Create->>Editor: 携带 intake_text + source_assets + tts_preference 跳转 /editor/$projectId

    Note over Editor,Tools: 阶段 3 · 点击发送后主 Agent Harness 自主识别
    Editor->>API: POST /api/requirements/harness-start
    API->>Agent: 建会话 + 派发主 Agent 任务 (plan_only=true, harness_intake=true) + 绑定 session_projection
    Agent-->>Editor: 流式说明：「已收到 N 个素材，开始自主探测画面与口播音轨…」
    Agent->>Tools: 自主调用 asset_recognize(asset_refs=[...], features=[...])
    Tools->>Tools: 经 capabilities.resolve() 调用 media_probe / vision / transcribe / speech_activity / scene_detect
    Tools-->>Editor: 工作区 SSE 推送 recognition_started / recognition_ready（素材面板同步刷新）
    Tools-->>Agent: 返回紧凑结构化识别摘要（含 has_speech / transcript_preview / silences / vision_summary）

    Note over Agent,Editor: 阶段 4 · 主 Agent 裁决口播免配音 + 产出规划
    Agent->>Agent: 基于真实识别事实 (has_speech) + tts_preference 决策配音策略
    Agent->>Tools: 调用 set_audio_strategy(mode, skip_tts, speech_asset_ids, reason)
    Agent-->>Editor: Copilot 呈现「配音策略决策卡」+ 识别发现汇报 + 可审阅规划书 (plan_ready)
    User->>Editor: 确认规划（或一键覆盖配音策略）→ 「确认实施」出片（复用识别与策略，零重复识别）
```

---

## 4. 产品交互与页面规范

### 4.1 `/create` 创作台（零副作用本地暂存）

1. **视觉布局保持不变**
   - 保留旗舰三段式结构：居中 Slogan「灵感入帧，即刻成片」→ 中央一体化 `HarnessComposer`（`max-w-[780px]`）→ 下方 4×3 视频类型封面卡片网格 `HarnessTypeGrid`。
2. **本地附件条（替代原 `/create` 上的 `RecognitionCard` 列表）**
   - 用户点击 `+`、拖放或粘贴视频/音频/图片后，仅在浏览器本地生成 `StagedHarnessFile`（保留原始 `File` 对象与本地 `blob:` 缩略图），不发任何网络请求；
   - 在创作框下方（同宽 `max-w-[780px]`）展示紧凑本地附件条：本地缩略图/媒体图标、文件名、体积、媒体类型、`×` 移除按钮，以及一行说明：`已暂存 N 个本地素材 · 点击发送后由主 Agent 自动识别画面、口播与切点`；
   - 客户端做单文件 2 GiB 前置校验与重复文件去重。
3. **TTS 配音入口（保留 `<Slot name="create.dub" />`）**
   - 彻底移除 `/create` 上基于发前识别的「已有口播 · 免配音」假状态翻转；
   - 按钮默认展示：`智能配音`（未指定音色） / `<音色名>`（已选音色） / `<暂存配音文件名>`（已选本地配音文件）；
   - 弹层顶部展示清晰提示：`发送后由主 Agent 自动识别素材是否含口播；默认检测到口播时自动免配音，无口播时使用此处配音`；
   - 弹层内提供轻量策略切换（由宿主状态持有，不侵入插件字段）：
     - `auto`（默认）：**智能决定（有口播自动免配音）**
     - `force_tts`：**强制 AI 配音（覆盖原声）**
   - 在插件槽内选择本地配音音频文件时，同样**仅在本地暂存**（提示「发送时一并上传」），不提前建项目/上传。
4. **点击「发送」行为**
   - 允许「仅文本」「仅素材（0 字文本）」「文本 + 素材」任意一种点击发送；
   - 按钮实时展示阶段反馈：`创建工作区…` → `上传素材 (k/N)…` → `正在唤醒主 Agent…`；
   - 若上传中途失败，停留在 `/create` 并提示具体错误，**保留用户输入与本地暂存文件**支持重试；成功后跳转 `/editor/$projectId` 并释放 `blob:` URL。

### 4.2 `/editor/$projectId` 编辑器内主 Agent 透明可视化

1. **Copilot 统一时间线（`AgentPanel`）**
   - 进入编辑器后无需二次点击，自动启动主 Agent 首轮任务并流式呈现思考过程与工具调用（`asset_recognize` / `read_asset_recognition` / `set_audio_strategy`）；
   - 当主 Agent 调用 `set_audio_strategy` 发出 `audio_strategy_decided` 事件时，时间线内嵌一张紧凑**配音策略决策卡**（`AudioStrategyCard`）：
     - 展示裁决模式徽章（`原声口播 · 已免配音` / `AI 配音` / `使用上传配音` / `纯背景音/无配音`）、命中的口播素材名、决策理由；
     - 提供一键覆盖入口（如「改为 AI 重新配音」），点击后直接作为追问发给主 Agent 更新策略。
2. **工作区素材面板（`WorkspaceMaterialsPanel`）**
   - 编辑器挂载期间常驻订阅工作区 SSE（带项目代际号与卸载关闭），实时接收主 Agent 执行 `asset_recognize` 产生的 `recognition_started` / `recognition_ready` / `recognition_failed` 事件；
   - 素材条目动态显示状态徽章（`未识别` / `识别中` / `含口播` / 时长 / 切点数 / 视觉摘要），支持展开查看详情（复用 `RecognitionCard` 能力，文本全部经 `asText`/`textList`）与单条手动「重新识别」。

---

## 5. 数据与接口契约

### 5.1 新增 Schema（`clipwright/schema/harness_entry.py` & `src/types/harnessEntry.ts`）

- `RecognitionStatus` 新增 `unrecognized`（区分「尚未被主 Agent 识别」与「已触发识别排队 `pending`」）。
- `TtsPreference`（`/create` 采集并随 `harness-start` 透传给主 Agent）：
  ```json
  {
    "mode": "auto | force_tts | uploaded_dub",
    "voice_id": "string | null",
    "auto_dub": true,
    "audio_path": "materials/audio/dub.wav"
  }
  ```
- `AudioStrategyDecision`（主 Agent 识别完成后调用 `set_audio_strategy` 产出，落盘 `reports/audio-strategy.json` 并写入黑板与会话）：
  ```json
  {
    "mode": "use_original_speech | generate_tts | use_uploaded_dub | bgm_or_silent_only",
    "skip_tts": true,
    "voice_id": null,
    "audio_path": "",
    "speech_asset_ids": ["sha256_xxx"],
    "reason": "检测到口播原片.mp4含2分18秒清晰人声口播，且用户为默认智能模式，保留原声并免除TTS配音",
    "decided_by": "master_agent",
    "updated_at": "2026-12-16T10:00:00Z"
  }
  ```

### 5.2 后端 API 变更

| 端点 | 变更说明 |
|---|---|
| `POST /api/workspace/{project_id}/materials` | 新增查询参数 `auto_index: bool = True`、`auto_recognize: bool = False`（**默认不再自动识别**）。`/create` 发送上传传 `auto_index=false&auto_recognize=false`，写盘时流式顺带算 `sha256`，直接返回 `asset_id`、`rel_path`、`kind`、`bytes` 与 `recognition: {"status": "unrecognized", "summary": {}}`。 |
| `POST /api/requirements/harness-start` *(新增)* | 原子完成：建会话并持久化 `user_inputs`（含 `project_id`、`intake_text`、`source_assets`、`tts_preference`、`material_source_ids`）→ 写用户首条时间线消息（支持 0 字纯素材）→ 启动主 Agent `AgentKernel` 任务（`plan_only=True`, `harness_intake=True`）→ 绑定 `session_projection` + 项目日志 → 返回 `{ session_id, task_id, status: "planning", project_id }`。老向导 `/create-legacy` 保持走原 `init + streamChat` 零影响。 |
| `POST /api/requirements/proceed` | 读取并透传 `reports/audio-strategy.json` / `user_inputs["audio_strategy"]`，并经 `seed_blackboard` 继承首轮规划任务黑板，确保生产阶段不重复识别、遵循配音裁决。 |

### 5.3 主 Agent 新增语义能力工具（`clipwright/tool/asset_recognition.py`）

| 工具名 | 语义能力名 (`capability`) | 权限档位 (`permission_tier`) | 职责 |
|---|---|---|---|
| `asset_recognize` | `asset_recognize` | `costly` | 主 Agent 按需对指定（或工作区未识别）素材执行多模态识别，可自由指定 `features`（`probe/vision/transcribe/silence/scene/music`），落盘 `reports/recognition/<asset_id>.json`、推工作区 SSE，并返回紧凑摘要（含 `has_speech`、前 300 字转写预览、静音/切点计数、视觉摘要）。 |
| `read_asset_recognition` | `asset_recognition_read` | `read` | 分页/按节读取已识别资产的完整转写片段、词级时间戳、静音段、镜头切点与 OCR，供主 Agent 与调研子 Agent 精读（收口模式可用）。 |
| `set_audio_strategy` | `audio_strategy_set` | `write_local` | 主 Agent 落账最终配音裁决到 `reports/audio-strategy.json`、任务黑板及会话 `user_inputs`，并发出 `audio_strategy_decided` 时间线事件供前端展示决策卡。 |

---

## 6. 验收标准（Definition of Done）

1. **发前零请求**：在 `/create` 点击 `+`、拖入、粘贴视频/音频/图片或选择本地配音文件后，Network 面板 **0 条** `/api/projects`、`/api/workspace` 请求，磁盘不创建空项目。
2. **发送即唤醒主 Agent**：点击「发送」（含「0 字 + 纯口播视频」场景）→ 创建工作区 → `auto_recognize=false` 极速落盘 → 自动跳转 `/editor/$projectId` 并立即在 Copilot 看到主 Agent 启动与流式推进。
3. **主 Agent 自主多模态识别**：Copilot 轨迹可见主 Agent 主动调用 `asset_recognize`；编辑器工作区素材面板通过 SSE 实时由「未识别 → 识别中 → 含口播/已就绪」更新，并可展开查看详情或重试。
4. **主 Agent 自主裁决口播免配音**：
   - 上传含口播原声视频 + 默认 `auto` 偏好 → 主 Agent 识别出 `has_speech=true` → 自主调 `set_audio_strategy(mode="use_original_speech", skip_tts=true)`，Copilot 渲染「原声口播 · 已免配音」决策卡；
   - 上传无口播纯画面/图片或勾选「强制 AI 配音」→ 主 Agent 按偏好决策 `generate_tts` 并携带所选 `voice_id`。
5. **可中止 & 不重复识别**：主 Agent 识别途中点「停止」真中止协程；确认规划进入 `proceed` 出片时复用已识别结果与 `audio_strategy`，绝不二次识别或误配音。
6. **门禁全绿**：`TIER_MAP` 为空；后端 `pytest` 通过；前端 `check:i18n`、`typecheck`、`vitest`、`build` 全绿。

---

## 7. 待确认执行选项

1. **分支策略**：直接在当前 `feat/zam_full_harness_capability` 上提交更新现有 PR #38 / #33（推荐），还是切新分支独立提 PR？
2. **首轮收口粒度**：点击「发送」进入编辑器、主 Agent 完成识别与口播裁决后：
   - **选项 A（推荐）**：停在可审阅的**简报/制作规划书 + 配音策略决策卡**（`plan_only=True`），确认后点「确认实施」出片；
   - **选项 B**：直接一竿子跑完剪辑出片（`plan_only=False`），仅遇歧义时 `ask_user`。
