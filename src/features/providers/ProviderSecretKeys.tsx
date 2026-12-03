/**
 * ProviderSecretKeys — WP-1.1 (D1 裁定)：安全的 API Key 多条目管理。
 *
 * - 已保存的掩码密钥（含 `****`）以只读芯片输入框呈现，明文可见掩码前缀（便于区分多条 Key），
 *   绝不允许直接编辑/退格掩码（避免 `sk-a***` 覆写真实 Key 或追加后仍含 `****` 被静默忽略）；
 * - 提供显式操作：「设为当前 (↑)」（置顶为第 1 条）、「替换」（空密码框 + 显隐切换）、「删除」；
 * - 新增或替换中的明文 Key 使用密码框 + 眼睛显隐切换，保存后由父级 `toForm(saved)` 清空明文回落掩码。
 */
import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import { Plus, Trash2, ArrowUp, Eye, EyeOff, RefreshCw, X } from 'lucide-react';

const INPUT = 'w-full bg-surface rounded-cw-xs px-2.5 py-1.5 text-body-sm text-on-surface outline-none '
  + 'border border-outline-variant/30 focus:border-primary';

export function ProviderSecretKeys({
  keys,
  onChange,
}: {
  keys: string[];
  onChange: (next: string[]) => void;
}) {
  useTranslation();
  const [replacing, setReplacing] = useState<Record<number, string>>({});
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});

  const promoteKey = (idx: number) => {
    if (idx <= 0 || idx >= keys.length) return;
    const next = [keys[idx], ...keys.filter((_, i) => i !== idx)];
    setReplacing({});
    setRevealed({});
    onChange(next);
  };

  const removeKey = (idx: number) => {
    setReplacing({});
    setRevealed({});
    onChange(keys.filter((_, i) => i !== idx));
  };

  const commitReplace = (idx: number, raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    onChange(keys.map((k, i) => (i === idx ? trimmed : k)));
    setReplacing((prev) => {
      const copy = { ...prev };
      delete copy[idx];
      return copy;
    });
  };

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between mb-1.5">
        <span className="font-mono text-label-sm text-on-surface-variant">
          {i18nT('admin_providers.k_4dea4fbc')}
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onChange([...keys, ''])}
        >
          <Plus className="w-3.5 h-3.5" /> {i18nT('admin_providers.k_0f17b63b')}
        </Button>
      </div>
      <div className="space-y-2" data-testid="key-list">
        {keys.map((k, i) => {
          const isMasked = k.includes('****');
          const isReplacing = Object.prototype.hasOwnProperty.call(replacing, i);
          const isVisible = Boolean(revealed[i]);
          return (
            <div key={`key-${i}-${isMasked ? k : 'plain'}`} className="flex items-center gap-1.5">
              {i === 0 && (
                <span className="shrink-0 rounded-cw-xs bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                  {i18nT('admin_providers.activeKeyBadge')}
                </span>
              )}
              {isMasked && !isReplacing ? (
                <>
                  <input
                    type="text"
                    readOnly
                    value={k}
                    aria-label={i18nT('admin_providers.keyInputAria', { v0: i + 1 })}
                    className={cn(INPUT, 'font-mono bg-surface-container-high/70 text-on-surface-variant cursor-default')}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setReplacing((prev) => ({ ...prev, [i]: '' }))}
                    aria-label={i18nT('admin_providers.replaceKeyAria', { v0: i + 1 })}
                  >
                    <RefreshCw className="w-3 h-3" /> {i18nT('admin_providers.replaceKey')}
                  </Button>
                </>
              ) : (
                <>
                  <input
                    type={isVisible ? 'text' : 'password'}
                    autoComplete="off"
                    value={isReplacing ? replacing[i] : k}
                    aria-label={i18nT('admin_providers.keyInputAria', { v0: i + 1 })}
                    placeholder={isReplacing ? i18nT('admin_providers.enterNewKeyPlaceholder', { v0: k }) : 'sk-...'}
                    onChange={(e) => {
                      if (isReplacing) {
                        setReplacing((prev) => ({ ...prev, [i]: e.target.value }));
                      } else {
                        onChange(keys.map((x, idx) => (idx === i ? e.target.value : x)));
                      }
                    }}
                    onKeyDown={(e) => {
                      if (isReplacing && e.key === 'Enter') {
                        e.preventDefault();
                        commitReplace(i, replacing[i]);
                      }
                      if (isReplacing && e.key === 'Escape') {
                        setReplacing((prev) => {
                          const copy = { ...prev };
                          delete copy[i];
                          return copy;
                        });
                      }
                    }}
                    className={INPUT}
                  />
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={isVisible ? i18nT('admin_providers.hideKey') : i18nT('admin_providers.showKey')}
                    onClick={() => setRevealed((prev) => ({ ...prev, [i]: !prev[i] }))}
                  >
                    {isVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </Button>
                  {isReplacing && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!replacing[i]?.trim()}
                        onClick={() => commitReplace(i, replacing[i])}
                      >
                        {i18nT('common.confirm')}
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={i18nT('common.cancel')}
                        onClick={() => setReplacing((prev) => {
                          const copy = { ...prev };
                          delete copy[i];
                          return copy;
                        })}
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </>
                  )}
                </>
              )}
              {i > 0 && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title={i18nT('admin_providers.promoteKey')}
                  aria-label={i18nT('admin_providers.promoteKeyAria', { v0: i + 1 })}
                  onClick={() => promoteKey(i)}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </Button>
              )}
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={i18nT('admin_providers.k_35953fce', { v0: i + 1 })}
                onClick={() => removeKey(i)}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
