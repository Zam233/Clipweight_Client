import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { personaApi, voiceApi } from '@/services/api';
import type { VoiceRecord } from '@/types/voice';
import { Button } from '@/components/ui';
import { toast } from '@/stores/toastStore';
import { asText } from '@/lib/render';
import { SixElementBundleEditor } from '@/features/creative-bundle';
import {
  EMPTY_CREATIVE_BUNDLE,
  type CreativeBundle,
} from '@/types/creativeBundle';
import type { PersonaExemplar } from '@/types/persona';
import { ArrowLeft, Plus, Save, Sparkles, Trash2 } from 'lucide-react';

/**
 * PersonaManualCreatePage（独立路由 `/persona/new`，同时保留 Detail 回退）。
 *
 * 彻底删除旧版 academic_density / slang_ratio / max_sentence_len / shotMs / loudness 等数值输入框，
 * 重构为三段式频道基因表单：
 * 1. 频道身份与默认音色
 * 2. 六元叠加配置（SixElementBundleEditor mode="persona"，留空即继承视频类型）
 * 3. 初始代表作真实范例（零毫秒数值）
 */
export function PersonaManualCreatePage({ initialId = '' }: { initialId?: string } = {}) {
  useTranslation();
  const navigate = useNavigate();

  const [personaId, setPersonaId] = useState(
    initialId || `persona_${Date.now().toString(36).slice(-4)}`,
  );
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [positioning, setPositioning] = useState('');
  const [audience, setAudience] = useState('');
  const [domains, setDomains] = useState('');
  const [voiceId, setVoiceId] = useState('');
  const [voices, setVoices] = useState<VoiceRecord[]>([]);
  const [bundle, setBundle] = useState<CreativeBundle>(() => structuredClone(EMPTY_CREATIVE_BUNDLE));
  const [exemplars, setExemplars] = useState<PersonaExemplar[]>([
    { id: 'ex_1', title: '代表作开场钩子', kind: 'hook', content_text: '', takeaway: '' },
  ]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    voiceApi
      ?.list?.()
      .then((v) => {
        if (alive && Array.isArray(v)) setVoices(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const addExemplar = () => {
    setExemplars((prev) => [
      ...prev,
      {
        id: `ex_${prev.length + 1}_${Date.now().toString(36).slice(-3)}`,
        title: '',
        kind: 'script',
        content_text: '',
        takeaway: '',
      },
    ]);
  };

  const updateExemplar = (index: number, patch: Partial<PersonaExemplar>) => {
    setExemplars((prev) => prev.map((ex, i) => (i === index ? { ...ex, ...patch } : ex)));
  };

  const removeExemplar = (index: number) => {
    setExemplars((prev) => prev.filter((_, i) => i !== index));
  };

  const save = async () => {
    const pid = personaId.trim();
    const pname = name.trim();
    if (!pid || !pname) {
      setError(i18nT('persona.k_76844b73'));
      return;
    }
    setBusy(true);
    setError('');
    const validExemplars = exemplars
      .map((ex, idx) => ({
        ...ex,
        id: ex.id || `ex_${idx + 1}`,
        title: ex.title.trim() || `范例 ${idx + 1}`,
        content_text: ex.content_text.trim(),
        takeaway: (ex.takeaway ?? '').trim(),
      }))
      .filter((ex) => ex.content_text.length > 0);

    const manifest = {
      schema_version: 2,
      persona_id: pid,
      persona_name: pname,
      version: '2.0.0',
      bio: bio.trim(),
      description: bio.trim(),
      positioning: positioning.trim(),
      audience: audience.trim(),
      knowledge_domains: domains
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
      voice_id: voiceId.trim(),
      bundle,
      exemplars: validExemplars,
    };
    try {
      await personaApi.create(manifest as never);
      toast(i18nT('persona.k_893ad220'), 'success');
      navigate({ to: '/persona/$personaId', params: { personaId: pid } });
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response?.status;
      setError(status === 409 ? i18nT('persona.k_ff3ebecb') : i18nT('persona.k_23f89fdc'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-surface">
      <div className="max-w-[980px] mx-auto px-6 lg:px-8 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate({ to: '/persona' })}
            className="flex items-center gap-1.5 text-label-sm text-on-surface-variant hover:text-primary cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> {i18nT('persona.k_74ec6717')}
          </button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate({ to: '/persona/forge' })}
          >
            <Sparkles className="w-3.5 h-3.5" /> 改用 AI 对话捏人格
          </Button>
        </div>

        <div>
          <h1 className="text-title-lg font-semibold text-on-surface">
            手动创建创作人格（Persona 频道基因包）
          </h1>
          <p className="text-body-sm text-on-surface-variant mt-1">
            Persona 不靠学术密度或切镜滑块定义——用真实频道身份、绑定音色、六元风格叠加与代表作范例塑造辨识度。
          </p>
        </div>

        {error && (
          <div className="px-3.5 py-2.5 rounded-cw-sm bg-error/10 border border-error/30 text-error text-label-sm">
            {asText(error)}
          </div>
        )}

        {/* 第一段：频道身份与默认音色 */}
        <section className="rounded-2xl border border-outline-variant/60 bg-surface-container p-5 space-y-4">
          <h2 className="text-sm font-semibold text-on-surface">一、频道身份与声音标识</h2>
          <div className="grid md:grid-cols-2 gap-4">
            <Field label="Persona ID *">
              <input
                value={personaId}
                onChange={(e) => setPersonaId(e.target.value)}
                data-testid="persona-manual-id"
                className={inputCls}
              />
            </Field>
            <Field label="创作者 / 频道名称 *">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：冷峻科技商业观察"
                data-testid="persona-manual-name"
                className={inputCls}
              />
            </Field>
            <Field label="创作者定位（Positioning）">
              <input
                value={positioning}
                onChange={(e) => setPositioning(e.target.value)}
                placeholder="例如：用一线产业视角拆解 AI 与半导体暗战"
                className={inputCls}
              />
            </Field>
            <Field label="目标受众">
              <input
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                placeholder="例如：科技从业者、产品经理、深度商业读者"
                className={inputCls}
              />
            </Field>
            <Field label="擅长知识领域（逗号分隔）">
              <input
                value={domains}
                onChange={(e) => setDomains(e.target.value)}
                placeholder="AI, 商业史, 半导体, 媒介批评"
                className={inputCls}
              />
            </Field>
            <Field label="默认绑定音色（本轮未指定且无口播原声时生效）">
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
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
            <div className="md:col-span-2">
              <Field label="频道简介（Bio）">
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="一句话介绍你频道的独特视角与气场..."
                  className={inputCls}
                />
              </Field>
            </div>
          </div>
        </section>

        {/* 第二段：六元叠加配置 */}
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-on-surface px-1">
            二、六元风格叠加配置（可选，空项自动沿用所选视频类型）
          </h2>
          <SixElementBundleEditor mode="persona" value={bundle} onChange={setBundle} />
        </section>

        {/* 第三段：初始代表作范例 */}
        <section className="rounded-2xl border border-outline-variant/60 bg-surface-container p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-on-surface">
                三、代表作表达范例（可选，胜过一百条抽象参数）
              </h2>
              <p className="text-xs text-on-surface-variant mt-0.5">
                贴入 1–2 段最能代表你口吻、转折方式或开场抓力的真实口播稿/金句片段。
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={addExemplar}>
              <Plus className="w-3.5 h-3.5" /> 添加范例
            </Button>
          </div>

          <div className="space-y-3">
            {exemplars.map((ex, idx) => (
              <div
                key={ex.id}
                className="rounded-xl border border-outline-variant/50 bg-surface p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={ex.title}
                    onChange={(e) => updateExemplar(idx, { title: e.target.value })}
                    placeholder="范例标题（如：高能反问开场）"
                    className="flex-1 rounded-lg border border-outline-variant bg-surface-container-low px-2.5 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                  />
                  <select
                    value={ex.kind}
                    onChange={(e) =>
                      updateExemplar(idx, { kind: e.target.value as PersonaExemplar['kind'] })
                    }
                    className="rounded-lg border border-outline-variant bg-surface-container-low px-2.5 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                  >
                    <option value="hook">开场钩子 (hook)</option>
                    <option value="script">正文口播稿 (script)</option>
                    <option value="ending">结尾升华 (ending)</option>
                    <option value="clip">镜头参考 (clip)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => removeExemplar(idx)}
                    className="rounded p-1.5 text-on-surface-variant hover:text-error"
                    aria-label="删除范例"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={ex.content_text}
                  onChange={(e) => updateExemplar(idx, { content_text: e.target.value })}
                  placeholder="贴入真实文案片段，例如：所有人都在聊算力，但真正卡住全球 AI 脖子的其实是电网变压器..."
                  className="w-full rounded-lg border border-outline-variant bg-surface-container-low p-2.5 text-xs text-on-surface outline-none focus:border-primary"
                />
                <input
                  value={ex.takeaway ?? ''}
                  onChange={(e) => updateExemplar(idx, { takeaway: e.target.value })}
                  placeholder="亮点备注（可选，告诉 Agent 这段好在哪里）"
                  className="w-full rounded-lg border border-outline-variant bg-surface-container-low px-2.5 py-1.5 text-xs text-on-surface outline-none focus:border-primary"
                />
              </div>
            ))}
          </div>
        </section>

        <div className="flex justify-end pb-8">
          <Button onClick={() => void save()} disabled={busy} data-testid="persona-manual-save-btn">
            <Save className="w-4 h-4" />
            {busy ? i18nT('persona.k_1680b04b') : i18nT('persona.k_f7e00aed')}
          </Button>
        </div>
      </div>
    </div>
  );
}

const inputCls =
  'w-full bg-surface rounded-cw-sm px-3 py-2 text-body-sm text-on-surface outline-none border border-outline-variant/40 focus:border-primary';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-label-sm text-on-surface-variant mb-1.5">{label}</span>
      {children}
    </label>
  );
}
