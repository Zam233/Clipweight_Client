import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal } from 'lucide-react';
import { TypeCatalogPanel } from '@/features/settings/TypeCatalogPanel';
import { Button } from '@/components/ui';

/**
 * TypesPage — 规范唯一入口 `/types`（裁定 D2）。
 * 主侧栏与设置中心统一指向此页，`/settings/types` 自动重定向至此。
 */
export function TypesPage() {
  const { t } = useTranslation();

  return (
    <div className="h-full overflow-y-auto bg-surface">
      <div className="max-w-[1200px] mx-auto px-6 lg:px-8 py-7 space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-outline-variant/20">
          <div>
            <p className="font-mono text-label-sm tracking-[0.22em] text-primary uppercase mb-1">
              {t('types.kicker')}
            </p>
            <h1 className="text-headline font-bold text-on-surface tracking-tight">
              {t('types.title')}
            </h1>
            <p className="text-body-sm text-on-surface-variant mt-1 max-w-[560px]">
              {t('types.desc')}
            </p>
          </div>
          <Link to="/settings/type-maker" preload="intent">
            <Button size="sm" variant="outline">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {t('types.openMaker')}
            </Button>
          </Link>
        </header>
        <TypeCatalogPanel />
      </div>
    </div>
  );
}
