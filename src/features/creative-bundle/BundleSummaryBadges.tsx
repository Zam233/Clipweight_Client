import React from 'react';
import { BookOpen, Palette, Wrench } from 'lucide-react';
import { asText, textList } from '@/lib/render';

interface BundleSummaryBadgesProps {
  visualThemeId?: string;
  previewSwatches?: string[];
  skillIds?: string[];
  capabilityCount?: number;
  mediaSourceCount?: number;
  compact?: boolean;
}

/**
 * 紧凑六元摘要徽标条（供视频类型卡片、Persona 画廊与 /create 卡片复用，彻底取代旧毫秒/滑块展示）。
 */
export function BundleSummaryBadges({
  visualThemeId,
  previewSwatches = [],
  skillIds = [],
  capabilityCount = 0,
  mediaSourceCount = 0,
  compact = false,
}: BundleSummaryBadgesProps) {
  const safeSwatches = textList(previewSwatches).slice(0, 4);
  const safeSkills = textList(skillIds);

  if (
    !visualThemeId &&
    safeSwatches.length === 0 &&
    safeSkills.length === 0 &&
    capabilityCount === 0 &&
    mediaSourceCount === 0
  ) {
    return null;
  }

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 ${compact ? 'text-[10px]' : 'text-[11px]'}`}
      data-testid="bundle-summary-badges"
    >
      {(safeSwatches.length > 0 || visualThemeId) && (
        <span
          className="inline-flex items-center gap-1 rounded-full border border-outline-variant/70 bg-surface-container px-2 py-0.5 text-on-surface-variant"
          title={visualThemeId ? `视觉主题：${asText(visualThemeId)}` : '视觉主题'}
        >
          {safeSwatches.length > 0 ? (
            <span className="inline-flex items-center gap-0.5">
              {safeSwatches.slice(0, 3).map((hex, idx) => (
                <span
                  key={`${hex}-${idx}`}
                  className="h-2.5 w-2.5 rounded-full border border-black/20"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </span>
          ) : (
            <Palette className="h-3 w-3 text-primary" />
          )}
          {!compact && visualThemeId && <span className="max-w-[96px] truncate">{asText(visualThemeId)}</span>}
        </span>
      )}

      {safeSkills.length > 0 && (
        <span
          className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-primary"
          title={safeSkills.join(', ')}
        >
          <BookOpen className="h-3 w-3" />
          <span>{safeSkills.length} 项 Skill</span>
        </span>
      )}

      {capabilityCount > 0 && !compact && (
        <span className="inline-flex items-center gap-1 rounded-full border border-outline-variant/70 bg-surface-container px-2 py-0.5 text-on-surface-variant">
          <Wrench className="h-3 w-3" />
          <span>{capabilityCount} 能力</span>
        </span>
      )}

      {mediaSourceCount > 0 && !compact && (
        <span className="inline-flex items-center gap-1 rounded-full border border-outline-variant/70 bg-surface-container px-2 py-0.5 text-on-surface-variant">
          <span>+{mediaSourceCount} 素材库</span>
        </span>
      )}
    </div>
  );
}
