import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from '@tanstack/react-router';
import { typeMakerApi, type TypeDefinition } from '@/services/api';
import { Button, Badge } from '@/components/ui';
import { toast } from '@/stores/toastStore';
import { ArrowLeft, Pencil, Save, Trash2, X } from 'lucide-react';

const SLOT_KEYS = ['genre','anti_patterns','lexicon','structure','material','edit','animation','audio','subtitle','quality'];

export function TypeDetailPage() {
  useTranslation();
  const { typeId = '' } = useParams({ strict: false }) as { typeId?: string };
  const navigate = useNavigate();
  const [definition, setDefinition] = useState<TypeDefinition | null>(null);
  const [draft, setDraft] = useState<TypeDefinition | null>(null);
  const [tab, setTab] = useState<'params'|'prompts'|'rules'|'json'>('params');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await typeMakerApi.get(typeId);
        if (alive) { setDefinition(data); setDraft(data); }
      } catch { if (alive) setError(i18nT('admin_typeDetail.k_2b4910c2')); }
    })();
    return () => { alive = false; };
  }, [typeId]);

  if (!definition) return <div className="p-8 text-on-surface-variant">{error || i18nT('common.loading')}</div>;
  const d = draft ?? definition;
  const builtin = Boolean((definition as TypeDefinition & { builtin?: boolean }).builtin);

  const save = async () => {
    if (!draft || busy) return;
    setBusy(true); setError('');
    try {
      const clean = { ...draft } as TypeDefinition & { _source_file?: string; builtin?: boolean };
      delete clean._source_file;
      delete clean.builtin;
      const v = await typeMakerApi.validate(clean);
      if (!v.ok) { setError((v.errors ?? []).map((e) => e.message).join('；') || i18nT('admin_typeDetail.k_2da7449d')); return; }
      await typeMakerApi.update(typeId, clean);
      setDefinition(draft); setEditing(false); toast(i18nT('admin_typeDetail.k_ff0ca823'), 'success');
    } catch { setError(i18nT('admin_typeDetail.k_5ed0c991')); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await typeMakerApi.remove(typeId);
      toast(i18nT('admin_typeDetail.k_f484bba2'), 'success');
      navigate({ to: '/settings/type-maker' });
    } catch { setError(i18nT('admin_typeDetail.k_516617f7')); setConfirmDelete(false); }
    finally { setBusy(false); }
  };

  return (
    <div className="h-full overflow-y-auto bg-surface">
      <div className="max-w-[1000px] mx-auto px-8 py-8">
        <div className="flex items-center gap-3 mb-5">
          <button onClick={() => navigate({ to: '/settings/type-maker' })} className="flex items-center gap-1.5 text-label-sm text-on-surface-variant hover:text-primary"><ArrowLeft className="w-4 h-4" /> {i18nT('admin_typeDetail.k_735460be')}</button>
          <div className="ml-auto flex gap-2">
            {!editing ? <Button size="sm" onClick={() => setEditing(true)} disabled={builtin} title={builtin ? i18nT('admin_typeDetail.k_bcb76a58') : ''}><Pencil className="w-3.5 h-3.5" /> {i18nT('persona.k_a7f814c0')}</Button> : <>
              <Button size="sm" variant="outline" onClick={() => { setDraft(definition); setEditing(false); }}><X className="w-3.5 h-3.5" /> {i18nT('common.cancel')}</Button>
              <Button size="sm" onClick={() => void save()} disabled={busy}><Save className="w-3.5 h-3.5" /> {i18nT('common.save')}</Button>
            </>}
            <Button size="sm" variant="outline" onClick={() => setConfirmDelete(true)} disabled={builtin} title={builtin ? i18nT('admin_typeDetail.k_b1926670') : ''}><Trash2 className="w-3.5 h-3.5" /> {i18nT('common.delete')}</Button>
          </div>
        </div>
        <div className="flex items-center gap-3 mb-1"><h1 className="text-title-lg font-semibold">{definition.name}</h1><Badge variant={builtin ? 'default' : 'success'}>{builtin ? i18nT('settingsPanels.k_09ceea76') : i18nT('settingsPanels.k_c493338e')}</Badge></div>
        <p className="font-mono text-caption text-on-surface-variant mb-1">{definition.id}</p>
        <p className="text-body-sm text-on-surface-variant mb-5">{definition.description || i18nT('settingsPanels.k_f142349b')}</p>
        {error && <div className="mb-4 rounded-cw-sm border border-error/30 bg-error/10 px-3 py-2 text-error text-label-sm">{error}</div>}
        {confirmDelete && <div className="mb-4 rounded-cw-md border border-error/30 bg-error/10 p-3 flex items-center gap-3"><span className="text-label-sm text-error">{i18nT('admin_typeDetail.k_44d8f2f6')}{definition.name}」？</span><Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>{i18nT('common.cancel')}</Button><Button size="sm" onClick={() => void remove()} disabled={busy}>{i18nT('admin_typeDetail.k_3c06abe1')}</Button></div>}
        <div className="flex gap-1 border-b border-outline-variant/25 mb-4">
          {(['params','prompts','rules','json'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 text-label-sm border-b-2 ${tab===t?'border-primary text-primary':'border-transparent text-on-surface-variant'}`}>{({params:i18nT('export.k_749d7652'),prompts:'Prompt',rules:i18nT('admin_typeDetail.k_ed904c68'),json:i18nT('admin_typeDetail.k_8a9c3624')} as Record<string,string>)[t]}</button>)}
        </div>
        <fieldset disabled={!editing} className="space-y-4">
          {tab === 'params' && <div className="grid md:grid-cols-2 gap-4">
            <Field label={i18nT('projects.sortName')}><input value={d.name} onChange={(e) => setDraft({...d, name:e.target.value})} className={inputCls} /></Field>
            <Field label={i18nT('admin_typeDetail.k_412f54dc')}><input value={d.description} onChange={(e) => setDraft({...d, description:e.target.value})} className={inputCls} /></Field>
            <Field label={i18nT('admin_typeDetail.k_1bd01835')}><input type="number" step={0.1} value={d.shot_params?.min_shot_sec ?? 1} onChange={(e) => setDraft({...d, shot_params:{...d.shot_params, min_shot_sec:Number(e.target.value)}})} className={inputCls} /></Field>
            <Field label={i18nT('admin_typeDetail.k_52323e16')}><input type="number" step={0.1} value={d.shot_params?.max_shot_sec ?? 4} onChange={(e) => setDraft({...d, shot_params:{...d.shot_params, max_shot_sec:Number(e.target.value)}})} className={inputCls} /></Field>
            <Field label={i18nT('admin_typeDetail.k_7fbe5cdf')}><input value={d.shot_params?.transition_type ?? 'cut'} onChange={(e) => setDraft({...d, shot_params:{...d.shot_params, transition_type:e.target.value}})} className={inputCls} /></Field>
            <Field label={i18nT('admin_typeDetail.k_37307d8c')}><input type="number" step={0.1} value={d.shot_params?.transition_duration_sec ?? 0.5} onChange={(e) => setDraft({...d, shot_params:{...d.shot_params, transition_duration_sec:Number(e.target.value)}})} className={inputCls} /></Field>
            <Field label={i18nT('admin_typeDetail.k_7836a339')}><input value={(d.tags ?? []).join(', ')} onChange={(e) => setDraft({...d, tags:e.target.value.split(',').map((x)=>x.trim()).filter(Boolean)})} className={inputCls} /></Field>
            <div className="md:col-span-2"><JsonField label="persona_mapping（JSON）" value={d.persona_mapping ?? {}} onChange={(v) => setDraft({...d, persona_mapping:v as TypeDefinition['persona_mapping']})} /></div>
            <div className="md:col-span-2"><JsonField label="post_process（JSON）" value={d.post_process ?? {}} onChange={(v) => setDraft({...d, post_process:v as Record<string, unknown>})} /></div>
          </div>}
          {tab === 'prompts' && <div className="space-y-3">{SLOT_KEYS.map((k) => <Field key={k} label={k}><textarea rows={3} value={d.prompts?.[k]?.text ?? ''} onChange={(e) => setDraft({...d, prompts:{...d.prompts, [k]:{...(d.prompts?.[k] ?? {}), text:e.target.value}}})} className={`${inputCls} resize-y`} /></Field>)}</div>}
          {tab === 'rules' && <div className="space-y-4">
            <JsonField label={i18nT('admin_typeDetail.k_5fec9823')} value={d.param_rules ?? []} onChange={(v) => setDraft({...d, param_rules:v as TypeDefinition['param_rules']})} />
            <JsonField label={i18nT('admin_typeDetail.k_7aaebbb7')} value={d.signature_traits ?? []} onChange={(v) => setDraft({...d, signature_traits:v as TypeDefinition['signature_traits']})} />
            <JsonField label={i18nT('admin_typeDetail.k_67ef224d')} value={d.declares ?? {}} onChange={(v) => setDraft({...d, declares:v as TypeDefinition['declares']})} />
            <Field label={i18nT('admin_typeDetail.k_0d374f0d')}><input value={(d.waivers ?? []).join(', ')} onChange={(e) => setDraft({...d, waivers:e.target.value.split(',').map((x)=>x.trim()).filter(Boolean)})} className={inputCls} /></Field>
          </div>}
          {tab === 'json' && <pre className="bg-surface-container border rounded-cw-md p-4 text-caption overflow-auto max-h-[520px]">{JSON.stringify(d, null, 2)}</pre>}
        </fieldset>
      </div>
    </div>
  );
}

const inputCls = 'w-full bg-surface-container rounded-cw-sm px-3 py-2 text-body-sm border border-outline-variant/30 focus:border-primary outline-none';
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  useTranslation(); return <label className="block"><span className="block text-label-sm text-on-surface-variant mb-1.5">{label}</span>{children}</label>; }

function JsonField({ label, value, onChange }: { label: string; value: unknown; onChange: (v: unknown) => void }) {
  useTranslation();
  const [text, setText] = useState(() => JSON.stringify(value ?? null, null, 2));
  const [error, setError] = useState('');
  useEffect(() => { setText(JSON.stringify(value ?? null, null, 2)); }, [value]);
  return <Field label={label}><textarea rows={5} value={text} onChange={(e) => {
    const next = e.target.value; setText(next);
    try { onChange(JSON.parse(next)); setError(''); } catch { setError(i18nT('admin_typeDetail.k_73d384b9')); }
  }} className={`${inputCls} resize-y font-mono text-caption`} />{error && <span className="block text-caption text-error mt-1">{error}</span>}</Field>;
}
