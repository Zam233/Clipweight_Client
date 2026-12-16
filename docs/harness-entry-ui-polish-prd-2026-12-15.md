# Harness 化创作台（`/create`）旗舰重塑 PRD & 实施计划（V2）

> [!NOTE]
> **架构修订说明（2026-12-16）**：本文档中关于「`/create` 视觉布局、Slogan、4×3 视频类型封面网格与后端类型元数据」的规范继续有效；**关于「上传即自动识别与发前口播免配音」的时序设计已由 [agent-driven-harness-recognition-prd-2026-12-16.md](agent-driven-harness-recognition-prd-2026-12-16.md) 正式修订取代**——`/create` 仅做本地暂存，点击「发送」后由主 Agent Harness 全权执行多模态识别与口播免配音决策。

> **日期**：2026-12-15  
> **所属分支**：`feat/zam_full_harness_capability`（前后端双仓协同：`J:\Clipwright` + `J:\Clipweight-Client`）  
> **视觉参考**：用户提供的极简居中旗舰创作台参考图（居中 Slogan + 一体化主创作框内嵌工具栏 + 下方 4 列带封面图/描述/Tag 的视频类型卡片网格）  
> **封面图生成**：所有内置视频类型封面由 `image-generator` 生图模型统一生成并随后端分发

---

## 1. 产品愿景与核心体验转变

旧版 `/create` 页像「参数表单 + 日志列表」；V2 版本参照成熟 AI 视频创作平台的极简旗舰形态，重构为**「一句话 + 拖素材 + 选卡片，即刻开拍」**的三段式视觉结构：

1. **居中 Slogan**：极简克制，首屏视线零干扰，立刻建立旗舰创作软件的质感。
2. **中央一体化创作框（Hero Composer）**：把**上传资源、选择素材库、TTS 配音、发送启动**全部收拢进输入框底部的紧凑工具栏，彻底消灭下方空洞的配置大卡片。
3. **Harness 口播感知 × TTS 联动**：上传资源后 Harness 自动识别是否包含口播原声（`recognition.audio.has_speech === true`）；**一旦检测到已有口播，自动进入「已识别口播 · 无需 TTS 配音」状态**，避免冗余配音，同时允许用户点击手动覆盖。
4. **4 列视频类型视觉卡片网格**：每种视频类型以 **封面图 + 名称 + 简述 + Tag 胶囊** 直观呈现，数据与封面均由后端统一托管，用户自定义类型同样支持封面与 Tag。

---

## 2. 整体视觉架构与交互蓝图

### 2.1 页面布局线框（`max-w-[1160px]` 居中舞台，亮/暗双主题 M3 语义配色）

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│                                                             [类型工坊] [旧版向导] │  ← 极轻量右上角次级链接
│                                                                                  │
│                               灵感入帧，即刻成片                                  │  ← 居中 Display Slogan
│                                                                                  │
│                 ┌────────────────────────────────────────────────┐               │
│                 │ 输入你想创作的内容或想法，或直接拖入视频/音频/图片 │               │  ← 一体化居中创作框
│                 │                                                │               │     (支持全区拖放 + Ctrl+V粘贴)
│                 │ ────────────────────────────────────────────── │               │
│                 │ [+] [🗂 素材库·1] [🎙 沉稳男声 ▾]    [↑ 发送]  │               │  ← 底部内嵌紧凑工具条
│                 └────────────────────────────────────────────────┘               │
│                  (上传资源后：此处展开紧凑多模态识别条，含缩略图/口播标签/进度)     │
│                                                                                  │
│  选择视频类型                                        [全部] [知识] [口播] [影视]   │  ← 可选轻量 Tag 筛选(类型>8时显示)
│ ┌──────────────────┐ ┌──────────────────┐ ┌──────────────────┐ ┌──────────────┐ │
│ │[封面] 知识区长片  │ │[封面] 口播包装    │ │[封面] 电影感叙事 │ │[封面] 知识动画│ │
│ │ 16:10 高密度输出… │ │ 16:10 上传口播…   │ │ 16:10 一句话拍片…│ │ 16:10 动态图解…│ │
│ │       知识 科普   │ │       口播 自媒体 │ │       影视 纪录  │ │       知识 动画│ │
│ └──────────────────┘ └──────────────────┘ └──────────────────┘ └──────────────┘ │
│ ┌──────────────────┐ ┌──────────────────┐ ┌──────────────────┐ ┌──────────────┐ │
│ │[封面] 数码评测    │ │[封面] 歌词 MV/PV  │ │[封面] Vlog 日常  │ │[封面] 鬼畜快剪│ │
│ │ 16:10 产品体验…   │ │ 16:10 歌词驱动…   │ │ 16:10 生活分享…  │ │ 16:10 高能踩点…│ │
│ │       数码 评测   │ │       AI MV 音乐  │ │       生活 旅拍  │ │       鬼畜 混剪│ │
│ └──────────────────┘ └──────────────────┘ └──────────────────┘ └──────────────┘ │
└──────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Slogan 定稿（支持中英文 i18n）
- **中文主标**：**「灵感入帧，即刻成片」**
- **英文主标**：**"Ideas to frames, ready to roll."**
- **副标题（极轻一行，保持画面呼吸感）**：*「写下想法或拖入素材，帧艺自动识别并为你成片」*（收口在 `zh-CN.json` / `en-US.json` 的 `harnessEntry.slogan` / `harnessEntry.subtitle`）。

---

## 3. 后端改造方案（`J:\Clipwright`）

### 3.1 `BaseCategoryPlugin` 与 `CategoryRegistry` 扩展展示元数据
当前 `BaseCategoryPlugin`（`clipwright/category/base.py`）仅有 `plugin_id / display_name / description`，导致所有内置类型在 `/api/type-maker/list` 里 `tags=[]` 且无封面图；同时 `clipwright/api/type_maker.py#L123` 硬编码 `builtin_ids` 甚至遗漏了已注册的 `lyric_mv`。

**改造清单**：
1. **`clipwright/category/base.py`**：为 `BaseCategoryPlugin` 新增默认类属性（完全向后兼容第三方插件）：
   ```python
   tags: list[str] = []
   cover_image: str = ""   # 封面文件名或相对路径，空串时默认按 {plugin_id}.png 查找
   sort_order: int = 100   # 列表展示排序权重（越小越靠前）
   ```
2. **`clipwright/category/dynamic.py`**：`DynamicCategoryPlugin.__init__` 读取 YAML 中的 `tags`、`cover_image`、`sort_order` 并挂载到实例属性。
3. **`clipwright/category/registry.py`**：
   - 新增 `_builtin_ids: set[str]`（或通过 `register(plugin, builtin=True)` 标记内置类型，取代 `type_maker.py` 散落的硬编码集合）；
   - `CategoryRegistry.list()` 返回完整结构：
     ```python
     {
         "id": p.plugin_id,
         "name": p.display_name,
         "description": p.description,
         "tags": list(getattr(p, "tags", []) or []),
         "cover_image": str(getattr(p, "cover_image", "") or ""),
         "sort_order": int(getattr(p, "sort_order", 100) or 100),
         "builtin": p.plugin_id in cls._builtin_ids,
     }
     ```
   - 列表按 `(sort_order, id)` 稳定排序。

### 3.2 完整视频类型矩阵升级（4 列 × 3 行 = 12 个高辨识度类型，严格对齐参考图满格排布）
经代码审计，后端目前已有 **5 个内置核心类型**（`clipwright/category/`）+ **4 个内置类型插件**（`plugins/*_category/`）。本方案升级全部 9 个既有类型（补齐中文展示名/精炼描述/3 个精准 Tag/专属封面图），并**新增 3 个与 Harness 能力强契合的核心类型**，组成完整的 **4 × 3 = 12 卡片黄金矩阵**：

| 排序 | `plugin_id` | 来源 | 显示名称 | 精炼描述（2 行内展示） | Tags（≤3 个） | 状态 |
|---|---|---|---|---|---|---|
| 10 | `knowledge_longform` | 内置核心 | 知识区长片 | 高密度信息输出与强逻辑拆解，配结构化章节、信息卡与 B-roll | `["知识", "科学科普", "人文历史"]` | 升级现有 |
| 20 | `talking_head` | 内置核心 | 口播包装 | 上传口播视频、录音或文稿，自动去气口精剪、重点弹字与画面包装 | `["口播", "自媒体", "知识分享"]` | **新增内置** |
| 30 | `cinematic_story` | 内置核心 | 电影感叙事 | 一句话、一段脚本或素材拍成电影质感，强调镜头呼吸、光影与情绪节奏 | `["影视", "纪录片", "情绪大片"]` | **新增内置** |
| 40 | `explainer_animation` | 内置核心 | 知识动画图解 | 用直观动态图解、版式卡与分步可视化拆解复杂概念与原理 | `["知识", "科学科普", "动画"]` | **新增内置** |
| 50 | `digital_review` | 内置核心 | 数码评测 | 产品开箱、参数对比与真实体验拆解，突出规格信息卡与客观视角 | `["科技数码", "开箱评测", "对比分析"]` | 升级现有 |
| 60 | `lyric_mv` | 内置核心 | 歌词 MV / PV | 歌词驱动的音乐影像，一句词一镜、切点落拍，主打版式与视觉氛围 | `["AI MV", "音乐", "视觉排版"]` | 升级现有 |
| 70 | `vlog_daily` | 内置核心 | Vlog 日常 | 个人日常记录与旅拍生活分享，轻松自然转场配轻快生活感氛围 | `["生活日常", "旅拍记录", "轻叙事"]` | 升级现有 |
| 80 | `kichiku_fastcut` | 内置核心 | 鬼畜快剪 | 高速节奏、密集梗图与强踩点特效，适合整活二创与高能混剪 | `["鬼畜", "高能混剪", "节奏踩点"]` | 升级现有 |
| 90 | `gaming_category` | 内置插件 | 游戏高光集锦 | 高燃操作镜头、节奏卡点剪辑与击杀/名场面视觉强化 | `["游戏", "高光集锦", "踩点"]` | 升级插件 |
| 100 | `tutorial_category` | 内置插件 | 实操教程录屏 | 分步骤教学与录屏演示，自动高亮关键操作与重点提示条 | `["教程", "科技数码", "录屏"]` | 升级插件 |
| 110 | `news_category` | 内置插件 | 热点新闻锐评 | 快节奏资讯播报与观点拆解，适配新闻卡片、引用高亮与数据条 | `["资讯", "观点锐评", "热点"]` | 升级插件 |
| 120 | `shortform_category` | 内置插件 | 竖屏爆款短片 | 适配抖音/小红书/Shorts 的 9:16 竖屏强钩子快节奏成片 | `["短视频", "竖屏", "自媒体"]` | 升级插件 |

> **架构一致性**：
> - 新增的 3 个内置核心类型独立成模块（`clipwright/category/talking_head.py`、`cinematic_story.py`、`explainer_animation.py`），完整实现 `translate_persona`、`get_shot_params`、`get_structure_template`、`get_annotation_templates`、`get_mg_style_guidance` 与 `get_prompt_bundle()`，并在 `clipwright/main.py` 注册。
> - 4 个内置插件类型遵循插件化设计理念：在各自插件包内声明 `display_name`、`description`、`tags`、`sort_order` 与自带封面文件 `plugins/<plugin_id>/cover.png`，卸载/禁用插件后自动从创作台消失，无任何引擎侧硬编码。

### 3.3 类型封面图存储、生成与 API 契约
1. **三层封面查找目录（优先级从高到低）**：
   - ① 用户自定义封面：`user_types/covers/<type_id>.<png|jpg|webp>`（允许用户覆盖任意类型或自定义类型封面）；
   - ② 插件自带封面：若类型来自插件，读取其声明的 `cover_path`（位于该插件目录内并做路径防穿越校验，如 `plugins/gaming_category/cover.png`）；
   - ③ 内置核心封面：`J:\Clipwright\clipwright\category\covers\<type_id>.png`（8 张内置核心类型封面，由 `image-generator` 生成后随仓库提交）。
2. **Schema 更新（`clipwright/api/type_maker.py`）**：
   - `TypeDefinition`（保留 `extra="forbid"`）：新增可选字段 `cover_image: str = Field(default="", description="封面图文件名或站内 URL")` 与 `sort_order: int = Field(default=100)`；
   - `TypeListItem`：新增 `cover_url: str = Field(default="", description="可直接加载的封面图 API 地址")`、`sort_order: int = Field(default=100)`；
   - `GET /api/type-maker/list`：按 `(sort_order, id)` 返回；对每个类型解析 `cover_url`——若三层目录存在对应封面文件，返回 `/api/type-maker/covers/{type_id}`；否则返回 `""`（前端回落精美渐变图标卡片）。
   - `GET /api/type-maker/{type_id}`（详情接口）：同步返回 `tags`、`cover_url`、`sort_order`，让 `/types` 类型工坊也能一致展示。
3. **封面图服务与上传端点（`clipwright/api/type_maker.py`）**：
   - **`GET /api/type-maker/covers/{type_id}`**（注意路由注册在 `GET /{type_id}` **之前**，防止路径冲突！）：
     - 使用 `validate_id(type_id, "type_id")` 防路径遍历；
     - 按「用户封面 → 插件自带封面 → 内置封面」三层优先级查找；
     - 返回 `FileResponse(..., headers={"Cache-Control": "public, max-age=86400"})`；不存在返回 404。
   - **`POST /api/type-maker/{type_id}/cover`**（支持自定义类型更换封面）：
     - 接收 `UploadFile`（限制 MIME 为 `image/png|jpeg|webp`，体积 ≤ 5 MiB），原子落盘至 `user_types/covers/{type_id}.<ext>` 并同步更新对应 YAML 的 `cover_image` 字段，返回 `{ "cover_url": f"/api/type-maker/covers/{type_id}?v={ts}" }`。
   - **代理零配置**：所有封面 URL 均在 `/api/type-maker/...` 下，开发环境自动走 `vite.config.ts` 的 `/api` 代理，生产环境同源访问，无额外配置或 CORS 风险。

---

## 4. AI 生成类型封面图规范（`image-generator` · 共 12 张）

开工时我将调用 `image-generator` 为全部 **12 个类型**（8 内置核心 + 4 内置插件）生成风格统一、辨识度高、无乱码文字的高清横版封面（目标比例 `16:10`，每张压缩优化后落盘）：

| 类型 ID | 视觉主题与构图要点（无中文乱码，纯高质感视觉叙事） | 主色调 |
|---|---|---|
| `knowledge_longform` | 电影级暗调演播室舞台，悬浮发光的全息数据面板、历史卷轴与星球模型，强纵深景深 | 深海蓝 + 琥珀金 |
| `talking_head` | 现代质感 UP 主录制桌景，发光电容麦、悬浮极简字幕波形气泡环绕，温暖专业棚拍光 | 青蓝 + 暖橙 |
| `cinematic_story` | 宽银幕电影感镜头：黄金时刻旷野与剪影旅人，细腻胶片颗粒与变形镜头眩光 | 电影青橙调 |
| `explainer_animation` | 精致扁平/微立体手绘科普插画：齿轮、原子轨道、流程箭头与几何卡片在深色画布跃动 | 靛青 + 翡翠 + 奶油黄 |
| `digital_review` | 极简工业设计微距棚拍：悬浮金属质感旗舰数码设备、精准光学线条与半透明 HUD 网格 | 钛灰 + 冰蓝 |
| `lyric_mv` | 高冲击力潮流音乐视觉海报风：霓虹渐变噪点背景、抽象黑胶/声波律动与版画几何构图 | 绯红 + 电子紫 |
| `vlog_daily` | 温暖日系胶片旅拍氛围：阳光洒落的街角咖啡馆窗口与手持相机取景框，治愈通透 | 暖阳米 + 焦糖棕 |
| `kichiku_fastcut` | 高能赛博波普拼贴风：故障艺术色散、闪电节拍波形与夸张漫画速度线，动感爆棚 | 荧光洋红 + 电光青 |
| `gaming_category` | 赛博电竞舞台视角：发光机械手柄/键鼠、高能粒子特效与炫光击杀能量轨迹 | 霓虹紫 + 激光蓝 |
| `tutorial_category` | 清晰现代软件教学桌面视觉：层次分明的悬浮界面卡片、聚焦放大镜光圈与高亮步骤光标 | 钴蓝 + 薄荷绿 |
| `news_category` | 权威科技感新闻演播厅：深蓝地球经纬光网、流动信息带与微发光数据柱状图 | 深邃靛蓝 + 警示红 |
| `shortform_category` | 潮流竖屏创作能量感：发光智能手机取景框居中，四周溢出绚丽动态光带与点赞火花 | 珊瑚粉 + 亮紫 |

> **质量把关**：每张生成后通过 `read_file` 实图目检，确认构图干净、无畸变伪影、在小尺寸卡片缩略图下依然清晰可辨后再分别落盘至 `J:\Clipwright\clipwright\category\covers/` 与 `J:\Clipwright\plugins\<id>\cover.png`。

---

## 5. 前端交互与组件设计（`J:\Clipweight-Client`）

### 5.1 核心交互细节

#### ① 一体化中央创作框（`data-testid="harness-composer"`）
- **视觉形态**：居中 `max-w-[760px]`，大圆角 `rounded-2xl`（`16px`），细腻描边 `border border-outline-variant/45 bg-surface-container/85`，聚焦态呈现优雅微光边框（`focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15`）。
- **全区拖放 + 粘贴**：拖入文件显示主色虚线覆盖层；输入框内 `Ctrl+V` 粘贴截图/文件自动触发 `handleFiles()`。
- **底部工具栏（左 3 按钮 + 右 1 发送按钮）**：
  1. **`[+]` 上传资源按钮**：
     - 圆形/圆角图标按钮（Tooltip：`上传视频、音频或图片，自动识别内容`），支持一次多选与 3 路并发上传；正在上传时显示轻旋转加载态。
  2. **`[素材库图标]` 选择素材库 Popover**：
     - 使用项目已安装的 `@radix-ui/react-popover`；
     - 图标按钮带已选数字角标（例如选中 2 个素材库时显示 `2`）；
     - 弹层内以精美勾选列表展示 `assetApi.listSources()` 返回的真实素材库（保留 `<label>` + `<input type="checkbox">` 语义和 `data-testid="harness-material-picker"`，兼容测试与无障碍）；无素材源时给出清晰空态提示与 `/plugins` 引导。
  3. **`[🎙 音色 / 自动口播]` TTS 配音 Popover（核心 Harness 联动 + 严守不变量 #25）**：
     - **Harness 自动口播检测逻辑**：
       ```ts
       const detectedSpeechAssets = useMemo(
         () => assets.filter((a) => a.recognition?.audio?.has_speech === true),
         [assets],
       );
       const hasDetectedSpeech = detectedSpeechAssets.length > 0;
       ```
     - **三种动态按钮态**：
       - **状态 A（默认 / 未检测到口播）**：展示当前所选音色名（如 `🎙 沉稳男声`）或 `🎙 选择配音`；若已通过插件上传配音文件，展示 `🎙 voice.wav`。
       - **状态 B（Harness 自动检测到口播，且用户未手动覆盖）**：按钮切换为柔和翡翠/次级标识 **`🎙 已有口播 · 免配音`**（Tooltip：`已从「xxx.mp4」自动识别到口播原声，无需 TTS 配音；点击可手动切换覆盖`），此时启动创作默认向 `projectStore` 传递 `autoDub = false`、`voiceId = null`（不强制覆盖原声）。
       - **状态 C（识别中）**：若已有视频/音频正在识别，按钮右侧附极轻微呼吸点提示正在检测口播。
       - **手动覆盖机制**：用户点击该按钮始终可以打开 Popover 面板——顶部在 `hasDetectedSpeech` 时显示一条可切换的 Banner（「已识别到口播原声，默认关闭 TTS 配音」+「仍要启用 TTS 配音」开关），下方原样挂载 `<Slot name="create.dub" context={{ backendOnline: true, hasTimeline: false }} optionSources={dubOptionSources} onValuesChange={handleDubValues} />`（严守不变量 #25，不硬编码任何厂商控件！），并展示配音上传回执 `data-testid="harness-dub-receipt"` 与无音色时的 `/voice` 快捷跳转。
     - **注意**：为了保证单测与 `Slot` 稳定挂载，弹窗内部挂载策略需保证 `Slot` 在挂载期即可同步 `optionSources`（或在 Popover 打开时/轻量常驻容器 `forceMount` 配合 `hidden` 渲染），避免 `mock-dub-voices-count` 与 `mock-dub-pick` 因未展开弹层而破坏契约！
  4. **`[↑ 发送]` 启动按钮（`data-testid="harness-start"`）**：
     - 高对比主色圆角按钮，支持 `Ctrl/⌘ + Enter` 快捷键；输入与素材全空时呈现清晰 disabled/轻提示态。

#### ② 紧凑多模态识别回显条（有上传素材时出现）
- 位于主创作框与视频类型网格之间（`max-w-[760px]` 与创作框同宽对齐，视觉高度克制，不把下方的类型卡片挤出视野）：
  - 区头显示汇总：`已载入 N 份资源` + 识别态计数 + 若命中口播显示翡翠胶囊 `已检测到口播原声`；
  - 升级后的 `RecognitionCard.tsx`：
    - 左侧 `w-20 h-14` 本地缩略图（图片 `URL.createObjectURL`、视频首帧预览、音频声波图标，移除/重置时强制 `URL.revokeObjectURL`）；
    - 语义状态色徽标（翠绿就绪 / 琥珀部分 / 红色失败 / 主色脉冲识别中）+ 识别中微光细进度条；
    - 保留全部既有 `data-testid`（`harness-recognition-card-*`、`harness-duration-*`、`harness-transcript-preview-*`、`harness-silences-*`、`harness-scene-cuts-*`、`harness-transcript-toggle-*`、`harness-source-*`），并新增 `has_speech` 专属徽标「含口播」；
    - 视觉摘要与可展开的等宽时间码转写抽屉保持紧凑高质感。

#### ③ 4 列视频类型视觉卡片网格（`HarnessTypeGrid.tsx`）
- 容器宽度 `max-w-[1160px]`，响应式栅格：`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3`；
- **可选轻量 Tag 筛选栏**：从后端返回的 `types` 动态聚合去重 Tag，提供 `全部` + 高频标签胶囊筛选（零写死，自定义类型的 Tag 也会自动进入筛选）；右侧放置极轻的 `管理 / 新建类型 → /types` 链接。
- **单张视频类型卡**：
  - 横向布局，圆角 `rounded-xl`（`12px`），高度统一紧凑（约 `92px–100px`），精准还原参考图视觉比例：
    - **左侧封面**：`w-[108px] h-[72px] shrink-0 rounded-lg overflow-hidden bg-surface-container-high` 加载 `cover_url`（带 `loading="lazy"` 与加载失败时的风格渐变占位图标）；
    - **右侧内容**（`min-w-0 flex-1 flex flex-col justify-between`）：
      - 标题：`text-[13px] font-semibold text-on-surface truncate`；
      - 简述：`text-[11px] leading-[1.45] text-on-surface-variant line-clamp-2`；
      - 底部 Tag 列表：`flex flex-wrap gap-1 mt-1.5`，最多展示 3 枚极紧凑微胶囊（`px-1.5 py-0.5 text-[10px] rounded bg-surface-container-high/90 text-on-surface-variant`）。
  - **选中态与交互**：
    - 悬停：`hover:border-primary/45 hover:bg-surface-container-high/50 hover:-translate-y-[1px] transition-all`；
    - 选中：`border-primary bg-primary/8 ring-1 ring-primary/40` + 右上角精巧主色勾标；
    - 同步保留隐藏/无障碍 `<select data-testid="harness-video-type">` 或等价契约，让现有测试与键盘无障碍操作无缝通过。

### 5.2 前端类型与 API 适配
- `src/services/api/typeMaker.ts`：`TypeListItem` 新增 `cover_url?: string`、`sort_order?: number`；`TypeDefinition` 新增 `cover_image?: string`、`sort_order?: number`；新增 `typeMakerApi.uploadCover(typeId, file)`。
- `src/types/harnessEntry.ts`：`HarnessAsset` 新增前端本地预览字段 `previewUrl?: string`。
- `src/stores/harnessEntryStore.ts`：`removeAsset` 与 `resetHarnessEntry` 自动安全释放 `URL.revokeObjectURL`。

---

## 6. 分阶段实施计划（Coding Plan）

本次改造涉及 **AI 生图 + 后端扩展 + 前端重塑**，拆分为 4 个清晰可验收的阶段：

### Phase 1（P1 · 资产生成）：AI 生成 12 张视频类型封面图
- 调用 `image-generator` 按第 4 节艺术指导生成全部 **12 张** 16:10 高质感封面图（8 内置核心 + 4 内置插件）；
- 逐张实图目检（确认无畸变、无乱码文字、缩略图下辨识度高）；
- 压缩优化后分别落盘至 `J:\Clipwright\clipwright\category\covers\<type_id>.png` 与 `J:\Clipwright\plugins\<plugin_id>\cover.png`。

### Phase 2（P2 · 后端改造 `J:\Clipwright`）：类型元数据、3 个新内置类型、4 个插件升级与封面 API
- 修改 `clipwright/category/base.py`、`registry.py`、`dynamic.py`：支持 `tags / cover_image / sort_order` 与统一内置标记；
- 升级 5 个现有内置类型（`knowledge_longform`、`digital_review`、`vlog_daily`、`kichiku_fastcut`、`lyric_mv`）的精炼描述、Tags 与排序；
- 新增 3 个内置类型：`clipwright/category/talking_head.py`、`cinematic_story.py`、`explainer_animation.py`，并在 `clipwright/category/__init__.py` 与 `clipwright/main.py` 注册；
- 升级 4 个内置类型插件（`plugins/gaming_category`、`tutorial_category`、`news_category`、`shortform_category`）：补齐中文展示名、精炼描述、Tags、`sort_order` 与自带 `cover.png`；
- 修改 `clipwright/api/type_maker.py`：扩展 `TypeDefinition` / `TypeListItem`、实现三层优先级 `GET /api/type-maker/covers/{type_id}` 与 `POST /api/type-maker/{type_id}/cover`；
- 补充后端单测（`tests/test_type_maker_covers.py`）：验证全部 12 个类型均有 `tags` 与 `cover_url`、封面接口返回 200 及合法图片字节、防路径遍历拦截、自定义 YAML `cover_image` 读取；跑 `pytest` + `ruff` 全绿。

### Phase 3（P3 · 前端重塑 `J:\Clipweight-Client`）：极简旗舰创作台 + Harness 口播感知 + 4 列类型卡片网
- 更新 `src/services/api/typeMaker.ts`、`src/types/harnessEntry.ts`、`src/stores/harnessEntryStore.ts`；
- 拆分清晰组件：
  - `src/features/harness-entry/HarnessComposer.tsx`（居中主创作框 + 拖放/粘贴 + 底部 3 控件 `[+]` / 素材库 Popover / TTS 配音 Popover + Harness 口播自动感知抑制逻辑 + `[↑ 发送]` 按钮）；
  - `src/features/harness-entry/HarnessTypeGrid.tsx`（4 列封面+名称+描述+Tag 卡片网格 + 动态 Tag 筛选条）；
  - 升级 `src/features/harness-entry/RecognitionCard.tsx`（16:9 本地缩略图、语义状态色、「含口播」标识、进度微光条、紧凑转写抽屉）；
  - 重组 `src/features/harness-entry/HarnessEntryPage.tsx`（极简居中 Slogan + `HarnessComposer` + 紧凑识别条 + `HarnessTypeGrid`）；
- 同步补齐 `src/i18n/locales/zh-CN.json` 与 `src/i18n/locales/en-US.json`；
- 同步检查 `/types` 类型工坊列表卡片，若能顺带展示后端新返回的 `cover_url` 则保持全站视觉一致。

### Phase 4（P4 · 门禁回归与真机双主题截图验收）
- 扩充 `src/features/harness-entry/HarnessEntryPage.test.tsx`：
  - 覆盖：4 列类型卡片展示封面/描述/Tag 与点击切换；
  - 覆盖：Harness 识别到 `audio.has_speech === true` 时自动标记「已有口播 · 免配音」且默认 `autoDub = false`；用户手动覆盖后可重新启用 TTS；
  - 覆盖：Popover 素材库多选、懒创建零孤儿项目、`create.dub` 传入 `optionSources` 与宿主代传 `File`、本地缩略图 `revokeObjectURL` 清理。
- 执行全量门禁：
  - 后端：`pytest` + `ruff check`
  - 前端：`npm run check:i18n` + `npm run typecheck` + `npx vitest run` + `npm run build`
- 拉起前后端服务，实机截图交付验收（**暗色模式 + 亮色模式**首屏、Popovers 展开态、上传口播视频后识别条 + 自动免配音联动态）。

---

## 7. 工程不变量与风险守卫

| 不变量 / 风险 | 守卫策略 |
|---|---|
| **不变量 #13（渲染安全）** | 卡片名、描述、Tag、识别摘要、转写文本全部走 `asText()` / `textList()` |
| **不变量 #25（`create.dub` 插件边界）** | TTS 弹层内只挂载 `<Slot name="create.dub" optionSources={dubOptionSources} />`，不硬编码厂商字段；用稳定 `useCallback` 接收值；口播抑制只控制默认 `auto_dub` 与外层状态胶囊，不侵入插件内部 state |
| **路由冲突风险** | FastAPI 中 `GET /api/type-maker/covers/{type_id}` 必须声明在 `GET /api/type-maker/{type_id}` 之前，否则 `"covers"` 会被当作 `type_id` 吃掉 |
| **孤儿草稿零回归** | 进入 `/create`、切换类型、打开素材库/配音弹层均不调用 `projectApi.create` / `workspaceApi.create`，仅在上传素材/配音或点击「发送」时懒创建 |
| **内存泄漏防线** | 前端 `URL.createObjectURL` 仅用于本地预览，在 `removeAsset`、`resetHarnessEntry` 与卸载时强制 `URL.revokeObjectURL` |
