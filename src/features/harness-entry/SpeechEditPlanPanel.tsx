import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { taskApi } from '@/services/api';
import { speechEditApi } from '@/services/api/speechEdit';
import { asText } from '@/lib/render';
import type { SpeechEditPlan } from '@/types/harnessEntry';

interface SpeechEditPlanPanelProps {
  taskId: string;
  /** 可选：由外部传入初始计划（SSE/父组件已取得时避免重复请求） */
  initialPlan?: SpeechEditPlan | null;
}

function fmtTime(sec: unknown): string {
  const s = typeof sec === 'number' && Number.isFinite(sec) ? Math.max(0, sec) : 0;
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

function errStatus(e: unknown): number | undefined {
  return (e as { response?: { status?: number } })?.response?.status;
}

function errMessage(e: unknown): string {
  const detail = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (e instanceof Error) return e.message;
  return String(e ?? '');
}

/** 口播剪辑决策审阅 / 编辑 / 确认（确认通过消息发给主 Agent，由 Agent 自主调用能力应用）。 */
export function SpeechEditPlanPanel({ taskId, initialPlan = null }: SpeechEditPlanPanelProps) {
  const { t } = useTranslation();
  const [plan, setPlan] = useState<SpeechEditPlan | null>(initialPlan);
  const [actions, setActions] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const syncActions = useCallback((p: SpeechEditPlan | null) => {
    const next: Record<string, string> = {};
    for (const item of p?.items ?? []) {
      next[String(item.id)] = String(item.action || 'keep');
    }
    setActions(next);
  }, []);

  const load = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    setError('');
    try {
      const res = await speechEditApi.getPlan(taskId);
      setPlan(res.plan);
      syncActions(res.plan);
    } catch (e) {
      if (errStatus(e) === 404) {
        setPlan(null);
      } else {
        setError(t('harnessEntry.planLoadFailed', { v0: errMessage(e) }));
      }
    } finally {
      setLoading(false);
    }
  }, [syncActions, t, taskId]);

  useEffect(() => {
    setPlan(initialPlan);
    syncActions(initialPlan);
    if (!initialPlan) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, initialPlan]);

  const dirtyItems = useMemo(() => {
    if (!plan) return [];
    return (plan.items ?? [])
      .filter((item) => actions[String(item.id)] && actions[String(item.id)] !== String(item.action))
      .map((item) => ({ id: String(item.id), action: actions[String(item.id)], reason_code: actions[String(item.id)] === 'cut' ? 'other' : 'keep' }));
  }, [actions, plan]);

  const toggleItem = useCallback((id: string, itemAction: string) => {
    setActions((prev) => ({
      ...prev,
      [id]: itemAction === 'cut' ? 'keep' : 'cut',
    }));
    setNotice('');
  }, []);

  const saveEdits = useCallback(async (): Promise<SpeechEditPlan | null> => {
    if (!plan || dirtyItems.length === 0) return plan;
    setSaving(true);
    setError('');
    try {
      const res = await speechEditApi.patchPlan(taskId, { version: plan.version, items: dirtyItems });
      setPlan(res.plan);
      syncActions(res.plan);
      setNotice(t('harnessEntry.planSaved', { v0: String(res.plan.version) }));
      return res.plan;
    } catch (e) {
      if (errStatus(e) === 409) setError(t('harnessEntry.planConflict'));
      else setError(t('harnessEntry.planSaveFailed', { v0: errMessage(e) }));
      return null;
    } finally {
      setSaving(false);
    }
  }, [dirtyItems, plan, syncActions, t, taskId]);

  const handleConfirm = useCallback(async () => {
    if (!plan) return;
    setError('');
    setConfirming(true);
    try {
      const latest = dirtyItems.length > 0 ? await saveEdits() : plan;
      if (!latest) return;
      await taskApi.inject(
        taskId,
        t('harnessEntry.confirmMessage', { v0: String(latest.version) }),
      );
      setNotice(t('harnessEntry.planConfirmSent'));
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setConfirming(false);
    }
  }, [dirtyItems.length, plan, saveEdits, t, taskId]);

  if (!plan && !loading && !error) return null;

  return (
    <section
      data-testid="speech-edit-plan-panel"
      className="m-3 rounded-cw-md border border-outline-variant/30 bg-surface-container/60 p-3 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-body-sm font-semibold">{t('harnessEntry.planTitle')}</span>
          {plan && (
            <span className="text-caption text-on-surface-variant" data-testid="speech-edit-plan-version">
              {t('harnessEntry.planVersion', { v0: String(plan.version) })}
            </span>
          )}
          {plan?.estimated_duration_sec !== undefined && (
            <span className="text-caption text-on-surface-variant" data-testid="speech-edit-plan-estimate">
              {t('harnessEntry.planEstimated', { v0: fmtTime(plan.estimated_duration_sec) })}
            </span>
          )}
          {plan?.provenance?.fallback_used === true && (
            <span className="text-caption text-warning" data-testid="speech-edit-plan-fallback">
              {t('harnessEntry.planFallback')}
            </span>
          )}
        </div>
        <button
          type="button"
          className="text-caption text-primary cursor-pointer"
          onClick={() => void load()}
          disabled={loading}
          data-testid="speech-edit-plan-refresh"
        >
          {loading ? t('common.loading') : t('harnessEntry.planRefresh')}
        </button>
      </div>

      {loading && !plan && (
        <p className="text-caption text-on-surface-variant">{t('common.loading')}</p>
      )}
      {error && <p className="text-caption text-error" data-testid="speech-edit-plan-error">{error}</p>}
      {notice && <p className="text-caption text-primary" data-testid="speech-edit-plan-notice">{notice}</p>}

      {plan && (
        <>
          <ul className="space-y-1 max-h-64 overflow-y-auto" data-testid="speech-edit-plan-items">
            {(plan.items ?? []).map((item) => {
              const id = String(item.id);
              const action = actions[id] || String(item.action || 'keep');
              return (
                <li
                  key={id}
                  data-testid={`speech-edit-item-${id}`}
                  className="flex items-start gap-2 rounded bg-surface/60 px-2 py-1.5 text-caption"
                >
                  <button
                    type="button"
                    data-testid={`speech-edit-toggle-${id}`}
                    onClick={() => toggleItem(id, action)}
                    className={`shrink-0 px-1.5 py-0.5 rounded text-[11px] cursor-pointer ${
                      action === 'cut'
                        ? 'bg-error/15 text-error'
                        : 'bg-primary/15 text-primary'
                    }`}
                  >
                    {action === 'cut' ? t('harnessEntry.planCut') : t('harnessEntry.planKeep')}
                  </button>
                  <span className="font-mono text-on-surface-variant shrink-0">
                    {fmtTime(item.src_start_sec)}–{fmtTime(item.src_end_sec)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="text-on-surface">{asText(item.text) || '—'}</span>
                    {item.reason && (
                      <span className="block text-on-surface-variant/80">{asText(item.reason)}</span>
                    )}
                  </span>
                  {item.source === 'heuristic_fallback' && (
                    <span className="shrink-0 text-[10px] text-warning">
                      {t('harnessEntry.planFallback')}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              data-testid="speech-edit-plan-save"
              disabled={saving || dirtyItems.length === 0}
              onClick={() => void saveEdits()}
              className="text-caption px-2 py-1 rounded bg-surface-container-high text-on-surface disabled:opacity-50 cursor-pointer"
            >
              {saving ? t('harnessEntry.planSaving') : t('harnessEntry.planSave')}
            </button>
            <button
              type="button"
              data-testid="speech-edit-plan-confirm"
              disabled={confirming || saving}
              onClick={() => void handleConfirm()}
              className="text-caption px-2 py-1 rounded bg-primary text-on-primary disabled:opacity-50 cursor-pointer"
            >
              {confirming ? t('harnessEntry.planConfirming') : t('harnessEntry.planConfirm')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
