import { useState } from 'react';
import { RefreshCw, Shapes, Film, Plus, Sparkles, GitFork } from 'lucide-react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { Button, Badge } from '@/components/ui';
import { cn } from '@/lib/utils';
import { asText, textList } from '@/lib/render';
import { typeMakerApi } from '@/services/api';
import { BundleSummaryBadges } from '@/features/creative-bundle';
import { toast } from '@/stores/toastStore';
import { useTypeCatalog } from './useTypeCatalog';

/**
 * TypeCatalogPanel — 视频类型工艺目录（`/types`）。
 *
 * 展示每个类型的封面图、简介、标签与六元摘要（CSS 主题色点 / Skill 数 / 能力数），
 * 彻底移除旧毫秒/密度数值；支持一键 Fork 内置类型为可编辑自定义类型。
 */
export function TypeCatalogPanel() {
  useTranslation();
  const { types, loading, error, reload } = useTypeCatalog();
  const navigate = useNavigate();
  const [forkingId, setForkingId] = useState<string | null>(null);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  const builtinCount = types.filter((t) => t.builtin).length;
  const customCount = types.length - builtinCount;

  const handleQuickFork = async (sourceId: string, sourceName: string) => {
    setForkingId(sourceId);
    const suffix = Date.now().toString(36).slice(-4);
    const newId = `${sourceId}_my_${suffix}`.toLowerCase();
    try {
      await typeMakerApi.fork(sourceId, {
        new_id: newId,
        new_name: `${sourceName}（定制版）`,
      });
      toast(`已克隆为自定义类型「${newId}」`, 'success');
      await reload();
      navigate({ to: '/settings/type-maker/$typeId', params: { typeId: newId } });
    } catch (err) {
      toast(err instanceof Error ? err.message : '克隆类型失败', 'error');
    } finally {
      setForkingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <p className="font-mono text-label-sm tracking-[0.3em] text-primary uppercase mb-1">
            Video Types · Six-Element Craft
          </p>
          <h1 className="font-display text-[32px] font-bold text-on-surface leading-tight mb-2">
            {i18nT('nav.types')}
          </h1>
          <p className="text-body-sm text-on-surface-variant mt-2 max-w-[600px]">
            每个视频类型都是一套完整的六元导演工艺包（语义能力 · SKILL.md · 素材库 · CSS 视觉主题 · 动画语言 · 导演提示词），可随时一键克隆二创。
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Badge variant="default" className="font-mono">{types.length} TOTAL</Badge>
          <Badge variant="default" className="font-mono">
            {builtinCount} {i18nT('settingsPanels.k_621a6898')} {customCount} {i18nT('settingsPanels.k_c493338e')}
          </Badge>
          <Button size="sm" variant="outline" onClick={reload} disabled={loading}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} /> {i18nT('common.refresh')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => navigate({ to: '/settings/type-maker' })}>
            <Plus className="w-3.5 h-3.5" /> 手动创建类型
          </Button>
          <Button size="sm" onClick={() => navigate({ to: '/settings/type-maker/forge' })}>
            <Sparkles className="w-3.5 h-3.5" /> {i18nT('settingsPanels.k_0e36a177')}
          </Button>
        </div>
      </div>

      {error && (
        <div className="bg-error/10 border border-error/30 rounded-cw-sm px-3.5 py-2 max-w-[900px]">
          <span className="font-mono text-caption text-error">{asText(error)}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-44 bg-surface-container rounded-cw-md animate-pulse" />
          ))}
        </div>
      ) : types.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center gap-2 border border-dashed border-outline-variant/30 rounded-cw-md">
          <Shapes className="w-8 h-8 text-on-surface-variant/40" />
          <p className="text-body-sm text-on-surface-variant">
            {error ? i18nT('settingsPanels.k_02c6320f') : i18nT('settingsPanels.k_fb0771ab')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {types.map((t) => (
            <div
              key={t.id}
              data-testid={`type-catalog-card-${t.id}`}
              className="group flex flex-col justify-between bg-surface-container border border-outline-variant/30 rounded-cw-md overflow-hidden hover:border-primary/40 transition-all duration-short3"
            >
              <button
                type="button"
                onClick={() => navigate({ to: '/settings/type-maker/$typeId', params: { typeId: t.id } })}
                className="text-left p-4 flex-1 cursor-pointer"
              >
                <div className="flex items-start gap-3 mb-2.5">
                  {t.cover_url && !failedCovers[t.id] ? (
                    <img
                      src={t.cover_url}
                      alt={asText(t.name)}
                      onError={() =>
                        setFailedCovers((prev) => (prev[t.id] ? prev : { ...prev, [t.id]: true }))
                      }
                      className="w-12 h-12 rounded-cw-sm object-cover shrink-0 border border-outline-variant/30 bg-surface-container-high"
                    />
                  ) : (
                    <span className="w-12 h-12 rounded-cw-sm bg-primary-container flex items-center justify-center shrink-0">
                      <Film className="w-5 h-5 text-on-primary-container" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-body-sm font-semibold text-on-surface truncate">
                      {asText(t.name)}
                    </p>
                    <p className="font-mono text-caption text-on-surface-variant truncate">
                      {asText(t.id)}
                    </p>
                  </div>
                  <Badge variant={t.builtin ? 'default' : 'success'} className="shrink-0">
                    {t.builtin ? i18nT('settingsPanels.k_09ceea76') : i18nT('settingsPanels.k_c493338e')}
                  </Badge>
                </div>

                <p className="text-caption text-on-surface-variant line-clamp-2">
                  {asText(t.description) || i18nT('settingsPanels.k_f142349b')}
                </p>

                <div className="mt-3">
                  <BundleSummaryBadges
                    visualThemeId={t.visual_theme_id}
                    previewSwatches={t.preview_swatches}
                    skillIds={t.skill_ids}
                    capabilityCount={t.capability_count}
                  />
                </div>

                {t.required_plugins && t.required_plugins.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {t.plugins_ready === false ? (
                      <span
                        data-testid={`type-missing-plugins-${t.id}`}
                        className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300"
                        title={`缺少/未启用必需插件：${[...(t.missing_plugins ?? []), ...(t.disabled_plugins ?? [])].join(', ')}`}
                      >
                        缺 {(t.missing_plugins?.length ?? 0) + (t.disabled_plugins?.length ?? 0)} 个必需插件
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-outline-variant/40 bg-surface px-2 py-0.5 text-[10px] text-on-surface-variant"
                        title={`依赖插件：${t.required_plugins.join(', ')}`}
                      >
                        依赖 {t.required_plugins.length} 个插件
                      </span>
                    )}
                  </div>
                )}

                {t.tags && t.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {textList(t.tags).map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded-cw-full text-caption bg-surface-container-high text-on-surface-variant border border-outline-variant/30"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </button>

              <div className="flex items-center justify-between gap-2 border-t border-outline-variant/20 bg-surface-container-low px-4 py-2">
                <button
                  type="button"
                  onClick={() => navigate({ to: '/settings/type-maker/$typeId', params: { typeId: t.id } })}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  查看工艺
                </button>
                <button
                  type="button"
                  disabled={forkingId === t.id}
                  data-testid={`type-fork-btn-${t.id}`}
                  onClick={() => void handleQuickFork(t.id, asText(t.name))}
                  className="inline-flex items-center gap-1 rounded-md border border-outline-variant/60 px-2 py-1 text-[11px] text-on-surface-variant hover:border-primary hover:text-primary disabled:opacity-50"
                >
                  <GitFork className="h-3 w-3" />
                  {forkingId === t.id ? '克隆中...' : '复制并改造'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
