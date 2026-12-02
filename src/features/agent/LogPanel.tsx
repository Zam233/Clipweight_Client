/**
 * 执行日志面板（B1 / WP-1.3 独立模块；由 AgentPanel 重新导出保持兼容）。
 */
import { useState, useEffect, useRef, useMemo, memo } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useAgentStore } from '@/stores/agentStore';
import { asText } from '@/lib/render';
import type { LogEventType, LogEntry } from '@/types/pipeline';

const LOG_ICONS: Record<LogEventType, string> = {
  agent_start: '▶',
  agent_end: '✓',
  llm: '◈',
  tool: '⚙',
  skill: '★',
  plugin: '⬡',
  info: '·',
  warning: '⚠',
  error: '✕',
  timeline_snapshot: '▦',
  progress: '▸',
  mg_start: '✦',
  mg_end: '✦',
};

const LOG_COLORS: Record<LogEventType, string> = {
  agent_start: 'text-primary',
  agent_end: 'text-track-audio',
  llm: 'text-track-animation',
  tool: 'text-track-video',
  skill: 'text-track-text',
  plugin: 'text-secondary',
  info: 'text-on-surface-variant',
  warning: 'text-warning',
  error: 'text-error',
  timeline_snapshot: 'text-primary',
  progress: 'text-on-surface-variant',
  mg_start: 'text-track-animation',
  mg_end: 'text-track-audio',
};

function buildGroups(entries: LogEntry[]) {
  const groups: { agent: string; entries: LogEntry[] }[] = [];
  for (const e of entries) {
    const last = groups[groups.length - 1];
    if (last && last.agent === e.agent) {
      last.entries.push(e);
    } else {
      groups.push({ agent: e.agent, entries: [e] });
    }
  }
  return groups;
}

function LogLineBase({ entry, onToggle }: { entry: LogEntry; onToggle: (id: string) => void }) {
  useTranslation();
  const summaryText = asText(entry.summary);
  return (
    <div className="group">
      <button
        type="button"
        onClick={() => onToggle(entry.id)}
        className={`w-full text-left flex items-start gap-1 py-0.5 hover:bg-surface-container/40 rounded-cw-xs px-1 cursor-pointer ${LOG_COLORS[entry.type] ?? 'text-on-surface-variant'}`}
      >
        <span className="shrink-0 w-4 text-center">{LOG_ICONS[entry.type] ?? '·'}</span>
        <span className="shrink-0 text-on-surface-variant/50 text-caption tabular-nums">
          {new Date(entry.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}
        </span>
        <span className="flex-1 truncate" title={summaryText}>{summaryText}</span>
        {entry.detail && (
          <span className="text-on-surface-variant/30 text-caption shrink-0">{entry.expanded ? '▾' : '▸'}</span>
        )}
      </button>
      {entry.expanded && entry.detail && (
        <div className="pl-5 pr-1 pb-1">
          <pre className="text-caption text-on-surface-variant/60 bg-surface-container rounded-cw-xs p-2 overflow-x-auto max-h-[200px] overflow-y-auto whitespace-pre-wrap">
            {JSON.stringify(entry.detail, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

const LogLine = memo(LogLineBase);

function AgentGroup({ group, onToggle, defaultOpen = false }: {
  group: { agent: string; entries: LogEntry[] };
  onToggle: (id: string) => void;
  defaultOpen?: boolean;
}) {
  useTranslation();
  const { agent, entries } = group;
  const [folded, setFolded] = useState(agent !== 'system' && !defaultOpen);
  const types = entries.reduce((acc, e) => { acc[e.type] = (acc[e.type] || 0) + 1; return acc; }, {} as Record<string, number>);
  const typeSummary = Object.entries(types).slice(0, 4).map(([t, n]) => `${n}x ${t}`).join(' ');

  return (
    <div className="mb-1">
      <button
        type="button"
        onClick={() => setFolded(!folded)}
        className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded-cw-xs hover:bg-surface-container/50 transition-colors cursor-pointer text-label-sm"
      >
        {folded ? <ChevronRight className="w-3 h-3 shrink-0" /> : <ChevronDown className="w-3 h-3 shrink-0" />}
        <span className="font-semibold text-on-surface">{asText(agent)}</span>
        <span className="text-on-surface-variant/50 ml-auto">{entries.length} {i18nT('admin_typeForge.k_bce2ef61')}</span>
        <span className="text-on-surface-variant/30 text-caption ml-1 truncate max-w-[120px]">{typeSummary}</span>
      </button>
      {!folded && (
        <div className="pl-4">
          {entries.map((e) => <LogLine key={e.id} entry={e} onToggle={onToggle} />)}
        </div>
      )}
    </div>
  );
}

export function LogPanel() {
  useTranslation();
  const logEntries = useAgentStore((s) => s.logEntries);
  const toggleExpand = useAgentStore((s) => s.toggleLogExpand);
  const clearLogs = useAgentStore((s) => s.clearLogs);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const [grouped, setGrouped] = useState(true);

  const lastId = logEntries.length ? logEntries[logEntries.length - 1].id : '';
  useEffect(() => {
    if (stickToBottom.current) {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
    }
  }, [lastId]);

  const groups = useMemo(() => (grouped ? buildGroups(logEntries) : null), [grouped, logEntries]);

  return (
    <div className="flex flex-col h-full" data-testid="log-panel">
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-outline-variant/20 shrink-0">
        <span className="text-caption text-on-surface-variant font-mono">
          {logEntries.length} {i18nT('admin_typeForge.k_bce2ef61')}
        </span>
        <button
          type="button"
          onClick={() => setGrouped(!grouped)}
          className="text-caption text-on-surface-variant hover:text-on-surface cursor-pointer ml-auto"
        >
          {grouped ? i18nT('feat_agent.k_64edd632') : i18nT('feat_agent.k_97d8a6c0')}
        </button>
        <button
          type="button"
          onClick={() => {
            const text = logEntries
              .map((e) => `[${new Date(e.timestamp).toLocaleTimeString()}] ${e.agent}/${e.type}: ${e.summary}`)
              .join('\n');
            const blob = new Blob([text || i18nT('feat_chatforge.k_c6db2737')], { type: 'text/plain;charset=utf-8' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `pipeline_log_${Date.now()}.log`;
            a.click();
            URL.revokeObjectURL(a.href);
          }}
          className="text-caption text-on-surface-variant hover:text-on-surface cursor-pointer"
          title={i18nT('feat_agent.k_252fed94')}
        >
          {i18nT('admin_videoEditor.k_18889679')}
        </button>
        <button
          type="button"
          onClick={clearLogs}
          className="text-caption text-on-surface-variant hover:text-error cursor-pointer"
        >
          {i18nT('common.clear')}
        </button>
      </div>
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="flex-1 overflow-y-auto p-2 min-h-0 font-mono text-label-sm leading-relaxed"
      >
        {logEntries.length === 0 && (
          <div className="text-center py-8 text-on-surface-variant/40 text-label-sm">{i18nT('feat_agent.k_503de3fd')}</div>
        )}
        {grouped && groups
          ? groups.map((g, gi) => (
            <AgentGroup key={gi} group={g} onToggle={toggleExpand} defaultOpen={gi === groups.length - 1} />
          ))
          : logEntries.map((e) => <LogLine key={e.id} entry={e} onToggle={toggleExpand} />)}
      </div>
    </div>
  );
}
