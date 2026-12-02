/**
 * ConfigValueInput — 按字段类型分派的通用配置输入控件。
 *
 * 供「后端配置」页与插件配置抽屉共用；bool 渲染开关、int/float 数字框、
 * dict/list 渲染带本地草稿与语法校验的 JSON 文本域，secret 渲染掩码密码框 + 显隐切换，
 * 其余按字符串输入框处理。
 */
import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { t as i18nT } from '@/i18n';

export interface ConfigValueInputProps {
  type: string;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled?: boolean;
  /** 字符串输入框的占位提示（如 secret 的掩码） */
  placeholder?: string;
  /** 是否敏感凭据字段：启用密码框 + 眼睛显隐切换（P6） */
  secret?: boolean;
}

const INPUT_CLS =
  'w-full bg-surface rounded-cw-xs px-2.5 py-1.5 text-body-sm text-on-surface outline-none border border-outline-variant/30 focus:border-primary disabled:opacity-50';

/**
 * P2-14：数字输入不能用 `Number(v)||0` 直连 store——空串会被写成 0，
 * 用户既清不空也没法先输「-」。这里用本地草稿：输入过程中允许 ""/"-"，
 * 只在解析出有限数时提交；失焦时丢弃非法中间态（显示回原值）。
 */
function NumberField({
  value, integer, step, disabled, onChange,
}: {
  value: unknown;
  integer: boolean;
  step: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  const toText = (v: unknown) => (v == null || v === '' ? '' : String(v));
  const [draft, setDraft] = useState<string>(() => toText(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(toText(value));
  }, [value, focused]);

  return (
    <input
      type="number"
      step={step}
      disabled={disabled}
      value={focused ? draft : toText(value)}
      onFocus={() => { setFocused(true); setDraft(toText(value)); }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const trimmed = raw.trim();
        if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') return;
        const n = integer ? parseInt(trimmed, 10) : parseFloat(trimmed);
        if (Number.isFinite(n)) onChange(n);
      }}
      className={INPUT_CLS}
    />
  );
}

/**
 * P4：dict / list JSON 文本域不能把 `JSON.stringify(value)` 直接绑定到受控 textarea，
 * 否则输入第一个 `{` / `[` 解析失败时 onChange 不触发、React 立刻回弹旧值，用户根本打不进去。
 * 使用本地草稿缓冲 + 实时 JSON 语法校验：合法时提交 onChange，非法时保留草稿并展示内联错误。
 */
function JsonField({
  kind,
  value,
  disabled,
  onChange,
}: {
  kind: 'dict' | 'list';
  value: unknown;
  disabled?: boolean;
  onChange: (v: unknown) => void;
}) {
  const formatVal = (v: unknown) => {
    try {
      return JSON.stringify(v ?? (kind === 'list' ? [] : {}), null, 2);
    } catch {
      return kind === 'list' ? '[]' : '{}';
    }
  };
  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!focused) {
      setDraft(formatVal(value));
      setError(null);
    }
  }, [value, focused, kind]);

  return (
    <div className="space-y-1">
      <textarea
        disabled={disabled}
        value={draft}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          try {
            const parsed = JSON.parse(raw);
            if (kind === 'list' && parsed !== null && !Array.isArray(parsed)) {
              setError(i18nT('common.expectedJsonArray'));
              return;
            }
            if (kind === 'dict' && parsed !== null && (typeof parsed !== 'object' || Array.isArray(parsed))) {
              setError(i18nT('common.expectedJsonObject'));
              return;
            }
            setError(null);
            onChange(parsed);
          } catch (err) {
            setError(i18nT('common.invalidJson', { v0: err instanceof Error ? err.message : '' }));
          }
        }}
        rows={4}
        spellCheck={false}
        aria-invalid={Boolean(error)}
        className={`w-full bg-surface rounded-cw-xs border p-2.5 text-label-sm text-on-surface
          outline-none resize-y font-mono placeholder:text-on-surface-variant/50 disabled:opacity-50 ${
            error ? 'border-error/60 focus:border-error' : 'border-outline-variant/30 focus:border-primary'
          }`}
      />
      {error && (
        <p className="text-caption text-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function SecretTextField({
  value,
  disabled,
  placeholder,
  onChange,
}: {
  value: unknown;
  disabled?: boolean;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="relative flex items-center">
      <input
        type={revealed ? 'text' : 'password'}
        disabled={disabled}
        value={String(value ?? '')}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT_CLS} pr-9 font-mono`}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => setRevealed((r) => !r)}
        aria-label={revealed ? i18nT('common.hideSecret') : i18nT('common.showSecret')}
        className="absolute right-2 p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer disabled:opacity-40"
      >
        {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
}

export function ConfigValueInput({
  type,
  value,
  onChange,
  disabled,
  placeholder,
  secret = false,
}: ConfigValueInputProps) {
  switch (type) {
    case 'bool':
      return (
        <button
          type="button"
          role="switch"
          aria-checked={Boolean(value)}
          disabled={disabled}
          onClick={() => onChange(!value)}
          className={`relative w-11 h-6 rounded-cw-full transition-colors duration-short3 cursor-pointer disabled:opacity-50 ${
            value ? 'bg-track-audio' : 'bg-outline-variant/50'
          }`}
        >
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all duration-short3 ${
            value ? 'left-[22px]' : 'left-0.5'
          }`} />
        </button>
      );
    case 'int':
      return (
        <NumberField
          value={value} integer step={1} disabled={disabled}
          onChange={(v) => onChange(v)}
        />
      );
    case 'float':
      return (
        <NumberField
          value={value} integer={false} step={0.1} disabled={disabled}
          onChange={(v) => onChange(v)}
        />
      );
    case 'dict':
      return <JsonField kind="dict" value={value} disabled={disabled} onChange={onChange} />;
    case 'list':
      return <JsonField kind="list" value={value} disabled={disabled} onChange={onChange} />;
    default:
      if (secret) {
        return (
          <SecretTextField
            value={value}
            disabled={disabled}
            placeholder={placeholder}
            onChange={(v) => onChange(v)}
          />
        );
      }
      return (
        <input
          type="text"
          disabled={disabled}
          value={String(value ?? '')}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={INPUT_CLS}
        />
      );
  }
}
