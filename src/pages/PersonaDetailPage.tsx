import { useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useParams, useNavigate } from '@tanstack/react-router';
import { personaApi, voiceApi } from '@/services/api';
import { PersonaManualCreatePage } from './PersonaManualCreatePage';
import { StandardLayout } from '@/layouts/StandardLayout';
import { Button, Badge, Slider } from '@/components/ui';
import { asText } from '@/lib/render';
import type { Persona } from '@/types/persona';
import { buildUpdatePayload } from '@/types/persona';
import type { VoiceRecord } from '@/types/voice';
import {
  ArrowLeft, Save, SlidersHorizontal, FileText, Database, GitBranch,
  Fingerprint, MessageSquareText, Timer, Palette, Music, ShieldCheck, ExternalLink,
  Search, Pencil, Trash2,
} from 'lucide-react';

type Tab = 'params' | 'prompt' | 'knowledge' | 'versions';

const TABS: { id: Tab; label: string; icon: typeof SlidersHorizontal }[] = [
  { id: 'params', get label() { return i18nT('settingsPanels.k_ac6dd781'); }, icon: SlidersHorizontal },
  { id: 'prompt', label: 'Prompt', icon: FileText },
  { id: 'knowledge', get label() { return i18nT('persona.k_1dda51f9'); }, icon: Database },
  { id: 'versions', get label() { return i18nT('persona.k_c3b6cf61'); }, icon: GitBranch },
];

/**
 * PersonaDetailPage — edit a persona's four layers. The Parameter tab is a
 * visual form bound to the YAML-backed parameter layer.
 */
export function PersonaDetailPage() {
  useTranslation();
  const { personaId = '' } = useParams({ strict: false }) as { personaId?: string };
  const navigate = useNavigate();
  const [persona, setPersona] = useState<Persona | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<Tab>('params');
  const [prompt, setPrompt] = useState('');
  const [editing, setEditing] = useState(false);
  const editSnapshotRef = useRef<{ persona: Persona; prompt: string; visionPrompt: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [kbBusy, setKbBusy] = useState(false);
  const [kbStatus, setKbStatus] = useState('');
  const [voices, setVoices] = useState<VoiceRecord[]>([]);
  const [knowledge, setKnowledge] = useState<Awaited<ReturnType<typeof personaApi.getKnowledge>>>([]);
  const [kbListError, setKbListError] = useState('');
  const [ragBusy, setRagBusy] = useState(false);
  const [ragStatusText, setRagStatusText] = useState('');
  const [promptSaving, setPromptSaving] = useState(false);
  const [promptError, setPromptError] = useState('');
  const [visionPrompt, setVisionPrompt] = useState('');
  const [visionPromptSaving, setVisionPromptSaving] = useState(false);
  const [visionPromptError, setVisionPromptError] = useState('');
  // P10: 派生 — 基于当前人格 + 调整说明生成新人格
  const [deriveOpen, setDeriveOpen] = useState(false);
  const [deriveAdjust, setDeriveAdjust] = useState('');
  const [deriveName, setDeriveName] = useState('');
  const [deriveBusy, setDeriveBusy] = useState(false);
  const [deriveMsg, setDeriveMsg] = useState('');
  // P10: 知识库文档管理（删除 / 重命名）
  const [renamingId, setRenamingId] = useState('');
  const [renameTitle, setRenameTitle] = useState('');
  const [kbMutMsg, setKbMutMsg] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const p = await personaApi.get(personaId);
        if (alive) { setPersona(p); setPrompt(p.prompt ?? ''); }
      } catch {
        if (alive) setLoadError(i18nT('persona.k_42421950'));
      }
      // Prompt 与知识库走独立路由（GET /prompt、GET /knowledge）
      personaApi.getPrompt(personaId)
        .then((r) => { if (alive) setPrompt(r.prompt ?? ''); })
        .catch(() => {});
      personaApi.getVisionPrompt(personaId)
        .then((r) => { if (alive) setVisionPrompt(r.vision_prompt ?? ''); })
        .catch(() => {});
      personaApi.getKnowledge(personaId)
        .then((docs) => { if (alive) setKnowledge(docs); })
        .catch(() => { if (alive) setKbListError(i18nT('persona.k_5ad93bc6')); });
    })();
    voiceApi.list().then((v) => { if (alive) setVoices(v); }).catch(() => {});
    return () => { alive = false; };
  }, [personaId]);

  const savePrompt = async () => {
    setPromptSaving(true);
    setPromptError('');
    try {
      await personaApi.updatePrompt(personaId, prompt);
    } catch {
      setPromptError(i18nT('persona.k_d26f2dae'));
    }
    setPromptSaving(false);
  };

  const saveVisionPrompt = async () => {
    setVisionPromptSaving(true);
    setVisionPromptError('');
    try {
      await personaApi.updateVisionPrompt(personaId, visionPrompt);
    } catch {
      setVisionPromptError(i18nT('persona.k_8186d121'));
    }
    setVisionPromptSaving(false);
  };

  const runRag = async (op: 'index' | 'status' | 'delete') => {
    setRagBusy(true);
    setRagStatusText('');
    try {
      if (op === 'index') {
        const r = await personaApi.ragIndex(personaId);
        setRagStatusText(i18nT('persona.k_ece6d97a', { v0: r.total_chunks ?? 0, v1: r.total_docs ?? 0 }));
      } else if (op === 'status') {
        const r = await personaApi.ragStatus(personaId);
        setRagStatusText(i18nT('residual.ragIndexStatus', { v0: r.indexed ? i18nT('persona.k_cc763dcc') : i18nT('persona.k_040181d4'), v1: r.knowledge_doc_count }));
      } else {
        await personaApi.ragDelete(personaId);
        setRagStatusText(i18nT('persona.k_3902f475'));
      }
    } catch {
      setRagStatusText(i18nT('persona.k_256d07ca'));
    } finally {
      setRagBusy(false);
    }
  };

  const startEdit = () => {
    if (!persona) return;
    editSnapshotRef.current = { persona, prompt, visionPrompt };
    setEditing(true);
  };
  const cancelEdit = () => {
    const snap = editSnapshotRef.current;
    if (snap) {
      setPersona(snap.persona);
      setPrompt(snap.prompt);
      setVisionPrompt(snap.visionPrompt);
    }
    setEditing(false);
  };

  const save = async () => {
    if (!persona) return;
    setSaving(true);
    setSaveError('');
    try {
      // P0-05：PUT 是全量替换语义——先取原始 manifest，把 UI 未映射的后端专有字段
      // 原样并回请求体，避免一次保存把它们静默重置为默认值
      let raw: Record<string, unknown> = {};
      let revision: number | undefined;
      try {
        const meta = await personaApi.getRawWithRevision(persona.persona_id);
        raw = meta.data;
        revision = meta.revision;
      } catch {
        setSaveError(i18nT('persona.k_46de5772'));
        setSaving(false);
        return;
      }
      await personaApi.update(
        persona.persona_id,
        buildUpdatePayload({ ...persona, prompt }, raw),
        revision,
      );
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response?.status;
      setSaveError(status === 412 ? i18nT('persona.k_7c941dac') : i18nT('persona.k_9ffc41d3'));
    }
    setSaving(false);
  };

  const setParam = (updater: (p: Persona) => Persona) => {
    setPersona((prev) => (prev ? updater(prev) : prev));
  };

  const uploadKnowledge = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !persona) return;
    setKbBusy(true);
    setKbStatus('');
    try {
      const content = await file.text();
      // 后端 add_knowledge_doc 会自动触发向量化索引，无需额外调用 /rag/index
      await personaApi.addKnowledge(persona.persona_id, {
        title: file.name,
        content,
        source: 'upload',
      });
      setKbStatus(i18nT('persona.k_734dfaac', { v0: file.name }));
      personaApi.getKnowledge(persona.persona_id)
        .then((docs) => setKnowledge(docs))
        .catch(() => {});
    } catch {
      setKbStatus(i18nT('persona.k_5c2ed7b2'));
    } finally {
      setKbBusy(false);
    }
  };

  // P10: 删除知识库文档
  const deleteKnowledgeDoc = async (docId: string) => {
    if (!persona) return;
    setKbMutMsg('');
    try {
      await personaApi.deleteKnowledgeDoc(persona.persona_id, docId);
      personaApi.getKnowledge(persona.persona_id)
        .then((docs) => setKnowledge(docs))
        .catch(() => {});
      setKbMutMsg(i18nT('persona.k_15c4a687'));
    } catch {
      setKbMutMsg(i18nT('persona.k_099503b7'));
    }
  };

  // P10: 重命名知识库文档
  const renameKnowledgeDoc = async (docId: string) => {
    if (!persona || !renameTitle.trim()) return;
    setKbMutMsg('');
    try {
      await personaApi.updateKnowledgeDoc(persona.persona_id, docId, { title: renameTitle.trim() });
      personaApi.getKnowledge(persona.persona_id)
        .then((docs) => setKnowledge(docs))
        .catch(() => {});
      setRenamingId('');
      setRenameTitle('');
      setKbMutMsg(i18nT('persona.k_1e9a440a'));
    } catch {
      setKbMutMsg(i18nT('persona.k_2df0a60c'));
    }
  };

  // P10: 派生 — 基于当前人格 + 调整说明生成新人格
  const runDerive = async () => {
    if (!persona || !deriveAdjust.trim()) return;
    setDeriveBusy(true);
    setDeriveMsg('');
    try {
      const np = await personaApi.derive(
        persona.persona_id,
        deriveAdjust.trim(),
        undefined,
        deriveName.trim() || undefined,
      );
      setDeriveMsg(i18nT('persona.k_31cae703', { v0: np.persona_name, v1: np.persona_id }));
      setDeriveOpen(false);
      setDeriveAdjust('');
      setDeriveName('');
      navigate({ to: '/persona/$personaId', params: { personaId: np.persona_id } });
    } catch {
      setDeriveMsg(i18nT('persona.k_34a67897'));
    } finally {
      setDeriveBusy(false);
    }
  };

  // 手动创建也复用 /persona/{id} 页面：?create=1 时渲染创建表单。
  if (!persona && new URLSearchParams(window.location.search).get('create') === '1') {
    return <PersonaManualCreatePage initialId={personaId} />;
  }

  if (!persona) {
    return (
      <StandardLayout title={i18nT('persona.k_1fc15fc4')}>
        <div className="max-w-[900px]">
          {loadError ? (
            <div className="bg-error/10 border border-error/30 rounded-cw-md p-4 text-error text-body-sm">
              {loadError}
              <button onClick={() => window.location.reload()} className="ml-3 underline cursor-pointer">{i18nT('common.retry')}</button>
            </div>
          ) : <p className="text-on-surface-variant">{i18nT('common.loading')}</p>}
        </div>
      </StandardLayout>
    );
  }

  const P = persona.parameter;

  return (
    <StandardLayout title={persona.persona_name}>
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => navigate({ to: '/persona' })}
          className="flex items-center gap-1.5 text-label-sm text-on-surface-variant hover:text-primary transition-colors cursor-pointer">
          <ArrowLeft className="w-3.5 h-3.5" /> {i18nT('persona.k_74ec6717')} </button>
        <div className="ml-auto flex items-center gap-2">
          {!editing ? (
            <Button size="sm" onClick={startEdit}><Pencil className="w-3.5 h-3.5" /> {i18nT('persona.k_a7f814c0')}</Button>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={cancelEdit}>{i18nT('common.cancel')}</Button>
              <Button size="sm" onClick={save} disabled={saving}><Save className="w-3.5 h-3.5" /> {saving ? i18nT('settingsPanels.k_6644f061') : i18nT('common.save')}</Button>
            </>
          )}
        </div>
      </div>

      {/* P10: 派生入口 */}
      <div className="flex items-center gap-2 mb-5 max-w-[900px]">
        <Button size="sm" variant="outline" onClick={() => setDeriveOpen((v) => !v)} disabled={deriveBusy}>
          <GitBranch className="w-3.5 h-3.5" /> {i18nT('persona.k_a14af716')} </Button>
        {deriveMsg && <span className="text-label-sm text-on-surface-variant">{deriveMsg}</span>}
      </div>
      {deriveOpen && (
        <div className="max-w-[900px] bg-surface-container/60 border border-outline-variant/30 rounded-cw-md p-3 mb-6 space-y-2">
          <textarea
            value={deriveAdjust}
            onChange={(e) => setDeriveAdjust(e.target.value)}
            placeholder={i18nT('persona.k_5cde676a')}
            className="w-full bg-surface rounded-cw-sm px-3 py-2 text-label-sm text-on-surface outline-none
              border border-outline-variant/30 focus:border-primary resize-none"
            rows={2}
          />
          <div className="flex items-center gap-2">
            <input
              value={deriveName}
              onChange={(e) => setDeriveName(e.target.value)}
              placeholder={i18nT('persona.k_18dfe0e5')}
              className="flex-1 bg-surface rounded-cw-sm px-3 py-2 text-label-sm text-on-surface outline-none
                border border-outline-variant/30 focus:border-primary"
            />
            <Button size="sm" onClick={runDerive} disabled={deriveBusy || !deriveAdjust.trim()}>{i18nT('persona.k_5051a91a')}</Button>
            <Button size="sm" variant="outline" onClick={() => setDeriveOpen(false)}>{i18nT('common.cancel')}</Button>
          </div>
        </div>
      )}

      {/* tabs */}
      <div className="flex gap-1 border-b border-outline-variant/30 mb-6 max-w-[900px]">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-label-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer ${
              tab === id ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}>
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      <fieldset disabled={!editing} className="max-w-[900px] min-w-0">
        {tab === 'params' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Section icon={<Fingerprint className="w-4 h-4" />} title={i18nT('persona.k_a0c68be6')}>
              <TextField label={i18nT('persona.k_4ff0975e')} value={persona.persona_name}
                onChange={(v) => setParam((p) => ({ ...p, persona_name: v, parameter: { ...p.parameter, identity: { ...p.parameter.identity, persona_name: v } } }))} />
              <TextField label={i18nT('persona.k_84476c81')} value={P.identity.positioning ?? ''}
                onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, identity: { ...p.parameter.identity, positioning: v } } }))} />
              <TextField label={i18nT('persona.k_c3626d24')} value={P.identity.tone}
                onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, identity: { ...p.parameter.identity, tone: v } } }))} />
            </Section>

            <Section icon={<MessageSquareText className="w-4 h-4" />} title={i18nT('persona.k_b11ed835')}>
              <Slider label={i18nT('persona.k_e72e537c')} min={8} max={50} value={P.language.max_sentence_length ?? 25}
                onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, language: { ...p.parameter.language, max_sentence_length: v } } }))} />
              <Slider label={i18nT('settingsPanels.k_5700c0f6')} min={0} max={1} step={0.05} value={P.language.academic_density ?? 0.5}
                onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, language: { ...p.parameter.language, academic_density: v } } }))} />
              <Slider label={i18nT('persona.k_691d8bc9')} min={0} max={1} step={0.05} value={P.language.slang_ratio ?? 0.3}
                onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, language: { ...p.parameter.language, slang_ratio: v } } }))} />
            </Section>

            <Section icon={<Timer className="w-4 h-4" />} title={i18nT('persona.k_2638c1a9')}>
              <div>
                <label className="block text-label text-on-surface-variant mb-1.5">{i18nT('persona.k_2b34dc8e')}</label>
                <div className="flex gap-1.5">
                  {(['low', 'medium', 'high', 'extreme'] as const).map((tier) => (
                    <button key={tier}
                      onClick={() => setParam((p) => ({ ...p, parameter: { ...p.parameter, rhythm: { ...p.parameter.rhythm, cut_density_tier: tier } } }))}
                      className={`flex-1 px-2 py-1.5 rounded-cw-xs text-label-sm border transition-colors cursor-pointer ${
                        (P.rhythm.cut_density_tier ?? 'medium') === tier
                          ? 'border-primary bg-primary/10 text-primary' : 'border-outline-variant/40 text-on-surface-variant hover:text-on-surface'
                      }`}>
                      {{ low: i18nT('persona.k_b9ee259b'), medium: i18nT('persona.k_0869071c'), high: i18nT('persona.k_b096b3f5'), extreme: i18nT('persona.k_c34687da') }[tier]}
                    </button>
                  ))}
                </div>
              </div>
              <Slider label={i18nT('persona.k_63383a21')} min={1} max={20} value={P.rhythm.base_shot_duration_sec ?? 6}
                onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, rhythm: { ...p.parameter.rhythm, base_shot_duration_sec: v } } }))} />
            </Section>

            <Section icon={<Palette className="w-4 h-4" />} title={i18nT('persona.k_cd2c5bda')}>
              <TextField label={i18nT('persona.k_18d38591')} value={P.visual.animation_style ?? ''}
                onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, visual: { ...p.parameter.visual, animation_style: v } } }))} />
              <div className="flex gap-3">
                <ColorField label={i18nT('persona.k_00eee09a')} value={P.visual.color_palette?.primary ?? '#1a1a2e'}
                  onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, visual: { ...p.parameter.visual, color_palette: { ...p.parameter.visual.color_palette, primary: v } } } }))} />
                <ColorField label={i18nT('persona.k_6f67371e')} value={P.visual.color_palette?.accent ?? '#e94560'}
                  onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, visual: { ...p.parameter.visual, color_palette: { ...p.parameter.visual.color_palette, accent: v } } } }))} />
              </div>
            </Section>

            <Section icon={<Music className="w-4 h-4" />} title={i18nT('persona.k_668d6589')}>
              <Slider label={i18nT('persona.k_7fabea45')} min={-30} max={-10} value={P.audio.loudness_target_lufs ?? -16}
                onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, audio: { ...p.parameter.audio, loudness_target_lufs: v } } }))} />
              <div>
                <label className="block text-label text-on-surface-variant mb-1">{i18nT('persona.k_80a77da9')}</label>
                <div className="flex items-center gap-2">
                  <select
                    value={P.audio.voice_clone_model_id ?? ''}
                    onChange={(e) => setParam((p) => ({ ...p, parameter: { ...p.parameter, audio: { ...p.parameter.audio, voice_clone_model_id: e.target.value || null } } }))}
                    className="flex-1 bg-surface rounded-cw-xs px-2.5 py-1.5 text-body-sm text-on-surface
                      outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
                  >
                    <option value="">{i18nT('persona.k_4141a513')}</option>
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>{v.voice_name} ({v.provider})</option>
                    ))}
                  </select>
                  <button
                    onClick={() => navigate({ to: '/voice' })}
                    className="p-1.5 rounded-cw-xs text-on-surface-variant hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                    title={i18nT('persona.k_277b74f0')}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </Section>

            <Section icon={<ShieldCheck className="w-4 h-4" />} title={i18nT('persona.k_7b4801fc')}>
              <Slider label={i18nT('persona.k_4eb779e5')} min={60} max={3600} step={30} value={P.constraints.max_duration_sec ?? 900}
                onChange={(v) => setParam((p) => ({ ...p, parameter: { ...p.parameter, constraints: { ...p.parameter.constraints, max_duration_sec: v } } }))} />
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={P.constraints.source_citation_required ?? false}
                  onChange={(e) => setParam((p) => ({ ...p, parameter: { ...p.parameter, constraints: { ...p.parameter.constraints, source_citation_required: e.target.checked } } }))}
                  className="w-4 h-4 accent-primary" />
                <span className="text-label-sm text-on-surface">{i18nT('persona.k_175d3bdf')}</span>
              </label>
            </Section>
          </div>
        )}

        {tab === 'prompt' && (
          <div>
            <p className="text-label-sm text-on-surface-variant mb-2">{i18nT('persona.k_1a8a76fe')}</p>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={14}
              placeholder={i18nT('persona.k_59f69fde')}
              className="w-full bg-surface-container rounded-cw-md px-4 py-3 text-body-sm font-mono text-on-surface
                outline-none border border-outline-variant/30 focus:border-primary resize-y leading-relaxed" />
            <div className="mt-3 flex items-center gap-3">
              {promptError && <span className="text-caption text-error">{promptError}</span>}
              <Button variant="outline" size="sm" onClick={savePrompt} disabled={promptSaving}>
                <Save className="w-4 h-4" /> {promptSaving ? i18nT('settingsPanels.k_6644f061') : i18nT('persona.k_6e6f7794')}
              </Button>
              <span className="text-caption text-on-surface-variant/60">GET/PUT /api/persona/{personaId}/prompt</span>
            </div>

            <div className="h-px bg-outline-variant/30 my-6" />

            <p className="text-label-sm text-on-surface-variant mb-2">{i18nT('persona.k_3eb73ef7')}</p>
            <textarea value={visionPrompt} onChange={(e) => setVisionPrompt(e.target.value)} rows={8}
              placeholder={i18nT('persona.k_62322c58')}
              className="w-full bg-surface-container rounded-cw-md px-4 py-3 text-body-sm font-mono text-on-surface
                outline-none border border-outline-variant/30 focus:border-primary resize-y leading-relaxed" />
            <div className="mt-3 flex items-center gap-3">
              {visionPromptError && <span className="text-caption text-error">{visionPromptError}</span>}
              <Button variant="outline" size="sm" onClick={saveVisionPrompt} disabled={visionPromptSaving}>
                <Save className="w-4 h-4" /> {visionPromptSaving ? i18nT('settingsPanels.k_6644f061') : i18nT('persona.k_190713dc')}
              </Button>
              <span className="text-caption text-on-surface-variant/60">GET/PUT /api/persona/{personaId}/vision-prompt</span>
            </div>
          </div>
        )}

        {tab === 'knowledge' && (
          <div className="space-y-4">
            <div className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-5">
              <h4 className="text-body-sm font-medium text-on-surface mb-2">
                <Search className="w-3.5 h-3.5 inline mr-1.5" />{i18nT('persona.k_4fcf7ff1')} </h4>
              <p className="text-label-sm text-on-surface-variant mb-3">{i18nT('persona.k_f333d4fb')}</p>
              <RagSearch personaId={persona.persona_id} />
            </div>
            <div className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-5">
              <h4 className="text-body-sm font-medium text-on-surface mb-1">
                <Database className="w-3.5 h-3.5 inline mr-1.5" />{i18nT('persona.k_dd4627a4')} </h4>
              <p className="text-label-sm text-on-surface-variant mb-3">{i18nT('persona.k_d787e7ca')}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => runRag('index')} disabled={ragBusy}>{i18nT('persona.k_650e4ba5')}</Button>
                <Button size="sm" variant="outline" onClick={() => runRag('status')} disabled={ragBusy}>{i18nT('persona.k_4785148a')}</Button>
                <Button size="sm" variant="outline" onClick={() => runRag('delete')} disabled={ragBusy}>{i18nT('persona.k_b35a3521')}</Button>
              </div>
              {ragStatusText && <p className="text-caption text-on-surface-variant mt-2">{ragStatusText}</p>}
            </div>
            <div className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-5">
              <h4 className="text-body-sm font-medium text-on-surface mb-2">
                <FileText className="w-3.5 h-3.5 inline mr-1.5" />{i18nT('persona.k_e7a3a123')}{knowledge.length}）
              </h4>
              {knowledge.length === 0 ? (
                <p className="text-label-sm text-on-surface-variant/70">{kbListError || i18nT('persona.k_703b538d')}</p>
              ) : (
                <ul className="space-y-2">
                  {knowledge.map((doc) => (
                    <li key={doc.id} className="bg-surface rounded-cw-xs border border-outline-variant/20 px-3 py-2">
                      {renamingId === doc.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            value={renameTitle}
                            onChange={(e) => setRenameTitle(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') renameKnowledgeDoc(doc.id); if (e.key === 'Escape') { setRenamingId(''); setRenameTitle(''); } }}
                            placeholder={i18nT('persona.k_62aaaf31')}
                            className="flex-1 bg-surface-container rounded-cw-xs px-2 py-1 text-label-sm text-on-surface outline-none border border-outline-variant/30 focus:border-primary"
                          />
                          <Button size="sm" onClick={() => renameKnowledgeDoc(doc.id)}>{i18nT('common.save')}</Button>
                          <Button size="sm" variant="outline" onClick={() => { setRenamingId(''); setRenameTitle(''); }}>{i18nT('common.cancel')}</Button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="text-body-sm text-on-surface truncate">{doc.title || i18nT('persona.k_8f9548ea')}</p>
                            <p className="text-caption text-on-surface-variant/70 font-mono">
                              {doc.source || 'upload'}{doc.created_at ? ` · ${doc.created_at}` : ''}
                            </p>
                          </div>
                          <button
                            onClick={() => { setRenamingId(doc.id); setRenameTitle(doc.title ?? ''); }}
                            className="p-1 rounded-cw-xs text-on-surface-variant/60 hover:text-primary transition-colors cursor-pointer"
                            title={i18nT('persona.k_ed6dae5e')}>
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => deleteKnowledgeDoc(doc.id)}
                            className="p-1 rounded-cw-xs text-on-surface-variant/60 hover:text-error transition-colors cursor-pointer"
                            title={i18nT('persona.k_e7adbd57')}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {kbMutMsg && <p className="text-caption text-on-surface-variant mt-2">{kbMutMsg}</p>}
            </div>
            <div className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-5 text-center">
              <Database className="w-6 h-6 text-on-surface-variant/40 mx-auto mb-1.5" />
              <p className="text-label-sm text-on-surface-variant">{i18nT('persona.k_155a6563')}</p>
              <input ref={fileInputRef} type="file" accept=".md,.txt" className="hidden" onChange={uploadKnowledge} />
              <Button variant="outline" size="sm" className="mt-2" disabled={kbBusy}
                onClick={() => fileInputRef.current?.click()}>
                {kbBusy ? i18nT('persona.k_f549183f') : i18nT('persona.k_b013ba15')}
              </Button>
              {kbStatus && <p className="text-caption text-on-surface-variant mt-2">{kbStatus}</p>}
            </div>
          </div>
        )}

        {tab === 'versions' && (
          <div className="space-y-2">
            <div className="flex items-center gap-3 bg-surface-container border border-outline-variant/30 rounded-cw-sm px-4 py-3">
              <GitBranch className="w-4 h-4 text-primary shrink-0" />
              <span className="font-mono text-body-sm text-on-surface">v{persona.version}</span>
              <span className="text-caption text-on-surface-variant">{i18nT('persona.k_25e74dce')}</span>
              <span className="text-label-sm text-on-surface-variant flex-1 truncate">{i18nT('persona.k_46d040ce')}</span>
              <Badge variant="success">{i18nT('persona.k_25e74dce')}</Badge>
            </div>
            <p className="text-caption text-on-surface-variant/60 px-1 pt-1">{i18nT('persona.k_01c1abbf')}</p>
          </div>
        )}

        {editing && (
          <div className="mt-7 flex items-center justify-end gap-3">
            {saveError && <span className="text-caption text-error">{saveError}</span>}
            <Button onClick={save} disabled={saving}>
              <Save className="w-4 h-4" /> {saving ? i18nT('settingsPanels.k_6644f061') : i18nT('persona.k_c3af5fa6')}
            </Button>
          </div>
        )}
      </fieldset>
    </StandardLayout>
  );
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  useTranslation();
  return (
    <section className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4 space-y-3 self-start">
      <h3 className="flex items-center gap-2 text-on-surface-variant">{icon}<span className="text-title-sm font-medium text-on-surface">{title}</span></h3>
      {children}
    </section>
  );
}

function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  useTranslation();
  return (
    <div>
      <label className="block text-label text-on-surface-variant mb-1">{label}</label>
      <input value={value} onChange={(e) => onChange(e.target.value)}
        className="w-full bg-surface rounded-cw-xs px-2.5 py-1.5 text-body-sm text-on-surface outline-none border border-outline-variant/30 focus:border-primary" />
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  useTranslation();
  return (
    <div className="flex-1">
      <label className="block text-label text-on-surface-variant mb-1">{label}</label>
      <div className="flex items-center gap-2">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)}
          className="w-9 h-8 rounded-cw-xs border border-outline-variant/40 bg-transparent cursor-pointer" />
        <span className="font-mono text-label-sm text-on-surface-variant">{asText(value)}</span>
      </div>
    </div>
  );
}


function RagSearch({ personaId }: { personaId: string }) {
  useTranslation();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<{ text: string; score: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    setResults(null);
    try {
      const data = await personaApi.ragQuery(personaId, query.trim());
      setResults((data?.chunks ?? []).map((c) => ({ text: c.content ?? '', score: c.score ?? 0 })));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : i18nT('persona.k_34d083c9'));
    } finally { setLoading(false); }
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && search()}
          placeholder={i18nT('persona.k_a10d9fa2')} className="flex-1 bg-surface rounded-cw-xs px-2.5 py-1.5 text-body-sm text-on-surface
            outline-none border border-outline-variant/30 focus:border-primary placeholder:text-on-surface-variant/50" />
        <Button size="sm" onClick={search} disabled={loading || !query.trim()}>{i18nT('persona.k_1c037676')}</Button>
      </div>
      {error && <p className="text-caption text-error">{error}</p>}
      {results && results.length === 0 && <p className="text-caption text-on-surface-variant">{i18nT('persona.k_5116b0e5')}</p>}
      {results && results.map((r, i) => (
        <div key={i} className="bg-surface rounded-cw-xs border border-outline-variant/20 p-2">
          <p className="text-label-sm text-on-surface leading-relaxed">{(r.text || '').slice(0, 300)}</p>
          <p className="text-caption text-on-surface-variant mt-0.5 font-mono">{i18nT('persona.k_1acc19d6')} {((r.score ?? 0) * 100).toFixed(0)}%</p>
        </div>
      ))}
    </div>
  );
}
