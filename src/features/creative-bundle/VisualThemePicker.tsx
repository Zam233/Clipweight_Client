import React from 'react';
import { Check, Sparkles } from 'lucide-react';
import { asText } from '@/lib/render';
import type { VisualStyleTheme } from '@/types/creativeBundle';

interface VisualThemePickerProps {
  themes: VisualStyleTheme[];
  value: string;
  onChange: (themeId: string) => void;
  allowInherit?: boolean;
  readOnly?: boolean;
}

/**
 * CSS 视频视觉主题卡片选择器（遵守不变量 #22：仅使用受控 CSS 自定义属性，零 raw HTML）。
 */
export function VisualThemePicker({
  themes,
  value,
  onChange,
  allowInherit = false,
  readOnly = false,
}: VisualThemePickerProps) {
  return (
    <div className="space-y-3" data-testid="visual-theme-picker">
      {allowInherit && (
        <button
          type="button"
          disabled={readOnly}
          onClick={() => !readOnly && onChange('')}
          className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
            !value
              ? 'border-primary bg-primary/10 text-on-surface'
              : 'border-outline-variant/60 bg-surface-container-low text-on-surface-variant hover:border-outline'
          } ${readOnly ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
        >
          <span className="flex items-center gap-2 font-medium">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            沿用所选视频类型的默认视觉主题（不覆写）
          </span>
          {!value && <Check className="h-4 w-4 text-primary" />}
        </button>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {themes.map((theme) => {
          const selected = value === theme.id;
          const bg = theme.tokens['--cw-bg'] || theme.preview_swatches[0] || '#12151B';
          const surface = theme.tokens['--cw-surface'] || theme.preview_swatches[1] || '#1D222B';
          const primary = theme.tokens['--cw-primary'] || theme.preview_swatches[2] || '#F4F1EA';
          const accent = theme.tokens['--cw-accent'] || theme.preview_swatches[3] || '#E6C17A';
          const border = theme.tokens['--cw-border'] || 'rgba(255,255,255,0.16)';

          return (
            <button
              key={theme.id}
              type="button"
              disabled={readOnly}
              data-testid={`visual-theme-card-${theme.id}`}
              aria-pressed={selected}
              onClick={() => !readOnly && onChange(theme.id)}
              className={`group flex flex-col overflow-hidden rounded-xl border text-left transition ${
                selected
                  ? 'border-primary ring-2 ring-primary/30'
                  : 'border-outline-variant/60 hover:border-outline'
              } ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
            >
              {/* 受控微缩版式预览（仅用安全 CSS 属性） */}
              <div
                className="relative flex h-24 w-full flex-col justify-between p-3"
                style={{
                  backgroundColor: bg,
                  color: primary,
                }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider"
                    style={{
                      backgroundColor: surface,
                      color: accent,
                      border: `1px solid ${border}`,
                    }}
                  >
                    01 · PREVIEW
                  </span>
                  {selected && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-on-primary shadow">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>

                <div>
                  <div className="truncate text-sm font-bold" style={{ color: primary }}>
                    {asText(theme.name)}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <span
                      className="h-1.5 w-10 rounded-full"
                      style={{ backgroundColor: accent }}
                    />
                    <span
                      className="h-1.5 w-6 rounded-full opacity-60"
                      style={{ backgroundColor: primary }}
                    />
                  </div>
                </div>
              </div>

              {/* 底部信息与 4 色块 */}
              <div className="flex flex-1 flex-col justify-between gap-2 bg-surface-container-low p-3">
                <p className="line-clamp-2 text-[11px] leading-relaxed text-on-surface-variant">
                  {asText(theme.description) || asText(theme.id)}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {(theme.preview_swatches ?? []).slice(0, 4).map((hex, idx) => (
                      <span
                        key={`${theme.id}-sw-${idx}`}
                        className="h-3.5 w-3.5 rounded-full border border-black/15"
                        style={{ backgroundColor: hex }}
                        title={hex}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] text-on-surface-variant/80">
                    {asText(theme.source === 'user' ? '自定义' : '内置')}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
