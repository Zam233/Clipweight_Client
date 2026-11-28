import { useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { personaApi } from '@/services/api';
import { Button } from '@/components/ui';
import { toast } from '@/stores/toastStore';
import { ArrowLeft, Save } from 'lucide-react';

/** 手动人 Persona 创建：不调用 LLM，直接构造后端 PersonaManifest。 */
export function PersonaManualCreatePage({ initialId = 'my_persona' }: { initialId?: string } = {}) {
  useTranslation();
  const navigate = useNavigate();
  const [personaId, setPersonaId] = useState(initialId);
  const [name, setName] = useState('');
  const [tone, setTone] = useState('neutral');
  const [positioning, setPositioning] = useState('');
  const [domains, setDomains] = useState('');
  const [academic, setAcademic] = useState(0.3);
  const [slang, setSlang] = useState(0.1);
  const [maxSentence, setMaxSentence] = useState(30);
  const [shotMs, setShotMs] = useState('');
  const [cutProfile, setCutProfile] = useState('even_flow');
  const [minDuration, setMinDuration] = useState(30);
  const [forbiddenTopics, setForbiddenTopics] = useState('');
  const [animationStyles, setAnimationStyles] = useState('');
  const [subtitleEnabled, setSubtitleEnabled] = useState(true);
  const [palette, setPalette] = useState('#4F8CFF');
  const [animation, setAnimation] = useState('');
  const [bgm, setBgm] = useState('');
  const [loudness, setLoudness] = useState(-16);
  const [maxDuration, setMaxDuration] = useState(900);
  const [prompt, setPrompt] = useState('');
  const [visionPrompt, setVisionPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!personaId.trim() || !name.trim()) {
      setError(i18nT('persona.k_76844b73'));
      return;
    }
    setBusy(true); setError('');
    const manifest = {
      persona_id: personaId.trim(),
      persona_name: name.trim(),
      version: '1.0.0',
      parameter: {
        persona_id: personaId.trim(),
        version: '1.0.0',
        identity: {
          tone: tone.trim() || 'neutral',
          positioning: positioning.trim(),
          knowledge_domains: domains.split(',').map((s) => s.trim()).filter(Boolean),
        },
        language: {
          academic_density: academic,
          slang_ratio: slang,
          max_sentence_len: maxSentence,
        },
        rhythm: {
          cut_profile: cutProfile.trim() || 'even_flow',
          base_shot_duration_ms: shotMs.trim() ? Number(shotMs) : null,
          cut_density_tier: 'medium',
        },
        visual: {
          palette: 'custom',
          primary_color: palette,
          animation_style: animation.trim(),
          animation_styles: animationStyles.trim() ? { default: animationStyles.trim() } : undefined,
        },
        audio: {
          bgm_slots: bgm.trim() ? { default: [bgm.trim()] } : {},
          target_loudness_lufs: loudness,
          subtitle_enabled: subtitleEnabled,
        },
        constraints: {
          max_duration_sec: maxDuration,
          min_duration_sec: minDuration,
          forbidden_topics: forbiddenTopics.split(',').map((s) => s.trim()).filter(Boolean),
        },
      },
      prompt,
      vision_prompt: visionPrompt,
    };
    try {
      await personaApi.create(manifest as never);
      toast(i18nT('persona.k_893ad220'), 'success');
      navigate({ to: '/persona/$personaId', params: { personaId: personaId.trim() } });
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response?.status;
      setError(status === 409 ? i18nT('persona.k_ff3ebecb') : i18nT('persona.k_23f89fdc'));
    } finally { setBusy(false); }
  };

  return (
    <div className="h-full overflow-y-auto bg-surface">
      <div className="max-w-[900px] mx-auto px-8 py-8">
        <button onClick={() => navigate({ to: '/persona' })} className="flex items-center gap-1.5 text-label-sm text-on-surface-variant hover:text-primary mb-5 cursor-pointer">
          <ArrowLeft className="w-4 h-4" /> {i18nT('persona.k_74ec6717')} </button>
        <h1 className="text-title-lg font-semibold text-on-surface mb-1">{i18nT('persona.k_bf044b7c')}</h1>
        <p className="text-body-sm text-on-surface-variant mb-6">{i18nT('persona.k_3d486bfa')}</p>
        {error && <div className="mb-4 px-3 py-2 rounded-cw-sm bg-error/10 text-error text-label-sm">{error}</div>}
        <div className="grid md:grid-cols-2 gap-4">
          <Field label="Persona ID"><input value={personaId} onChange={(e) => setPersonaId(e.target.value)} className={inputCls} /></Field>
          <Field label={i18nT('projects.sortName')}><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_3e8f6d6a')}><input value={tone} onChange={(e) => setTone(e.target.value)} className={inputCls} placeholder="critical / warm_storyteller" /></Field>
          <Field label={i18nT('persona.k_84476c81')}><input value={positioning} onChange={(e) => setPositioning(e.target.value)} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_971e13ad')}><input value={domains} onChange={(e) => setDomains(e.target.value)} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_00eee09a')}><input type="color" value={palette} onChange={(e) => setPalette(e.target.value)} className="h-9 w-full bg-surface rounded-cw-xs border border-outline-variant/30 cursor-pointer" /></Field>
          <Field label={i18nT('persona.k_9afa58c3')}><input type="number" min={0} max={1} step={0.05} value={academic} onChange={(e) => setAcademic(Number(e.target.value))} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_c2fd5d53')}><input type="number" min={0} max={1} step={0.05} value={slang} onChange={(e) => setSlang(Number(e.target.value))} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_4aa1ad46')}><input type="number" min={1} value={maxSentence} onChange={(e) => setMaxSentence(Number(e.target.value))} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_59ea61e5')}><input value={shotMs} onChange={(e) => setShotMs(e.target.value)} className={inputCls} placeholder={i18nT('persona.k_14dcf6fe')} /></Field>
          <Field label={i18nT('persona.k_b049b511')}><input value={cutProfile} onChange={(e) => setCutProfile(e.target.value)} className={inputCls} placeholder="even_flow / surge" /></Field>
          <Field label={i18nT('persona.k_f73c3d57')}><input type="number" min={0} value={minDuration} onChange={(e) => setMinDuration(Number(e.target.value))} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_18d38591')}><input value={animation} onChange={(e) => setAnimation(e.target.value)} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_1464861d')}><input value={animationStyles} onChange={(e) => setAnimationStyles(e.target.value)} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_5763f47b')}><input value={bgm} onChange={(e) => setBgm(e.target.value)} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_7fabea45')}><input type="number" min={-30} max={-10} value={loudness} onChange={(e) => setLoudness(Number(e.target.value))} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_52e9ce4b')}><input type="number" min={1} value={maxDuration} onChange={(e) => setMaxDuration(Number(e.target.value))} className={inputCls} /></Field>
          <Field label={i18nT('persona.k_fd2e4161')}><input value={forbiddenTopics} onChange={(e) => setForbiddenTopics(e.target.value)} className={inputCls} /></Field>
        </div>
        <label className="flex items-center gap-2 mb-3 text-label-sm text-on-surface-variant">
          <input type="checkbox" checked={subtitleEnabled} onChange={(e) => setSubtitleEnabled(e.target.checked)} /> {i18nT('persona.k_deab69af')} </label>
        <Field label={i18nT('persona.k_ff43a7f4')}><textarea rows={7} value={prompt} onChange={(e) => setPrompt(e.target.value)} className={`${inputCls} resize-y`} /></Field>
        <Field label={i18nT('persona.k_1e6cf17d')}><textarea rows={4} value={visionPrompt} onChange={(e) => setVisionPrompt(e.target.value)} className={`${inputCls} resize-y`} /></Field>
        <Button onClick={save} disabled={busy} className="mt-4"><Save className="w-4 h-4" /> {busy ? i18nT('persona.k_1680b04b') : i18nT('persona.k_f7e00aed')}</Button>
      </div>
    </div>
  );
}

const inputCls = 'w-full bg-surface-container rounded-cw-sm px-3 py-2 text-body-sm text-on-surface outline-none border border-outline-variant/30 focus:border-primary';
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  useTranslation();
  return <label className="block mb-3"><span className="block text-label-sm text-on-surface-variant mb-1.5">{label}</span>{children}</label>;
}
