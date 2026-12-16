# Clipwright 主 Agent 驱动多模态识别与口播决策 Coding Plan

> **日期**：2026-12-16  
> **对应 PRD**：[agent-driven-harness-recognition-prd-2026-12-16.md](agent-driven-harness-recognition-prd-2026-12-16.md)  
> **适用仓库**：后端 `J:\Clipwright` + 前端 `J:\Clipweight-Client`  
> **实施顺序**：后端 B1 → B2 → B3（含单元测试）→ 前端 F1 → F2 → F3（含单元测试与构建）→ 双仓实机联调与端到端验收

---

## 1. 里程碑与依赖图

```mermaid
flowchart LR
    B1["B1: Schema 与上传解耦<br/>(auto_recognize=false + 按需视觉)"]
    B2["B2: 主 Agent 语义工具<br/>(asset_recognize / read / set_audio_strategy)"]
    B3["B3: harness-start + Prompts<br/>+ ContextLoader + proceed 继承"]
    F1["F1: /create 纯本地暂存<br/>(StagedAttachmentStrip + 延后上传)"]
    F2["F2: Editor 自动唤醒主 Agent<br/>+ SSE 素材面板 + 配音决策卡"]
    F3["F3: 双语 i18n + 双仓测试<br/>+ 联调截图验收"]

    B1 --> B2 --> B3 --> F2 --> F3
    B1 --> F1 --> F2
```

---

## 2. 后端实施清单（`J:\Clipwright`）

### Stage B1：Schema 扩展与上传无副作用解耦

1. **`clipwright/schema/harness_entry.py`**
   - `RecognitionStatus` 增加 `UNRECOGNIZED = "unrecognized"`。
   - 新增模型：
     - `TtsPreferenceMode(str, Enum)`: `AUTO = "auto"`, `FORCE_TTS = "force_tts"`, `UPLOADED_DUB = "uploaded_dub"`
     - `TtsPreference(BaseModel)`: `mode`, `voice_id`, `auto_dub`, `audio_path`
     - `AudioStrategyMode(str, Enum)`: `USE_ORIGINAL_SPEECH`, `GENERATE_TTS`, `USE_UPLOADED_DUB`, `BGM_OR_SILENT_ONLY`
     - `AudioStrategyDecision(BaseModel)`: `mode`, `skip_tts`, `voice_id`, `audio_path`, `speech_asset_ids`, `reason`, `decided_by`, `updated_at`

2. **`clipwright/api/workspace.py`**
   - 修改 `upload_material`（L382–461）：
     - 签名新增 `auto_index: bool = Query(default=True)`、`auto_recognize: bool = Query(default=False)`；
     - 在 1 MiB 流式写盘循环中同步累加 `hashlib.sha256()`，写盘原子 `os.replace` 后立刻拿到精确 `sha`；
     - 若 `auto_index=True`：照常调用 `report = await scan_and_index(ws)`；若 `auto_index=False`：跳过 `scan_and_index`，返回 `scan={"scanned": 0, "new": 0, "indexed": 0, "deduped": 0, "failed": 0, "skipped": True}`（保持响应结构向后兼容）；
     - 仅当 `auto_recognize=True` 时调用 `rec_mod.submit_recognition(...)`；默认 `auto_recognize=False` 直接返回：
       ```python
       "asset_id": sha or rel,
       "recognition": {"status": "unrecognized", "summary": {}},
       ```

3. **`clipwright/services/recognition.py`**
   - `recognition_summary(None)` 返回 `{"status": "unrecognized", "summary": {}}`（避免未识别资产被误显示为「排队识别中 `pending`」）。
   - 增强 `run_recognition()` 中的第 2 步视觉摘要（L396–401）：
     - 当 `wants("vision")` 且 `_vision_from_entry(entry)` 为 `None`（因为上传时 `auto_index=False` 未跑预索引）时：
       - 对 `image` / `video` 按需抽帧（复用 `workspace_index._grab_frames`），优先通过语义能力 `_call_capability("vision_score", ...)` 或 `workspace_index._vision_for(ws, path, media_kind, enabled=True)` 执行视觉理解；
       - 能力未配置或被预算拒绝时如实写入 `VisionSummary(status="skipped", ...)`，绝不抛异常阻断其他模态。
   - 新增持久化辅助：
     - `audio_strategy_path(ws: Workspace) -> Path`（`reports/audio-strategy.json`）
     - `save_audio_strategy(ws: Workspace, decision: AudioStrategyDecision) -> Path`
     - `load_audio_strategy(ws: Workspace) -> Optional[AudioStrategyDecision]`

---

### Stage B2：主 Agent 语义识别与配音裁决工具

1. **新建 `clipwright/tool/asset_recognition.py`**（严格遵循不变量 #11 / #12，所有工具继承 `BaseTool`，自声明 `capability` / `capability_priority` / `permission_tier` / `dry_run_capable`）：
   - **`RecognizeAssetTool`**：
     - `name = "asset_recognize"`，`capability = "asset_recognize"`，`capability_priority = 10`，`permission_tier = "costly"`，`dry_run_capable = False`
     - `execute(asset_refs: list[str] | None = None, features: list[str] | None = None, role: str = "", force: bool = False, project_id: str = "", workspace_root: str = "")`
     - `asset_refs` 为空时自动扫描 `ws.dirs().materials` 下所有尚无 `ready` 识别文件的媒体；
     - 使用 `asyncio.Semaphore(3)` 并发调用 `services/recognition.py:run_recognition_inline(...)`；
     - 按单条紧凑摘要结构返回（`asset_id`, `rel_path`, `media_kind`, `status`, `duration_sec`, `width`, `height`, `has_speech`, `language`, `transcript_preview[:300]`, `segment_count`, `silence_count`, `scene_cut_count`, `vision_summary[:240]`, `vision_tags`, `bpm`, `error`, `report_path`），并汇总 `speech_asset_ids` 方便主 Agent 一眼判定口播存在性。
   - **`ReadAssetRecognitionTool`**：
     - `name = "read_asset_recognition"`，`capability = "asset_recognition_read"`，`capability_priority = 10`，`permission_tier = "read"`，`dry_run_capable = True`
     - `execute(asset_ref: str, sections: list[str] | None = None, include_words: bool = False, segment_offset: int = 0, segment_limit: int = 50, project_id: str = "", workspace_root: str = "")`
     - 从 `reports/recognition/<asset_id>.json` 按需分段读取，避免上下文溢出。
   - **`SetAudioStrategyTool`**：
     - `name = "set_audio_strategy"`，`capability = "audio_strategy_set"`，`capability_priority = 10`，`permission_tier = "write_local"`，`dry_run_capable = True`
     - `execute(mode: str, skip_tts: bool, reason: str, speech_asset_ids: list[str] | None = None, voice_id: str | None = None, audio_path: str = "", project_id: str = "", workspace_root: str = "", session_id: str = "", task_id: str = "")`
     - 校验 `AudioStrategyDecision` → `save_audio_strategy(ws, decision)` → 若有 `task_id` 写入黑板 `audio_strategy` 并发出任务事件 `audio_strategy_decided` → 若有 `session_id` 同步回写 `session.user_inputs["audio_strategy"]` 并更新 `user_inputs["auto_dub"] = not skip_tts` / `user_inputs["voice_id"]`（当 `skip_tts=True` 且非 `force_tts` 时置空或标记跳过）。

2. **`clipwright/tool/__init__.py` & `clipwright/tool/capabilities.py`**
   - 在 `register_builtin_tools()` 注册 `RecognizeAssetTool`、`ReadAssetRecognitionTool`、`SetAudioStrategyTool`。
   - 在 `CAPABILITY_ALIASES` 增加：
     ```python
     "asset_recognize": ("asset_recognize",),
     "asset_recognition_read": ("read_asset_recognition",),
     "audio_strategy_set": ("set_audio_strategy",),
     ```
   - 核验 `clipwright/tool/capability_matrix.py` 的 `TIER_MAP` 保持为空（不变量 #12）。

3. **`clipwright/tool/surface.py`**
   - 在工具上下文自动注入逻辑中（与现有 `read_file`/`list_dir` 注入 `workspace_root`/`project_id` 同处），为 `asset_recognize`、`read_asset_recognition`、`set_audio_strategy` 自动填充当前任务的 `project_id`、`workspace_root`、`session_id`、`task_id`（调用方显式传参优先，缺省自动注入）。

---

### Stage B3：主 Agent 首轮 Harness 唤醒 + 提示词与上下文接线

1. **`clipwright/prompts/harness_entry.py` & `clipwright/prompts/loop.py`**（不变量 #23）
   - 在 `clipwright/prompts/harness_entry.py` 新增纯文本常量 `HARNESS_INTAKE_AGENT_GUIDE`：
     - 明确主 Agent 面对未识别 `source_assets` 时的自主执行准则：
       1. 动手前先用 1–2 句话告诉用户收到了哪些素材及计划识别哪些维度；
       2. 自主调用 `asset_recognize` 识别素材（必要时调 `read_asset_recognition` 细读口播全文或静音/切点）；
       3. 拿到真实 `has_speech` 后，结合 `tts_preference` 自主决定配音策略并调用 `set_audio_strategy` 落账：
          - `mode == "auto"` 且存在 `has_speech == True` → `use_original_speech` + `skip_tts=True`；
          - `mode == "auto"` 且无口播 → `generate_tts` + `skip_tts=False`；
          - `mode == "force_tts"` → `generate_tts` + `skip_tts=False`；
          - `mode == "uploaded_dub"` → `use_uploaded_dub` + `skip_tts=True`；
       4. 将识别摘要与配音策略透明汇报给用户，并完成简报/规划书产出（信息不足时使用 `ask_user`）。
   - 在 `clipwright/prompts/loop.py` 将 `HARNESS_INTAKE_AGENT_GUIDE` 拼入 `LOOP_PLAN_ONLY_SYSTEM` 与 `LOOP_NORMAL_SYSTEM`（不修改原常量语义，仅追加段落）。

2. **`clipwright/services/context_loader.py`**
   - 升级 `_harness_intake_digest(task)`（L419–451）：
     - 除 `source_media` 外，兼容读取 `extra["source_assets"]` 原始清单，清晰展示每个文件的 `asset_id` / `rel_path` / `kind` / `status`（`unrecognized` 显式标注「尚未识别，请按需调用 `asset_recognize`」）；
     - 注入 `## 用户配音偏好（tts_preference）` 与已有 `## 当前配音策略（audio_strategy）`。

3. **`clipwright/api/requirements.py` & `clipwright/services/requirements_service.py`**
   - 新增请求模型 `HarnessStartRequest` 与路由 `POST /api/requirements/harness-start`：
     ```python
     class HarnessStartRequest(BaseModel):
         project_id: str
         intake_text: str = ""
         source_assets: list[dict[str, Any]] = Field(default_factory=list)
         tts_preference: dict[str, Any] = Field(default_factory=dict)
         category_plugin_id: str = ""
         persona_id: str = "default"
         material_source_ids: list[str] = Field(default_factory=list)
         workspace_name: str = ""
     ```
   - 在 `RequirementsService` 新增 `start_harness_session(...)` 与 `_watch_harness_intake_task(...)`：
     - 校验 `intake_text.strip() or source_assets` 至少其一非空；
     - 创建会话并登记 `_session_owners`、绑定 `get_log(session_id, project_id=project_id)`；
     - 写入用户首条时间线消息（0 字纯素材时自动生成可读摘要，如 `已上传 N 个素材（文件名…），请主 Agent 识别并规划制作方案`）；
     - 创建 `TaskRequest(plan_only=True, extra={...})` → `AgentKernel().create(task_req, limits=TaskLimits(max_turns=60, max_tool_calls=160))` → `session_projection.bind(session_id, task.id)` → `await kernel.plan(task)` → `_schedule(task.id)` → 后台 `_watch_harness_intake_task` 等终态后回填 `creative_brief` / `production_plan` / `audio_strategy` 并切换会话状态为 `plan_ready`（或终态兜底，严守不变量 #14）；
     - 返回 `{"session_id": session_id, "task_id": task.id, "status": "planning", "project_id": project_id}`。
   - 顺带修复 `dispatch_plan_task()`（L4124–4142）：优先用 `user_inputs.get("project_id")` 定位工作区，并透传 `source_assets`、`intake`、`tts_preference`、`audio_strategy`、`material_source_ids`。
   - 升级 `POST /api/requirements/proceed`（L1005–1075）：
     - 透传 `audio_strategy`（优先从 `reports/audio-strategy.json` 与 `user_inputs["audio_strategy"]` 读取）与 `tts_preference`；
     - 若会话曾跑过首轮 `harness_intake` / `plan_only` 任务，调用 `kernel.seed_blackboard(prev_task_id, task.id)` 继承黑板（不变量 #18）。

4. **`clipwright/agents/audio_agent.py`**（核查与对齐）
   - 读取黑板/输入中的 `audio_strategy`：当 `skip_tts == True` 且 `mode == "use_original_speech"` 时，严格跳过 TTS 合成并保留口播原声轨；当 `mode == "use_uploaded_dub"` 时使用 `audio_path`。

---

## 3. 前端实施清单（`J:\Clipweight-Client`）

### Stage F1：`/create` 改造为纯本地暂存 + 点击发送原子上传

1. **`src/types/harnessEntry.ts`**
   - `RecognitionStatus` 增加 `'unrecognized'`。
   - 新增类型：`StagedHarnessFile`、`TtsPreferenceMode`、`TtsPreference`、`AudioStrategyDecision`。

2. **`src/stores/harnessEntryStore.ts`**
   - 移除 `assets`、`draftProjectId`、`workspaceRoot`、`workspaceReady`、`uploading` 与对应 action；
   - 替换为纯本地暂存状态：
     - `stagedFiles: StagedHarnessFile[]`（`addStagedFiles` 去重并生成本地 `blob:` 预览 URL；`removeStagedFile` 释放 `blob:` URL）
     - `ttsMode: 'auto' | 'force_tts'`（默认 `'auto'`）
     - `stagedDubFile: File | null`
     - `resetHarnessEntry()` 清理全部状态并释放所有 `blob:` URL。

3. **`src/services/api/workspace.ts` & `src/services/api/requirements.ts`**（或对应聚合导出文件 `src/services/api.ts`）
   - `workspaceApi.upload(projectId, file, opts?: { overwrite?: boolean; autoIndex?: boolean; autoRecognize?: boolean })`：按 `opts` 拼接查询参数 `?auto_index=...&auto_recognize=...`。
   - 新增 `requirementsApi.harnessStart(payload)` 调用 `POST /api/requirements/harness-start`。

4. **新建 `src/features/harness-entry/StagedAttachmentStrip.tsx`**
   - 渲染本地暂存素材紧凑卡片列表（图片/视频缩略图或音频图标、文件名、格式化体积、媒体类型标签、`×` 删除按钮）；
   - 头部展示轻量提示：`已暂存 N 个素材 · 发送后由主 Agent 自动识别画面、口播与切点`。

5. **`src/features/harness-entry/HarnessComposer.tsx`**
   - 删除所有与发前识别相关的 props 与逻辑（`detectedSpeechNames`、`hasRecognizingAssets`、`ttsManualOverride`、`onToggleTtsOverride`、`ttsAutoSuppressed`、`preparing`、`uploading`、`dubUploading`）；
   - 新增简洁 props：`ttsMode: 'auto' | 'force_tts'`、`onTtsModeChange`、`stagedDubName: string`、`sendingStep: string`；
   - 保留 `<Slot name="create.dub" optionSources={dubOptionSources} onValuesChange={onDubValuesChange} />`（不变量 #25），弹层顶部展示「发送后主 Agent 自动识别口播，默认有口播免配音」说明，并提供「智能决定 / 强制 AI 配音」单选切换。

6. **`src/features/harness-entry/HarnessEntryPage.tsx`**
   - 删除 `ensureDraftWorkspace`（选文件触发）、工作区 SSE `useEffect`、`fetchRecognitionOnce`、`pollRecognition`、`handleRetry`、`uploadDubFile` 以及 `<RecognitionCard>` 列表；
   - `handleFiles`：纯本地调用 `addStagedFiles(list)`（含单文件 2 GiB 客户端校验），**零网络请求**；
   - `handleDubValues`：检测到控件值中的 `File` 时，仅存入 `setStagedDubFile(file)`（不变量 #25：宿主仍持有文件，仅延后到点发送时上传）；
   - `handleStart`：
     1. 校验 `intakeText.trim() || stagedFiles.length > 0`；
     2. `sendingStep = 'creating'` → `projectApi.create` + `workspaceApi.create({ project_id, name, auto_index: false, vision: false })`；
     3. `sendingStep = 'uploading'` → 受限并发（3 路）调用 `workspaceApi.upload(projectId, f.file, { autoIndex: false, autoRecognize: false })`；若有 `stagedDubFile` 同批上传并记录其 `rel_path`；
     4. `sendingStep = 'starting'` → 写入 `projectStore`（`requirementsIntakeText`、`requirementsSourceAssets`、`requirementsTtsPreference`、`requirementsHarnessEntry: true`、`materialSourceIds`、`pluginId`、`workspaceRoot`）→ 导航 `/editor/$projectId` → `resetHarnessEntry()`；
     5. 任意步骤失败时 toast 报错并保留当前页面内容与暂存文件（若已建空项目可清理或复用同一 `pendingProjectId` 防重传重复建库）。

---

### Stage F2：编辑器唤醒主 Agent + 识别与决策实时可视化

1. **`src/stores/projectStore.ts` & `src/pages/EditorPage.tsx`**
   - `projectStore` 新增 `requirementsTtsPreference: TtsPreference | null`、`requirementsHarnessEntry: boolean` 及 setter，`resetProject()` 同步清空；
   - `EditorPage.tsx` 恢复流程同步透传上述两个字段（与 `requirementsIntakeText` / `requirementsSourceAssets` 同机制）。

2. **`src/features/agent/useRequirementsAutoStart.ts`**
   - 修正启动守卫：`const sourceAssetsNow = useProjectStore.getState().requirementsSourceAssets;` → `if (!topicNow && !intakeNow && sourceAssetsNow.length === 0) return;`（修复 0 字纯视频静默不启动 Bug！）；
   - 当 `st.requirementsHarnessEntry` 为 `true` 时：
     - 消费 `requirementsHarnessEntry`、`requirementsIntakeText`、`requirementsSourceAssets`、`requirementsTtsPreference`；
     - 调用 `requirementsApi.harnessStart({ project_id, intake_text, source_assets, tts_preference, category_plugin_id, persona_id, material_source_ids, workspace_name })`；
     - 成功后立即 `agentStore.setRequirementsSession(res.session_id)`、`agentStore.setRequirementsStatus('planning')`、`useTaskStore.getState().load(res.task_id)`（严守不变量 #15，原子切换活跃任务）；
   - 当 `st.requirementsHarnessEntry` 为 `false`（老向导 `/create-legacy`）时，保持原有 `init + streamChat` 逻辑不变。

3. **新建 `src/features/agent/AudioStrategyCard.tsx` 并接入 `AgentPanel` 时间线**
   - 消费 `audio_strategy_decided` 事件，所有字符串经 `asText()` / `textList()`（不变量 #13）；
   - 展示配音模式徽章、命中的口播素材名与理由；
   - 提供「改为 AI 重新配音」/「保留原声免配音」快捷操作按钮，触发向当前会话发送明确覆写指令。

4. **`src/features/workspace/WorkspaceMaterialsPanel.tsx`**
   - 在编辑器挂载期间使用 `connectSseStream` 订阅 `workspaceApi.eventsStreamUrl(projectId, lastSeqRef.current)`（带 `projectGenRef` 代际守卫与卸载关闭，复用并清理原 `scan()` 中的重复连接逻辑）；
   - 收到 `recognition_started` / `recognition_ready` / `recognition_failed` 事件时节流刷新素材列表（或局部更新该 `asset_id` 的 `recognition_summary`）；
   - 为每条素材渲染识别状态徽章（未识别 / 识别中 / 含口播 / 时长 / 切点数 / 视觉摘要），支持点击展开详情并触发 `workspaceApi.recognize(projectId, assetId, { force: true })` 单条重算。

---

### Stage F3：国际化、自动化测试与实机验收

1. **国际化**：更新 `src/i18n/locales/zh.json` 与 `src/i18n/locales/en.json`，运行 `npm run check:i18n` 零缺失/零冗余。
2. **后端测试（新建 `J:\Clipwright\tests\test_agent_driven_recognition.py`）**：
   - 上传文件默认 `auto_recognize=False` → 不触发后台识别，返回 `status == "unrecognized"`；
   - `auto_index=False` 上传快速返回有效 `sha256`、`asset_id`、`rel_path`；
   - `RecognizeAssetTool` / `ReadAssetRecognitionTool` / `SetAudioStrategyTool` 权限档位、语义能力解析、`TIER_MAP == {}` 断言；
   - `POST /api/requirements/harness-start` 建会话 + 启动 `AgentKernel` 任务 + 绑定 `session_projection` + 支持 0 字纯素材；
   - Mock LLM 闭环：主 Agent 调 `asset_recognize` 拿到 `has_speech=True` → 自主调 `set_audio_strategy(skip_tts=True)` → `reports/audio-strategy.json` 落盘 → `proceed` 继承黑板且不二次识别。
3. **前端测试**：
   - 更新 `src/features/harness-entry/HarnessEntryPage.test.tsx`：
     - 选文件 / 拖放 / 选配音文件后断言 `projectApi.create`、`workspaceApi.create`、`workspaceApi.upload` **调用次数均为 0**；
     - 仅添加本地视频（0 字输入）时「发送」按钮可点击，点击后按序建库 → `autoRecognize: false` 上传 → 携带 `requirementsHarnessEntry: true` 与 `requirementsTtsPreference` 跳转 `/editor/$projectId`；
   - 更新 `src/features/agent/useRequirementsAutoStart.audit.test.tsx`：验证 0 字纯素材触发 `harnessStart` 并调用 `taskStore.load(task_id)`；
   - 更新 `src/features/workspace/WorkspaceMaterialsPanel.test.tsx`：验证收到 `recognition_ready` SSE 事件后素材卡片实时渲染「含口播」与摘要。
4. **门禁与实机验收命令**：
   - 后端：`pytest tests/test_agent_driven_recognition.py -v` + 既有 `pytest -k "harness or recognition or requirements or workspace"`；
   - 前端：`npm run check:i18n && npm run typecheck && npx vitest run && npm run build`；
   - 实机浏览器验证：`/create` 选文件 Network 0 请求截图 + 点击「发送」进入编辑器后主 Agent 自主识别与配音决策卡实拍截图。

---

## 4. 风险点与兜底策略

| 风险 | 兜底措施 |
|---|---|
| 用户在 `/create` 上传大文件点「发送」时网络中断，重试可能重复建空项目 | 在 `HarnessEntryPage` 内存中缓存本次发送失败后已建好的 `retryProjectId`（仅在点发送失败后存在，选文件阶段永不创建），重试复用同一项目且跳过已成功上传的文件。 |
| 历史旧测试依赖「上传即自动识别」 | `POST /api/workspace/{project_id}/materials` 保留 `?auto_recognize=true` 显式开关；对受影响的旧测试按新契约显式传参或更新断言。 |
| `AudioAgent` 或第三方插件未读 `audio_strategy` | `SetAudioStrategyTool` 同步把 `skip_tts` 归一化写回既有 `user_inputs["auto_dub"]` / `user_inputs["voice_id"]`，保证新旧消费者行为一致。 |
| 主 Agent 首轮识别耗时较长用户想取消 | 因首轮运行在真实 `AgentKernel` 任务上，编辑器「停止」按钮直接走 `stop_task()` 真中止协程（不变量 #20），不会后台偷跑烧钱。 |
