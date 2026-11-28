import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { AnimationActivityFeed } from './AnimationActivityFeed';
import { BlackboardPanel, CallDetailDrawer, ContextInspector, QAReportPanel } from './ContextPanels';
import { getAnimationContext, type AnimationCall, type AnimationContext } from './contextApi';
import { useTaskStore } from '@/stores/taskStore';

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
    .map((e) => ({
      call_id: `evt_${e.seq}`,
      kind: ((e.detail as Record<string, unknown>).kind === 'skill' ? 'skill' : 'tool') as 'tool' | 'skill',
      name: String((e.detail as Record<string, unknown>).tool ?? 'generate_mg'),
      status: String((e.detail as Record<string, unknown>).status ?? 'success'),
      output_summary: e.message,
      error: Array.isArray((e.detail as Record<string, unknown>).qa_errors)
        ? ((e.detail as Record<string, unknown>).qa_errors as unknown[]).join('; ')
        : '',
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
