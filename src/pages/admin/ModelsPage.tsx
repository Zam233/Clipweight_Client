import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ConsoleShell, ConsoleHeading, StatusPill } from './ConsoleShell';
import { getApiClient } from '@/services/api';
import { Button } from '@/components/ui';
import { Cpu, Play, Loader2, Database, Layers } from 'lucide-react';

interface TestResult { status: 'idle' | 'running' | 'ok' | 'fail'; latencyMs?: number; detail?: string; }

/**
 * ModelsPage — LLM / Embedding / Rerank connectivity & latency test console.
 */
export function ModelsPage() {
  useTranslation();
  const [llm, setLlm] = useState<TestResult>({ status: 'idle' });
  const [embed, setEmbed] = useState<TestResult>({ status: 'idle' });
  const [rerank, setRerank] = useState<TestResult>({ status: 'idle' });
  const [config, setConfig] = useState<Record<string, unknown> | null>(null);

  const runTest = async (
    endpoint: string,
    setter: (r: TestResult) => void,
    body?: Record<string, unknown>,
  ) => {
    setter({ status: 'running' });
    const t0 = performance.now();
    try {
      const { data } = await getApiClient().post(endpoint, body ?? { prompt: 'ping' });
      const latencyMs = Math.round(performance.now() - t0);
      setter({ status: 'ok', latencyMs, detail: summarize(data) });
    } catch (e: unknown) {
      const latencyMs = Math.round(performance.now() - t0);
      const msg = e instanceof Error ? e.message : 'request failed';
      setter({ status: 'fail', latencyMs, detail: msg });
    }
  };

  const loadConfig = async () => {
    try {
      const { data } = await getApiClient().get('/api/test/config');
      setConfig(data);
    } catch {
      // PL-12（审计 PRD §5D P3）：旧实现离线时塞入 qwen-max/bge-m3 等**假的**
      // 演示配置，与真实配置混在一起，用户会以为这些模型已经配好。
      // 现在只说明"读不到"，不伪造任何模型名。
      setConfig({
        note: i18nT('admin_models.k_babe58ec'),
        offline: true,
      });
    }
  };

  const MODELS = [
    { key: 'llm', label: i18nT('admin_models.k_2d2c9d89'), desc: i18nT('admin_models.k_fcac4d59'), icon: Cpu, endpoint: '/api/test/llm', state: llm, set: setLlm, color: '#4F8CFF', body: { prompt: i18nT('admin_models.k_fec8d0f6') } },
    { key: 'embed', label: 'Embedding', desc: i18nT('admin_models.k_4fb7ec1d'), icon: Database, endpoint: '/api/test/embed', state: embed, set: setEmbed, color: '#A855F7', body: { text: i18nT('admin_models.k_d271c0c7') } },
    { key: 'rerank', label: 'Rerank', desc: i18nT('admin_models.k_fc71e37b'), icon: Layers, endpoint: '/api/test/rerank', state: rerank, set: setRerank, color: '#34D399', body: { query: i18nT('admin_models.k_0b5d7ed5'), candidates: [i18nT('admin_models.k_b4c4f170'), i18nT('admin_models.k_7e7abec0'), i18nT('admin_models.k_820fdc53')] } },
  ];

  return (
    <ConsoleShell>
      <ConsoleHeading kicker="Diagnostics / Models" title={i18nT('nav.consoleModels')}
        desc={i18nT('admin_models.k_e8c7a1fe')} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        {MODELS.map((m) => (
          <div key={m.key}
            className="relative bg-surface-container border border-outline-variant/30 rounded-cw-md p-4 overflow-hidden
              hover:border-outline/60 transition-colors duration-short3 group">
            <span className="absolute top-0 left-0 w-full h-[3px]" style={{ background: `linear-gradient(90deg, ${m.color}, transparent)` }} />
            <div className="flex items-center justify-between mb-3">
              <span className="w-9 h-9 rounded-cw-sm flex items-center justify-center" style={{ background: `${m.color}1A`, color: m.color }}>
                <m.icon className="w-4.5 h-4.5" />
              </span>
              <StatusPill ok={m.state.status === 'ok'}
                label={m.state.status === 'ok' ? `${m.state.latencyMs}ms` : m.state.status === 'fail' ? 'FAIL' : m.state.status === 'running' ? 'TESTING' : 'IDLE'} />
            </div>
            <h3 className="text-body-sm font-semibold text-on-surface">{m.label}</h3>
            <p className="text-caption text-on-surface-variant mt-0.5 mb-3">{m.desc}</p>

            {m.state.detail && (
              <p className={`font-mono text-caption mb-3 truncate ${m.state.status === 'ok' ? 'text-track-audio' : 'text-error'}`}>
                {m.state.detail}
              </p>
            )}

            <Button size="sm" variant="outline" className="w-full"
              onClick={() => runTest(m.endpoint, m.set, m.body)} disabled={m.state.status === 'running'}>
              {m.state.status === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              {m.state.status === 'running' ? i18nT('admin_models.k_d02f3646') : i18nT('admin_models.k_0b5d7ed5')}
            </Button>
          </div>
        ))}
      </div>

      {/* config readout */}
      <div className="bg-surface-container border border-outline-variant/30 rounded-cw-md overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 bg-surface-container-high border-b border-outline-variant/20">
          <span className="font-mono text-label-sm text-on-surface-variant tracking-wider">MODEL_CONFIG</span>
          <Button size="sm" variant="ghost" onClick={loadConfig}>{i18nT('admin_models.k_911d440c')}</Button>
        </div>
        <pre className="px-4 py-3 font-mono text-caption text-on-surface-variant leading-relaxed overflow-x-auto">
          {config ? JSON.stringify(config, null, 2) : i18nT('admin_models.k_72dc5b71')}
        </pre>
      </div>
    </ConsoleShell>
  );
}

function summarize(data: unknown): string {
  if (data && typeof data === 'object') {
    const d = data as Record<string, unknown>;
    // P5：后端现在会告知「生效来源」——角色绑定 or settings 兜底，避免误读
    const via = d.effective === 'provider_source'
      ? i18nT('residual.modelSourceTag', { v0: String(d.source ?? '') || i18nT('admin_models.k_b3addb5e') })
      : (d.effective === 'settings' ? 'settings' : '');
    if (typeof d.model === 'string') {
      return [`model=${d.model}`, d.provider ? `provider=${d.provider}` : '', via]
        .filter(Boolean).join(' · ');
    }
    if (typeof d.status === 'string') return `status=${d.status}`;
  }
  return 'ok';
}
