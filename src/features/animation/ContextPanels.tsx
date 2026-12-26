import type { AnimationCall, AnimationContext } from './contextApi';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { AnimationBriefCard } from './BriefAndStyle';
import { asText, textList } from '@/lib/render';

export function ContextInspector({ ctx }: { ctx: AnimationContext | null }) {
  useTranslation();
  if (!ctx) return <div style={{ opacity: 0.6, fontSize: 12 }}>{i18nT('feat_animation.k_428adcbe')}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
      <AnimationBriefCard ctx={ctx} />
      <div><b>{i18nT('feat_animation.k_a4ce420c')}</b><pre style={{ whiteSpace: 'pre-wrap', opacity: 0.8 }}>{JSON.stringify(ctx.blackboard.style ?? {}, null, 2)}</pre></div>
      <div><b>{i18nT('feat_animation.k_96d95015')}</b><div style={{ opacity: 0.8 }}>{ctx.history_summary || i18nT('feat_animation.k_c4961004')}</div></div>
      <div><b>do_not_repeat</b><pre style={{ whiteSpace: 'pre-wrap', opacity: 0.8 }}>{JSON.stringify(ctx.blackboard.do_not_repeat ?? [], null, 2)}</pre></div>
    </div>
  );
}

export function BlackboardPanel({ ctx }: { ctx: AnimationContext | null }) {
  useTranslation();
  if (!ctx) return <div style={{ opacity: 0.6, fontSize: 12 }}>{i18nT('feat_animation.k_44730931')}</div>;
  return (
    <div style={{ fontSize: 12 }}>
      <div>version: {ctx.version}</div>
      <div>shots: {Array.isArray((ctx.blackboard as { shots?: unknown[] }).shots) ? (ctx.blackboard as { shots: unknown[] }).shots.length : 0}</div>
      <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 280, overflow: 'auto', opacity: 0.8 }}>{JSON.stringify(ctx.blackboard, null, 2)}</pre>
    </div>
  );
}

export function CallDetailDrawer({ call, onClose }: { call: AnimationCall | null; onClose: () => void }) {
  useTranslation();
  if (!call) return null;
  return (
    <div style={{ position: 'fixed', right: 16, bottom: 16, width: 360, maxHeight: '60vh', overflow: 'auto', background: '#111827', color: '#fff', border: '1px solid rgba(255,255,255,.2)', borderRadius: 8, padding: 12, zIndex: 50, fontSize: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{call.name}</b><button onClick={onClose}>×</button></div>
      <div style={{ opacity: 0.7 }}>{call.kind} · {call.status} · {call.duration_ms ?? 0}ms</div>
      <div style={{ marginTop: 6 }}>{call.input_summary}</div>
      <div style={{ marginTop: 6 }}>{call.output_summary}</div>
      {call.artifact_ref ? <div style={{ marginTop: 6, opacity: 0.7 }}>artifact: {call.artifact_ref}</div> : null}
      {call.error ? <div style={{ marginTop: 6, color: '#f87171' }}>{call.error}</div> : null}
    </div>
  );
}

function findingLines(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        return asText(rec.observation ?? rec.message ?? rec.detail ?? rec);
      }
      return asText(item);
    })
    .filter((line) => line !== '');
}

export function QAReportPanel({ ctx }: { ctx: AnimationContext | null }) {
  useTranslation();
  const shots = Array.isArray((ctx?.blackboard as { shots?: unknown[] } | undefined)?.shots)
    ? ((ctx?.blackboard as { shots: Array<Record<string, unknown>> }).shots) : [];
  if (!shots.length) return <div style={{ opacity: 0.6, fontSize: 12 }}>{i18nT('feat_animation.k_1cf5b2ed')}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
      {shots.map((s, i) => {
        const qa = (s.last_qa as {
          ok?: boolean;
          errors?: unknown;
          text_issues?: unknown;
          motion_issues?: unknown;
          visual_status?: unknown;
          evidence_status?: unknown;
          degraded_reasons?: unknown;
          findings?: unknown;
          checked_frames?: unknown;
        } | undefined) ?? {};
        const visualStatus = asText(qa.visual_status).trim().toLowerCase();
        const failed = qa.ok === false || visualStatus === 'failed' || visualStatus === 'blocked';
        const degraded = !failed && visualStatus === 'degraded';
        const statusLabel = failed ? 'qa_failed' : degraded ? 'visual_degraded' : 'passed';
        const statusColor = failed ? '#dc2626' : degraded ? '#d97706' : '#16a34a';
        const issues = [
          ...textList(qa.text_issues),
          ...textList(qa.motion_issues),
          ...textList(qa.errors),
        ];
        const reasons = textList(qa.degraded_reasons);
        const findings = findingLines(qa.findings);
        const evidence = asText(qa.evidence_status);
        const frames = asText(qa.checked_frames);
        return (
          <div key={i} style={{ border: '1px solid rgba(255,255,255,.12)', borderRadius: 6, padding: 6 }}>
            <div>
              <b>shot {asText(s.index ?? i + 1)}</b>
              {' · '}
              <span style={{ color: statusColor }}>{statusLabel}</span>
              {visualStatus ? <span style={{ opacity: 0.7 }}>{` · visual:${visualStatus}`}</span> : null}
              {evidence ? <span style={{ opacity: 0.7 }}>{` · evidence:${evidence}`}</span> : null}
              {frames ? <span style={{ opacity: 0.7 }}>{` · frames:${frames}`}</span> : null}
            </div>
            {issues.map((x, j) => <div key={`issue-${j}`} style={{ color: '#fbbf24' }}>{x}</div>)}
            {reasons.map((x, j) => <div key={`reason-${j}`} style={{ color: '#d97706' }}>{x}</div>)}
            {findings.map((x, j) => <div key={`finding-${j}`} style={{ color: '#f87171' }}>{x}</div>)}
          </div>
        );
      })}
    </div>
  );
}
