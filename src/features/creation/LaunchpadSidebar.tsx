import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight, ArrowUpRight, Bot, Check, ChevronDown, Clock, FileText,
  Layers, LayoutTemplate, ListChecks, Loader2, Mic, PackageCheck,
  PenLine, Plus, Wand2,
} from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import {
  EXPECTED_CONTRACT_VERSION,
  type BackendStatus,
  type HealthComponentChip,
} from '@/pages/useBackendHealth';
import { getApiClient } from '@/services/api';
import { cn, fmtDur } from '@/lib/utils';

export function LaunchpadSidebar({
  stepDone,
  captionCount,
  estDuration,
  dubSummary,
  typeSummary,
  launching,
  launchErr,
  backend,
  contractMismatch,
  contractVersion,
  healthComponents,
  onLaunch,
  onOpenBlank,
  onOpenTemplates,
}: {
  stepDone: { script: boolean; style: boolean; dub: boolean };
  captionCount: number;
  estDuration: number;
  dubSummary: string;
  typeSummary: string;
  launching: boolean;
  launchErr: string | null;
  backend: BackendStatus;
  contractMismatch: boolean;
  contractVersion?: string;
  healthComponents: HealthComponentChip[];
  onLaunch: () => void;
  onOpenBlank: () => void;
  onOpenTemplates: () => void;
}) {
  const { t } = useTranslation();
  const [workflowOpen, setWorkflowOpen] = useState(false);

  const hostLabel = (() => {
    try {
      const raw = getApiClient()?.defaults?.baseURL || '';
      return raw ? new URL(raw, window.location.origin).host : window.location.host;
    } catch {
      return t('common.unknown');
    }
  })();

  const hasWarnOrError = healthComponents.some((c) => c.tone === 'warn' || c.tone === 'error');

  const workflowSteps = [
    { icon: ListChecks, title: t('create.wf1Title'), desc: t('create.wf1Desc'), color: '#4F8CFF' },
    { icon: Bot, title: t('create.wf2Title'), desc: t('create.wf2Desc'), color: '#A855F7' },
    { icon: PenLine, title: t('create.wf3Title'), desc: t('create.wf3Desc'), color: '#FBBF24', highlight: true },
    { icon: PackageCheck, title: t('create.wf4Title'), desc: t('create.wf4Desc'), color: '#34D399' },
  ];

  return (
    <aside className="lg:sticky lg:top-6 space-y-4">
      {/* ── 主启动台（始终可见） ── */}
      <div className="rounded-cw-lg border border-outline-variant/30 bg-surface-container p-5 space-y-4 shadow-xl shadow-black/10 dark:shadow-black/30">
        <div className="flex items-center justify-between">
          <h2 className="text-title-sm font-semibold text-on-surface tracking-tight">
            {t('create.launchpadTitle')}
          </h2>
          <div className="flex items-center gap-1.5">
            {[
              { key: '01', done: stepDone.script },
              { key: '02', done: stepDone.style },
              { key: '03', done: stepDone.dub },
            ].map((s) => (
              <span
                key={s.key}
                className={cn(
                  'w-5 h-5 rounded-cw-xs flex items-center justify-center font-mono text-[10px] border',
                  s.done
                    ? 'bg-track-audio/15 border-track-audio/50 text-track-audio'
                    : 'bg-surface border-outline-variant/35 text-on-surface-variant/60',
                )}
              >
                {s.done ? <Check className="w-3 h-3" /> : s.key}
              </span>
            ))}
          </div>
        </div>

        {/* 实时摘要指标 */}
        <dl className="space-y-2 text-caption font-mono tabular-nums bg-surface/70 rounded-cw-md border border-outline-variant/20 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-on-surface-variant font-sans">
              <FileText className="w-3.5 h-3.5" />
              {t('create.step1Title')}
            </dt>
            <dd className="text-on-surface">
              {captionCount > 0 ? t('create.summaryCaptions', { count: captionCount }) : '—'}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-on-surface-variant font-sans">
              <Clock className="w-3.5 h-3.5" />
              {t('create.predictionDuration').replace(/[：:]\s*$/, '')}
            </dt>
            <dd className="text-on-surface">
              {t('create.summaryDuration', { duration: fmtDur(estDuration) })}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-on-surface-variant font-sans">
              <Mic className="w-3.5 h-3.5" />
              {t('create.step3Title')}
            </dt>
            <dd className="text-on-surface truncate max-w-[190px]" data-testid="launch-summary-dub">
              {dubSummary}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-on-surface-variant font-sans">
              <Layers className="w-3.5 h-3.5" />
              {t('create.step2Title')}
            </dt>
            <dd className="text-on-surface truncate max-w-[190px]" data-testid="launch-summary-type">
              {typeSummary}
            </dd>
          </div>
        </dl>

        {launchErr && (
          <div className="bg-error/10 border border-error/30 rounded-cw-sm px-3 py-2 text-label-sm text-error">
            {launchErr}
          </div>
        )}

        <div className="space-y-2">
          <Button size="lg" onClick={onLaunch} disabled={launching} className="w-full group">
            {launching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            {launching ? t('create.launchingBtn') : t('create.launchBtn')}
            <ArrowRight className="w-4 h-4 transition-transform duration-short3 group-hover:translate-x-0.5" />
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="outline" onClick={onOpenBlank} className="w-full">
              <Plus className="w-3.5 h-3.5" />
              {t('create.blankEditorBtn')}
            </Button>
            <Button size="sm" variant="ghost" onClick={onOpenTemplates} className="w-full text-on-surface-variant hover:text-primary">
              <LayoutTemplate className="w-3.5 h-3.5" />
              {t('create.fromTemplate')}
            </Button>
          </div>
        </div>
      </div>

      {/* ── 引擎就绪度检查卡 ── */}
      <div className="rounded-cw-md border border-outline-variant/25 bg-surface-container/75 p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-label font-medium text-on-surface-variant">{t('create.engineTitle')}</span>
          <span className="flex items-center gap-1.5 text-caption font-mono">
            <i
              className={cn(
                'w-2 h-2 rounded-full',
                backend === 'online'
                  ? 'bg-track-audio'
                  : backend === 'offline'
                    ? 'bg-error'
                    : 'bg-track-text animate-pulse',
              )}
            />
            <span
              className={cn(
                backend === 'online'
                  ? 'text-track-audio'
                  : backend === 'offline'
                    ? 'text-error'
                    : 'text-track-text',
              )}
            >
              {backend === 'online'
                ? t('create.engineConnected', { host: hostLabel })
                : backend === 'offline'
                  ? t('create.engineOfflineMode')
                  : t('common.checking')}
            </span>
          </span>
        </div>

        <p className="text-caption text-on-surface-variant/75 leading-relaxed">
          {backend === 'offline' ? t('create.engineOfflineDesc') : t('create.engineReadyDesc')}
        </p>

        {backend === 'online' && contractMismatch && (
          <p
            data-testid="health-contract-mismatch"
            role="status"
            className="rounded-cw-sm border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-caption text-warning"
          >
            {t('create.contractMismatch', {
              expected: EXPECTED_CONTRACT_VERSION,
              actual: contractVersion
                ? t('create.contractActual', { version: contractVersion })
                : t('create.contractLegacy'),
            })}
          </p>
        )}

        {backend === 'online' && healthComponents.length > 0 && (
          <div className="pt-1 flex flex-wrap gap-1.5" data-testid="health-components">
            {healthComponents.map((item) => (
              <span
                key={item.key}
                data-testid={`health-component-${item.key}`}
                title={`${item.label}: ${item.value}`}
                className={cn(
                  'inline-flex items-center gap-1 rounded-cw-full px-2 py-0.5 text-caption border',
                  item.tone === 'ok'
                    ? 'text-track-audio border-track-audio/30 bg-track-audio/10'
                    : item.tone === 'warn'
                      ? 'text-track-text border-track-text/30 bg-track-text/10'
                      : item.tone === 'error'
                        ? 'text-error border-error/30 bg-error/10'
                        : 'text-on-surface-variant border-outline-variant/30 bg-surface',
                )}
              >
                <i className="w-1.5 h-1.5 rounded-full bg-current" />
                {item.label}
                <span className="opacity-75">{item.valueLabel}</span>
              </span>
            ))}
          </div>
        )}

        {(backend === 'offline' || hasWarnOrError) && (
          <div className="pt-1 flex justify-end">
            <Link
              to={backend === 'offline' ? '/settings' : '/settings/providers'}
              preload="intent"
              className="inline-flex items-center gap-1 text-caption font-medium text-primary hover:underline"
            >
              {t('create.engineFixLink')}
              <ArrowUpRight className="w-3 h-3" />
            </Link>
          </div>
        )}
      </div>

      {/* ── 折叠式工作流说明（不再霸占黄金首屏） ── */}
      <div className="rounded-cw-md border border-outline-variant/20 bg-surface-container/50 overflow-hidden">
        <button
          type="button"
          onClick={() => setWorkflowOpen((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 text-caption font-medium text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
        >
          <span>{t('create.workflowTitle')}</span>
          <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', workflowOpen && 'rotate-180')} />
        </button>
        {workflowOpen && (
          <div className="px-4 pb-4 pt-1 space-y-3 border-t border-outline-variant/15">
            {workflowSteps.map((step, i) => (
              <div key={step.title} className="flex gap-3">
                <span
                  className="w-7 h-7 rounded-cw-sm flex items-center justify-center shrink-0 border"
                  style={{ background: `${step.color}18`, borderColor: `${step.color}55`, color: step.color }}
                >
                  <step.icon className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-caption font-semibold text-on-surface">
                    <span className="font-mono text-on-surface-variant/70">0{i + 1}</span>
                    <span>{step.title}</span>
                    {step.highlight && <Badge variant="warning">{t('create.wf3Badge')}</Badge>}
                  </p>
                  <p className="text-caption text-on-surface-variant/80 leading-relaxed">{step.desc}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
