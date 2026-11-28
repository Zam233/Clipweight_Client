/**
 * 渲染后端与产物清理（PRD B8 / G6）。
 *
 * 后端 `GET /api/render/backends` 与 `DELETE /api/render/artifacts` 早就存在，
 * 但前端没有入口——排障时看不出"为什么回退到了本机"，过期成片也只能手工删。
 *
 * 纪律：清理是**破坏性**动作（真删 `renders/` 下的文件），必须二次确认并回显删了多少；
 * 默认只清 30 天以前，用户可改天数。
 */
import { useCallback, useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { renderApi } from '@/services/api';
import { Loader2, RefreshCw, Trash2, Cpu } from 'lucide-react';

interface BackendsState {
  backends: Array<Record<string, unknown>>;
  requested: string;
  effective: string;
  remote_render_url: boolean;
}

const INPUT = 'w-20 bg-surface rounded-cw-sm px-2 py-1 text-body-sm text-on-surface '
  + 'outline-none border border-outline-variant/30 focus:border-primary';

export function RenderOpsSection() {
  useTranslation();
  const [state, setState] = useState<BackendsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState('30');
  const [cleaning, setCleaning] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setState(await renderApi.getBackends());
    } catch (e) {
      setError((e as Error)?.message || i18nT('settingsPanels.k_66b32d75'));
      setState(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const cleanup = async () => {
    const n = Number(days);
    if (!Number.isFinite(n) || n < 0) {
      setError(i18nT('settingsPanels.k_8e29c367'));
      return;
    }
    if (!window.confirm(i18nT('settingsPanels.k_0b93ac30', { v0: n }))) return;
    setCleaning(true);
    setError(null);
    try {
      const res = await renderApi.cleanupArtifacts(n);
      setNote(i18nT('settingsPanels.k_4abd51c9', { v0: res.removed, v1: res.older_than_days }));
    } catch (e) {
      setError((e as Error)?.message || i18nT('settingsPanels.k_6f2390db'));
    } finally {
      setCleaning(false);
    }
  };

  return (
    <section className="mb-5 rounded-cw-md border border-outline-variant/30 bg-surface-container p-4" data-testid="render-ops">
      <div className="mb-2 flex items-center gap-2">
        <Cpu className="w-4 h-4 text-primary" />
        <h3 className="text-label-sm text-on-surface">{i18nT('settingsPanels.k_38a6d1c8')}</h3>
        <button
          type="button"
          className="ml-auto inline-flex items-center gap-1 text-caption text-on-surface-variant hover:text-on-surface cursor-pointer"
          onClick={() => void load()}
          disabled={loading}
        >
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
          {i18nT('common.refresh')} </button>
      </div>

      {error && (
        <p className="text-caption text-error" data-testid="render-ops-error">
          {error}
          <button type="button" className="ml-2 underline cursor-pointer" onClick={() => void load()}>{i18nT('common.retry')}</button>
        </p>
      )}

      {loading ? (
        <p className="text-caption text-on-surface-variant">{i18nT('common.loading')}</p>
      ) : state ? (
        <>
          <p className="mb-1 text-caption text-on-surface-variant" data-testid="render-effective">
            {i18nT('settingsPanels.k_259984c1')}<span className="font-mono text-on-surface">{state.requested || i18nT('settingsPanels.k_b98bde85')}</span>
            {' · '}{i18nT('settingsPanels.k_b2e7d516')}<span className="font-mono text-on-surface">{state.effective || i18nT('settingsPanels.k_f09aa221')}</span>
            {state.remote_render_url ? i18nT('settingsPanels.k_238be8fa') : i18nT('settingsPanels.k_78761cca')}
          </p>
          {state.backends.length === 0 ? (
            <p className="text-caption text-on-surface-variant/60">{i18nT('settingsPanels.k_05cfb769')}</p>
          ) : (
            <ul className="space-y-0.5" data-testid="render-backends">
              {state.backends.map((b, i) => {
                const name = String(b.name ?? b.id ?? `backend_${i}`);
                const caps = b.capabilities ?? b.caps;
                const available = b.available ?? b.ready;
                return (
                  <li key={name} className="font-mono text-caption text-on-surface-variant">
                    {name}
                    {available !== undefined ? ` · ${available ? i18nT('settingsPanels.k_e91365cf') : i18nT('settingsPanels.k_beff4a1c')}` : ''}
                    {caps && typeof caps === 'object'
                      ? ` · ${Object.keys(caps as Record<string, unknown>).slice(0, 4).join('/')}`
                      : ''}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-outline-variant/20 pt-2">
        <span className="text-caption text-on-surface-variant">{i18nT('settingsPanels.k_3e5f0e4f')}</span>
        <input className={INPUT} data-testid="artifact-days" inputMode="numeric"
          value={days} onChange={(e) => setDays(e.target.value)} />
        <span className="text-caption text-on-surface-variant">{i18nT('settingsPanels.k_4405579d')}</span>
        <Button size="sm" variant="ghost" onClick={() => void cleanup()} disabled={cleaning}>
          {cleaning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
          {i18nT('settingsPanels.k_907c3945')} </Button>
        {note && <span className="text-caption text-primary" data-testid="render-cleanup-note">{note}</span>}
      </div>
    </section>
  );
}
