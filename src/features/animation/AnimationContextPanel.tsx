import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { AnimationActivityFeed } from './AnimationActivityFeed';
import { BlackboardPanel, CallDetailDrawer, ContextInspector, QAReportPanel } from './ContextPanels';
import { getAnimationContext, type AnimationCall, type AnimationContext } from './contextApi';
import { asText } from '@/lib/render';
import { useTaskStore } from '@/stores/taskStore';

export function formatAnimationLiveCall(event: {
  seq: number;
  message: string;
  detail?: Record<string, unknown> | null;
}): AnimationCall {
  const detail = event.detail ?? {};
  const qaErrors = Array.isArray(detail.qa_errors)
    ? detail.qa_errors.map(asText).filter((s) => s !== '')
    : [];
  const visualReview =
    detail.visual_review && typeof detail.visual_review === 'object' && !Array.isArray(detail.visual_review)
      ? (detail.visual_review as Record<string, unknown>)
      : {};
  const visualStatus = asText(detail.visual_status ?? visualReview.status ?? '').trim().toLowerCase();
  const rawReasons = Array.isArray(detail.degraded_reasons)
    ? detail.degraded_reasons
    : Array.isArray(visualReview.degraded_reasons)
      ? visualReview.degraded_reasons
      : [];
  const reasons = rawReasons.map(asText).filter((s) => s !== '');
  const evidenceStatus = asText(detail.evidence_status ?? visualReview.evidence_status ?? '');
  const errors = [...qaErrors];
  if (visualStatus === 'failed' || visualStatus === 'blocked') {
    errors.push(`visual_review_${visualStatus}${reasons.length ? `: ${reasons.join(', ')}` : ''}`);
  } else if (visualStatus === 'degraded') {
    errors.push(`visual_review_degraded${reasons.length ? `: ${reasons.join(', ')}` : ''}`);
  }
  const summary = [asText(event.message)];
  if (visualStatus) summary.push(`visual:${visualStatus}`);
  if (evidenceStatus) summary.push(`evidence:${evidenceStatus}`);
  return {
    call_id: `evt_${event.seq}`,
    kind: (detail.kind === 'skill' ? 'skill' : 'tool') as 'tool' | 'skill',
    name: asText(detail.tool ?? 'generate_mg'),
    status: asText(detail.status ?? 'success'),
    output_summary: summary.filter((s) => s !== '').join(' · '),
    error: errors.join('; '),
  };
}

export function AnimationContextPanel({ sessionId, taskId }: { sessionId: string; taskId: string }) {
  useTranslation();
  const [ctx, setCtx] = useState<AnimationContext | null>(null);
  const [tab, setTab] = useState<'activity' | 'context' | 'blackboard' | 'quality'>('activity');
  const [selected, setSelected] = useState<AnimationCall | null>(null);
  const taskEvents = useTaskStore((s) => s.events);

  useEffect(() => {
    let alive = true;
    getAnimationContext(sessionId, taskId).then((v) => { if (alive) setCtx(v); }).catch(() => { if (alive) setCtx(null); });
    return () => { alive = false; };
  }, [sessionId, taskId]);

  const liveCalls: AnimationCall[] = taskEvents
    .filter((e) => (e.detail as Record<string, unknown> | undefined)?.agent === 'animation')
    .map((e) => formatAnimationLiveCall({
      seq: e.seq,
      message: e.message,
      detail: e.detail as Record<string, unknown> | undefined,
    }));
  const calls = [...(ctx?.calls ?? []), ...liveCalls];

  const tabStyle = (on: boolean) => ({ padding: '4px 10px', cursor: 'pointer', borderBottom: on ? '2px solid #38bdf8' : '2px solid transparent', opacity: on ? 1 : 0.6 });
  return (
    <div style={{ fontSize: 12 }}>
      <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
        <div style={tabStyle(tab === 'activity')} onClick={() => setTab('activity')}>{i18nT('feat_animation.k_b2548636')}</div>
        <div style={tabStyle(tab === 'context')} onClick={() => setTab('context')}>{i18nT('feat_animation.k_d9aa9fe0')}</div>
        <div style={tabStyle(tab === 'blackboard')} onClick={() => setTab('blackboard')}>{i18nT('feat_animation.k_381df175')}</div>
        <div style={tabStyle(tab === 'quality')} onClick={() => setTab('quality')}>QA</div>
      </div>
      {tab === 'activity' ? <div onClick={(e) => { const el = (e.target as HTMLElement).closest('[data-call]'); if (el) setSelected(calls.find((c) => c.call_id === el.getAttribute('data-call')) ?? null); }}><AnimationActivityFeed calls={calls} /></div> : null}
      {tab === 'context' ? <ContextInspector ctx={ctx} /> : null}
      {tab === 'blackboard' ? <BlackboardPanel ctx={ctx} /> : null}
      {tab === 'quality' ? <QAReportPanel ctx={ctx} /> : null}
      <CallDetailDrawer call={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
