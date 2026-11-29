/**
 * 文档标签（PRD §19.6 / WP-1.4）：
 * - 不再静默 `.catch(() => [])` 吞掉接口错误；
 * - 监听 `taskStore` 中新到达的 `doc_write` / `report` 事件自动刷新；
 * - 选中项高亮，正文按 Markdown 渲染。
 */
import React from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { FileText, RefreshCw } from 'lucide-react';
import { workspaceApi, type WorkspaceDoc, type WorkspaceReport } from '@/services/api';
import { useTaskStore } from '@/stores/taskStore';
import { asText } from '@/lib/render';
import { Markdown } from '@/components/shared/Markdown';

export function CopilotDocsTab({ projectId }: { projectId: string }) {
  useTranslation();
  const [docs, setDocs] = React.useState<WorkspaceDoc[]>([]);
  const [reports, setReports] = React.useState<WorkspaceReport[]>([]);
  const [openSeq, setOpenSeq] = React.useState<number | null>(null);
  const [content, setContent] = React.useState('');
  const [nextOffset, setNextOffset] = React.useState<number | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [protoError, setProtoError] = React.useState('');
  const [openDoc, setOpenDoc] = React.useState<string>('');
  const [note, setNote] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setNote('');
    const [dRes, rRes] = await Promise.allSettled([
      workspaceApi.docs(projectId),
      workspaceApi.reports(projectId),
    ]);
    const errors: string[] = [];
    if (dRes.status === 'fulfilled') setDocs(dRes.value.docs ?? []);
    else errors.push(String((dRes.reason as Error)?.message || dRes.reason));
    if (rRes.status === 'fulfilled') setReports(rRes.value.reports ?? []);
    else errors.push(String((rRes.reason as Error)?.message || rRes.reason));
    if (errors.length > 0) {
      setNote(i18nT('feat_copilot.k_581fdca8', { v0: errors[0] }));
    }
    setLoading(false);
  }, [projectId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // 收到新的 doc_write / report 事件时自动刷新列表
  const lastDocEventSeq = useTaskStore((s) => {
    for (let i = s.events.length - 1; i >= 0; i -= 1) {
      const t = s.events[i].type;
      if (t === 'doc_write' || t === 'report') return s.events[i].seq;
    }
    return 0;
  });
  React.useEffect(() => {
    if (lastDocEventSeq > 0) void load();
  }, [lastDocEventSeq, load]);

  const readReport = async (seq: number) => {
    setOpenSeq(seq);
    setOpenDoc('');
    setNextOffset(null);
    setProtoError('');
    setContent('');
    try {
      const res = await workspaceApi.report(projectId, seq);
      if (res.schema_version !== 2) {
        setProtoError(i18nT('feat_copilot.k_5d110bf4', { v0: String(res.schema_version) }));
      }
      setContent(res.content ?? '');
      setNextOffset(res.next_offset ?? null);
    } catch (e) {
      setContent('');
      setProtoError(i18nT('feat_copilot.k_ec9db4a9', { v0: String((e as Error)?.message || e) }));
    }
  };

  const loadMore = async () => {
    if (openSeq == null || nextOffset == null || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await workspaceApi.report(projectId, openSeq, { offset: nextOffset });
      setContent((prev) => `${prev}${res.content ?? ''}`);
      setNextOffset(res.next_offset ?? null);
    } catch (e) {
      setProtoError(i18nT('feat_copilot.k_de4f8153', { v0: String((e as Error)?.message || e) }));
    } finally {
      setLoadingMore(false);
    }
  };

  const pickDoc = (doc: WorkspaceDoc) => {
    setOpenSeq(null);
    setOpenDoc(doc.name);
    setContent(doc.content);
  };

  const copyPath = (path: string) => { void navigator.clipboard?.writeText(path); };
  const openPath = openSeq != null
    ? reports.find((r) => r.seq === openSeq)?.path ?? ''
    : docs.find((d) => d.name === openDoc)?.path ?? '';

  if (!projectId) {
    return <div className="p-3 text-caption text-on-surface-variant">{i18nT('feat_copilot.k_4b1ac5da')}</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="docs-tab">
      <div className="flex items-center justify-between border-b border-outline-variant/20 px-3 py-1.5">
        <span className="text-label-sm text-on-surface">{i18nT('feat_copilot.k_925f86ec')}</span>
        <button
          type="button"
          className="rounded p-1 text-on-surface-variant hover:bg-surface-container cursor-pointer"
          aria-label={i18nT('feat_copilot.k_af4ba547')}
          onClick={() => void load()}
        >
          <RefreshCw className={loading ? 'h-3 w-3 animate-spin' : 'h-3 w-3'} />
        </button>
      </div>
      {note && <p className="px-3 py-1 text-caption text-error">{note}</p>}

      <div className="max-h-40 overflow-auto border-b border-outline-variant/20 px-3 py-1">
        <p className="mb-1 text-caption text-on-surface-variant/70">{i18nT('feat_copilot.k_c8953a64')}</p>
        {docs.length === 0 && <p className="text-caption text-on-surface-variant/60">{i18nT('feat_copilot.k_3e211e41')}</p>}
        {docs.map((d) => (
          <button
            key={d.path}
            type="button"
            data-doc={d.name}
            className={`mr-2 inline-flex items-center gap-1 rounded-cw-xs px-1.5 py-0.5 text-caption hover:underline cursor-pointer ${
              openDoc === d.name ? 'bg-primary/15 text-primary font-medium' : 'text-primary'
            }`}
            onClick={() => pickDoc(d)}
          >
            <FileText className="h-3 w-3" />{d.name}
          </button>
        ))}
      </div>

      <div className="max-h-40 overflow-auto border-b border-outline-variant/20 px-3 py-1">
        <p className="mb-1 text-caption text-on-surface-variant/70">{i18nT('feat_copilot.k_420043c6')}</p>
        {reports.length === 0 && <p className="text-caption text-on-surface-variant/60">{i18nT('feat_copilot.k_ed18b694')}</p>}
        {reports.map((r) => (
          <button
            key={r.seq}
            type="button"
            data-report={r.seq}
            className={`block w-full truncate rounded-cw-xs px-1.5 py-0.5 text-left text-caption hover:text-primary cursor-pointer ${
              openSeq === r.seq ? 'bg-primary/15 text-primary font-medium' : ''
            }`}
            onClick={() => void readReport(r.seq)}
          >
            #{r.seq} {asText(r.stage)}（{asText(r.status)}）— {r.schema_version !== 2
              ? i18nT('feat_copilot.k_a8d55ce2')
              : (asText(r.summary || r.handoff_summary)
                || (r.report_state === 'unavailable' ? i18nT('feat_copilot.k_f099d7e5')
                  : r.report_state === 'not_applicable' ? i18nT('feat_copilot.k_610c1420')
                    : i18nT('feat_copilot.k_0d8880c8')))}
          </button>
        ))}
      </div>

      {openPath && (
        <div className="flex items-center gap-2 border-b border-outline-variant/20 px-3 py-1">
          <code className="min-w-0 flex-1 truncate font-mono text-caption text-on-surface-variant/70" data-testid="docs-open-path">
            {openPath}
          </code>
          <button
            type="button"
            data-testid="docs-copy-path"
            className="shrink-0 rounded-cw-xs border border-outline-variant/40 px-2 py-0.5 text-caption text-on-surface-variant hover:border-outline hover:text-on-surface cursor-pointer"
            onClick={() => copyPath(openPath)}
          >
            {i18nT('feat_copilot.k_e0c29eae')}
          </button>
        </div>
      )}

      {protoError && (
        <p className="px-3 py-1 text-caption text-error" data-testid="docs-report-error">
          {protoError}
        </p>
      )}
      {openSeq != null && nextOffset != null && (
        <div className="px-3 py-1">
          <button
            type="button"
            data-testid="docs-report-more"
            className="rounded-cw-xs border border-outline-variant/40 px-2 py-0.5 text-caption text-on-surface-variant hover:border-outline hover:text-on-surface disabled:opacity-50"
            disabled={loadingMore}
            onClick={() => void loadMore()}
          >
            {loadingMore ? i18nT('common.loading') : i18nT('feat_copilot.k_061f7c16')}
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto px-3 py-2 text-caption text-on-surface">
        {content
          ? <Markdown text={content} />
          : (openSeq || openDoc ? null : <p className="text-on-surface-variant/60">{i18nT('feat_copilot.k_49f42f18')}</p>)}
      </div>
    </div>
  );
}
