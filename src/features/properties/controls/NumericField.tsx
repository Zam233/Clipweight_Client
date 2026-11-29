/**
 * NumericField — WP-3.3 统一数值输入组件。
 *
 * 替代原 PropertiesPanel 里 3 套重复实现（NumberInput / KfNumberInput / BatchEdit 输入）：
 * - 使用 type="text" + inputMode="decimal" 允许自然输入负号 `-`、小数点 `.`、清空重输等中间态；
 * - 仅在 Enter / blur 时解析有限数并按 [min, max] 钳制提交；非法/空输入失焦回退原值；
 * - 支持多选 Mixed 占位符与 compact 尺寸。
 */
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

export interface NumericFieldProps {
  value: number | null;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  compact?: boolean;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  suffix?: string;
  className?: string;
  ariaLabel?: string;
}

function formatNum(v: number | null, decimals: number): string {
  if (v === null || !Number.isFinite(v)) return '';
  const f = 10 ** decimals;
  return String(Math.round(v * f) / f);
}

export function NumericField({
  value,
  onChange,
  min,
  max,
  step = 0.1,
  decimals = 2,
  compact = false,
  disabled = false,
  placeholder,
  title,
  suffix,
  className,
  ariaLabel,
}: NumericFieldProps) {
  const [text, setText] = useState(() => formatNum(value, decimals));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(formatNum(value, decimals));
  }, [value, decimals, focused]);

  const commit = () => {
    const trimmed = text.trim();
    const n = Number(trimmed);
    if (trimmed !== '' && trimmed !== '-' && trimmed !== '.' && trimmed !== '-.' && Number.isFinite(n)) {
      let clamped = n;
      if (min !== undefined && clamped < min) clamped = min;
      if (max !== undefined && clamped > max) clamped = max;
      onChange(clamped);
      setText(formatNum(clamped, decimals));
    } else {
      setText(formatNum(value, decimals));
    }
  };

  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <input
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={text}
        placeholder={placeholder}
        title={title}
        aria-label={ariaLabel}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onChange={(e) => {
          const v = e.target.value;
          // 允许中间输入：空串、负号、小数点、科学记数法前缀
          if (/^-?\d*\.?\d*$/.test(v)) setText(v);
        }}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setText(formatNum(value, decimals));
            setFocused(false);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const cur = Number.isFinite(Number(text)) ? Number(text) : (value ?? 0);
            let next = cur + (e.key === 'ArrowUp' ? step : -step);
            if (min !== undefined && next < min) next = min;
            if (max !== undefined && next > max) next = max;
            onChange(next);
            setText(formatNum(next, decimals));
          }
        }}
        className={cn(
          'bg-surface-container rounded-cw-xs font-mono text-on-surface text-right outline-none border border-outline-variant/30 focus:border-primary disabled:opacity-40',
          compact ? 'w-14 px-1 py-0.5 text-caption' : 'w-20 px-2 py-1 text-body-sm',
        )}
      />
      {suffix && <span className="text-caption text-on-surface-variant shrink-0">{suffix}</span>}
    </span>
  );
}
