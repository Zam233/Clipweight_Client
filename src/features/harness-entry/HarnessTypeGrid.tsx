import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Check, Film, SlidersHorizontal } from 'lucide-react';
import { asText, textList } from '@/lib/render';
import type { TypeListItem } from '@/services/api/typeMaker';

export interface HarnessTypeGridProps {
  types: TypeListItem[];
  selectedTypeId: string;
  onSelect: (id: string) => void;
}

/** 4 列视频类型视觉卡片网格（封面 + 标题 + 2 行简述 + ≤3 Tag 胶囊 + 动态标签筛选）。 */
export function HarnessTypeGrid({ types, selectedTypeId, onSelect }: HarnessTypeGridProps) {
  const { t } = useTranslation();
  const [activeTag, setActiveTag] = useState<string>('');
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  // 动态聚合高频 Tag（零硬编码，自定义类型标签自动纳入筛选）
  const filterTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of types) {
      for (const tag of textList(item.tags)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag]) => tag);
  }, [types]);

  const visibleTypes = useMemo(() => {
    if (!activeTag) return types;
    return types.filter((item) => textList(item.tags).includes(activeTag));
  }, [activeTag, types]);

  return (
    <section
      data-testid="harness-type-grid-section"
      className="w-full max-w-[1160px] mx-auto space-y-3"
    >
      {/* 兼容屏幕阅读器与既有单测的隐藏原生选择器，与下方视觉卡片完全双向同步 */}
      <select
        id="harness-video-type"
        data-testid="harness-video-type"
        aria-label={t('harnessEntry.videoTypeLabel')}
        value={selectedTypeId}
        onChange={(e) => onSelect(e.target.value)}
        className="sr-only"
      >
        {types.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {asText(opt.name) || opt.id}
          </option>
        ))}
      </select>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-body-sm font-semibold text-on-surface tracking-tight">
            {t('harnessEntry.typeGridHeading')}
          </h2>
          {filterTags.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={!activeTag}
                onClick={() => setActiveTag('')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                  !activeTag
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container-high/70 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                }`}
              >
                {t('harnessEntry.typeFilterAll')}
              </button>
              {filterTags.map((tag) => {
                const isActive = activeTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTag(isActive ? '' : tag)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-container-high/70 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <Link
          to="/types"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-on-surface-variant hover:text-primary transition-colors"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{t('harnessEntry.typeManageLink')}</span>
        </Link>
      </div>

      <div
        data-testid="harness-type-grid"
        role="radiogroup"
        aria-label={t('harnessEntry.videoTypeLabel')}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
      >
        {visibleTypes.map((item) => {
          const id = asText(item.id);
          const name = asText(item.name) || id;
          const desc = asText(item.description);
          const tags = textList(item.tags).slice(0, 3);
          const coverUrl = asText(item.cover_url);
          const showCover = Boolean(coverUrl) && !failedCovers[id];
          const isSelected = selectedTypeId === id;

          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-testid={`harness-type-card-${id}`}
              onClick={() => onSelect(id)}
              className={`group relative flex items-center gap-3 rounded-cw-md border p-2.5 text-left transition-all duration-150 cursor-pointer ${
                isSelected
                  ? 'border-primary bg-primary/8 ring-1 ring-primary/35 shadow-sm'
                  : 'border-outline-variant/30 bg-surface-container/65 hover:border-primary/45 hover:bg-surface-container-high/60 hover:-translate-y-[1px]'
              }`}
            >
              {/* 左侧 3:2 封面图 */}
              <div className="relative w-[104px] h-[70px] shrink-0 rounded-cw-sm overflow-hidden bg-surface-container-high border border-outline-variant/20">
                {showCover ? (
                  <img
                    src={coverUrl}
                    alt={name}
                    loading="lazy"
                    onError={() =>
                      setFailedCovers((prev) => (prev[id] ? prev : { ...prev, [id]: true }))
                    }
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/20 via-surface-container-high to-tertiary/20">
                    <Film className="w-5 h-5 text-primary/70" />
                  </div>
                )}
              </div>

              {/* 右侧：名称 + 描述 + Tags */}
              <div className="min-w-0 flex-1 flex flex-col justify-between min-h-[70px]">
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[13px] font-semibold text-on-surface truncate leading-snug">
                      {name}
                    </span>
                    {isSelected && (
                      <span
                        className="shrink-0 w-4 h-4 rounded-full bg-primary text-on-primary flex items-center justify-center"
                        aria-label={t('harnessEntry.typeSelected')}
                      >
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  {desc && (
                    <p className="mt-0.5 text-[11px] leading-[1.38] text-on-surface-variant line-clamp-2">
                      {desc}
                    </p>
                  )}
                </div>

                {tags.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {tags.map((tag, idx) => (
                      <span
                        key={`${id}-tag-${idx}`}
                        className="px-1.5 py-0.5 rounded bg-surface-container-high/90 border border-outline-variant/20 text-[10px] leading-none text-on-surface-variant"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
