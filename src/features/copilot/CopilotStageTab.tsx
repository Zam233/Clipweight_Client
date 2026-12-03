/**
 * 阶段详情标签（PRD §19.10 / WP-1.4）：
 * - 补齐手动刷新与请求代际防竞态；
 * - 切阶段/切项目时清空旧状态；
 * - 使用 Markdown 渲染报告正文。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';
import { workspaceApi, type WorkspaceReport } from '@/services/api';
import { asText } from '@/lib/render';
import { Markdown } from '@/components/shared/Markdown';

export function CopilotStageTab({ projectId, stage }: { projectId?: string; stage?: string }) {
  useTranslation();
  const [reports, setReports] = React.useState<WorkspaceReport[]>([]);
  const [content, setContent] = React.useState('');
  const [openSeq, setOpenSeq] = React.useState<number | null>(null);
  const [nextOffset, setNextOffset] = React.useState<number | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [protoError, setProtoError] = React.useState('');
  const [note, setNote] = React.useState('');
  const listEpochRef = React.useRef(0);
  const reportEpochRef = React.useRef(0);

  const loadList = React.useCallback(async () => {
    if (!projectId || !stage) return;
    const epoch = ++listEpochRef.current;
    setLoading(true);
    setNote('');
    try {
      const res = await workspaceApi.reports(projectId, 200);
      if (epoch !== listEpochRef.current) return;
      setReports((res.reports ?? []).filter((r) => r.stage === stage));
    } catch (e) {
      if (epoch === listEpochRef.current) {
        setNote(i18nT('feat_copilot.k_581fdca8', { v0: String((e as Error)?.message || e) }));
      }
    } finally {
      if (epoch === listEpochRef.current) setLoading(false);
    }
  }, [projectId, stage]);

  React.useEffect(() => {
    listEpochRef.current += 1;
    reportEpochRef.current += 1;
    setReports([]);
    setContent('');
    setOpenSeq(null);
    setNextOffset(null);
    setProtoError('');
    setNote('');
    void loadList();
  }, [projectId, stage, loadList]);

  const readReport = async (seq: number) => {
    const epoch = ++reportEpochRef.current;
    setOpenSeq(seq);
    setNextOffset(null);
    setProtoError('');
    setContent('');
    try {
      const res = await workspaceApi.report(projectId ?? '', seq);
      if (epoch !== reportEpochRef.current) return;
      if (res.schema_version !== 2) {
        setProtoError(i18nT('feat_copilot.k_5d110bf4', { v0: String(res.schema_version) }));
      }
      setContent(res.content ?? '');
      setNextOffset(res.next_offset ?? null);
    } catch (e) {
      if (epoch === reportEpochRef.current) {
        setProtoError(i18nT('feat_copilot.k_ec9db4a9', { v0: String((e as Error)?.message || e) }));
      }
    }
  };

  const loadMore = async () => {
    if (openSeq == null || nextOffset == null || loadingMore) return;
    const epoch = reportEpochRef.current;
    setLoadingMore(true);
    try {
      const res = await workspaceApi.report(projectId ?? '', openSeq, { offset: nextOffset });
      if (epoch !== reportEpochRef.current) return;
      setContent((prev) => `${prev}${res.content ?? ''}`);
      setNextOffset(res.next_offset ?? null);
    } catch (e) {
      if (epoch === reportEpochRef.current) {
        setProtoError(i18nT('feat_copilot.k_de4f8153', { v0: String((e as Error)?.message || e) }));
      }
    } finally {
      setLoadingMore(false);
    }
  };

  if (!projectId || !stage) {
    return <div className="p-3 text-caption text-on-surface-variant">{i18nT('feat_copilot.k_5b263b7f')}</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col p-3 text-caption" data-testid="stage-tab">
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="text-label-sm text-on-surface">{i18nT('feat_copilot.k_c3bb2b71')}{stage}</p>
        <button
          type="button"
          aria-label={i18nT('feat_copilot.k_af4ba547')}
          onClick={() => void loadList()}
          className="rounded p-1 text-on-surface-variant hover:bg-surface-container cursor-pointer"
        >
          <RefreshCw className={loading ? 'h-3 w-3 animate-spin' : 'h-3 w-3'} />
        </button>
      </div>
      {note && <p className="text-error">{note}</p>}
      {reports.length === 0 && !loading && <p className="text-on-surface-variant">{i18nT('feat_copilot.k_aa2db2c8')}</p>}
      <ul className="mb-2 space-y-1">
        {reports.map((r) => (
          <li key={r.seq}>
            <button
              type="button"
              className={`w-full rounded-cw-xs px-1.5 py-0.5 text-left hover:underline cursor-pointer ${
                openSeq === r.seq ? 'bg-primary/15 text-primary font-medium' : 'text-primary'
              }`}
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
      <div className="min-h-0 flex-1 overflow-auto rounded-cw-sm bg-surface-container p-2">
        {content ? <Markdown text={content} /> : null}
      </div>
    </div>
  );
}
