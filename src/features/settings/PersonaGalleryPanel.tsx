import { memo, useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { personaApi } from '@/services/api';
import { Button, Badge } from '@/components/ui';
import type { Persona } from '@/types/persona';
import { asText, textList } from '@/lib/render';
import {
  Plus, Sparkles, Layers, BookOpen,
  Timer, ChevronRight, Dna, Copy, Download, Upload, SlidersHorizontal,
} from 'lucide-react';

/** Demo personas (offline fallback) — rich parameter data for visualization. */
const DEMO_PERSONAS: Persona[] = [
  {
    persona_id: 'zamu_knowledge', get persona_name() { return i18nT('settingsPanels.k_30adc647'); }, version: '2.3.1',
    parameter: {
      identity: { persona_id: 'zamu_knowledge', get persona_name() { return i18nT('settingsPanels.k_30adc647'); }, version: '2.3.1', tone: 'critical', get positioning() { return i18nT('settingsPanels.k_32b2951e'); }, knowledge_domains: ['数字文化', '科技哲学', '媒介批评'] },
      language: { max_sentence_length: 22, sentence_variance_target: 0.7, academic_density: 0.65, slang_ratio: 0.2 },
      rhythm: { cut_density_tier: 'medium', base_shot_duration_sec: 8, pause_frequency: 0.4 },
      visual: { color_palette: { primary: '#1a1a2e', accent: '#e94560' }, get animation_style() { return i18nT('settingsPanels.k_65b15b94'); }, transition_weights: { hard_cut: 0.7, fade: 0.3 } },
      audio: { loudness_target_lufs: -16, bgm_slots: ['环境铺垫'] },
      constraints: { max_duration_sec: 900, source_citation_required: true },
    },
  },
  {
    persona_id: 'hexue_digital', get persona_name() { return i18nT('settingsPanels.k_9934f0e0'); }, version: '1.8.0',
    parameter: {
      identity: { persona_id: 'hexue_digital', get persona_name() { return i18nT('settingsPanels.k_9934f0e0'); }, version: '1.8.0', tone: 'creative', get positioning() { return i18nT('settingsPanels.k_a6519fda'); }, knowledge_domains: ['消费电子', '摄影摄像', '极客文化'] },
      language: { max_sentence_length: 18, sentence_variance_target: 0.8, academic_density: 0.3, slang_ratio: 0.35 },
      rhythm: { cut_density_tier: 'high', base_shot_duration_sec: 4, pause_frequency: 0.25 },
      visual: { color_palette: { primary: '#0f0f1a', accent: '#00d4ff' }, get animation_style() { return i18nT('settingsPanels.k_c06116aa'); }, transition_weights: { dissolve: 0.6, slide: 0.4 } },
      audio: { loudness_target_lufs: -14, bgm_slots: ['情绪引导'] },
      constraints: { max_duration_sec: 720 },
    },
  },
  {
    persona_id: 'vlog_daily', get persona_name() { return i18nT('settingsPanels.k_498533b1'); }, version: '1.0.2',
    parameter: {
      identity: { persona_id: 'vlog_daily', get persona_name() { return i18nT('settingsPanels.k_498533b1'); }, version: '1.0.2', tone: 'warm_storyteller', get positioning() { return i18nT('settingsPanels.k_b52c09b5'); }, knowledge_domains: ['生活方式', '旅行', '美食'] },
      language: { max_sentence_length: 25, sentence_variance_target: 0.6, academic_density: 0.1, slang_ratio: 0.4 },
      rhythm: { cut_density_tier: 'low', base_shot_duration_sec: 10, pause_frequency: 0.5 },
      visual: { color_palette: { primary: '#2d2418', accent: '#f59e0b' }, get animation_style() { return i18nT('settingsPanels.k_aea3e77f'); }, transition_weights: { fade: 0.8 } },
      audio: { loudness_target_lufs: -18, bgm_slots: ['情绪引导'] },
      constraints: { max_duration_sec: 600 },
    },
  },
];

const TONE_COLORS: Record<string, string> = {
  critical: '#e94560', creative: '#00d4ff', warm_storyteller: '#f59e0b',
  tech_enthusiast: '#4F8CFF', industrial: '#A855F7',
};

/**
 * PersonaGalleryPanel — 人格库的**唯一实现**（画廊 + 全部人格操作）。
 *
 * 为什么抽出来：首页「人格」tab 曾经另写一套简化卡片（只有名字 + tone），
 * 与 `/persona` 的画廊是两份实现、两种能力——用户在首页看到的人格点不出参数、
 * 不能导入导出。现在两个入口复用同一份组件，能力与数据必然一致。
 *
 * `onPick` 非空时，卡片点击变为「选中该人格」（首页创作表单需要这个语义）；
 * 为空时点击进入人格详情页（独立页语义）。
 */
export function PersonaGalleryPanel({ onPick }: { onPick?: (personaId: string) => void } = {}) {
  useTranslation();
  const navigate = useNavigate();
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [loading, setLoading] = useState(true);
  const [dataMode, setDataMode] = useState<'live' | 'demo'>('demo');
  const [importInput, setImportInput] = useState(false);
  const [importText, setImportText] = useState('');
  const [notice, setNotice] = useState('');

  const loadList = async () => {
    try {
      const list = await personaApi.list();
      setDataMode('live');
      setPersonas(Array.isArray(list) ? list : []);
    } catch {
      setPersonas(DEMO_PERSONAS);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!alive) return;
      await loadList();
    })();
    return () => { alive = false; };
  }, []);

  // P10: 导入 Persona（JSON）
  const handleImport = async () => {
    try {
      const parsed = JSON.parse(importText);
      const payload = parsed.persona ?? parsed;
      await personaApi.importPersona(payload as Record<string, unknown>);
      setImportInput(false);
      setImportText('');
      setNotice('');
      await loadList();
    } catch {
      setImportInput(true);
      setImportText(i18nT('settingsPanels.k_c8faff3a'));
    }
  };

  // P10: 导出 Persona
  const handleExport = async (p: Persona) => {
    try {
      const data = await personaApi.export(p.persona_id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${p.persona_id}.persona.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { /* 后端离线 */ }
  };

  // P10: 复制 Persona
  const handleDuplicate = async (p: Persona) => {
    try {
      await personaApi.duplicate(p.persona_id);
      await loadList();
    } catch { /* 后端离线 */ }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <p className="font-mono text-label-sm tracking-[0.3em] text-primary uppercase mb-1.5">Persona System</p>
          <h1 className="font-display text-[34px] font-bold text-on-surface leading-tight">{i18nT('settingsPanels.k_8a8980ee')}</h1>
          <p className="text-body text-on-surface-variant mt-1.5 max-w-[520px]">
            {i18nT('settingsPanels.k_4023112f')} </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Badge variant={dataMode === 'live' ? 'success' : 'default'}>
            {dataMode === 'live' ? i18nT('home.liveBadge') : i18nT('home.demoBadge')}
          </Badge>
          <Button variant="outline" onClick={() => setImportInput((v) => !v)}>
            <Upload className="w-4 h-4" /> {i18nT('settingsPanels.k_60e2bcad')} </Button>
          <Button variant="outline" onClick={() => {
            const id = `manual_${Date.now().toString(36)}`;
            navigate({ to: '/persona/$personaId', params: { personaId: id }, search: { create: '1' } as never });
          }}>
            <SlidersHorizontal className="w-4 h-4" /> {i18nT('settingsPanels.k_a597476d')} </Button>
          <Button onClick={() => navigate({ to: '/persona/forge' })}>
            <Sparkles className="w-4 h-4" /> {i18nT('create.personaCreate')} </Button>
        </div>
      </div>

      {/* P10: 内联导入输入 */}
      {importInput && (
        <div className="flex items-center gap-2">
          <input
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={i18nT('settingsPanels.k_aa2fa667')}
            className="flex-1 bg-surface-container rounded-cw-sm px-3 py-2 text-label-sm font-mono text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary"
          />
          <Button size="sm" onClick={handleImport}>{i18nT('settingsPanels.k_60e2bcad')}</Button>
          <Button size="sm" variant="outline" onClick={() => setImportInput(false)}>{i18nT('common.cancel')}</Button>
        </div>
      )}

      {notice && (
        <div className="bg-error/10 border border-error/30 rounded-cw-sm px-3.5 py-2">
          <span className="font-mono text-caption text-error">{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-64 bg-surface-container rounded-cw-md animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {personas.length === 0 && dataMode === 'live' && (
            <div className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-6 text-center">
              <Layers className="w-8 h-8 text-on-surface-variant/40 mx-auto mb-2" />
              <p className="text-body-sm text-on-surface font-medium">{i18nT('settingsPanels.k_f7c53c9d')}</p>
              <p className="text-label-sm text-on-surface-variant mt-1 mb-4">
                {i18nT('settingsPanels.k_59d2c988')} </p>
              <Button size="sm" onClick={() => navigate({ to: '/persona/forge' })}>
                <Sparkles className="w-3.5 h-3.5" /> {i18nT('create.personaCreate')} </Button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {personas.map((p) => (
              <PersonaCard key={p.persona_id} persona={p}
                onOpen={() => {
                  if (onPick) { onPick(p.persona_id); return; }
                  navigate({ to: '/persona/$personaId', params: { personaId: p.persona_id } });
                }}
                onDuplicate={handleDuplicate}
                onExport={handleExport} />
            ))}
            {/* create tile */}
            <button
              onClick={() => navigate({ to: '/persona/forge' })}
              className="group min-h-[280px] rounded-cw-md border-2 border-dashed border-outline-variant/40 hover:border-primary/60
                flex flex-col items-center justify-center gap-3 transition-all duration-short3 cursor-pointer
                hover:bg-primary/5 text-on-surface-variant hover:text-primary"
            >
              <span className="w-12 h-12 rounded-cw-full border border-current flex items-center justify-center group-hover:scale-110 transition-transform">
                <Plus className="w-5 h-5" />
              </span>
              <span className="text-body-sm font-medium">{i18nT('settingsPanels.k_3d2b6d4c')}</span>
              <span className="text-caption opacity-70">{i18nT('settingsPanels.k_9498d5f4')}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}

const PersonaCard = memo(function PersonaCardImpl({ persona, onOpen, onDuplicate, onExport }: {
  persona: Persona; onOpen: () => void;
  onDuplicate?: (p: Persona) => void; onExport?: (p: Persona) => void;
}) {
  useTranslation();
  // 参数层可能缺失：后端/夹具返回的人格不保证四层齐全（实测 `parameter.rhythm`
  // 为 undefined 时整个画廊会崩）。画廊是入口页，一条脏数据不应该让整页白屏——
  // 缺哪层就少显示哪块，而不是抛异常。
  const identity = persona.parameter?.identity ?? {};
  const language = persona.parameter?.language ?? {};
  const rhythm = persona.parameter?.rhythm ?? {};
  const tone = identity.tone;
  const accent = TONE_COLORS[tone ?? ''] ?? '#4F8CFF';
  // PL-11：知识域来自模型产物，运行时可能不是字符串数组——非数组按空处理，
  // 元素对象取 name/label/title（textList），直进 JSX 会整卡片白屏。
  const domains = textList(identity.knowledge_domains);

  // Build a small "rhythm fingerprint" bar series from cut density
  const densityMap: Record<string, number[]> = {
    low: [8, 6, 9, 7, 8, 6, 9, 7],
    medium: [6, 4, 7, 3, 6, 4, 7, 5],
    high: [3, 2, 4, 2, 3, 2, 4, 2],
    extreme: [2, 1, 2, 1, 2, 1, 2, 1],
  };
  const bars = densityMap[rhythm.cut_density_tier ?? 'medium'] ?? densityMap.medium;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}
      className="group text-left bg-surface-container border border-outline-variant/30 rounded-cw-md overflow-hidden
        hover:border-primary/50 hover:-translate-y-1 hover:shadow-xl hover:shadow-primary/10
        transition-all duration-medium2 cursor-pointer"
    >
      {/* identity band */}
      <div className="relative px-4 pt-4 pb-3" style={{ background: `linear-gradient(135deg, ${accent}14, transparent 60%)` }}>
        <span className="absolute top-0 left-0 w-full h-[3px]" style={{ background: `linear-gradient(90deg, ${accent}, transparent)` }} />
        <div className="flex items-start justify-between">
          <div className="w-11 h-11 rounded-cw-md flex items-center justify-center shrink-0"
            style={{ background: `${accent}1F`, color: accent }}>
            <Dna className="w-5 h-5" />
          </div>
          <Badge variant="default" className="font-mono">v{asText(persona.version)}</Badge>
        </div>
        <h3 className="text-title-sm font-semibold text-on-surface mt-2.5 group-hover:text-primary transition-colors">
          {asText(persona.persona_name)}
        </h3>
        <p className="text-label-sm text-on-surface-variant mt-0.5">{asText(identity.positioning ?? tone) || i18nT('settingsPanels.k_55a04b58')}</p>
      </div>

      <div className="px-4 pb-4 space-y-3">
        {/* domains */}
        <div className="flex flex-wrap gap-1.5">
          {domains.slice(0, 3).map((d) => (
            <span key={d} className="px-2 py-0.5 rounded-cw-full text-caption bg-surface-container-high text-on-surface-variant border border-outline-variant/30">
              {d}
            </span>
          ))}
        </div>

        {/* rhythm fingerprint */}
        <div>
          <p className="flex items-center gap-1.5 text-caption text-on-surface-variant mb-1.5">
            <Timer className="w-3 h-3" /> {i18nT('settingsPanels.k_b8917183')} {asText(rhythm.cut_density_tier) || 'medium'}
          </p>
          <div className="flex items-end gap-1 h-8">
            {bars.map((b, i) => (
              <span key={i} className="flex-1 rounded-t-[2px] transition-all duration-short3 group-hover:opacity-100 opacity-70"
                style={{ height: `${(b / 9) * 100}%`, background: accent }} />
            ))}
          </div>
        </div>

        {/* parameter meters */}
        <div className="space-y-1.5">
          <Meter label={i18nT('settingsPanels.k_5700c0f6')} value={language.academic_density ?? 0.5} color={accent} />
          <Meter label={i18nT('settingsPanels.k_ff60cdf9')} value={language.slang_ratio ?? 0.3} color={accent} />
        </div>

        {/* layers */}
        <div className="flex items-center justify-between pt-2 border-t border-outline-variant/20">
          <span className="flex items-center gap-1.5 text-caption text-on-surface-variant">
            <Layers className="w-3 h-3" /> {i18nT('settingsPanels.k_ac6dd781')} <span className="opacity-50">·</span>
            <BookOpen className="w-3 h-3" /> {i18nT('settingsPanels.k_6448c231')} </span>
          <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {onDuplicate && (
              <button onClick={() => onDuplicate(persona)}
                className="p-1 rounded-cw-xs text-on-surface-variant/60 hover:text-primary transition-colors cursor-pointer"
                title={i18nT('settingsPanels.k_1abd239b')}>
                <Copy className="w-3.5 h-3.5" />
              </button>
            )}
            {onExport && (
              <button onClick={() => onExport(persona)}
                className="p-1 rounded-cw-xs text-on-surface-variant/60 hover:text-primary transition-colors cursor-pointer"
                title={i18nT('settingsPanels.k_96ff4e1f')}>
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
            <ChevronRight className="w-4 h-4 text-on-surface-variant group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
          </span>
        </div>
      </div>
    </div>
  );
});

function Meter({ label, value, color }: { label: string; value: number; color: string }) {
  useTranslation();
  return (
    <div className="flex items-center gap-2">
      <span className="text-caption text-on-surface-variant w-14 shrink-0">{label}</span>
      <div className="flex-1 h-1 bg-surface rounded-cw-full overflow-hidden">
        <div className="h-full rounded-cw-full" style={{ width: `${value * 100}%`, background: color }} />
      </div>
      <span className="text-caption font-mono text-on-surface-variant w-7 text-right">{Math.round(value * 100)}</span>
    </div>
  );
}
