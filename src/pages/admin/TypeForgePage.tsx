import { useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { typeForgeApi, typeMakerApi, type TypeForgeDetail, type TypeForgeSession } from '@/services/api';
import { Button } from '@/components/ui';
import { toast } from '@/stores/toastStore';
import { Plus, Send, Trash2, Sparkles, Check, Loader2, FileText } from 'lucide-react';
import type { TypeDefinition } from '@/services/api/typeMaker';

export function TypeForgePage() {
  useTranslation();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<TypeForgeSession[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TypeForgeDetail | null>(null);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [draft, setDraft] = useState<Partial<TypeDefinition>>({});
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [typeId, setTypeId] = useState('');
  const [typeName, setTypeName] = useState('');
  const [attachments, setAttachments] = useState<Array<{ type: string; name: string; mime: string; data_url: string }>>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadSessions = async () => {
    try { setSessions((await typeForgeApi.sessions()).sessions); } catch { toast(i18nT('admin_typeForge.k_f1c79a50'), 'error'); }
  };
  useEffect(() => { void loadSessions(); }, []);
  useEffect(() => { scrollRef.current?.scrollTo?.({ top: scrollRef.current.scrollHeight }); }, [messages.length]);

  const apply = (d: TypeForgeDetail) => {
    setDetail(d); setSessionId(d.session_id); setMessages(d.messages ?? []); setDraft(d.draft ?? {});
    setTypeId(String(d.draft?.id ?? '')); setTypeName(String(d.draft?.name ?? ''));
    setMissing([]); setProgress({});
  };

  const newSession = async () => {
    setBusy(true);
    try {
      const s = await typeForgeApi.start();
      setSessionId(s.session_id); setMessages([]); setDraft(s.draft ?? {});
      setTypeId(String(s.draft?.id ?? '')); setTypeName(String(s.draft?.name ?? ''));
      setMissing([]); setProgress({});
      await loadSessions();
    } catch { toast(i18nT('admin_typeForge.k_fb81e3ec'), 'error'); } finally { setBusy(false); }
  };

  const openSession = async (sid: string) => {
    setBusy(true);
    try { apply(await typeForgeApi.detail(sid)); }
    catch { toast(i18nT('admin_typeForge.k_3363903a'), 'error'); } finally { setBusy(false); }
  };

  const send = async () => {
    if (!sessionId || (!input.trim() && attachments.length === 0) || busy) return;
    const text = input.trim(); const files = attachments; setInput(''); setAttachments([]); setBusy(true);
    setMessages((m) => [...m, { role: 'user', content: text || i18nT('admin_typeForge.k_b70ac330', { v0: files.length }) }, { role: 'assistant', content: '' }]);
    try {
      let accumulated = '';
      const res = await typeForgeApi.messageStream(sessionId, text, files, (delta) => {
        accumulated += delta;
        setMessages((m) => [...m.slice(0, -1), { role: 'assistant', content: accumulated }]);
      });
      setMessages((m) => [...m.slice(0, -1), { role: 'assistant', content: res.reply }]);
      setDraft(res.draft ?? {});
      setMissing(res.missing_fields ?? []);
      setProgress(res.progress ?? {});
      if (res.draft?.id) setTypeId(String(res.draft.id));
      if (res.draft?.name) setTypeName(String(res.draft.name));
      await loadSessions();
    } catch { toast(i18nT('admin_typeForge.k_e767d34c'), 'error'); } finally { setBusy(false); }
  };

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    setAttachments((list) => [...list, {
      type: file.type.startsWith('image/') ? 'image' : 'file',
      name: file.name, mime: file.type, data_url: dataUrl,
    }]);
  };

  const save = async () => {
    if (!sessionId || !typeId.trim() || !typeName.trim()) { toast(i18nT('admin_typeForge.k_fe42334d'), 'error'); return; }
    setBusy(true);
    try {
      const definition = { ...draft, id: typeId.trim(), name: typeName.trim() } as Partial<TypeDefinition>;
      await typeMakerApi.validate(definition);
      await typeForgeApi.commit(sessionId, typeId.trim(), definition);
      toast(i18nT('admin_typeForge.k_5782726d'), 'success');
      navigate({ to: '/settings/type-maker/$typeId', params: { typeId: typeId.trim() } });
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast(msg || i18nT('admin_typeForge.k_faa54c72'), 'error');
    } finally { setBusy(false); }
  };

  const removeSession = async (sid: string) => {
    try { await typeForgeApi.remove(sid); if (sessionId === sid) { setSessionId(null); setMessages([]); setDraft({}); } await loadSessions(); }
    catch { toast(i18nT('admin_typeForge.k_09c3d2ec'), 'error'); }
  };

  return (
    <div className="h-full flex overflow-hidden bg-surface">
      <aside className="w-[230px] shrink-0 border-r border-outline-variant/25 bg-surface-container-low flex flex-col">
        <div className="p-3 border-b"><Button className="w-full" size="sm" onClick={() => void newSession()} disabled={busy}><Plus className="w-4 h-4" /> {i18nT('admin_typeForge.k_ccbad76c')}</Button></div>
        <div className="px-3 py-2 text-caption uppercase tracking-wide text-on-surface-variant">{i18nT('persona.k_60e77b3d')}</div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.length === 0 && <p className="p-2 text-caption text-on-surface-variant/60">{i18nT('persona.k_3c453f9a')}</p>}
          {sessions.map((s) => (
            <div key={s.session_id} className="group flex items-center gap-1">
              <button onClick={() => void openSession(s.session_id)} className={`flex-1 text-left p-2 rounded-cw-xs ${sessionId === s.session_id ? 'bg-surface text-primary' : 'hover:bg-surface'}`}>
                <span className="block text-label-sm truncate">{s.title || i18nT('admin_typeForge.k_e2ce6765')}</span>
                <span className="block text-caption text-on-surface-variant/60">{s.message_count} {i18nT('admin_typeForge.k_bce2ef61')}</span>
              </button>
              <button aria-label={i18nT('admin_typeForge.k_0fd78a0a', { v0: s.session_id })} onClick={() => void removeSession(s.session_id)} className="p-1 opacity-0 group-hover:opacity-100 text-on-surface-variant hover:text-error"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </div>
      </aside>
      <div className="flex-1 flex flex-col min-w-0 border-r border-outline-variant/25">
        <div className="px-5 py-3 border-b"><h1 className="text-title-sm font-semibold">{i18nT('admin_typeForge.k_30b6a849')}</h1><p className="text-caption text-on-surface-variant">{i18nT('admin_typeForge.k_c648cb3c')}</p></div>
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-3">
          {messages.length === 0 && <div className="h-full flex flex-col items-center justify-center text-center"><Sparkles className="w-8 h-8 text-primary mb-3" /><p className="font-medium">{i18nT('admin_typeForge.k_5b655a81')}</p><p className="text-caption text-on-surface-variant max-w-[360px] mt-1">{i18nT('admin_typeForge.k_2396904f')}</p></div>}
          {messages.map((m, i) => <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}><div className={`max-w-[75%] rounded-cw-md px-3 py-2 text-body-sm ${m.role === 'user' ? 'bg-primary-container' : 'bg-surface-container border'}`}>{m.content}</div></div>)}
          {busy && <span className="text-caption text-on-surface-variant flex items-center gap-2"><Loader2 className="w-3 h-3 animate-spin" /> {i18nT('create.topicSuggestLoading')}</span>}
        </div>
        <div className="p-3 border-t space-y-2">
          {attachments.length > 0 && <div className="flex flex-wrap gap-1.5">{attachments.map((a, i) => <span key={`${a.name}-${i}`} className="text-caption bg-surface-container border rounded-cw-full px-2 py-0.5 flex items-center gap-1">{a.type === 'image' ? '🖼' : '📄'} {a.name}<button aria-label={i18nT('persona.k_1b6abc4c', { v0: a.name })} onClick={() => setAttachments((list) => list.filter((_, j) => j !== i))}>×</button></span>)}</div>}
          <div className="flex gap-2">
            <label title={i18nT('admin_typeForge.k_91a8a75c')} className="p-2.5 rounded-cw-sm bg-surface-container border cursor-pointer"><FileText className="w-4 h-4" /><input type="file" className="hidden" accept="image/*,.txt,.md,.srt" onChange={upload} /></label>
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={2} placeholder={i18nT('admin_typeForge.k_d3bc450a')} className="flex-1 resize-none bg-surface-container rounded-cw-sm px-3 py-2 text-body-sm border outline-none focus:border-primary" />
            <Button size="icon" onClick={() => void send()} disabled={(!input.trim() && attachments.length === 0) || busy || !sessionId}><Send className="w-4 h-4" /></Button>
          </div>
        </div>
      </div>
      <aside className="w-[340px] shrink-0 p-5 overflow-y-auto bg-surface-container-low space-y-4">
        <h2 className="text-label font-medium uppercase text-on-surface-variant">{i18nT('admin_typeForge.k_02ee7bfd')}</h2>
        <input value={typeId} onChange={(e) => setTypeId(e.target.value)} placeholder={i18nT('admin_typeForge.k_df6e310a')} className="w-full bg-surface rounded-cw-sm px-3 py-2 text-label-sm border" />
        <input value={typeName} onChange={(e) => setTypeName(e.target.value)} placeholder={i18nT('admin_typeForge.k_d2986e7e')} className="w-full bg-surface rounded-cw-sm px-3 py-2 text-label-sm border" />
        <p className="text-body-sm text-on-surface-variant">{String(draft.description ?? i18nT('admin_typeForge.k_4b64e784'))}</p>
        <div className="text-caption space-y-1">
          <p>{i18nT('admin_typeForge.k_901dc742')}{String((draft.shot_params as TypeDefinition['shot_params'] | undefined)?.min_shot_sec ?? '-')}–{String((draft.shot_params as TypeDefinition['shot_params'] | undefined)?.max_shot_sec ?? '-')}s</p>
          <p>{i18nT('admin_typeForge.k_15f6addc')}{String((draft.shot_params as TypeDefinition['shot_params'] | undefined)?.transition_type ?? '-')}</p>
          <p>{i18nT('admin_typeForge.k_0edb5f3c')}{Object.keys(draft.prompts ?? {}).length}/10</p>
        </div>
        {missing.length > 0 && <div className="rounded-cw-sm border border-warning/30 bg-warning/10 p-2 min-w-0"><p className="text-caption font-medium text-warning mb-1">{i18nT('admin_typeForge.k_27b5842c')}</p><ul className="text-caption text-on-surface-variant space-y-0.5 break-words">{missing.map((m) => <li key={m}>· {m}</li>)}</ul></div>}
        {Object.keys(progress).length > 0 && <div className="space-y-1">{[['identity',i18nT('persona.k_0d0b9589')],['params',i18nT('export.k_749d7652')],['prompts','Prompt'],['rules',i18nT('admin_typeDetail.k_ed904c68')]].map(([k,label]) => <div key={k} className="flex items-center gap-2"><span className="text-caption w-12">{label}</span><div className="flex-1 h-1.5 rounded-full bg-surface-container"><div className="h-full rounded-full bg-primary" style={{width:`${Math.round((progress[k] ?? 0) * 100)}%`}} /></div></div>)}</div>}
        <details className="bg-surface rounded-cw-sm border p-2"><summary className="text-label-sm cursor-pointer">{i18nT('admin_typeForge.k_e59109e9')}</summary><pre className="mt-2 text-caption overflow-auto max-h-64">{JSON.stringify(draft, null, 2)}</pre></details>
        <Button className="w-full" onClick={() => void save()} disabled={busy || !sessionId || !typeId.trim() || !typeName.trim()}><Check className="w-4 h-4" /> {i18nT('admin_typeForge.k_d589b6d6')}</Button>
        {detail && <p className="text-caption text-on-surface-variant/60">{i18nT('admin_typeForge.k_836ffe0e')} {detail.session_id}</p>}
      </aside>
    </div>
  );
}
