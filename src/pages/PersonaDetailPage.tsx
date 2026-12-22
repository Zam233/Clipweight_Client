import { useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useParams, useNavigate } from '@tanstack/react-router';
import { personaApi, typeMakerApi, voiceApi, creativeAssetsApi } from '@/services/api';
import type { TypeListItem } from '@/services/api/typeMaker';
import { PersonaManualCreatePage } from './PersonaManualCreatePage';
import { StandardLayout } from '@/layouts/StandardLayout';
import { Button, Badge } from '@/components/ui';
import { asText, textList } from '@/lib/render';
import { toast } from '@/stores/toastStore';
import type { Persona, PersonaExemplar } from '@/types/persona';
import { buildUpdatePayload } from '@/types/persona';
import type { VoiceRecord } from '@/types/voice';
import { SixElementBundleEditor } from '@/features/creative-bundle';
import {
  normalizeCreativeBundle,
  type EffectiveCreativeBlueprint,
  type ProvenanceSource,
} from '@/types/creativeBundle';
import {
  ArrowLeft,
  Save,
  Layers,
  Database,
  Eye,
  GitBranch,
  Pencil,
  Trash2,
  Plus,
  Download,
  Copy,
  Search,
} from 'lucide-react';

type Tab = 'bundle' | 'knowledge' | 'preview' | 'derive';

const TABS: Array<{ id: Tab; label: string; icon: typeof Layers }> = [
  { id: 'bundle', label: '频道身份与六元叠加', icon: Layers },
  { id: 'knowledge', label: '范例与知识库 RAG', icon: Database },
  { id: 'preview', label: '叠加效果预览', icon: Eye },
  { id: 'derive', label: '派生与导入导出', icon: GitBranch },
];

const PROVENANCE_LABEL: Record<ProvenanceSource, { text: string; cls: string }> = {
  persona: { text: '来自 Persona', cls: 'bg-primary/15 text-primary border-primary/30' },
  type: { text: '继承视频类型', cls: 'bg-surface-container-high text-on-surface-variant border-outline-variant/60' },
  merged: { text: '类型 × 人格合并', cls: 'bg-tertiary/15 text-tertiary border-tertiary/30' },
  override: { text: '本轮覆盖', cls: 'bg-secondary/15 text-secondary border-secondary/30' },
  default: { text: '系统默认', cls: 'bg-surface text-on-surface-variant border-outline-variant/40' },
};

/**
 * PersonaDetailPage（`/persona/$personaId`）— 创作人格详情与六元叠加管理页。
 *
 * 彻底删除原滑块表单（academic_density / slang_ratio / cut_density_tier / base_shot_duration），
 * 提供 4 个核心业务 Tab：
 * 1. 频道身份与六元叠加（SixElementBundleEditor mode="persona"）
 * 2. 范例与知识库 RAG
 * 3. 叠加效果预览（任选视频类型，实时调 /api/blueprint/preview 展示合成蓝图与来源溯源）
 * 4. 派生与导入导出
 */
export function PersonaDetailPage() {
  useTranslation();
  const { personaId = '' } = useParams({ strict: false }) as { personaId?: string };
  const navigate = useNavigate();

  const [persona, setPersona] = useState<Persona | null>(null);
  const [rawManifest, setRawManifest] = useState<Record<string, unknown>>({});
  const [revision, setRevision] = useState<number>(0);
  const [loadError, setLoadError] = useState('');
  const [notFound, setNotFound] = useState(false);

  const [tab, setTab] = useState<Tab>('bundle');
  const [editing, setEditing] = useState(false);
  const snapshotRef = useRef<Persona | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const [voices, setVoices] = useState<VoiceRecord[]>([]);
  const [knowledge, setKnowledge] = useState<Awaited<ReturnType<typeof personaApi.getKnowledge>>>([]);
  const [kbTitle, setKbTitle] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [kbBusy, setKbBusy] = useState(false);
  const [ragStatusText, setRagStatusText] = useState('');
  const [ragBusy, setRagBusy] = useState(false);

  // 叠加效果预览状态
  const [typeOptions, setTypeOptions] = useState<TypeListItem[]>([]);
  const [previewTypeId, setPreviewTypeId] = useState('knowledge_longform');
  const [previewBp, setPreviewBp] = useState<EffectiveCreativeBlueprint | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // 派生状态
  const [deriveName, setDeriveName] = useState('');
  const [deriveAdjust, setDeriveAdjust] = useState('');
  const [deriveBusy, setDeriveBusy] = useState(false);
  const [deriveMsg, setDeriveMsg] = useState('');

  useEffect(() => {
    let alive = true;
    setLoadError('');
    setNotFound(false);
    setEditing(false);
    (async () => {
      try {
        const [p, rawWithRev] = await Promise.all([
          personaApi.get(personaId),
          personaApi.getRawWithRevision(personaId).catch(() => ({ data: {}, revision: 0 })),
        ]);
        if (!alive) return;
        setPersona({
          ...p,
          bundle: normalizeCreativeBundle(p.bundle),
          exemplars: p.exemplars ?? [],
        });
        setRawManifest(rawWithRev.data);
        setRevision(rawWithRev.revision);
      } catch (err) {
        if (!alive) return;
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 404) {
          setNotFound(true);
        } else {
          setLoadError(i18nT('persona.k_42421950'));
        }
      }
      personaApi
        .getKnowledge(personaId)
        .then((docs) => alive && setKnowledge(Array.isArray(docs) ? docs : []))
        .catch(() => {});
    })();

    voiceApi?.list?.().then((v) => alive && Array.isArray(v) && setVoices(v)).catch(() => {});
    typeMakerApi
      ?.list?.()
      .then((rows) => {
        if (alive && Array.isArray(rows) && rows.length > 0) {
          setTypeOptions(rows);
          setPreviewTypeId((prev) => prev || rows[0].id);
        }
      })
      .catch(() => {});

    return () => {
      alive = false;
    };
  }, [personaId]);

  useEffect(() => {
    if (tab !== 'preview' || !persona || !previewTypeId) return;
    let alive = true;
    setPreviewLoading(true);
    creativeAssetsApi
      .previewBlueprint({ typeId: previewTypeId, personaId: persona.persona_id })
      .then((bp) => alive && setPreviewBp(bp))
      .catch(() => alive && setPreviewBp(null))
      .finally(() => alive && setPreviewLoading(false));
    return () => {
      alive = false;
    };
  }, [tab, persona, previewTypeId]);

  if (notFound) {
    return <PersonaManualCreatePage initialId={personaId} />;
  }

  if (!persona) {
    return (
      <StandardLayout>
        <div className="p-8 text-on-surface-variant">
          {asText(loadError) || i18nT('common.loading')}
        </div>
      </StandardLayout>
    );
  }

  const startEdit = () => {
    snapshotRef.current = structuredClone(persona);
    setEditing(true);
    setSaveError('');
  };

  const cancelEdit = () => {
    if (snapshotRef.current) setPersona(snapshotRef.current);
    setEditing(false);
    setSaveError('');
  };

  const saveAll = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const payload = buildUpdatePayload(persona, rawManifest);
      await personaApi.update(persona.persona_id, payload, revision || undefined);
      const refreshed = await personaApi
        .getRawWithRevision(persona.persona_id)
        .catch(() => ({ data: payload, revision: revision + 1 }));
      setRawManifest(refreshed.data);
      setRevision(refreshed.revision);
      setEditing(false);
      toast('创作人格已保存', 'success');
    } catch {
      setSaveError('保存失败，请检查后端连接或版本冲突后重试');
    } finally {
      setSaving(false);
    }
  };

  const handleAddKnowledge = async () => {
    if (!kbTitle.trim() || !kbContent.trim()) return;
    setKbBusy(true);
    try {
      await personaApi.addKnowledge(persona.persona_id, {
        title: kbTitle.trim(),
        content: kbContent.trim(),
        source: 'manual',
      });
      setKbTitle('');
      setKbContent('');
      const docs = await personaApi.getKnowledge(persona.persona_id);
      setKnowledge(Array.isArray(docs) ? docs : []);
      toast('知识库文档已添加', 'success');
    } catch {
      toast('添加知识库文档失败', 'error');
    } finally {
      setKbBusy(false);
    }
  };

  const handleDeleteKnowledge = async (docId: string) => {
    try {
      await personaApi.deleteKnowledgeDoc(persona.persona_id, docId);
      setKnowledge((prev) => prev.filter((d) => d.id !== docId));
    } catch {
      toast('删除文档失败', 'error');
    }
  };

  const runRag = async (op: 'index' | 'status' | 'delete') => {
    setRagBusy(true);
    setRagStatusText('');
    try {
      if (op === 'index') {
        const r = await personaApi.ragIndex(persona.persona_id);
        setRagStatusText(`索引完成：${r.total_docs ?? 0} 篇文档，共 ${r.total_chunks ?? 0} 个切片`);
      } else if (op === 'status') {
        const r = await personaApi.ragStatus(persona.persona_id);
        setRagStatusText(
          `RAG 状态：${r.indexed ? '已建立向量索引' : '未建立索引'}（知识库文档 ${r.knowledge_doc_count ?? 0} 篇）`,
        );
      } else {
        await personaApi.ragDelete(persona.persona_id);
        setRagStatusText('向量索引已清除');
      }
    } catch {
      setRagStatusText('RAG 操作失败，请检查向量模型配置');
    } finally {
      setRagBusy(false);
    }
  };

  const handleDerive = async () => {
    setDeriveBusy(true);
    setDeriveMsg('');
    try {
      const created = await personaApi.derive(
        persona.persona_id,
        deriveAdjust.trim(),
        undefined,
        deriveName.trim() || undefined,
      );
      toast(`已派生新人格「${asText(created.persona_name)}」`, 'success');
      navigate({ to: '/persona/$personaId', params: { personaId: created.persona_id } });
    } catch {
      setDeriveMsg('派生失败，请稍后重试');
    } finally {
      setDeriveBusy(false);
    }
  };

  const handleDuplicate = async () => {
    try {
      const dup = await personaApi.duplicate(persona.persona_id);
      toast(`已复制为「${asText(dup.persona_name)}」`, 'success');
      navigate({ to: '/persona/$personaId', params: { personaId: dup.persona_id } });
    } catch {
      toast('复制人格失败', 'error');
    }
  };

  const handleExport = async () => {
    try {
      const data = await personaApi.export(persona.persona_id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${persona.persona_id}.persona.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast('导出失败', 'error');
    }
  };

  const exemplars = persona.exemplars ?? [];
  const updateExemplarList = (next: PersonaExemplar[]) => {
    setPersona({ ...persona, exemplars: next });
  };

  return (
    <StandardLayout>
      <div className="max-w-[1060px] mx-auto px-6 lg:px-8 py-7 space-y-5">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate({ to: '/persona' })}
            className="flex items-center gap-1.5 text-label-sm text-on-surface-variant hover:text-primary cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> 返回人格库
          </button>

          <div className="flex items-center gap-2">
            {!editing ? (
              <Button size="sm" onClick={startEdit}>
                <Pencil className="w-3.5 h-3.5" /> {i18nT('persona.k_a7f814c0')}
              </Button>
            ) : (
              <>
                <Button size="sm" variant="outline" onClick={cancelEdit}>
                  {i18nT('common.cancel')}
                </Button>
                <Button size="sm" onClick={() => void saveAll()} disabled={saving}>
                  <Save className="w-3.5 h-3.5" /> {saving ? '保存中...' : i18nT('common.save')}
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Header */}
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-title-lg font-semibold text-on-surface">
                {asText(persona.persona_name || persona.persona_id)}
              </h1>
              <Badge variant="default" className="font-mono">
                v{asText(persona.version || '2.0.0')}
              </Badge>
            </div>
            <p className="font-mono text-caption text-on-surface-variant mt-0.5">
              {asText(persona.persona_id)}
            </p>
          </div>
        </div>

        {saveError && (
          <div className="rounded-xl border border-error/30 bg-error/10 px-4 py-2.5 text-xs text-error">
            {asText(saveError)}
          </div>
        )}

        {/* 4 Business Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-outline-variant/30">
          {TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`persona-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-medium transition ${
                  active
                    ? 'border-primary text-primary'
                    : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Tab 1: 频道身份与六元叠加 */}
        {tab === 'bundle' && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-outline-variant/60 bg-surface-container-low p-5 grid md:grid-cols-2 gap-4">
              <Field label="创作者 / 频道名称">
                <input
                  disabled={!editing}
                  value={asText(persona.persona_name)}
                  onChange={(e) => setPersona({ ...persona, persona_name: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="默认绑定音色">
                <select
                  disabled={!editing}
                  value={asText(persona.voice_id)}
                  onChange={(e) => setPersona({ ...persona, voice_id: e.target.value })}
                  className={inputCls}
                >
                  <option value="">不预设（创作时按需选择）</option>
                  {voices.map((v) => (
                    <option key={v.voice_id} value={v.voice_id}>
                      {asText(v.voice_name || v.voice_id)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="创作者定位（Positioning）">
                <input
                  disabled={!editing}
                  value={asText(persona.positioning)}
                  onChange={(e) => setPersona({ ...persona, positioning: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="目标受众">
                <input
                  disabled={!editing}
                  value={asText(persona.audience)}
                  onChange={(e) => setPersona({ ...persona, audience: e.target.value })}
                  className={inputCls}
                />
              </Field>
              <Field label="擅长领域（逗号分隔）">
                <input
                  disabled={!editing}
                  value={textList(persona.knowledge_domains).join(', ')}
                  onChange={(e) =>
                    setPersona({
                      ...persona,
                      knowledge_domains: e.target.value
                        .split(/[,，]/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  className={inputCls}
                />
              </Field>
              <Field label="频道简介（Bio）">
                <input
                  disabled={!editing}
                  value={asText(persona.bio)}
                  onChange={(e) => setPersona({ ...persona, bio: e.target.value })}
                  className={inputCls}
                />
              </Field>
            </section>

            <SixElementBundleEditor
              mode="persona"
              readOnly={!editing}
              value={normalizeCreativeBundle(persona.bundle)}
              onChange={(nextBundle) => setPersona({ ...persona, bundle: nextBundle })}
            />
          </div>
        )}

        {/* Tab 2: 范例与知识库 RAG */}
        {tab === 'knowledge' && (
          <div className="space-y-6">
            {/* 代表作真实范例 */}
            <section className="rounded-2xl border border-outline-variant/60 bg-surface-container-low p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-on-surface">
                    代表作表达范例（{exemplars.length}）
                  </h3>
                  <p className="text-xs text-on-surface-variant">
                    真实口播开场、转折句与结尾升华范例将直接进入主/子 Agent 风格上下文（编辑模式可增删）。
                  </p>
                </div>
                {editing && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      updateExemplarList([
                        ...exemplars,
                        {
                          id: `ex_${Date.now().toString(36)}`,
                          title: '新范例',
                          kind: 'script',
                          content_text: '',
                          takeaway: '',
                        },
                      ])
                    }
                  >
                    <Plus className="w-3.5 h-3.5" /> 添加范例
                  </Button>
                )}
              </div>

              {exemplars.length === 0 ? (
                <p className="text-xs text-on-surface-variant py-4 text-center">
                  暂无代表作范例（点击右上角「编辑」后可添加）。
                </p>
              ) : (
                <div className="space-y-3">
                  {exemplars.map((ex, idx) => (
                    <div
                      key={ex.id || idx}
                      className="rounded-xl border border-outline-variant/50 bg-surface p-3.5 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          disabled={!editing}
                          value={asText(ex.title)}
                          onChange={(e) =>
                            updateExemplarList(
                              exemplars.map((item, i) =>
                                i === idx ? { ...item, title: e.target.value } : item,
                              ),
                            )
                          }
                          className="flex-1 rounded-lg border border-outline-variant bg-surface-container-low px-2.5 py-1 text-xs text-on-surface disabled:opacity-75"
                        />
                        <Badge variant="default">{asText(ex.kind)}</Badge>
                        {editing && (
                          <button
                            type="button"
                            onClick={() =>
                              updateExemplarList(exemplars.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-on-surface-variant hover:text-error"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <textarea
                        rows={3}
                        disabled={!editing}
                        value={asText(ex.content_text)}
                        onChange={(e) =>
                          updateExemplarList(
                            exemplars.map((item, i) =>
                              i === idx ? { ...item, content_text: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full rounded-lg border border-outline-variant bg-surface-container-low p-2.5 text-xs text-on-surface disabled:opacity-75"
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 知识库 RAG 文档 */}
            <section className="rounded-2xl border border-outline-variant/60 bg-surface-container-low p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-on-surface">
                    私域知识库 RAG（{knowledge.length} 篇）
                  </h3>
                  <p className="text-xs text-on-surface-variant">
                    沉淀创作者历史专栏、调研笔记与观点库，供编排阶段按语义检索引用。
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="outline" disabled={ragBusy} onClick={() => void runRag('status')}>
                    <Search className="w-3.5 h-3.5" /> 索引状态
                  </Button>
                  <Button size="sm" variant="outline" disabled={ragBusy} onClick={() => void runRag('index')}>
                    重建向量索引
                  </Button>
                </div>
              </div>

              {ragStatusText && (
                <div className="rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary">
                  {asText(ragStatusText)}
                </div>
              )}

              <div className="rounded-xl border border-outline-variant/50 bg-surface p-3.5 space-y-2.5">
                <input
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                  placeholder="新知识文档标题（如：2026 芯片供应链深度笔记）"
                  className={inputCls}
                />
                <textarea
                  rows={3}
                  value={kbContent}
                  onChange={(e) => setKbContent(e.target.value)}
                  placeholder="粘贴 Markdown / 纯文本知识正文..."
                  className={inputCls}
                />
                <div className="flex justify-end">
                  <Button size="sm" disabled={kbBusy} onClick={() => void handleAddKnowledge()}>
                    <Plus className="w-3.5 h-3.5" /> {kbBusy ? '添加中...' : '添加到知识库'}
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                {knowledge.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-outline-variant/40 bg-surface p-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-on-surface">
                        {asText(doc.title || doc.id)}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-on-surface-variant">
                        {asText(doc.content)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteKnowledge(doc.id)}
                      className="rounded p-1 text-on-surface-variant hover:text-error"
                      title="删除文档"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* Tab 3: 叠加效果预览（BlueprintResolver 实时联调） */}
        {tab === 'preview' && (
          <div className="space-y-4" data-testid="persona-overlay-preview">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-outline-variant/60 bg-surface-container-low p-4">
              <div>
                <h3 className="text-sm font-semibold text-on-surface">
                  视频类型 × Persona 实时叠加合成预览
                </h3>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  切换不同视频类型，直观验证最终合并生效的工具、Skill、素材库、CSS 视觉主题与提示词来源。
                </p>
              </div>
              <select
                value={previewTypeId}
                data-testid="overlay-preview-type-select"
                onChange={(e) => setPreviewTypeId(e.target.value)}
                className="rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface outline-none focus:border-primary"
              >
                {typeOptions.length > 0 ? (
                  typeOptions.map((t) => (
                    <option key={t.id} value={t.id}>
                      {asText(t.name)} ({asText(t.id)})
                    </option>
                  ))
                ) : (
                  <option value="knowledge_longform">知识区长片 (knowledge_longform)</option>
                )}
              </select>
            </div>

            {previewLoading ? (
              <div className="py-12 text-center text-xs text-on-surface-variant">
                正在由 BlueprintResolver 合成权威蓝图...
              </div>
            ) : previewBp ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 视觉主题与动效 */}
                <div className="rounded-2xl border border-outline-variant/50 bg-surface-container p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold text-on-surface">CSS 视频视觉主题</h4>
                    <ProvenanceTag source={previewBp.provenance?.visual_theme ?? 'default'} />
                  </div>
                  <div className="text-sm font-semibold text-on-surface">
                    {asText(previewBp.visual_theme?.name || previewBp.visual_theme_id)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {textList(previewBp.visual_theme?.preview_swatches).map((hex, i) => (
                      <span
                        key={i}
                        className="h-4 w-4 rounded-full border border-black/20"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                  <div className="pt-2 border-t border-outline-variant/30 text-xs text-on-surface-variant">
                    动效流派：<strong className="text-on-surface">{asText(previewBp.animation_style?.genre)}</strong>
                    {previewBp.animation_style?.motion_temperament && (
                      <p className="mt-1">{asText(previewBp.animation_style.motion_temperament)}</p>
                    )}
                  </div>
                </div>

                {/* 挂载的 Creative Skills */}
                <div className="rounded-2xl border border-outline-variant/50 bg-surface-container p-4 space-y-2.5">
                  <h4 className="text-xs font-semibold text-on-surface">
                    生效 Creative Skills（{previewBp.skills?.length ?? 0}）
                  </h4>
                  <div className="space-y-1.5">
                    {(previewBp.skills ?? []).map((sk) => (
                      <div
                        key={sk.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-medium text-on-surface">
                          {asText(sk.name || sk.id)}
                        </span>
                        <ProvenanceTag source={previewBp.provenance?.skills?.[sk.id] ?? 'type'} />
                      </div>
                    ))}
                  </div>
                </div>

                {/* 语义能力 */}
                <div className="rounded-2xl border border-outline-variant/50 bg-surface-container p-4 space-y-2">
                  <h4 className="text-xs font-semibold text-on-surface">语义能力偏好</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {textList(previewBp.capabilities?.preferred).map((cap) => (
                      <span
                        key={`p-${cap}`}
                        className="rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] text-primary"
                      >
                        优先: {cap}
                      </span>
                    ))}
                    {textList(previewBp.capabilities?.disabled).map((cap) => (
                      <span
                        key={`d-${cap}`}
                        className="rounded-full bg-error/15 px-2.5 py-0.5 text-[11px] text-error line-through"
                      >
                        禁用: {cap}
                      </span>
                    ))}
                  </div>
                </div>

                {/* 绑定素材库与音色 */}
                <div className="rounded-2xl border border-outline-variant/50 bg-surface-container p-4 space-y-2">
                  <h4 className="text-xs font-semibold text-on-surface">素材库优先级 & 绑定音色</h4>
                  <p className="text-xs text-on-surface-variant">
                    素材库：{textList(previewBp.media_sources).join(' > ') || '默认工作区'}
                  </p>
                  <div className="flex items-center justify-between text-xs text-on-surface-variant">
                    <span>绑定音色：{asText(previewBp.voice_id) || '未指定（创作时按需选择）'}</span>
                    <ProvenanceTag source={previewBp.provenance?.voice_id ?? 'default'} />
                  </div>
                </div>

                {/* 分层合并后的导演提示词 */}
                <div className="md:col-span-2 rounded-2xl border border-outline-variant/50 bg-surface-container p-4 space-y-2.5">
                  <h4 className="text-xs font-semibold text-on-surface">
                    分层合成导演提示词（prompts.py &lt; VideoType &lt; Persona）
                  </h4>
                  <div className="space-y-2">
                    {Object.entries(previewBp.prompts?.slots ?? {}).map(([key, slot]) => (
                      <div key={key} className="rounded-xl bg-surface p-3 space-y-1">
                        <div className="flex items-center justify-between">
                          <code className="text-[11px] font-semibold text-primary">{key}</code>
                          <ProvenanceTag source={previewBp.provenance?.prompts?.[key] ?? 'type'} />
                        </div>
                        <p className="whitespace-pre-wrap text-xs text-on-surface">
                          {asText(slot?.text)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-on-surface-variant">
                未能加载蓝图预览，请确认后端已启动。
              </div>
            )}
          </div>
        )}

        {/* Tab 4: 派生与导入导出 */}
        {tab === 'derive' && (
          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-outline-variant/60 bg-surface-container-low p-5 space-y-3">
              <h3 className="text-sm font-semibold text-on-surface">增量派生新人格</h3>
              <p className="text-xs text-on-surface-variant">
                以当前六元人格包为基底，说明调整方向，快速派生一个面向新栏目或新受众的子人格。
              </p>
              <input
                value={deriveName}
                onChange={(e) => setDeriveName(e.target.value)}
                placeholder="新派生人格名称（可选）"
                className={inputCls}
              />
              <textarea
                rows={3}
                value={deriveAdjust}
                onChange={(e) => setDeriveAdjust(e.target.value)}
                placeholder="例如：保留同样的冷峻商业洞察，但节奏改得更适配 9:16 竖屏短片..."
                className={inputCls}
              />
              {deriveMsg && <p className="text-xs text-error">{asText(deriveMsg)}</p>}
              <Button size="sm" disabled={deriveBusy} onClick={() => void handleDerive()}>
                <GitBranch className="w-3.5 h-3.5" /> {deriveBusy ? '派生中...' : '生成派生人格'}
              </Button>
            </div>

            <div className="rounded-2xl border border-outline-variant/60 bg-surface-container-low p-5 space-y-3">
              <h3 className="text-sm font-semibold text-on-surface">复制与备份导出</h3>
              <p className="text-xs text-on-surface-variant">
                完整复制或导出当前 Persona 的六元蓝图、代表作范例与知识库 JSON，便于迁移或团队共享。
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={() => void handleDuplicate()}>
                  <Copy className="w-3.5 h-3.5" /> 复制人格副本
                </Button>
                <Button size="sm" variant="outline" onClick={() => void handleExport()}>
                  <Download className="w-3.5 h-3.5" /> 导出 JSON 文件
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </StandardLayout>
  );
}

function ProvenanceTag({ source }: { source: ProvenanceSource }) {
  const cfg = PROVENANCE_LABEL[source] ?? PROVENANCE_LABEL.default;
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${cfg.cls}`}>
      {cfg.text}
    </span>
  );
}

const inputCls =
  'w-full bg-surface rounded-cw-sm px-3 py-2 text-body-sm text-on-surface outline-none border border-outline-variant/40 focus:border-primary disabled:opacity-70';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-label-sm text-on-surface-variant mb-1.5">{label}</span>
      {children}
    </label>
  );
}
