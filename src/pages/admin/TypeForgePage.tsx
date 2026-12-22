import { useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import {
  typeForgeApi,
  typeMakerApi,
  type TypeForgeDetail,
  type TypeForgeSession,
} from '@/services/api';
import { Button } from '@/components/ui';
import { toast } from '@/stores/toastStore';
import { asText } from '@/lib/render';
import {
  ForgedSkillDraftCard,
  SixElementBundleEditor,
} from '@/features/creative-bundle';
import {
  EMPTY_CREATIVE_BUNDLE,
  normalizeCreativeBundle,
  type CreativeBundle,
  type ForgedSkillDraft,
} from '@/types/creativeBundle';
import type { TypeDefinition } from '@/services/api/typeMaker';
import { Plus, Send, Trash2, Sparkles, Check, Loader2, FileText } from 'lucide-react';

type DraftWithForge = Partial<TypeDefinition> & {
  forged_skills?: ForgedSkillDraft[];
};

/**
 * TypeForgePage（`/settings/type-maker/forge`）— AI 双栏协同视频类型工坊。
 *
 * - 左栏：历史会话 + 多轮流式对话 + 上传参考文档/逐字稿/风格截图
 * - 右栏：实时联动的 SixElementBundleEditor(mode="type")（人工勾选自动 PATCH /draft 同步）
 *         + AI 生成的新 SKILL.md 草案卡片 + 一键原子保存并跳转详情页
 */
export function TypeForgePage() {
  useTranslation();
  const navigate = useNavigate();

  const [sessions, setSessions] = useState<TypeForgeSession[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TypeForgeDetail | null>(null);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [draft, setDraft] = useState<DraftWithForge>({ bundle: EMPTY_CREATIVE_BUNDLE });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [typeId, setTypeId] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typeDesc, setTypeDesc] = useState('');
  const [forgedSkills, setForgedSkills] = useState<ForgedSkillDraft[]>([]);
  const [attachments, setAttachments] = useState<
    Array<{ type: string; name: string; mime: string; data_url: string }>
  >([]);
  const [missing, setMissing] = useState<string[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const patchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSessions = async () => {
    try {
      setSessions((await typeForgeApi.sessions()).sessions);
    } catch {
      toast(i18nT('admin_typeForge.k_f1c79a50'), 'error');
    }
  };

  useEffect(() => {
    void loadSessions();
    return () => {
      if (patchTimerRef.current) clearTimeout(patchTimerRef.current);
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo?.({ top: scrollRef.current.scrollHeight });
  }, [messages.length]);

  const hydrateDraft = (raw: DraftWithForge | undefined) => {
    const d = raw ?? {};
    const normalizedBundle = normalizeCreativeBundle(d.bundle ?? { prompts: d.prompts });
    setDraft({ ...d, bundle: normalizedBundle });
    if (d.id !== undefined) setTypeId(String(d.id ?? ''));
    if (d.name !== undefined) setTypeName(String(d.name ?? ''));
    if (d.description !== undefined) setTypeDesc(String(d.description ?? ''));
    if (Array.isArray(d.forged_skills)) {
      setForgedSkills(d.forged_skills);
    }
  };

  const apply = (d: TypeForgeDetail) => {
    setDetail(d);
    setSessionId(d.session_id);
    setMessages(d.messages ?? []);
    hydrateDraft(d.draft as DraftWithForge);
    setMissing([]);
  };

  const schedulePatchDraft = (patch: Record<string, unknown>) => {
    if (!sessionId) return;
    if (patchTimerRef.current) clearTimeout(patchTimerRef.current);
    patchTimerRef.current = setTimeout(() => {
      typeForgeApi.patchDraft?.(sessionId, patch).catch(() => {});
    }, 350);
  };

  const handleBundleChange = (nextBundle: CreativeBundle) => {
    setDraft((prev) => ({ ...prev, bundle: nextBundle }));
    schedulePatchDraft({ bundle: nextBundle });
  };

  const handleForgedSkillChange = (index: number, nextSkill: ForgedSkillDraft) => {
    setForgedSkills((prev) => {
      const updated = prev.map((s, i) => (i === index ? nextSkill : s));
      schedulePatchDraft({ forged_skills: updated });
      return updated;
    });
  };

  const newSession = async () => {
    setBusy(true);
    try {
      const s = await typeForgeApi.start();
      setSessionId(s.session_id);
      setMessages([]);
      setForgedSkills([]);
      hydrateDraft(s.draft as DraftWithForge);
      setMissing([]);
      await loadSessions();
    } catch {
      toast(i18nT('admin_typeForge.k_fb81e3ec'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const openSession = async (sid: string) => {
    setBusy(true);
    try {
      apply(await typeForgeApi.detail(sid));
    } catch {
      toast(i18nT('admin_typeForge.k_3363903a'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!sessionId || (!input.trim() && attachments.length === 0) || busy) return;
    const text = input.trim();
    const files = attachments;
    setInput('');
    setAttachments([]);
    setBusy(true);
    setMessages((m) => [
      ...m,
      { role: 'user', content: text || i18nT('admin_typeForge.k_b70ac330', { v0: files.length }) },
      { role: 'assistant', content: '' },
    ]);
    try {
      let accumulated = '';
      const res = await typeForgeApi.messageStream(sessionId, text, files, (delta) => {
        accumulated += delta;
        setMessages((m) => [...m.slice(0, -1), { role: 'assistant', content: accumulated }]);
      });
      setMessages((m) => [...m.slice(0, -1), { role: 'assistant', content: res.reply }]);
      hydrateDraft(res.draft as DraftWithForge);
      setMissing(res.missing_fields ?? []);
      await loadSessions();
    } catch {
      toast(i18nT('admin_typeForge.k_e767d34c'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    setAttachments((list) => [
      ...list,
      {
        type: file.type.startsWith('image/') ? 'image' : 'file',
        name: file.name,
        mime: file.type,
        data_url: dataUrl,
      },
    ]);
  };

  const save = async () => {
    if (!sessionId || !typeId.trim() || !typeName.trim()) {
      toast(i18nT('admin_typeForge.k_fe42334d'), 'error');
      return;
    }
    setBusy(true);
    try {
      const bundle = normalizeCreativeBundle(draft.bundle);
      const validatePayload = {
        id: typeId.trim(),
        name: typeName.trim(),
        description: typeDesc.trim(),
        tags: draft.tags ?? [],
        bundle,
      };
      await typeMakerApi.validate(validatePayload);
      await typeForgeApi.commit(sessionId, typeId.trim(), {
        ...validatePayload,
        forged_skills: forgedSkills,
      } as Partial<TypeDefinition>);
      toast(i18nT('admin_typeForge.k_5782726d'), 'success');
      navigate({ to: '/settings/type-maker/$typeId', params: { typeId: typeId.trim() } });
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast(msg || i18nT('admin_typeForge.k_faa54c72'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeSession = async (sid: string) => {
    try {
      await typeForgeApi.remove(sid);
      if (sessionId === sid) {
        setSessionId(null);
        setMessages([]);
        setDraft({ bundle: EMPTY_CREATIVE_BUNDLE });
        setForgedSkills([]);
      }
      await loadSessions();
    } catch {
      toast(i18nT('admin_typeForge.k_09c3d2ec'), 'error');
    }
  };

  return (
    <div className="h-full flex overflow-hidden bg-surface">
      {/* 左侧历史会话栏 */}
      <aside className="w-[210px] shrink-0 border-r border-outline-variant/25 bg-surface-container-low flex flex-col">
        <div className="p-3 border-b border-outline-variant/20">
          <Button className="w-full" size="sm" onClick={() => void newSession()} disabled={busy}>
            <Plus className="w-4 h-4" /> {i18nT('admin_typeForge.k_ccbad76c')}
          </Button>
        </div>
        <div className="px-3 py-2 text-caption uppercase tracking-wide text-on-surface-variant">
          {i18nT('persona.k_60e77b3d')}
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.length === 0 && (
            <p className="p-2 text-caption text-on-surface-variant/60">
              {i18nT('persona.k_3c453f9a')}
            </p>
          )}
          {sessions.map((s) => (
            <div key={s.session_id} className="group flex items-center gap-1">
              <button
                type="button"
                onClick={() => void openSession(s.session_id)}
                className={`flex-1 text-left p-2 rounded-cw-xs ${
                  sessionId === s.session_id ? 'bg-surface text-primary' : 'hover:bg-surface'
                }`}
              >
                <span className="block text-label-sm truncate">
                  {asText(s.title) || i18nT('admin_typeForge.k_e2ce6765')}
                </span>
                <span className="block text-caption text-on-surface-variant/60">
                  {s.message_count} {i18nT('admin_typeForge.k_bce2ef61')}
                </span>
              </button>
              <button
                type="button"
                aria-label={i18nT('admin_typeForge.k_0fd78a0a', { v0: s.session_id })}
                onClick={() => void removeSession(s.session_id)}
                className="p-1 opacity-0 group-hover:opacity-100 text-on-surface-variant hover:text-error"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* 中间对话 + 资料投喂栏 */}
      <div className="flex-1 flex flex-col min-w-[320px] border-r border-outline-variant/25">
        <div className="px-5 py-3 border-b border-outline-variant/25">
          <h1 className="text-title-sm font-semibold">{i18nT('admin_typeForge.k_30b6a849')}</h1>
          <p className="text-caption text-on-surface-variant">
            描述你想做的视频风格，或上传参考拉片笔记/文稿/截图，AI 实时在右侧装配六元工艺包与专属 SKILL.md。
          </p>
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-3">
          {messages.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center">
              <Sparkles className="w-8 h-8 text-primary mb-3" />
              <p className="font-medium">{i18nT('admin_typeForge.k_5b655a81')}</p>
              <p className="text-caption text-on-surface-variant max-w-[360px] mt-1">
                例如：“帮我建一个 Vibe 极简金融科普类型，墨黑骨白细线风，前 10 秒强冲突钩子，核心论点用阶梯折线图解。”
              </p>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[80%] rounded-cw-md px-3.5 py-2.5 text-body-sm whitespace-pre-wrap ${
                  m.role === 'user' ? 'bg-primary-container' : 'bg-surface-container border border-outline-variant/30'
                }`}
              >
                {asText(m.content)}
              </div>
            </div>
          ))}
          {busy && (
            <span className="text-caption text-on-surface-variant flex items-center gap-2">
              <Loader2 className="w-3 h-3 animate-spin" /> {i18nT('create.topicSuggestLoading')}
            </span>
          )}
        </div>

        <div className="p-3 border-t border-outline-variant/25 space-y-2">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((a, i) => (
                <span
                  key={`${a.name}-${i}`}
                  className="text-caption bg-surface-container border rounded-cw-full px-2 py-0.5 flex items-center gap-1"
                >
                  {a.type === 'image' ? '🖼' : '📄'} {asText(a.name)}
                  <button
                    type="button"
                    aria-label={i18nT('persona.k_1b6abc4c', { v0: a.name })}
                    onClick={() => setAttachments((list) => list.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <label
              title={i18nT('admin_typeForge.k_91a8a75c')}
              className="p-2.5 rounded-cw-sm bg-surface-container border border-outline-variant/40 cursor-pointer hover:border-primary"
            >
              <FileText className="w-4 h-4" />
              <input
                type="file"
                className="hidden"
                accept="image/*,.txt,.md,.srt,.pdf"
                onChange={upload}
              />
            </label>
            <textarea
              data-testid="type-forge-chat-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              rows={2}
              placeholder={i18nT('admin_typeForge.k_d3bc450a')}
              className="flex-1 resize-none bg-surface-container rounded-cw-sm px-3 py-2 text-body-sm border border-outline-variant/40 outline-none focus:border-primary"
            />
            <Button
              size="icon"
              onClick={() => void send()}
              disabled={(!input.trim() && attachments.length === 0) || busy || !sessionId}
            >
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* 右侧实时六元蓝图草案 + AI 生成的新 Skill 草案 */}
      <aside className="w-[460px] xl:w-[520px] shrink-0 p-5 overflow-y-auto bg-surface-container-low space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-label font-semibold uppercase tracking-wider text-on-surface-variant">
            实时六元工艺蓝图草案
          </h2>
          <Button
            size="sm"
            onClick={() => void save()}
            disabled={busy || !sessionId || !typeId.trim() || !typeName.trim()}
          >
            <Check className="w-4 h-4" /> {i18nT('admin_typeForge.k_d589b6d6')}
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            value={typeId}
            onChange={(e) => {
              setTypeId(e.target.value);
              schedulePatchDraft({ id: e.target.value });
            }}
            placeholder={i18nT('admin_typeForge.k_df6e310a')}
            className="w-full bg-surface rounded-cw-sm px-3 py-2 text-label-sm border border-outline-variant/40 outline-none focus:border-primary"
          />
          <input
            value={typeName}
            onChange={(e) => {
              setTypeName(e.target.value);
              schedulePatchDraft({ name: e.target.value });
            }}
            placeholder={i18nT('admin_typeForge.k_d2986e7e')}
            className="w-full bg-surface rounded-cw-sm px-3 py-2 text-label-sm border border-outline-variant/40 outline-none focus:border-primary"
          />
          <input
            value={typeDesc}
            onChange={(e) => {
              setTypeDesc(e.target.value);
              schedulePatchDraft({ description: e.target.value });
            }}
            placeholder="一句话类型定位说明..."
            className="sm:col-span-2 w-full bg-surface rounded-cw-sm px-3 py-2 text-label-sm border border-outline-variant/40 outline-none focus:border-primary"
          />
        </div>

        {missing.length > 0 && (
          <div className="rounded-cw-sm border border-warning/30 bg-warning/10 p-2.5">
            <p className="text-caption font-medium text-warning mb-1">
              {i18nT('admin_typeForge.k_27b5842c')}
            </p>
            <ul className="text-caption text-on-surface-variant space-y-0.5">
              {missing.map((m) => (
                <li key={m}>· {asText(m)}</li>
              ))}
            </ul>
          </div>
        )}

        {/* AI 提炼的新 Skill 草案列表 */}
        {forgedSkills.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-on-surface">
              AI 提炼的专属方法论 Skill（保存时自动落盘并挂载）
            </div>
            {forgedSkills.map((sk, idx) => (
              <ForgedSkillDraftCard
                key={sk.id || idx}
                skill={sk}
                onChange={(next) => handleForgedSkillChange(idx, next)}
              />
            ))}
          </div>
        )}

        <SixElementBundleEditor
          mode="type"
          value={normalizeCreativeBundle(draft.bundle)}
          onChange={handleBundleChange}
        />

        {detail && (
          <p className="text-caption text-on-surface-variant/60">
            {i18nT('admin_typeForge.k_836ffe0e')} {asText(detail.session_id)}
          </p>
        )}
      </aside>
    </div>
  );
}
