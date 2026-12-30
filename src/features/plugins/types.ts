/**
 * Plugin UI JSON Layout Language — Type Definitions
 *
 * 插件开发者使用声明式 JSON 描述前端 UI，无需编写 React 代码。
 * 后端 /api/plugin/{plugin_id}/ui 返回 UILayout，前端 PluginLayoutRenderer 渲染。
 */

export interface UILayout {
  title?: string;
  widgets: UIWidget[];
}

export type UIWidget =
  | UITextarea
  | UIInput
  | UISelect
  | UICheckbox
  | UISlider
  | UIButton
  | UIImage
  | UISpinner
  | UIAlert
  | UIText
  | UIRow
  | UIColumn
  | UIGroup
  | UIFile
  | UICopyable
  | UITabs
  | UIBadge
  | UIDivider;

export interface UIWidgetBase {
  key?: string;
  visibleWhen?: string;
}

export interface UITextarea extends UIWidgetBase {
  type: 'textarea';
  label?: string;
  placeholder?: string;
  rows?: number;
  key: string;
  /** Default value */
  defaultValue?: string;
}

/** M11: 单行文本输入（'string' 为后端配置控件惯用名的别名，见 PluginLayoutRenderer） */
export interface UIInput extends UIWidgetBase {
  type: 'input' | 'string';
  label?: string;
  placeholder?: string;
  key: string;
  defaultValue?: string;
}

/** M11: 下拉选择 */
export interface UISelect extends UIWidgetBase {
  type: 'select';
  label?: string;
  key: string;
  /**
   * 静态选项。当选项来自业务数据（例如音色列表）时用 `optionsFrom` 指向宿主提供的
   * **白名单数据源**（宿主解析后传入，插件拿不到任意数据）。两者至少给一个；
   * 都缺则渲染为空并给可读提示，不静默丢弃。
   */
  options?: string[];
  /**
   * 动态选项数据源（宿主白名单）。已知值：
   * - `voices`：「语音克隆」页的音色列表（宿主从 `/api/voice/list` 取）
   */
  optionsFrom?: string;
  defaultValue?: string;
}

/** M11: 布尔开关 */
export interface UICheckbox extends UIWidgetBase {
  type: 'checkbox';
  label?: string;
  key: string;
  defaultValue?: boolean;
}

/** M11: 数值滑杆 */
export interface UISlider extends UIWidgetBase {
  type: 'slider';
  label?: string;
  key: string;
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
}

export interface UIButton extends UIWidgetBase {
  type: 'button';
  label: string;
  variant?: 'default' | 'primary' | 'outline';
  /** Disabled when this state key is truthy */
  disabledWhen?: string;
  action: UIAction;
}

export interface UIImage extends UIWidgetBase {
  type: 'image';
  /** State key that holds the image URL */
  sourceField: string;
  /** Alt text */
  alt?: string;
}

export interface UISpinner extends UIWidgetBase {
  type: 'spinner';
  /** Spinner label text */
  label?: string;
}

export interface UIAlert extends UIWidgetBase {
  type: 'alert';
  /** severity: 'error' | 'info' | 'success' */
  severity: 'error' | 'info' | 'success';
  /** State key holding the message text */
  textField: string;
}

export interface UIText extends UIWidgetBase {
  type: 'text';
  content: string;
  /** State key to bind dynamic content */
  contentField?: string;
  /** text size: 'caption' | 'body' */
  size?: 'caption' | 'body';
}

export interface UIRow extends UIWidgetBase {
  type: 'row';
  children: UIWidget[];
  gap?: number;
}

export interface UIColumn extends UIWidgetBase {
  type: 'column';
  children: UIWidget[];
  gap?: number;
}

export interface UIGroup extends UIWidgetBase {
  type: 'group';
  title?: string;
  children: UIWidget[];
}

/**
 * 文件选择（2026-11-02 补，PRD §15.9 第 10 项）。
 *
 * **边界**：控件值以 `File` 对象回传宿主（`onChange` → `Slot.onValuesChange`），
 * **上传/落盘归宿主**——插件拿不到上传 API、工作区路径与凭据，也不参与重试与去重。
 * 因此这里没有 `action` / `endpoint` 字段：插件只声明「我要一个文件」。
 */
export interface UIFile extends UIWidgetBase {
  type: 'file';
  key: string;
  label?: string;
  /** 直接映射到 `<input accept>`，如 `.wav,.mp3,.m4a,.mp4` */
  accept?: string;
  /** 未选择文件时的按钮文案 */
  placeholder?: string;
}

/** 只读代码块/提示词展示框 + 一键复制按钮（纯声明式，零任意 JS）。 */
export interface UICopyable extends UIWidgetBase {
  type: 'copyable';
  label?: string;
  /** 静态展示文本 */
  content?: string;
  /** 从 UIRenderState 动态读取内容字段（非空时优先于 content） */
  contentField?: string;
  copyLabel?: string;
  copiedLabel?: string;
  /** 最大高度（px，默认 220，超出垂直滚动） */
  maxHeight?: number;
  /** 是否等宽字体（默认 true） */
  monospace?: boolean;
}

export interface UITabItem {
  id: string;
  label: string;
  children: UIWidget[];
}

/** 声明式多标签切换容器。 */
export interface UITabs extends UIWidgetBase {
  type: 'tabs';
  defaultTab?: string;
  items: UITabItem[];
}

/** 状态徽标。 */
export interface UIBadge extends UIWidgetBase {
  type: 'badge';
  text?: string;
  textField?: string;
  tone?: 'ok' | 'warn' | 'error' | 'neutral';
}

/** 轻量分割线。 */
export interface UIDivider extends UIWidgetBase {
  type: 'divider';
}

/** Action triggered by button click */
export interface UIAction {
  /** API endpoint (relative path like /api/tool/execute) */
  endpoint: string;
  method: 'POST' | 'GET';
  /** Request body. Use "${key}" syntax to interpolate input values */
  body?: Record<string, unknown>;
  /** On success, extract these fields from response data and store in state */
  resultMap?: Record<string, string>;
  /** State key to set on loading start */
  loadingKey?: string;
  /** State key to set on success (boolean) */
  successKey?: string;
  /** State key to set on error (stores error message) */
  errorKey?: string;
  /** 标记为只读插件自有工具调用（路由到 action=tool_read，服务端强校验 permission_tier=read）。 */
  readOnly?: boolean;
}

/** Runtime state managed by the renderer */
export interface UIRenderState {
  [key: string]: unknown;
}
