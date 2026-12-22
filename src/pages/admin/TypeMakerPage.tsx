import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { ConsoleShell, ConsoleHeading } from './ConsoleShell';
import { typeMakerApi } from '@/services/api';
import type { TypeListItem } from '@/services/api/typeMaker';
import { Button, Badge } from '@/components/ui';
import { asText, textList } from '@/lib/render';
import { toast } from '@/stores/toastStore';
import {
  BundleSummaryBadges,
  SixElementBundleEditor,
} from '@/features/creative-bundle';
import {
  EMPTY_CREATIVE_BUNDLE,
  type CreativeBundle,
} from '@/types/creativeBundle';
import {
  CheckCircle2,
  GitFork,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';

function apiErrorText(e: unknown, action: string): string {
  const err = e as {
    code?: string;
    response?: { status?: number; data?: { detail?: unknown } };
  };
  const status = err?.response?.status;
  const detail = err?.response?.data?.detail;
  if (err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED' || status === undefined) {
    return i18nT('admin_typeMaker.k_4eabd4ae', { v0: action });
  }
  if (typeof detail === 'string' && detail.trim()) return `${action}：${detail}`;
  if (status === 404) return i18nT('admin_typeMaker.k_190374db', { v0: action });
  if (status === 400) return i18nT('admin_typeMaker.k_c8a3ecf6', { v0: action });
  if (status === 409) return i18nT('admin_typeMaker.k_cfb1614e', { v0: action });
  return `${action}：HTTP ${status}`;
}

/**
 * TypeMakerPage（`/settings/type-maker`）— 手动创建与管理六元视频类型工艺包。
 *
 * 彻底移除旧版毫秒时长（shot_duration / cut_interval_ms）与滑块配置，
 * 直接通过统一 SixElementBundleEditor(mode="type") 装配六元蓝图。
 */
export function TypeMakerPage() {
  useTranslation();
  const navigate = useNavigate();

  const [types, setTypes] = useState<TypeListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  // 手动新建表单状态
  const [newId, setNewId] = useState('');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTags, setNewTags] = useState('');
  const [bundle, setBundle] = useState<CreativeBundle>(() => ({
    ...EMPTY_CREATIVE_BUNDLE,
    visual_theme_id: 'editorial_dark_gold',
    animation_style: {
      ...EMPTY_CREATIVE_BUNDLE.animation_style,
      genre: 'editorial_clean',
    },
  }));

  const reload = async () => {
    try {
      const list = await typeMakerApi.list();
      setTypes(Array.isArray(list) ? list : []);
    } catch {
      setNotice(i18nT('settingsPanels.k_dfeb31df'));
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      await reload();
      if (alive) setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice('');
    setWarnings([]);

    const id = newId.trim().toLowerCase();
    const name = newName.trim();
    if (!id || !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(id)) {
      setNotice('请输入合法的英文类型 ID（小写字母/数字/下划线/连字符，2–64 字符）');
      return;
    }
    if (!name) {
      setNotice('请填写视频类型展示名称');
      return;
    }

    const payload = {
      id,
      name,
      description: newDesc.trim(),
      tags: newTags
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
      bundle,
    };

    setSaving(true);
    try {
      const check = await typeMakerApi.validate(payload);
      if (!check.ok) {
        setNotice(
          (check.errors ?? []).map((x) => x.message).join('；') ||
            i18nT('admin_typeDetail.k_2da7449d'),
        );
        return;
      }
      if ((check.warnings ?? []).length > 0) {
        setWarnings(check.warnings.map((w) => w.message));
      }
      await typeMakerApi.create(payload);
      toast(`视频类型「${name}」已创建`, 'success');
      await reload();
      navigate({ to: '/settings/type-maker/$typeId', params: { typeId: id } });
    } catch (err) {
      setNotice(apiErrorText(err, i18nT('admin_typeMaker.k_8ee577b5')));
    } finally {
      setSaving(false);
    }
  };

  const handleFork = async (t: TypeListItem) => {
    const newForkId = `${t.id}_copy_${Date.now().toString(36).slice(-4)}`.toLowerCase();
    try {
      await typeMakerApi.fork(t.id, {
        new_id: newForkId,
        new_name: `${asText(t.name)}（副本）`,
      });
      toast(`已克隆为「${newForkId}」`, 'success');
      await reload();
      navigate({ to: '/settings/type-maker/$typeId', params: { typeId: newForkId } });
    } catch (err) {
      setNotice(apiErrorText(err, i18nT('admin_typeMaker.k_f2c6b516')));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await typeMakerApi.remove(id);
      setTypes((prev) => prev.filter((x) => x.id !== id));
      setConfirmDelete(null);
      toast(`已删除类型「${id}」`, 'success');
    } catch (err) {
      setNotice(apiErrorText(err, i18nT('persona.k_72250c59')));
      setConfirmDelete(null);
    }
  };

  return (
    <ConsoleShell>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5 max-w-[1080px]">
        <ConsoleHeading
          kicker="Authoring / Six-Element Type Maker"
          title={i18nT('nav.consoleTypeMaker')}
          desc="手动装配视频类型的六元导演工艺包（零滑块、零毫秒均值配置），或点击右侧通过 AI 对话协同共创。"
        />
        <div className="flex items-center gap-2 pt-1">
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate({ to: '/types' })}
          >
            返回类型目录
          </Button>
          <Button
            size="sm"
            onClick={() => navigate({ to: '/settings/type-maker/forge' })}
          >
            <Sparkles className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_0e36a177')}
          </Button>
        </div>
      </div>

      {notice && (
        <div className="bg-error/10 border border-error/30 rounded-cw-sm px-3.5 py-2 mb-4 max-w-[1080px]">
          <span className="font-mono text-caption text-error">{asText(notice)}</span>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="bg-warning/10 border border-warning/30 rounded-cw-sm px-3.5 py-2 mb-4 max-w-[1080px] text-caption text-warning">
          {warnings.join('；')}
        </div>
      )}

      {/* 手动创建六元类型表单 */}
      <form
        onSubmit={handleCreate}
        data-testid="type-maker-create-form"
        className="max-w-[1080px] space-y-5 rounded-2xl border border-outline-variant/50 bg-surface-container p-5 mb-8"
      >
        <div className="flex items-center justify-between gap-3 border-b border-outline-variant/30 pb-3">
          <div>
            <h2 className="text-base font-semibold text-on-surface">
              手动新建视频类型（六元组合工艺）
            </h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              提交前自动校验提示词安全与引用完整性，保存后立即可在创作台与 Persona 叠加预览中使用。
            </p>
          </div>
          <Button type="submit" size="sm" disabled={saving}>
            <Plus className="w-3.5 h-3.5" />
            {saving ? '校验并保存中...' : '校验并创建类型'}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">类型 ID（英文唯一标识）*</span>
            <input
              value={newId}
              onChange={(e) => setNewId(e.target.value)}
              placeholder="例如：vibe_business_essay"
              data-testid="type-maker-id-input"
              className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface outline-none focus:border-primary"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-on-surface-variant">展示名称 *</span>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="例如：Vibe 商业深度解析"
              data-testid="type-maker-name-input"
              className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface outline-none focus:border-primary"
            />
          </label>
          <label className="block space-y-1 md:col-span-2">
            <span className="text-xs font-medium text-on-surface-variant">一句话定位简介</span>
            <input
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="告诉创作者与主 Agent：这类片子主打什么观感与表达目标"
              className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface outline-none focus:border-primary"
            />
          </label>
          <label className="block space-y-1 md:col-span-2">
            <span className="text-xs font-medium text-on-surface-variant">分类标签（逗号分隔）</span>
            <input
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="知识, 商业拆解, Vibe动画"
              className="w-full rounded-xl border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface outline-none focus:border-primary"
            />
          </label>
        </div>

        <SixElementBundleEditor
          mode="type"
          value={bundle}
          onChange={setBundle}
        />

        <div className="flex justify-end pt-2">
          <Button type="submit" disabled={saving}>
            <CheckCircle2 className="w-4 h-4" />
            {saving ? '校验并保存中...' : '校验并创建类型'}
          </Button>
        </div>
      </form>

      {/* 已有类型快速管理区 */}
      <div className="max-w-[1080px] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-on-surface">
            已注册视频类型（{types.length}）
          </h3>
          <span className="text-xs text-on-surface-variant">
            官方内置类型支持一键「复制并改造（Fork）」生成自定义副本
          </span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-28 bg-surface-container rounded-xl animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {types.map((t) => (
              <div
                key={t.id}
                className="flex flex-col justify-between rounded-xl border border-outline-variant/40 bg-surface-container p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          navigate({ to: '/settings/type-maker/$typeId', params: { typeId: t.id } })
                        }
                        className="truncate text-sm font-semibold text-on-surface hover:text-primary"
                      >
                        {asText(t.name)}
                      </button>
                      <Badge variant={t.builtin ? 'default' : 'success'}>
                        {t.builtin ? '内置' : '自定义'}
                      </Badge>
                    </div>
                    <p className="font-mono text-[11px] text-on-surface-variant">{asText(t.id)}</p>
                    {t.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-on-surface-variant">
                        {asText(t.description)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/25 pt-2.5">
                  <BundleSummaryBadges
                    visualThemeId={t.visual_theme_id}
                    previewSwatches={t.preview_swatches}
                    skillIds={t.skill_ids}
                    capabilityCount={t.capability_count}
                    compact
                  />
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        navigate({ to: '/settings/type-maker/$typeId', params: { typeId: t.id } })
                      }
                    >
                      详情
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void handleFork(t)}>
                      <GitFork className="w-3.5 h-3.5" /> Fork
                    </Button>
                    {!t.builtin && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setConfirmDelete(t.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-error" />
                      </Button>
                    )}
                  </div>
                </div>
                {t.tags && t.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {textList(t.tags).slice(0, 4).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-surface-container-high px-2 py-0.5 text-[10px] text-on-surface-variant"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            className="w-full max-w-sm bg-surface-container border border-outline-variant/40 rounded-cw-lg p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-title-sm font-semibold text-on-surface mb-1.5">
              {i18nT('admin_typeMaker.k_daf81d2b')}
            </h3>
            <p className="text-label-sm text-on-surface-variant mb-4">
              「{asText(confirmDelete)}{i18nT('admin_typeMaker.k_df51ac8d')}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setConfirmDelete(null)}>
                {i18nT('common.cancel')}
              </Button>
              <Button
                className="flex-1"
                variant="destructive"
                onClick={() => void handleDelete(confirmDelete)}
              >
                <Trash2 className="w-4 h-4" /> {i18nT('admin_typeDetail.k_3c06abe1')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </ConsoleShell>
  );
}
