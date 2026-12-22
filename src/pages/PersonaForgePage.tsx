import { useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { personaApi, voiceApi } from '@/services/api';
import type { VoiceRecord } from '@/types/voice';
import { Button } from '@/components/ui';
import { uid } from '@/lib/utils';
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
import type { PersonaExemplar } from '@/types/persona';
import {
  ArrowLeft,
  Send,
  Sparkles,
  Check,
  Loader2,
  FileText,
  Wand2,
  MessageCircleQuestion,
  Plus,
  Trash2,
  History,
} from 'lucide-react';

interface ChatAttachment {
  type: 'image' | 'file';
  name: string;
  mime: string;
  data_url: string;
}

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
}

interface ForgeSessionItem {
  session_id: string;
  title: string;
  message_count: number;
  updated_at: string;
}

type ForgeMode = 'chat' | 'prompt' | 'script' | 'dialogue';

/**
 * PersonaForgePage（`/persona/forge`）— AI 双栏协同创作人格工坊。
 *
 * 彻底废弃旧版 6 维进度条与数值草稿（academic_density / cut_density_tier），
 * 收敛为与 TypeForgePage 同源的双栏协同工作台：
 * - 左栏：历史会话 + 4 种入口模式（对话 + 投喂稿件/文档/截图、一句话提示词、粘贴口播稿、引导问答）
 * - 右栏：频道身份 + 默认音色 + 实时联动的 SixElementBundleEditor(mode="persona")
 *         + AI 生成的新 SKILL.md 草案卡片 + 代表作范例 + 一键原子保存
 */
export function PersonaForgePage() {
  useTranslation();
  const navigate = useNavigate();

  const [mode, setMode] = useState<ForgeMode>('chat');
  const [sessions, setSessions] = useState<ForgeSessionItem[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [busy, setBusy] = useState(false);

  // 右栏 v2 Persona 实时草案状态
  const [personaName, setPersonaName] = useState('');
  const [positioning, setPositioning] = useState('');
  const [audience, setAudience] = useState('');
  const [bio, setBio] = useState('');
  const [voiceId, setVoiceId] = useState('');
  const [voices, setVoices] = useState<VoiceRecord[]>([]);
  const [bundle, setBundle] = useState<CreativeBundle>(() => structuredClone(EMPTY_CREATIVE_BUNDLE));
  const [forgedSkills, setForgedSkills] = useState<ForgedSkillDraft[]>([]);
  const [exemplars, setExemplars] = useState<PersonaExemplar[]>([]);

  // 快捷入口模式状态（prompt / script / dialogue）
  const [quickPromptText, setQuickPromptText] = useState('');
  const [quickScriptText, setQuickScriptText] = useState('');
  const [quickId, setQuickId] = useState('');
  const [dialogueTopic, setDialogueTopic] = useState('');
  const [dialogueQuestions, setDialogueQuestions] = useState<string[]>([]);
  const [dialogueAnswers, setDialogueAnswers] = useState<Record<string, string>>({});

  const scrollRef = useRef<HTMLDivElement>(null);
  const patchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSessions = async () => {
    try {
      const res = await personaApi.chatForgeSessions('mine');
      setSessions(Array.isArray(res.sessions) ? res.sessions : []);
    } catch {
      /* 忽略离线 */
    }
  };

  useEffect(() => {
    void loadSessions();
    voiceApi?.list?.().then((v) => Array.isArray(v) && setVoices(v)).catch(() => {});
    return () => {
      if (patchTimerRef.current) clearTimeout(patchTimerRef.current);
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo?.({ top: scrollRef.current.scrollHeight });
  }, [messages.length]);

  const hydrateFromDraft = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const d = raw as Record<string, unknown>;
    if (typeof d.positioning === 'string' && d.positioning) setPositioning(d.positioning);
    if (typeof d.audience === 'string' && d.audience) setAudience(d.audience);
    if (typeof d.bio === 'string' && d.bio) setBio(d.bio);
    if (typeof d.voice_id === 'string' && d.voice_id) setVoiceId(d.voice_id);
    if (d.bundle && typeof d.bundle === 'object') {
      setBundle(normalizeCreativeBundle(d.bundle));
    }
    if (Array.isArray(d.forged_skills)) {
      setForgedSkills(d.forged_skills as ForgedSkillDraft[]);
    }
    if (Array.isArray(d.exemplars)) {
      setExemplars(d.exemplars as PersonaExemplar[]);
    }
  };

  const schedulePatch = (extra: {
    bundle_patch?: Record<string, unknown>;
    forged_skills?: unknown[];
    identity_patch?: Record<string, unknown>;
    exemplars?: unknown[];
  }) => {
    if (!sessionId) return;
    if (patchTimerRef.current) clearTimeout(patchTimerRef.current);
    patchTimerRef.current = setTimeout(() => {
      personaApi.chatForgePatch?.(sessionId, {}, undefined, extra).catch(() => {});
    }, 350);
  };

  const startNewChat = async () => {
    setBusy(true);
    try {
      const res = await personaApi.chatForgeStart('');
      setSessionId(res.session_id);
      setMessages(
        res.reply
          ? [{ id: uid(), role: 'assistant', content: res.reply }]
          : [],
      );
      setBundle(structuredClone(EMPTY_CREATIVE_BUNDLE));
      setForgedSkills([]);
      setExemplars([]);
      hydrateFromDraft(res.persona_draft);
      await loadSessions();
    } catch {
      toast('启动对话会话失败，请检查后端连接', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openSession = async (sid: string) => {
    setBusy(true);
    try {
      const detail = await personaApi.chatForgeDetail(sid);
      setSessionId(detail.session_id);
      setMessages(
        (detail.messages ?? []).map((m, idx) => ({
          id: `${sid}_${idx}`,
          role: m.role,
          content: asText(m.content),
        })),
      );
      hydrateFromDraft(detail.persona_draft);
    } catch {
      toast('加载历史会话失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    setAttachments((prev) => [
      ...prev,
      {
        type: file.type.startsWith('image/') ? 'image' : 'file',
        name: file.name,
        mime: file.type,
        data_url: dataUrl,
      },
    ]);
  };

  const sendChat = async () => {
    if ((!input.trim() && attachments.length === 0) || busy) return;
    let activeSid = sessionId;
    if (!activeSid) {
      setBusy(true);
      try {
        const started = await personaApi.chatForgeStart('');
        activeSid = started.session_id;
        setSessionId(activeSid);
      } catch {
        toast('启动会话失败', 'error');
        setBusy(false);
        return;
      }
    }

    const text = input.trim();
    const files = attachments;
    setInput('');
    setAttachments([]);
    setBusy(true);
    const assistantId = uid();
    setMessages((prev) => [
      ...prev,
      { id: uid(), role: 'user', content: text || `上传了 ${files.length} 个参考资料`, attachments: files },
      { id: assistantId, role: 'assistant', content: '' },
    ]);

    try {
      let acc = '';
      if (typeof personaApi.chatForgeMessageStream === 'function') {
        await personaApi.chatForgeMessageStream(
          activeSid,
          text,
          {
            onDelta: (chunk) => {
              acc += chunk;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: acc } : m)),
              );
            },
            onDone: (state) => {
              if (state.reply) {
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantId ? { ...m, content: state.reply ?? acc } : m)),
                );
              }
              hydrateFromDraft(state.persona_draft);
            },
            onError: (errMsg) => toast(errMsg, 'error'),
          },
          files,
        );
      } else {
        const res = await personaApi.chatForgeMessage(activeSid, text, files);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: res.reply ?? '' } : m)),
        );
        hydrateFromDraft(res.persona_draft);
      }
      await loadSessions();
    } catch {
      toast('消息发送失败，请重试', 'error');
    } finally {
      setBusy(false);
    }
  };

  const commitPersona = async () => {
    if (!sessionId) {
      toast('请先开始对话或创建会话', 'error');
      return;
    }
    const finalName = personaName.trim() || `AI 创作人格_${sessionId.slice(0, 4)}`;
    setBusy(true);
    try {
      // 提交前先确保最新右侧六元勾选与身份同步到后端会话
      await personaApi
        .chatForgePatch?.(sessionId, {}, undefined, {
          identity_patch: { positioning, audience, bio, voice_id: voiceId },
          bundle_patch: bundle as unknown as Record<string, unknown>,
          forged_skills: forgedSkills,
          exemplars,
        })
        .catch(() => {});

      const created = await personaApi.chatForgeCommit(sessionId, finalName);
      toast(`创作人格「${finalName}」已原子保存`, 'success');
      const targetId = String((created as { persona_id?: string })?.persona_id || '');
      if (targetId) {
        navigate({ to: '/persona/$personaId', params: { personaId: targetId } });
      } else {
        navigate({ to: '/persona' });
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      toast(msg || '保存创作人格失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runFromPrompt = async () => {
    if (!quickPromptText.trim()) return;
    setBusy(true);
    try {
      const pid = quickId.trim() || `prompt_${Date.now().toString(36).slice(-5)}`;
      const res = await personaApi.forgeFromPrompt(pid, quickPromptText.trim(), personaName.trim() || undefined);
      toast('已由描述生成创作人格', 'success');
      navigate({ to: '/persona/$personaId', params: { personaId: res.persona_id || pid } });
    } catch {
      toast('生成失败，请检查模型配置', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runFromScript = async () => {
    if (!quickScriptText.trim()) return;
    setBusy(true);
    try {
      const pid = quickId.trim() || `script_${Date.now().toString(36).slice(-5)}`;
      const res = await personaApi.forgeFromScript(pid, quickScriptText.trim(), personaName.trim() || undefined);
      toast('已从口播稿件提炼创作人格', 'success');
      navigate({ to: '/persona/$personaId', params: { personaId: res.persona_id || pid } });
    } catch {
      toast('从稿件提炼失败，请重试', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runDialogueQuestions = async () => {
    setBusy(true);
    try {
      const qs = await personaApi.forgeDialogueQuestions(dialogueTopic.trim());
      setDialogueQuestions(
        Array.isArray(qs)
          ? qs
              .map((q) => (typeof q === 'string' ? q : String(q?.question ?? '')))
              .filter(Boolean)
          : [],
      );
    } catch {
      toast('生成引导问题失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runDialogueBuild = async () => {
    setBusy(true);
    try {
      const pid = quickId.trim() || `dlg_${Date.now().toString(36).slice(-5)}`;
      const res = await personaApi.forgeDialogueBuild(pid, dialogueAnswers, personaName.trim() || undefined);
      toast('已根据问答构建创作人格', 'success');
      navigate({ to: '/persona/$personaId', params: { personaId: res.persona_id || pid } });
    } catch {
      toast('问答构建失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full flex overflow-hidden bg-surface" data-testid="persona-forge-workbench">
      {/* 左侧会话栏 */}
      <aside className="w-[210px] shrink-0 border-r border-outline-variant/25 bg-surface-container-low flex flex-col">
        <div className="p-3 border-b border-outline-variant/20 space-y-2">
          <button
            type="button"
            onClick={() => navigate({ to: '/persona' })}
            className="flex items-center gap-1 text-xs text-on-surface-variant hover:text-primary"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> 返回人格库
          </button>
          <Button className="w-full" size="sm" onClick={() => void startNewChat()} disabled={busy}>
            <Plus className="w-4 h-4" /> 新建捏人格会话
          </Button>
        </div>
        <div className="px-3 py-2 flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-on-surface-variant">
          <History className="w-3 h-3" /> 历史会话
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.map((s) => (
            <div key={s.session_id} className="group flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setMode('chat');
                  void openSession(s.session_id);
                }}
                className={`flex-1 text-left p-2 rounded-cw-xs text-xs ${
                  sessionId === s.session_id ? 'bg-surface text-primary' : 'hover:bg-surface'
                }`}
              >
                <span className="block truncate font-medium">
                  {asText(s.title) || '未命名人格会话'}
                </span>
                <span className="block text-[10px] text-on-surface-variant">
                  {s.message_count} 条消息
                </span>
              </button>
              <button
                type="button"
                aria-label={`删除会话 ${s.session_id}`}
                onClick={() =>
                  void personaApi
                    .chatForgeDeleteSession(s.session_id)
                    .then(() => loadSessions())
                }
                className="p-1 opacity-0 group-hover:opacity-100 text-on-surface-variant hover:text-error"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* 中间对话 / 多模式投喂栏 */}
      <div className="flex-1 flex flex-col min-w-[320px] border-r border-outline-variant/25">
        <div className="px-5 py-3 border-b border-outline-variant/25 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-title-sm font-semibold text-on-surface">
              AI 协同创作人格工坊（PersonaForge）
            </h1>
            <p className="text-caption text-on-surface-variant">
              投喂你的代表作口播稿、文章笔记或风格描述，AI 实时在右侧装配六元叠加蓝图与个人专属 SKILL.md。
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-surface-container p-1 text-xs">
            {(
              [
                ['chat', '对话共创', Sparkles],
                ['prompt', '一句话生成', Wand2],
                ['script', '粘贴口播稿', FileText],
                ['dialogue', '引导问答', MessageCircleQuestion],
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMode(k)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  mode === k
                    ? 'bg-primary text-on-primary font-medium'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Icon className="w-3 h-3" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {mode === 'chat' && (
          <>
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-3">
              {messages.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-center">
                  <Sparkles className="w-8 h-8 text-primary mb-3" />
                  <p className="font-medium text-on-surface">
                    告诉我你想成为怎样的视频创作者，或直接贴入 1 段你的代表作口播稿
                  </p>
                  <p className="text-caption text-on-surface-variant max-w-[380px] mt-1">
                    右侧的六元蓝图（语义能力 / SKILL.md / 私域素材库 / CSS 视觉主题 / 动画风格 / 导演提示词）会与对话实时联动，零数值滑块。
                  </p>
                </div>
              )}
              {messages.map((m) => (
                <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[80%] rounded-cw-md px-3.5 py-2.5 text-body-sm whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-primary-container'
                        : 'bg-surface-container border border-outline-variant/30'
                    }`}
                  >
                    {asText(m.content)}
                  </div>
                </div>
              ))}
              {busy && (
                <span className="text-caption text-on-surface-variant flex items-center gap-2">
                  <Loader2 className="w-3 h-3 animate-spin" /> AI 正在提炼频道基因与方法论...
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
                        onClick={() => setAttachments((prev) => prev.filter((_, j) => j !== i))}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <label
                  title="上传参考口播稿、文章笔记或视觉参考截图"
                  className="p-2.5 rounded-cw-sm bg-surface-container border border-outline-variant/40 cursor-pointer hover:border-primary"
                >
                  <FileText className="w-4 h-4" />
                  <input
                    type="file"
                    className="hidden"
                    accept="image/*,.txt,.md,.srt,.pdf"
                    onChange={handleUpload}
                  />
                </label>
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  rows={2}
                  placeholder="描述你的表达风格、反感什么套路，或直接粘贴你的代表作口播稿..."
                  className="flex-1 resize-none bg-surface-container rounded-cw-sm px-3 py-2 text-body-sm border border-outline-variant/40 outline-none focus:border-primary"
                />
                <Button
                  size="icon"
                  onClick={() => void sendChat()}
                  disabled={(!input.trim() && attachments.length === 0) || busy}
                >
                  <Send className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </>
        )}

        {mode === 'prompt' && (
          <div className="p-6 space-y-4 overflow-y-auto">
            <h2 className="text-sm font-semibold text-on-surface">一句话快速生成创作人格</h2>
            <input
              value={quickId}
              onChange={(e) => setQuickId(e.target.value)}
              placeholder="Persona ID（可选，自动生成）"
              className={inputCls}
            />
            <textarea
              rows={6}
              value={quickPromptText}
              onChange={(e) => setQuickPromptText(e.target.value)}
              placeholder="例如：像小约翰可汗一样用诙谐反差讲冷门商业史，配 Vibe 暗底细线信息图，严禁说教腔..."
              className={inputCls}
            />
            <Button onClick={() => void runFromPrompt()} disabled={busy || !quickPromptText.trim()}>
              <Wand2 className="w-4 h-4" /> {busy ? '生成中...' : '生成创作人格'}
            </Button>
          </div>
        )}

        {mode === 'script' && (
          <div className="p-6 space-y-4 overflow-y-auto">
            <h2 className="text-sm font-semibold text-on-surface">从真实口播逐字稿提炼人格</h2>
            <input
              value={quickId}
              onChange={(e) => setQuickId(e.target.value)}
              placeholder="Persona ID（可选，自动生成）"
              className={inputCls}
            />
            <textarea
              rows={10}
              value={quickScriptText}
              onChange={(e) => setQuickScriptText(e.target.value)}
              placeholder="粘贴你最满意的一篇视频口播逐字稿，系统将提取你的思维骨架、口吻特征与反模式..."
              className={inputCls}
            />
            <Button onClick={() => void runFromScript()} disabled={busy || !quickScriptText.trim()}>
              <FileText className="w-4 h-4" /> {busy ? '分析中...' : '从口播稿提炼人格'}
            </Button>
          </div>
        )}

        {mode === 'dialogue' && (
          <div className="p-6 space-y-4 overflow-y-auto">
            <h2 className="text-sm font-semibold text-on-surface">引导问答式构建人格</h2>
            <div className="flex gap-2">
              <input
                value={dialogueTopic}
                onChange={(e) => setDialogueTopic(e.target.value)}
                placeholder="你的主要内容方向（如：科技商业分析 / 硬核数码评测）"
                className={inputCls}
              />
              <Button variant="outline" onClick={() => void runDialogueQuestions()} disabled={busy}>
                生成问题
              </Button>
            </div>
            {dialogueQuestions.map((q, idx) => (
              <label key={idx} className="block space-y-1 text-xs">
                <span className="font-medium text-on-surface">{asText(q)}</span>
                <input
                  value={dialogueAnswers[q] ?? ''}
                  onChange={(e) => setDialogueAnswers((prev) => ({ ...prev, [q]: e.target.value }))}
                  className={inputCls}
                />
              </label>
            ))}
            {dialogueQuestions.length > 0 && (
              <Button onClick={() => void runDialogueBuild()} disabled={busy}>
                构建创作人格
              </Button>
            )}
          </div>
        )}
      </div>

      {/* 右侧实时六元叠加草案 + 新 Skill 草案 */}
      <aside className="w-[460px] xl:w-[520px] shrink-0 p-5 overflow-y-auto bg-surface-container-low space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-label font-semibold uppercase tracking-wider text-on-surface-variant">
            实时频道基因与六元叠加草案
          </h2>
          <Button
            size="sm"
            data-testid="persona-forge-commit-btn"
            onClick={() => void commitPersona()}
            disabled={busy || !sessionId}
          >
            <Check className="w-4 h-4" /> 保存创作人格
          </Button>
        </div>

        {/* 频道身份与默认音色 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-outline-variant/50 bg-surface p-3.5">
          <input
            value={personaName}
            onChange={(e) => setPersonaName(e.target.value)}
            placeholder="人格 / 频道名称 *"
            className={inputCls}
          />
          <select
            value={voiceId}
            onChange={(e) => {
              setVoiceId(e.target.value);
              schedulePatch({ identity_patch: { voice_id: e.target.value } });
            }}
            className={inputCls}
          >
            <option value="">默认绑定音色（可选）</option>
            {voices.map((v) => (
              <option key={v.voice_id} value={v.voice_id}>
                {asText(v.voice_name || v.voice_id)}
              </option>
            ))}
          </select>
          <input
            value={positioning}
            onChange={(e) => {
              setPositioning(e.target.value);
              schedulePatch({ identity_patch: { positioning: e.target.value } });
            }}
            placeholder="创作者定位（如：冷静犀利的产业分析者）"
            className={`${inputCls} sm:col-span-2`}
          />
          <input
            value={audience}
            onChange={(e) => {
              setAudience(e.target.value);
              schedulePatch({ identity_patch: { audience: e.target.value } });
            }}
            placeholder="目标受众（可选）"
            className={inputCls}
          />
          <input
            value={bio}
            onChange={(e) => {
              setBio(e.target.value);
              schedulePatch({ identity_patch: { bio: e.target.value } });
            }}
            placeholder="一句话频道简介（可选）"
            className={inputCls}
          />
        </div>

        {/* AI 提炼的个人专属 SKILL.md 草案 */}
        {forgedSkills.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-on-surface">
              AI 提炼的个人专属 SKILL.md（保存时自动落盘并挂载）
            </div>
            {forgedSkills.map((sk, idx) => (
              <ForgedSkillDraftCard
                key={sk.id || idx}
                skill={sk}
                onChange={(next) => {
                  setForgedSkills((prev) => {
                    const updated = prev.map((x, i) => (i === idx ? next : x));
                    schedulePatch({ forged_skills: updated });
                    return updated;
                  });
                }}
              />
            ))}
          </div>
        )}

        <SixElementBundleEditor
          mode="persona"
          value={bundle}
          onChange={(nextBundle) => {
            setBundle(nextBundle);
            schedulePatch({ bundle_patch: nextBundle as unknown as Record<string, unknown> });
          }}
        />
      </aside>
    </div>
  );
}

const inputCls =
  'w-full bg-surface-container-low rounded-cw-sm px-3 py-1.5 text-xs text-on-surface border border-outline-variant/40 outline-none focus:border-primary';
