import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, Link } from '@tanstack/react-router';
import { typeMakerApi, type TypeDefinition } from '@/services/api';
import { Button, Badge } from '@/components/ui';
import { toast } from '@/stores/toastStore';
import { asText, textList } from '@/lib/render';
import { SixElementBundleEditor } from '@/features/creative-bundle';
import { normalizeCreativeBundle } from '@/types/creativeBundle';
import { AlertTriangle, ArrowLeft, CheckCircle2, GitFork, Pencil, Plug, Save, Trash2, Upload, X } from 'lucide-react';

/**
 * TypeDetailPage（`/settings/type-maker/$typeId`）— 视频类型详情与六元工艺编辑页。
 *
 * 3 个清晰 Tab：
 * 1. 六元工艺蓝图（SixElementBundleEditor，彻底零滑块/零毫秒输入）
 * 2. 封面与基础信息（名称、简介、标签、封面上传）
 * 3. 原始声明（只读 JSON + 历史参数迁移留痕）
 *
 * 官方内置类型默认只读，顶部提供一键「复制为我的类型（Fork）」弹窗。
 */
export function TypeDetailPage() {
  useTranslation();
  const { typeId = '' } = useParams({ strict: false }) as { typeId?: string };
  const navigate = useNavigate();

  const [definition, setDefinition] = useState<TypeDefinition | null>(null);
  const [draft, setDraft] = useState<TypeDefinition | null>(null);
  const [tab, setTab] = useState<'bundle' | 'meta' | 'json'>('bundle');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Fork 弹窗状态
  const [forkOpen, setForkOpen] = useState(false);
  const [forkId, setForkId] = useState('');
  const [forkName, setForkName] = useState('');
  const [forking, setForking] = useState(false);

  useEffect(() => {
    let alive = true;
    setError('');
    setEditing(false);
    (async () => {
      try {
        const data = await typeMakerApi.get(typeId);
        if (alive) {
          const normalized: TypeDefinition = {
            ...data,
            bundle: normalizeCreativeBundle(data.bundle ?? { prompts: data.prompts }),
          };
          setDefinition(normalized);
          setDraft(normalized);
          setForkId(`${data.id}_my_${Date.now().toString(36).slice(-4)}`);
          setForkName(`${data.name}（自定义副本）`);
        }
      } catch {
        if (alive) setError(i18nT('admin_typeDetail.k_2b4910c2'));
      }
    })();
    return () => {
      alive = false;
    };
  }, [typeId]);

  if (!definition) {
    return (
      <div className="p-8 text-on-surface-variant">
        {asText(error) || i18nT('common.loading')}
      </div>
    );
  }

  const d = draft ?? definition;
  const builtin = Boolean(definition.builtin);
  const currentBundle = normalizeCreativeBundle(d.bundle);

  const save = async () => {
    if (!draft || busy) return;
    setBusy(true);
    setError('');
    try {
      const clean = {
        id: draft.id,
        name: draft.name,
        description: draft.description,
        tags: draft.tags ?? [],
        cover_image: draft.cover_image ?? '',
        sort_order: draft.sort_order ?? 100,
        forked_from: draft.forked_from ?? '',
        bundle: normalizeCreativeBundle(draft.bundle),
      };
      const v = await typeMakerApi.validate(clean);
      if (!v.ok) {
        setError(
          (v.errors ?? []).map((e) => e.message).join('；') ||
            i18nT('admin_typeDetail.k_2da7449d'),
        );
        return;
      }
      await typeMakerApi.update(typeId, clean);
      setDefinition(draft);
      setEditing(false);
      toast(i18nT('admin_typeDetail.k_ff0ca823'), 'success');
    } catch {
      setError(i18nT('admin_typeDetail.k_5ed0c991'));
    } finally {
      setBusy(false);
    }
  };

  const handleForkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedId = forkId.trim().toLowerCase();
    if (!cleanedId || !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(cleanedId)) {
      setError('克隆新类型 ID 仅支持小写字母、数字、下划线和连字符（2–64 字符）');
      return;
    }
    setForking(true);
    setError('');
    try {
      await typeMakerApi.fork(definition.id, {
        new_id: cleanedId,
        new_name: forkName.trim() || `${definition.name}（自定义副本）`,
      });
      setForkOpen(false);
      toast(`已克隆为可编辑类型「${cleanedId}」`, 'success');
      navigate({ to: '/settings/type-maker/$typeId', params: { typeId: cleanedId } });
    } catch (err) {
      setError(err instanceof Error ? err.message : '克隆类型失败');
    } finally {
      setForking(false);
    }
  };

  const handleCoverUpload = async (file: File) => {
    setBusy(true);
    try {
      const res = await typeMakerApi.uploadCover(typeId, file);
      setDefinition((prev) => (prev ? { ...prev, cover_url: res.cover_url } : prev));
      setDraft((prev) => (prev ? { ...prev, cover_url: res.cover_url } : prev));
      toast('封面已更新', 'success');
    } catch {
      setError('封面上传失败');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await typeMakerApi.remove(typeId);
      toast(i18nT('admin_typeDetail.k_f484bba2'), 'success');
      navigate({ to: '/types' });
    } catch {
      setError(i18nT('admin_typeDetail.k_516617f7'));
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-surface">
      <div className="max-w-[1040px] mx-auto px-8 py-8">
        {/* Top Actions */}
        <div className="flex flex-wrap items-center gap-3 mb-5">
          <button
            type="button"
            onClick={() => navigate({ to: '/types' })}
            className="flex items-center gap-1.5 text-label-sm text-on-surface-variant hover:text-primary"
          >
            <ArrowLeft className="w-4 h-4" /> 返回类型目录
          </button>

          <div className="ml-auto flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={builtin ? 'default' : 'outline'}
              data-testid="type-detail-fork-btn"
              onClick={() => setForkOpen(true)}
            >
              <GitFork className="w-3.5 h-3.5" /> 复制为我的类型（Fork）
            </Button>

            {!editing ? (
              <Button
                size="sm"
                variant={builtin ? 'outline' : 'default'}
                onClick={() => setEditing(true)}
                disabled={builtin}
                title={builtin ? i18nT('admin_typeDetail.k_bcb76a58') : ''}
              >
                <Pencil className="w-3.5 h-3.5" /> {i18nT('persona.k_a7f814c0')}
              </Button>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDraft(definition);
                    setEditing(false);
                  }}
                >
                  <X className="w-3.5 h-3.5" /> {i18nT('common.cancel')}
                </Button>
                <Button size="sm" onClick={() => void save()} disabled={busy}>
                  <Save className="w-3.5 h-3.5" /> {i18nT('common.save')}
                </Button>
              </>
            )}

            <Button
              size="sm"
              variant="outline"
              onClick={() => setConfirmDelete(true)}
              disabled={builtin}
              title={builtin ? i18nT('admin_typeDetail.k_b1926670') : ''}
            >
              <Trash2 className="w-3.5 h-3.5" /> {i18nT('common.delete')}
            </Button>
          </div>
        </div>

        {/* Title */}
        <div className="flex items-center gap-3 mb-1">
          <h1 className="text-title-lg font-semibold text-on-surface">{asText(definition.name)}</h1>
          <Badge variant={builtin ? 'default' : 'success'}>
            {builtin ? i18nT('settingsPanels.k_09ceea76') : i18nT('settingsPanels.k_c493338e')}
          </Badge>
          {definition.forked_from && (
            <Badge variant="default">派生自 {asText(definition.forked_from)}</Badge>
          )}
        </div>
        <p className="font-mono text-caption text-on-surface-variant mb-1">{asText(definition.id)}</p>
        <p className="text-body-sm text-on-surface-variant mb-5">
          {asText(definition.description) || i18nT('settingsPanels.k_f142349b')}
        </p>

        {builtin && (
          <div className="mb-5 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-xs text-on-surface-variant">
            当前为官方内置视频类型（只读基线）。点击右上角「复制为我的类型（Fork）」即可一键克隆为完整可编辑的自定义六元工艺包。
          </div>
        )}

        {/* 插件依赖状态条（来自 <type_id>.plugins.json 与实时 PluginLoader 校验） */}
        {definition.plugin_check && definition.plugin_check.required_plugins.length > 0 && (
          <div
            data-testid="type-detail-plugin-requirements"
            className={`mb-5 rounded-xl border px-4 py-3 text-xs space-y-2 ${
              definition.plugin_check.ok
                ? 'border-outline-variant/40 bg-surface-container-low'
                : 'border-amber-500/40 bg-amber-500/10'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium text-on-surface">
                {definition.plugin_check.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <span>
                  使用此类型需安装并启用 {definition.plugin_check.required_plugins.length} 个插件
                </span>
              </div>
              {!definition.plugin_check.ok && (
                <Link
                  to="/settings/plugins"
                  className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                >
                  <Plug className="w-3.5 h-3.5" />
                  前往插件管理启用/安装 →
                </Link>
              )}
            </div>
            {definition.plugin_check.message && (
              <p className="text-amber-300">{asText(definition.plugin_check.message)}</p>
            )}
            <div className="flex flex-wrap gap-1.5">
              {definition.plugin_check.required_plugins.map((req) => (
                <span
                  key={req.plugin_id}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 border text-[11px] ${
                    req.status === 'satisfied'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : req.status === 'disabled'
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-error/40 bg-error/15 text-error'
                  }`}
                >
                  <span className="font-mono">{asText(req.plugin_id)}</span>
                  <span>
                    {req.status === 'satisfied'
                      ? '已启用'
                      : req.status === 'disabled'
                        ? '未启用'
                        : '未安装'}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-cw-sm border border-error/30 bg-error/10 px-3 py-2 text-error text-label-sm">
            {asText(error)}
          </div>
        )}

        {confirmDelete && (
          <div className="mb-4 rounded-cw-md border border-error/30 bg-error/10 p-3 flex items-center gap-3">
            <span className="text-label-sm text-error">
              {i18nT('admin_typeDetail.k_44d8f2f6')}
              {asText(definition.name)}」？
            </span>
            <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>
              {i18nT('common.cancel')}
            </Button>
            <Button size="sm" onClick={() => void remove()} disabled={busy}>
              {i18nT('admin_typeDetail.k_3c06abe1')}
            </Button>
          </div>
        )}

        {/* Fork 弹窗 */}
        {forkOpen && (
          <form
            onSubmit={handleForkSubmit}
            data-testid="type-fork-modal"
            className="mb-5 rounded-2xl border border-primary/40 bg-surface-container p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-on-surface">
                克隆「{asText(definition.name)}」为我的自定义类型
              </h3>
              <button
                type="button"
                onClick={() => setForkOpen(false)}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs">
                <span className="text-on-surface-variant">新类型 ID *</span>
                <input
                  value={forkId}
                  onChange={(e) => setForkId(e.target.value)}
                  data-testid="type-fork-id-input"
                  className={inputCls}
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="text-on-surface-variant">新类型名称</span>
                <input
                  value={forkName}
                  onChange={(e) => setForkName(e.target.value)}
                  className={inputCls}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setForkOpen(false)}>
                取消
              </Button>
              <Button type="submit" size="sm" disabled={forking}>
                <GitFork className="w-3.5 h-3.5" />
                {forking ? '克隆中...' : '确认克隆并编辑'}
              </Button>
            </div>
          </form>
        )}

        {/* 3 个清晰 Tab */}
        <div className="flex gap-1 border-b border-outline-variant/25 mb-5">
          {(
            [
              ['bundle', '六元工艺蓝图'],
              ['meta', '封面与基础信息'],
              ['json', '原始声明（只读 JSON）'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3.5 py-2 text-label-sm border-b-2 transition ${
                tab === key
                  ? 'border-primary text-primary font-medium'
                  : 'border-transparent text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Tab 1: 六元工艺蓝图 */}
        {tab === 'bundle' && (
          <SixElementBundleEditor
            mode="type"
            value={currentBundle}
            readOnly={!editing || builtin}
            onChange={(nextBundle) => setDraft({ ...d, bundle: nextBundle })}
          />
        )}

        {/* Tab 2: 封面与基础信息 */}
        {tab === 'meta' && (
          <div className="grid md:grid-cols-2 gap-4 rounded-2xl border border-outline-variant/50 bg-surface-container-low p-5">
            <Field label="展示名称">
              <input
                disabled={!editing || builtin}
                value={asText(d.name)}
                onChange={(e) => setDraft({ ...d, name: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="分类标签（逗号分隔）">
              <input
                disabled={!editing || builtin}
                value={textList(d.tags).join(', ')}
                onChange={(e) =>
                  setDraft({
                    ...d,
                    tags: e.target.value
                      .split(/[,，]/)
                      .map((x) => x.trim())
                      .filter(Boolean),
                  })
                }
                className={inputCls}
              />
            </Field>
            <div className="md:col-span-2">
              <Field label="简介说明">
                <textarea
                  rows={3}
                  disabled={!editing || builtin}
                  value={asText(d.description)}
                  onChange={(e) => setDraft({ ...d, description: e.target.value })}
                  className={inputCls}
                />
              </Field>
            </div>
            <div className="md:col-span-2 space-y-2">
              <span className="block text-label-sm text-on-surface-variant">封面图预览</span>
              <div className="flex items-center gap-4">
                {d.cover_url ? (
                  <img
                    src={d.cover_url}
                    alt={asText(d.name)}
                    className="h-24 w-40 rounded-xl object-cover border border-outline-variant/40"
                  />
                ) : (
                  <div className="flex h-24 w-40 items-center justify-center rounded-xl border border-dashed border-outline-variant text-xs text-on-surface-variant">
                    暂无封面
                  </div>
                )}
                {!builtin && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-outline-variant px-3 py-1.5 text-xs text-on-surface hover:border-primary">
                    <Upload className="w-3.5 h-3.5" />
                    上传/更换封面
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleCoverUpload(f);
                      }}
                    />
                  </label>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: 原始声明（只读 JSON） */}
        {tab === 'json' && (
          <div className="space-y-4">
            {d.plugin_requirements && (
              <div className="rounded-xl border border-primary/25 bg-surface-container-low p-3 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-on-surface">
                  <span>插件依赖清单（{asText(d.id)}.plugins.json）</span>
                  <span className="font-mono text-[10px] text-on-surface-variant">
                    {d.plugin_requirements.required_plugins.length} required
                  </span>
                </div>
                <pre className="bg-surface border border-outline-variant/40 rounded-cw-sm p-3 text-caption overflow-auto max-h-[260px]">
                  {JSON.stringify(d.plugin_requirements, null, 2)}
                </pre>
              </div>
            )}
            <pre className="bg-surface-container border border-outline-variant/40 rounded-cw-md p-4 text-caption overflow-auto max-h-[540px]">
              {JSON.stringify(d, null, 2)}
            </pre>
            {d.legacy_compat && Object.keys(d.legacy_compat).length > 0 && (
              <details className="rounded-xl border border-outline-variant/40 bg-surface-container-low p-3 text-xs">
                <summary className="cursor-pointer font-medium text-on-surface-variant">
                  旧版参数迁移留痕（只读）
                </summary>
                <pre className="mt-2 overflow-auto text-[11px] text-on-surface-variant">
                  {JSON.stringify(d.legacy_compat, null, 2)}
                </pre>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const inputCls =
  'w-full bg-surface rounded-cw-sm px-3 py-2 text-body-sm border border-outline-variant/40 focus:border-primary outline-none disabled:opacity-70';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-label-sm text-on-surface-variant mb-1.5">{label}</span>
      {children}
    </label>
  );
}
