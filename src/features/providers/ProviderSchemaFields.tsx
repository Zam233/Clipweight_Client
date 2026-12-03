/**
 * ProviderSchemaFields — WP-1.1 (不变量 #13 & #24 全面合规)。
 *
 * - 严格按后端 `config_schema` 的 `spec.type` 分发控件：
 *   `select(options)` / `bool` / `int` / `float` / `number` / `secret(password)` / `string|text|url`；
 * - 遇到未知控件 `spec.type` 不静默降级，渲染显式可读错误提示；
 * - 无论 `config_schema` 是否为空，只要 `declared.unknown_capability_keys` 非空均显式展示；
 * - `secret: true` 字段复用掩码只读 + 显式替换模式，避免掩码字符串被误编辑损坏；
 * - 所有来自插件 manifest 的字段（`plugin_id` / `spec.label` / `opt.label`）一律经 `asText()`。
 */
import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { asText } from '@/lib/render';
import { cn } from '@/lib/utils';
import type { ProviderDeclaredSchema } from '@/services/api/providers';
import { AlertTriangle, Eye, EyeOff, RefreshCw, X } from 'lucide-react';

const INPUT = 'w-full bg-surface rounded-cw-xs px-2.5 py-1.5 text-body-sm text-on-surface outline-none '
  + 'border border-outline-variant/30 focus:border-primary';

const KNOWN_TYPES = new Set(['', 'string', 'text', 'url', 'password', 'secret', 'int', 'integer', 'float', 'number', 'bool', 'boolean', 'select']);

export function ProviderSchemaFields({
  declared,
  config,
  onChange,
}: {
  declared: ProviderDeclaredSchema | null;
  config: Record<string, string>;
  onChange: (name: string, next: string) => void;
}) {
  useTranslation();
  const [replacing, setReplacing] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  if (!declared) return null;
  const entries = Object.entries(declared.config_schema ?? {});
  const unknownCaps = Array.isArray(declared.unknown_capability_keys)
    ? declared.unknown_capability_keys.map((k) => asText(k)).filter(Boolean)
    : [];
  if (entries.length === 0 && unknownCaps.length === 0) return null;

  return (
    <div className="mt-3" data-testid="plugin-config-fields">
      {entries.length > 0 && (
        <>
          <div className="flex items-center justify-between mb-1.5">
            <span className="font-mono text-label-sm text-on-surface-variant">
              {i18nT('admin_providers.pluginConfigHeading', { v0: asText(declared.plugin_id) || 'plugin' })}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {entries.map(([name, spec]) => {
              const value = config[name] ?? '';
              const label = asText(spec?.label) || name;
              const reqMark = spec?.required ? ' *' : '';
              const fieldType = String(spec?.type ?? '').toLowerCase();

              // 1. Options select
              if (Array.isArray(spec?.options) && spec.options.length > 0) {
                return (
                  <label key={name} className="block">
                    <span className="block font-mono text-label-sm text-on-surface-variant mb-1">{label}{reqMark}</span>
                    <select
                      value={value}
                      className={INPUT}
                      data-testid={`f-plugin-${name}`}
                      onChange={(e) => onChange(name, e.target.value)}
                    >
                      <option value="">{i18nT('admin_providers.k_be1cfaf8')}</option>
                      {spec.options.map((opt) => {
                        const optValue = typeof opt === 'string' ? opt : asText(opt?.value);
                        const optLabel = typeof opt === 'string' ? opt : (asText(opt?.label) || optValue);
                        return <option key={optValue} value={optValue}>{optLabel}</option>;
                      })}
                    </select>
                  </label>
                );
              }

              // 2. Unknown widget type -> explicit error per Invariant #24
              if (fieldType && !KNOWN_TYPES.has(fieldType)) {
                return (
                  <div key={name} className="rounded-cw-xs border border-error/40 bg-error/5 p-2 text-caption text-error" data-testid={`f-plugin-unsupported-${name}`}>
                    <div className="flex items-center gap-1 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{label}{reqMark}</span>
                    </div>
                    <p className="mt-0.5">{i18nT('admin_providers.unsupportedFieldType', { v0: asText(spec.type) })}</p>
                  </div>
                );
              }

              // 3. Boolean switch
              if (fieldType === 'bool' || fieldType === 'boolean') {
                const checked = value === 'true' || value === '1';
                return (
                  <label key={name} className="flex items-center justify-between gap-2 rounded-cw-xs border border-outline-variant/30 bg-surface px-2.5 py-2 cursor-pointer">
                    <span className="font-mono text-label-sm text-on-surface-variant">{label}{reqMark}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      data-testid={`f-plugin-${name}`}
                      onChange={(e) => onChange(name, e.target.checked ? 'true' : 'false')}
                      className="h-4 w-4 accent-primary cursor-pointer"
                    />
                  </label>
                );
              }

              // 4. Secret field (password with masked chip protection)
              if (spec?.secret || fieldType === 'password' || fieldType === 'secret') {
                const isMasked = value.includes('****');
                const isReplacing = Object.prototype.hasOwnProperty.call(replacing, name);
                const isVisible = Boolean(revealed[name]);
                return (
                  <div key={name} className="block">
                    <span className="block font-mono text-label-sm text-on-surface-variant mb-1">{label}{reqMark}</span>
                    <div className="flex items-center gap-1.5">
                      {isMasked && !isReplacing ? (
                        <>
                          <input
                            type="text"
                            readOnly
                            value={value}
                            data-testid={`f-plugin-${name}`}
                            className={cn(INPUT, 'font-mono bg-surface-container-high/70 text-on-surface-variant cursor-default')}
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setReplacing((prev) => ({ ...prev, [name]: '' }))}
                          >
                            <RefreshCw className="w-3 h-3" /> {i18nT('admin_providers.replaceKey')}
                          </Button>
                        </>
                      ) : (
                        <>
                          <input
                            type={isVisible ? 'text' : 'password'}
                            autoComplete="off"
                            value={isReplacing ? replacing[name] : value}
                            data-testid={`f-plugin-${name}`}
                            placeholder={isReplacing ? i18nT('admin_providers.enterNewKeyPlaceholder', { v0: value }) : (asText(spec?.placeholder) || name)}
                            onChange={(e) => {
                              if (isReplacing) setReplacing((prev) => ({ ...prev, [name]: e.target.value }));
                              else onChange(name, e.target.value);
                            }}
                            className={INPUT}
                          />
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={isVisible ? i18nT('admin_providers.hideKey') : i18nT('admin_providers.showKey')}
                            onClick={() => setRevealed((prev) => ({ ...prev, [name]: !prev[name] }))}
                          >
                            {isVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </Button>
                          {isReplacing && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!replacing[name]?.trim()}
                                onClick={() => {
                                  onChange(name, replacing[name].trim());
                                  setReplacing((prev) => { const c = { ...prev }; delete c[name]; return c; });
                                }}
                              >
                                {i18nT('common.confirm')}
                              </Button>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label={i18nT('common.cancel')}
                                onClick={() => setReplacing((prev) => { const c = { ...prev }; delete c[name]; return c; })}
                              >
                                <X className="w-3.5 h-3.5" />
                              </Button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              }

              // 5. Numeric input
              if (fieldType === 'int' || fieldType === 'integer' || fieldType === 'float' || fieldType === 'number') {
                return (
                  <label key={name} className="block">
                    <span className="block font-mono text-label-sm text-on-surface-variant mb-1">{label}{reqMark}</span>
                    <input
                      type="number"
                      step={fieldType === 'int' || fieldType === 'integer' ? 1 : 'any'}
                      value={value}
                      data-testid={`f-plugin-${name}`}
                      placeholder={asText(spec?.placeholder) || name}
                      onChange={(e) => onChange(name, e.target.value)}
                      className={INPUT}
                    />
                  </label>
                );
              }

              // 6. Standard text / url input
              return (
                <label key={name} className="block">
                  <span className="block font-mono text-label-sm text-on-surface-variant mb-1">{label}{reqMark}</span>
                  <input
                    type="text"
                    autoComplete="off"
                    value={value}
                    data-testid={`f-plugin-${name}`}
                    placeholder={asText(spec?.placeholder) || name}
                    onChange={(e) => onChange(name, e.target.value)}
                    className={INPUT}
                  />
                </label>
              );
            })}
          </div>
        </>
      )}

      {/* 即使 config_schema 为空，也必须显式展示未知能力键（不变量 #24） */}
      {unknownCaps.length > 0 && (
        <p className="mt-2 text-label-sm text-warning" data-testid="unknown-capability-keys">
          {i18nT('admin_providers.k_f7c26bbd')}{unknownCaps.join(', ')}{i18nT('admin_providers.k_559c6a0b')}
        </p>
      )}
    </div>
  );
}
