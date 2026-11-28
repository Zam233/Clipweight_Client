/**
 * 阶段详情标签（PRD §19.10）：该阶段的报告卡（来自 docs/reports）+ 事件摘要。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { workspaceApi, type WorkspaceReport } from '@/services/api';
import { asText } from '@/lib/render';

export function CopilotStageTab({ projectId, stage }: { projectId?: string; stage?: string }) {
  useTranslation();
  const [reports, setReports] = React.useState<WorkspaceReport[]>([]);
  const [content, setContent] = React.useState('');
  const [openSeq, setOpenSeq] = React.useState<number | null>(null);
  const [nextOffset, setNextOffset] = React.useState<number | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [protoError, setProtoError] = React.useState('');
  const [note, setNote] = React.useState('');

  React.useEffect(() => {
    let alive = true;
    if (!projectId || !stage) return undefined;
    const load = async () => {
      try {
        const res = await workspaceApi.reports(projectId, 200);
        if (!alive) return;
        setReports((res.reports ?? []).filter((r) => r.stage === stage));
      } catch (e) {
        if (alive) setNote(i18nT('feat_copilot.k_581fdca8', { v0: String((e as Error)?.message || e) }));
      }
    };
    void load();
    return () => { alive = false; };
  }, [projectId, stage]);

  const readReport = async (seq: number) => {
    setOpenSeq(seq);
    setNextOffset(null);
    setProtoError('');
    setContent('');
    try {
      const res = await workspaceApi.report(projectId ?? '', seq);
      if (res.schema_version !== 2) {
        setProtoError(i18nT('feat_copilot.k_5d110bf4', { v0: String(res.schema_version) }));
      }
      setContent(res.content ?? '');
      setNextOffset(res.next_offset ?? null);
    } catch (e) {
      setProtoError(i18nT('feat_copilot.k_ec9db4a9', { v0: String((e as Error)?.message || e) }));
    }
  };

  const loadMore = async () => {
    if (openSeq == null || nextOffset == null || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await workspaceApi.report(projectId ?? '', openSeq, { offset: nextOffset });
      setContent((prev) => `${prev}${res.content ?? ''}`);
      setNextOffset(res.next_offset ?? null);
    } catch (e) {
      setProtoError(i18nT('feat_copilot.k_de4f8153', { v0: String((e as Error)?.message || e) }));
    } finally {
      setLoadingMore(false);
    }
  };

  if (!projectId || !stage) {
    return <div className="p-3 text-caption text-on-surface-variant">{i18nT('feat_copilot.k_5b263b7f')}</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col p-3 text-caption" data-testid="stage-tab">
      <p className="mb-1 text-label-sm text-on-surface">{i18nT('feat_copilot.k_c3bb2b71')}{stage}</p>
      {note && <p className="text-error">{note}</p>}
      {reports.length === 0 && <p className="text-on-surface-variant">{i18nT('feat_copilot.k_aa2db2c8')}</p>}
      <ul className="mb-2 space-y-1">
        {reports.map((r) => (
          <li key={r.seq}>
            <button
              type="button"
              className="text-left text-primary hover:underline"
              onClick={() => void readReport(r.seq)}
            >
              #{r.seq} {asText(r.status)} — {r.schema_version !== 2
                ? i18nT('feat_copilot.k_a8d55ce2')
                : (asText(r.summary || r.handoff_summary)
                  || (r.report_state === 'unavailable' ? i18nT('feat_copilot.k_f099d7e5')
                  : r.report_state === 'not_applicable' ? i18nT('feat_copilot.k_610c1420')
                  : i18nT('feat_copilot.k_0d8880c8')))}
            </button>
          </li>
        ))}
      </ul>
      {protoError && (
        <p className="text-error" data-testid="stage-report-error">{protoError}</p>
      )}
      {openSeq != null && nextOffset != null && (
        <button
          type="button"
          data-testid="stage-report-more"
          className="mb-1 w-fit rounded-cw-xs border border-outline-variant/40 px-2 py-0.5 text-caption text-on-surface-variant disabled:opacity-50"
          disabled={loadingMore}
          onClick={() => void loadMore()}
        >
          {loadingMore ? i18nT('common.loading') : i18nT('feat_copilot.k_061f7c16')}
        </button>
      )}
      <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap bg-surface-container p-2">
        {content}
      </pre>
    </div>
  );
}
