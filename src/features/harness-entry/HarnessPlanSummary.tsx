import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { workspaceApi } from '@/services/api';
import { useProjectStore } from '@/stores/projectStore';
import { useTaskStore } from '@/stores/taskStore';
import { asText } from '@/lib/render';
import { SpeechEditPlanPanel } from './SpeechEditPlanPanel';
import type { AssetRecognition } from '@/types/harnessEntry';

/** 规划书/审阅区的口播素材识别摘要 + 当前任务口播剪辑决策入口（#13 最小侵入接入）。 */
export function HarnessPlanSummary() {
  const { t } = useTranslation();
  const projectId = useProjectStore((s) => s.projectId);
  const sourceAssets = useProjectStore((s) => s.requirementsSourceAssets);
  const activeTaskId = useTaskStore((s) => s.activeTaskId);
  const [recs, setRecs] = useState<Record<string, AssetRecognition>>({});

  useEffect(() => {
    if (!projectId || !sourceAssets || sourceAssets.length === 0) return;
    let alive = true;
    const ids = sourceAssets
      .map((a) => String(a.asset_id || ''))
      .filter(Boolean)
      .slice(0, 5);
    for (const id of ids) {
      workspaceApi.recognition(projectId, id)
        .then((rec) => {
          if (alive) setRecs((prev) => ({ ...prev, [id]: rec }));
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [projectId, sourceAssets]);

  const hasAssets = Array.isArray(sourceAssets) && sourceAssets.length > 0;
  if (!hasAssets && !activeTaskId) return null;

  return (
    <section
      data-testid="harness-plan-summary"
      className="mb-4 rounded-cw-md border border-outline-variant/30 bg-surface-container/60 p-3 space-y-2"
    >
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-body-sm font-semibold">{t('harnessEntry.planSummaryTitle')}</span>
        {activeTaskId && (
          <span className="text-caption text-on-surface-variant" data-testid="harness-plan-active-task">
            {asText(activeTaskId)}
          </span>
        )}
      </div>
      {hasAssets ? (
        <ul className="space-y-1" data-testid="harness-plan-source-list">
          {sourceAssets.map((asset, idx) => {
            const id = String(asset.asset_id || '');
            const rec = id ? recs[id] : undefined;
            const probe = rec?.probe ?? null;
            const audio = rec?.audio ?? null;
            const vision = rec?.vision ?? null;
            const label = asText(asset.rel_path) || asText(asset.asset_id) || `#${idx + 1}`;
            return (
              <li
                key={`${id || idx}`}
                data-testid={`harness-plan-source-${idx}`}
                className="rounded bg-surface/60 px-2 py-1.5 text-caption"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-on-surface font-medium truncate max-w-[280px]">{label}</span>
                  <span className="text-on-surface-variant">{asText(asset.kind)}</span>
                  {rec && (
                    <span className="text-primary" data-testid={`harness-plan-status-${idx}`}>
                      {t('harnessEntry.planSummaryStatus')} {asText(rec.status)}
                    </span>
                  )}
                </div>
                {vision?.summary && (
                  <p className="text-on-surface-variant/80 mt-0.5">{asText(vision.summary)}</p>
                )}
                {audio?.transcript && (
                  <p className="text-on-surface-variant/80 mt-0.5 line-clamp-2">
                    {t('harnessEntry.planSummaryTranscript')} {asText(audio.transcript).slice(0, 200)}
                  </p>
                )}
                {probe && (
                  <p className="text-on-surface-variant/70 text-[11px]">
                    {probe.duration_sec ? `${Number(probe.duration_sec).toFixed(1)}s` : ''}
                    {probe.width && probe.height ? ` · ${probe.width}×${probe.height}` : ''}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-caption text-on-surface-variant/70">{t('harnessEntry.planSummaryEmpty')}</p>
      )}
      {activeTaskId && <SpeechEditPlanPanel taskId={activeTaskId} />}
    </section>
  );
}
