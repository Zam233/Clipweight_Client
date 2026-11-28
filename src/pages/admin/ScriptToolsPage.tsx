/**
 * 脚本工具页（PRD B4 / G14）。
 *
 * 后端 `/api/pipeline/script-tools` 早已存在（改写 / 扩写 / 缩写），但前端一直没有入口，
 * 只能手工调 API。这里补一个**最小、只读预览**的页面：
 *
 * - 结果只在页面内展示，**不自动写入时间线 / 不自动启动任务**（避免绕过需求确认）；
 * - `fallback=true`（LLM 不可用、后端原样返回）要显式说出来，不能装作扩写成功；
 * - 明确标注这是"旧 pipeline 侧的兼容能力"，新创作主路径仍是「新建制作 → 需求确认 → 主 Agent」。
 */
import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ConsoleShell, ConsoleHeading } from './ConsoleShell';
import { Button } from '@/components/ui';
import { pipelineApi } from '@/services/api';
import { cn } from '@/lib/utils';
import { Loader2, Wand2, Copy } from 'lucide-react';

type Mode = 'rewrite' | 'expand' | 'summarize';

const MODES: Array<{ key: Mode; label: string; hint: string }> = [
  { key: 'rewrite', get label() { return i18nT('admin_scriptTools.k_3e0b21d3'); }, get hint() { return i18nT('admin_scriptTools.k_b2d24e20'); } },
  { key: 'expand', get label() { return i18nT('admin_scriptTools.k_e5911d2a'); }, get hint() { return i18nT('admin_scriptTools.k_a8a115ad'); } },
  { key: 'summarize', get label() { return i18nT('admin_scriptTools.k_5c94b71e'); }, get hint() { return i18nT('admin_scriptTools.k_a7ba871a'); } },
];

const INPUT = 'w-full bg-surface rounded-cw-sm px-3 py-2 font-mono text-body-sm text-on-surface '
  + 'outline-none border border-outline-variant/30 focus:border-primary';

export function ScriptToolsPage() {
  useTranslation();
  const [mode, setMode] = useState<Mode>('rewrite');
  const [text, setText] = useState('');
  const [style, setStyle] = useState('');
  const [maxLength, setMaxLength] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!text.trim()) {
      setError(i18nT('admin_scriptTools.k_7ad856fa'));
      return;
    }
    setRunning(true);
    setError(null);
    setResult(null);
    setFallbackNote(null);
    try {
      const parsedMax = Number(maxLength);
      const res = await pipelineApi.scriptTools({
        mode,
        script_text: text,
        ...(style.trim() ? { style: style.trim() } : {}),
        ...(Number.isFinite(parsedMax) && parsedMax > 0 ? { max_length: Math.round(parsedMax) } : {}),
      });
      setResult(res.result);
      if (res.fallback) {
        setFallbackNote(res.note || i18nT('admin_scriptTools.k_eca870d7'));
      }
    } catch (e) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
        ?? (e instanceof Error ? e.message : i18nT('admin_scriptTools.k_763284f0'));
      setError(detail);
    } finally {
      setRunning(false);
    }
  };

  return (
    <ConsoleShell>
      <ConsoleHeading
        kicker="Tools / Script"
        title={i18nT('nav.consoleScriptTools')}
        desc={i18nT('admin_scriptTools.k_320366ad')}
      />

      <p className="mb-4 text-caption text-on-surface-variant">
        {i18nT('admin_scriptTools.k_a89739b0')}<code className="font-mono">POST /api/pipeline/script-tools</code>{i18nT('admin_scriptTools.k_f5200e71')} </p>

      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-12 lg:col-span-6 space-y-3">
          <div className="flex gap-1 w-fit rounded-cw-sm bg-surface-container p-1 border border-outline-variant/30">
            {MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                data-testid={`script-mode-${m.key}`}
                onClick={() => setMode(m.key)}
                title={m.hint}
                className={cn(
                  'rounded-cw-xs px-3 py-1 text-label-sm transition-colors cursor-pointer',
                  mode === m.key
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:text-on-surface',
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="mb-1 block text-label text-on-surface-variant">{i18nT('admin_scriptTools.k_74308549')}</span>
            <textarea
              data-testid="script-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={12}
              placeholder={i18nT('admin_scriptTools.k_c2472926')}
              className={INPUT}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              placeholder={i18nT('admin_scriptTools.k_de8283bc')}
              className={cn(INPUT, 'w-64')}
            />
            <input
              value={maxLength}
              onChange={(e) => setMaxLength(e.target.value)}
              placeholder={i18nT('admin_scriptTools.k_8f3e0863')}
              inputMode="numeric"
              className={cn(INPUT, 'w-40')}
            />
            <Button size="sm" onClick={() => void run()} disabled={running}>
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
              {running ? i18nT('admin_scriptTools.k_1cac8ac7') : i18nT('admin_scriptTools.k_ab2f669c')}
            </Button>
          </div>
          {error && <p className="text-caption text-error" data-testid="script-error">{error}</p>}
        </div>

        <div className="col-span-12 lg:col-span-6">
          <div className="rounded-cw-md border border-outline-variant/30 bg-surface-container overflow-hidden">
            <div className="flex items-center gap-2 border-b border-outline-variant/20 bg-surface-container-high px-4 py-2.5">
              <span className="text-label-sm text-on-surface">{i18nT('admin_scriptTools.k_3bab646b')}</span>
              {result && (
                <button
                  type="button"
                  className="ml-auto inline-flex items-center gap-1 text-caption text-on-surface-variant hover:text-on-surface cursor-pointer"
                  onClick={() => { void navigator.clipboard?.writeText(result); }}
                >
                  <Copy className="w-3 h-3" /> {i18nT('admin_scriptTools.k_4edd1d00')} </button>
              )}
            </div>
            <div className="p-4">
              {fallbackNote && (
                <p className="mb-2 text-caption text-warning" data-testid="script-fallback">{fallbackNote}</p>
              )}
              {result ? (
                <pre
                  data-testid="script-result"
                  className="max-h-[420px] overflow-auto whitespace-pre-wrap font-mono text-caption leading-relaxed text-on-surface"
                >
                  {result}
                </pre>
              ) : (
                <p className="text-caption text-on-surface-variant/60">{i18nT('admin_scriptTools.k_7338d7ac')}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </ConsoleShell>
  );
}
