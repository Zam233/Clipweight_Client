import {
  Activity, Captions, Clapperboard, Clock, Cpu, FileText, Film, Gauge,
  GraduationCap, Keyboard, LayoutTemplate, Layers, Palette, Puzzle,
  Ruler, Server, Shapes, SlidersHorizontal, Sparkles, Type, Webhook, Wrench,
} from 'lucide-react';

export type SettingsGroupId = 'preferences' | 'ai' | 'creative' | 'media' | 'ops';

export interface SettingsGroupMeta {
  id: SettingsGroupId;
  labelKey: string;
}

export interface SettingsNavItem {
  id: string;
  to: string;
  /** 本机偏好分区（用于 `/settings?section=...` 定位） */
  section?: 'connection' | 'appearance' | 'editor' | 'keybindings' | 'usage';
  labelKey: string;
  descKey?: string;
  /** i18n 回退中文标签（兼容旧 CONSOLE_NAV 静态消费方） */
  fallbackLabel: string;
  fallbackDesc: string;
  icon: typeof Activity;
  code: string;
  group: SettingsGroupId;
  /** 独立直达页标记（如 `/types`、`/plugins`，不在 `/settings/*` 下） */
  standalone?: boolean;
  /** 供全局搜索与命令面板匹配的扩展关键词 */
  keywords: string[];
}

export const SETTINGS_GROUPS: readonly SettingsGroupMeta[] = [
  { id: 'preferences', labelKey: 'nav.settingsGroupPreferences' },
  { id: 'ai', labelKey: 'nav.settingsGroupAi' },
  { id: 'creative', labelKey: 'nav.settingsGroupCreative' },
  { id: 'media', labelKey: 'nav.settingsGroupMedia' },
  { id: 'ops', labelKey: 'nav.settingsGroupOps' },
] as const;

/**
 * 设置中心与系统控制台导航的**单一事实来源**（PRD §5.1）。
 * - 收录全部 5 组：本机偏好 + AI 与模型 + 创作与扩展 + 媒体与工具 + 运维与自动化；
 * - 补回遗漏孤儿路由：`/settings/script-tools` 与 `/settings/scheduler`；
 * - 裁定 D2：「视频类型总览」与「插件管理」统一走独立直达 `/types`、`/plugins`。
 */
export const SETTINGS_NAV_ITEMS: readonly SettingsNavItem[] = [
  // 一、本机偏好
  {
    id: 'pref-connection',
    to: '/settings',
    section: 'connection',
    labelKey: 'nav.prefConnection',
    fallbackLabel: '连接与状态',
    fallbackDesc: '后端 API 地址 · 本地令牌 · 组件健康诊断',
    icon: Server,
    code: 'CONN',
    group: 'preferences',
    keywords: ['api', 'token', 'auth', 'url', 'health', '令牌', '连接', '地址', '鉴权', '401', '健康'],
  },
  {
    id: 'pref-appearance',
    to: '/settings',
    section: 'appearance',
    labelKey: 'nav.prefAppearance',
    fallbackLabel: '外观与语言',
    fallbackDesc: '暗色 / 亮色 / 跟随系统 · 界面语言',
    icon: Palette,
    code: 'UI',
    group: 'preferences',
    keywords: ['theme', 'dark', 'light', 'language', 'i18n', 'english', '主题', '暗色', '亮色', '语言', '英文', '中文'],
  },
  {
    id: 'pref-editor',
    to: '/settings',
    section: 'editor',
    labelKey: 'nav.prefEditor',
    fallbackLabel: '编辑器与时间轴',
    fallbackDesc: '帧率 · 分辨率 · 吸附 · 自动保存 · 连续播放 · 演示模式',
    icon: Ruler,
    code: 'EDIT',
    group: 'preferences',
    keywords: ['fps', 'resolution', '4k', '1080p', 'snap', 'grid', 'autosave', 'preview', 'demo', '帧率', '分辨率', '吸附', '网格', '自动保存', '连续播放', '性能', '演示'],
  },
  {
    id: 'pref-keybindings',
    to: '/settings',
    section: 'keybindings',
    labelKey: 'nav.prefKeybindings',
    fallbackLabel: '快捷键',
    fallbackDesc: '查看、搜索与自定义编辑器组合键',
    icon: Keyboard,
    code: 'KEYS',
    group: 'preferences',
    keywords: ['shortcut', 'hotkey', 'keybinding', 'keyboard', '快捷键', '组合键', '热键'],
  },
  {
    id: 'pref-usage',
    to: '/settings',
    section: 'usage',
    labelKey: 'nav.prefUsage',
    fallbackLabel: '用量与素材源',
    fallbackDesc: '管线与渲染统计 · LLM Token · 已注册素材源',
    icon: Gauge,
    code: 'STAT',
    group: 'preferences',
    keywords: ['usage', 'tokens', 'stats', 'pexels', 'sources', '用量', '统计', '素材源'],
  },

  // 二、AI 与模型
  {
    id: 'providers',
    to: '/settings/providers',
    labelKey: 'nav.consoleProviders',
    descKey: 'nav.consoleProvidersDesc',
    fallbackLabel: '模型提供商',
    fallbackDesc: '多源模型配置 · API Key · 角色绑定',
    icon: Layers,
    code: 'PROV',
    group: 'ai',
    keywords: [
      'provider', 'llm', 'api key', 'openai', 'gemini', 'claude', 'deepseek', 'ollama',
      'embedding', 'rerank', 'tts', 'image', 'base_url', 'proxy',
      '模型', '提供商', '密钥', '语音', '生图', '向量', '重排', '代理', '角色',
    ],
  },
  {
    id: 'models',
    to: '/settings/models',
    labelKey: 'nav.consoleModels',
    descKey: 'nav.consoleModelsDesc',
    fallbackLabel: '模型测试',
    fallbackDesc: '连通性 · 可用模型 · 提示词试跑',
    icon: Cpu,
    code: 'LLM',
    group: 'ai',
    keywords: ['model', 'test', 'prompt', '模型测试', '试跑'],
  },
  {
    id: 'supervisor',
    to: '/settings/supervisor',
    labelKey: 'nav.consoleSupervisor',
    descKey: 'nav.consoleSupervisorDesc',
    fallbackLabel: '调度中枢',
    fallbackDesc: '模式开关 · 模型路由表 · 跨 provider 白名单',
    icon: Sparkles,
    code: 'SUPV',
    group: 'ai',
    keywords: ['supervisor', 'route', 'dispatch', '调度', '路由', '白名单'],
  },
  {
    id: 'backend-config',
    to: '/settings/backend-config',
    labelKey: 'nav.consoleBackendConfig',
    descKey: 'nav.consoleBackendConfigDesc',
    fallbackLabel: '后端配置',
    fallbackDesc: '模型密钥 · 渲染 · RAG · TTS · 搜索 · 限流（替代手改 .env）',
    icon: SlidersHorizontal,
    code: 'CONF',
    group: 'ai',
    keywords: ['env', 'config', 'rag', 'tts', 'search', 'rate limit', '后端配置', '环境变量', '限流'],
  },

  // 三、创作与扩展
  {
    id: 'plugins',
    to: '/plugins',
    standalone: true,
    labelKey: 'nav.consolePlugins',
    descKey: 'nav.consolePluginsDesc',
    fallbackLabel: '插件管理',
    fallbackDesc: '启停 · 配置 · UI 预览 · 错误通道 · 健康与贡献',
    icon: Puzzle,
    code: 'PLUG',
    group: 'creative',
    keywords: ['plugin', 'extension', 'slot', '插件', '扩展'],
  },
  {
    id: 'tools',
    to: '/settings/tools',
    labelKey: 'nav.consoleTools',
    descKey: 'nav.consoleToolsDesc',
    fallbackLabel: '工具与技能',
    fallbackDesc: '全部原子工具 · 组合技能 · 可用性',
    icon: Wrench,
    code: 'TOOL',
    group: 'creative',
    keywords: ['tool', 'skill', 'capability', '工具', '技能', '能力'],
  },
  {
    id: 'types',
    to: '/types',
    standalone: true,
    labelKey: 'nav.consoleTypes',
    descKey: 'nav.consoleTypesDesc',
    fallbackLabel: '视频类型总览',
    fallbackDesc: '全部视频类型（内置 + 自定义）',
    icon: Shapes,
    code: 'TYPE',
    group: 'creative',
    keywords: ['category', 'type', '视频类型', '类型总览'],
  },
  {
    id: 'type-maker',
    to: '/settings/type-maker',
    labelKey: 'nav.consoleTypeMaker',
    descKey: 'nav.consoleTypeMakerDesc',
    fallbackLabel: '类型制作器',
    fallbackDesc: '新建 · 编辑 · 复制 · 删除 · 预览类型',
    icon: Shapes,
    code: 'MAKE',
    group: 'creative',
    keywords: ['type maker', 'forge', '类型制作器', '自定义类型'],
  },
  {
    id: 'templates',
    to: '/settings/templates',
    labelKey: 'nav.consoleTemplates',
    descKey: 'nav.consoleTemplatesDesc',
    fallbackLabel: '模板管理',
    fallbackDesc: '项目模板 · 批量套用',
    icon: LayoutTemplate,
    code: 'TMPL',
    group: 'creative',
    keywords: ['template', '模板'],
  },
  {
    id: 'fonts',
    to: '/settings/fonts',
    labelKey: 'nav.consoleFonts',
    descKey: 'nav.consoleFontsDesc',
    fallbackLabel: '字体配置',
    fallbackDesc: '可用字体 · 默认字体 · 缓存',
    icon: Type,
    code: 'FONT',
    group: 'creative',
    keywords: ['font', 'typography', '字体'],
  },

  // 四、媒体与工具
  {
    id: 'preprocess',
    to: '/settings/preprocess',
    labelKey: 'nav.consolePreprocess',
    descKey: 'nav.consolePreprocessDesc',
    fallbackLabel: '素材预处理',
    fallbackDesc: '元数据提取 · 场景检测 · 缩略图 · 音频/BPM · 转写',
    icon: Clapperboard,
    code: 'PREP',
    group: 'media',
    keywords: ['preprocess', 'bpm', 'scene', '素材预处理', '场景检测'],
  },
  {
    id: 'subtitle-tools',
    to: '/settings/subtitle-tools',
    labelKey: 'nav.consoleSubtitleTools',
    descKey: 'nav.consoleSubtitleToolsDesc',
    fallbackLabel: '字幕与转写',
    fallbackDesc: '音频转写 · 文案对齐 · SRT 导入导出 · STT 端点',
    icon: Captions,
    code: 'SUB',
    group: 'media',
    keywords: ['subtitle', 'srt', 'stt', 'caption', '字幕', '转写'],
  },
  {
    id: 'script-tools',
    to: '/settings/script-tools',
    labelKey: 'nav.consoleScriptTools',
    descKey: 'nav.consoleScriptToolsDesc',
    fallbackLabel: '脚本工具',
    fallbackDesc: '文案改写 · 扩写 · 缩写 · 只读对比预览',
    icon: FileText,
    code: 'SCRP',
    group: 'media',
    keywords: ['script', 'rewrite', 'expand', '脚本工具', '改写', '扩写'],
  },
  {
    id: 'mg-preview',
    to: '/settings/mg-preview',
    labelKey: 'nav.consoleMgPreview',
    descKey: 'nav.consoleMgPreviewDesc',
    fallbackLabel: 'MG 预览',
    fallbackDesc: 'MG 动画定义与渲染预览',
    icon: Sparkles,
    code: 'MG',
    group: 'media',
    keywords: ['mg', 'motion', 'animation', '动画', '预览'],
  },
  {
    id: 'video-editor',
    to: '/settings/video-editor',
    labelKey: 'nav.consoleVideoEditor',
    descKey: 'nav.consoleVideoEditorDesc',
    fallbackLabel: '视频编辑器调试',
    fallbackDesc: '项目/会话 · undo/redo · clips 增删移分 · 导出 · proxy · 波形',
    icon: Film,
    code: 'VEDT',
    group: 'media',
    keywords: ['video editor', 'debug', 'proxy', 'waveform', '视频编辑器', '调试'],
  },

  // 五、运维与自动化
  {
    id: 'pipeline-admin',
    to: '/pipeline-admin',
    labelKey: 'nav.consolePipelineAdmin',
    descKey: 'nav.consolePipelineAdminDesc',
    fallbackLabel: '管线监控',
    fallbackDesc: '运行记录 · Agent 轨迹 · SSE 实时',
    icon: Activity,
    code: 'PIPE',
    group: 'ops',
    keywords: ['pipeline', 'trace', 'sse', '管线监控', '运行记录'],
  },
  {
    id: 'scheduler',
    to: '/settings/scheduler',
    labelKey: 'nav.consoleScheduler',
    descKey: 'nav.consoleSchedulerDesc',
    fallbackLabel: '定时调度',
    fallbackDesc: '周期任务 · Cron 表达式 · 执行日志',
    icon: Clock,
    code: 'CRON',
    group: 'ops',
    keywords: ['scheduler', 'cron', 'schedule', '定时', '调度', '周期任务'],
  },
  {
    id: 'webhooks',
    to: '/settings/webhooks',
    labelKey: 'nav.consoleWebhooks',
    descKey: 'nav.consoleWebhooksDesc',
    fallbackLabel: 'Webhook',
    fallbackDesc: '事件订阅 · 签名密钥 · 投递记录',
    icon: Webhook,
    code: 'HOOK',
    group: 'ops',
    keywords: ['webhook', 'event', '订阅', '回调'],
  },
  {
    id: 'learning',
    to: '/settings/learning',
    labelKey: 'nav.consoleLearning',
    descKey: 'nav.consoleLearningDesc',
    fallbackLabel: '学习训练',
    fallbackDesc: '数据集 · 任务 · 模型 · 后端状态',
    icon: GraduationCap,
    code: 'LRN',
    group: 'ops',
    keywords: ['learning', 'train', 'dataset', '学习', '训练', '数据集'],
  },
] as const;
