/**
 * 插件插槽契约 —— 可贡献的前端扩展点（方案 D / M1 契约冻结）。
 *
 * 名单冻结：新增 slot 需走 SlotRegistry 的契约评审（2026-11-02 第一次变更：新增 `create.dub`，见
 * docs/pluginization-plan-2026-09-10.md §6 D-0）。
 *
 * 契约纪律：
 * - icon 走白名单（渲染器无法解析的图标名直接丢弃）；
 * - visibleWhen 是受限表达式（路径 + 比较），禁止 eval；
 * - payload 的 schema 按 slot 分别定义（见 D-3 表）。
 */

/** 可贡献的插槽 —— 名单冻结。 */
export type SlotName =
  | 'nav.primary'          // 主导航项（首页/项目/人格/音色旁）
  | 'nav.settings'         // 管理控制台导航项（ConsoleShell 侧栏）
  | 'page'                 // 独立页面（走统一 PluginPage 壳，不支持任意 JS）
  | 'editor.left-panel'
  | 'editor.right-panel'
  | 'editor.bottom-panel'
  | 'editor.toolbar'       // 工具栏按钮/组
  | 'timeline.tool'        // 时间轴工具（与剃刀/范围同级）
  | 'timeline.context-menu'// 时间轴右键菜单项
  | 'props.section'        // 属性面板分区（按 clip kind 过滤）
  | 'export.preset'        // 导出预设
  | 'settings.section'     // 设置页分区
  | 'create.dub'           // 「开始创作」向导 03 配音与字幕步骤的内容（裁定 C，2026-11-02）
  | 'preview.toolbar'      // 预览监视器顶栏扩展按钮（M1-FE-2，2026-12-04）
  | 'subtitle.toolbar'     // 字幕工作台顶栏扩展按钮（S4-FE-2，2026-12-10）
  | 'app.overlay'          // 全局浮层（插件声明式提示/引导，如可安装依赖）
  | 'shortcut';            // 快捷键

export const SLOT_NAMES: readonly SlotName[] = [
  'nav.primary',
  'nav.settings',
  'page',
  'editor.left-panel',
  'editor.right-panel',
  'editor.bottom-panel',
  'editor.toolbar',
  'timeline.tool',
  'timeline.context-menu',
  'props.section',
  'export.preset',
  'settings.section',
  'create.dub',
  'preview.toolbar',
  'subtitle.toolbar',
  'app.overlay',
  'shortcut',
] as const;

/** lucide 图标白名单（渲染器仅能解析这些名字）。 */
export const SLOT_ICON_WHITELIST: readonly string[] = [
  'Activity', 'AlertCircle', 'AudioLines', 'BookOpen', 'Boxes', 'ChartBar',
  'Check', 'Circle', 'CliBadge', 'Clock', 'Database', 'Download', 'FileText', 'Film',
  'FolderOpen', 'Gauge', 'GitBranch', 'Globe', 'Image', 'LayoutPanelLeft',
  'Lightbulb', 'ListOrdered', 'Mic', 'Palette', 'Play', 'Puzzle', 'Scissors',
  'Settings', 'SlidersHorizontal', 'Sparkles', 'Star', 'Tag', 'Terminal',
  'Timer', 'Upload', 'Wand2', 'Waves', 'Wrench', 'Zap',
];

/** 通用挂载点合法命名空间正则（点分小写段，如 `shell.topbar-actions` / `demo.custom`）。 */
const DYNAMIC_MOUNT_ID_RE = /^[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)+$/;

/** 通用挂载展示形态（纯声明式，零任意宿主 JS）。 */
export type MountPresentation =
  | 'inline'
  | 'button-popover'
  | 'button-drawer'
  | 'button-modal'
  | 'floating-dock'
  | 'bundle-iframe';

export interface SlotTriggerSpec {
  label?: string;
  tooltip?: string;
  icon?: string;
  /** 受控短徽标文字（最多 4 字符字母数字，如 "CLI"）。 */
  badgeText?: string;
  variant?: 'ghost' | 'outline' | 'primary';
  compact?: boolean;
}

export interface SlotPanelSpec {
  title?: string;
  subtitle?: string;
  width?: number;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  refreshable?: boolean;
}

/** 宿主提供的可见性求值上下文（visibleWhen 只读这些字段）。 */
export interface SlotVisibilityContext {
  hasSelection?: boolean;
  clipKind?: string;
  trackKind?: string;
  playing?: boolean;
  hasTimeline?: boolean;
  isAdmin?: boolean;
  pathname?: string;
  projectId?: string;
  taskId?: string;
  isDesktop?: boolean;
  [key: string]: unknown;
}

/** 面板/分区类 slot 复用的布局树（与 features/plugins/types.ts 的 UILayout 同构）。 */
export interface SlotLayout {
  title?: string;
  widgets: Array<Record<string, unknown>>;
}

export interface SlotAction {
  endpoint: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: Record<string, unknown>;
  resultMap?: Record<string, string>;
  loadingKey?: string;
  successKey?: string;
  errorKey?: string;
  readOnly?: boolean;
}

export interface SlotContribution {
  slot: SlotName | (string & {});
  id: string;
  title: string;
  /** 贡献类型（后端 /contributions 返回；ui_slot / export_preset / …） */
  kind?: string;
  /** 贡献所属插件 id（后端 owner 字段）——受限代理按它路由（W01） */
  owner?: string;
  /** 默认 100；内核元素用 <100（单一排序来源）。 */
  order?: number;
  /** lucide 图标名，白名单校验。 */
  icon?: string;
  /** 声明式可见性；受限表达式，禁止任意 JS。 */
  visibleWhen?: string;
  /** 路由匹配模式："*" | "/editor" | "/editor/*"（纯前缀/通配，禁正则）。 */
  routePattern?: string;
  /** 通用展示形态：inline / button-popover / button-drawer / button-modal / floating-dock / bundle-iframe。 */
  presentation?: MountPresentation;
  /** 按钮触发器声明（button-* / floating-dock 形态消费）。 */
  trigger?: SlotTriggerSpec;
  /** 弹出小面板/抽屉/弹窗外观配置。 */
  panel?: SlotPanelSpec;
  /** 面板打开时自动执行的只读加载动作（仅允许插件自有 read 档工具或 GET 探针）。 */
  onOpenAction?: SlotAction;
  /** 面板/分区类：复用现有 UILayout。 */
  layout?: SlotLayout;
  /** 预设/快捷键/工具类：纯数据载荷。 */
  payload?: Record<string, unknown>;
}

/** 后端 /api/plugin/contributions 的响应形状（D-1）。 */
export interface SlotContributionResponse {
  contributions: SlotContribution[];
  legacy?: boolean;
}

// ── 受限表达式求值（visibleWhen）─────────────────────

/**
 * 求值 `visibleWhen` 受限表达式。
 *
 * 语法（冻结）：`path`（真值判断）或 `path OP literal`，其中
 * - OP ∈ `=== !== == != ` （以及 `true/false` 字面量）；
 * - path 以 `context.` 开头，支持点号逐层；
 * - literal 支持裸字符串、单/双引号字符串、true/false/数字。
 *
 * 任何解析失败一律返回 false（保守：不显示），绝不 eval。
 */
export function evalVisibleWhen(
  expr: string | undefined,
  context: SlotVisibilityContext,
): boolean {
  if (!expr || !expr.trim()) return true;
  const m = expr.trim().match(
    /^context\.([A-Za-z_][\w.]*)(?:\s*(===|!==|==|!=)\s*(.+))?$/,
  );
  if (!m) return false;
  const [, path, op, rawLiteral] = m;
  const value = path.split('.').reduce<unknown>(
    (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
    context,
  );
  if (!op) return Boolean(value);
  const literal = parseLiteral(rawLiteral);
  switch (op) {
    case '===': return value === literal;
    case '!==': return value !== literal;
    case '==': return value == literal;
    case '!=': return value != literal;
    default: return false;
  }
}

function parseLiteral(raw: string): unknown {
  const s = raw.trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  const quoted = s.match(/^(['"])(.*)\1$/);
  if (quoted) return quoted[2];
  return s; // 裸字符串
}

/** 贡献合法性校验：内置核心 slot 名白名单（保留供既有契约测试）。 */
export function isSlotName(value: unknown): value is SlotName {
  return typeof value === 'string' && (SLOT_NAMES as readonly string[]).includes(value);
}

/** 开放式通用挂载点校验：允许既有 17 核心 slot 或合法点分命名空间（总长 <= 80）。 */
export function isValidMountId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!s || s.length > 80) return false;
  return isSlotName(s) || DYNAMIC_MOUNT_ID_RE.test(s);
}

/** 路由模式匹配："*" | 精确路径 "/editor" | 前缀通配 "/editor/*"（无正则，防 ReDoS）。 */
export function matchesRoutePattern(
  pattern: string | undefined,
  pathname: string | undefined,
): boolean {
  if (!pattern || !pattern.trim() || pattern.trim() === '*') return true;
  if (!pathname) return true;
  const p = pattern.trim();
  const cur = pathname.trim() || '/';
  if (p.endsWith('/*')) {
    const prefix = p.slice(0, -2);
    return cur === prefix || cur.startsWith(`${prefix}/`);
  }
  return cur === p;
}

export function usableContributions(
  items: SlotContribution[],
  context: SlotVisibilityContext,
  entryOk?: (c: SlotContribution) => boolean,
): SlotContribution[] {
  return items.filter((c) => {
    if (entryOk && !entryOk(c)) return false;
    if (!matchesRoutePattern(c.routePattern, context.pathname)) return false;
    return evalVisibleWhen(c.visibleWhen, context);
  });
}

export function sanitizeIContribution(c: SlotContribution): SlotContribution {
  const triggerIcon = c.trigger?.icon;
  const safeTrigger = c.trigger
    ? {
        ...c.trigger,
        icon: triggerIcon && SLOT_ICON_WHITELIST.includes(triggerIcon) ? triggerIcon : undefined,
        badgeText: typeof c.trigger.badgeText === 'string'
          ? c.trigger.badgeText.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 4) || undefined
          : undefined,
      }
    : undefined;
  return {
    ...c,
    order: typeof c.order === 'number' ? c.order : 100,
    icon: c.icon && SLOT_ICON_WHITELIST.includes(c.icon) ? c.icon : undefined,
    trigger: safeTrigger,
  };
}

/**
 * B9：插件导航路径校验 —— 只接受站内绝对路径。
 *
 * 插件贡献的 `payload.to` 会直接进 `navigate({to})`；非法值（外链、裸 key、
 * `..` 穿越、协议相对 `//host`）会让路由进错误页。白名单校验：
 * 单个 `/` 开头、仅字母数字与 `-_.~/$`、不含 `..` 片段。
 */
export function safePluginPath(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const to = value.trim();
  if (!to.startsWith('/') || to.startsWith('//')) return null;
  if (!/^\/[A-Za-z0-9\-_./$]*$/.test(to)) return null;
  if (to.split('/').includes('..')) return null;
  return to.length > 1 && to.endsWith('/') ? to.slice(0, -1) : to;
}


