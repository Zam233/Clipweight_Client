import { useTranslation } from 'react-i18next';

/**
 * CreatePage — `/create` 独立创作工作台入口（M1 路由占位，M2 承接完整向导与 Sticky Launchpad）。
 */
export function CreatePage() {
  const { t } = useTranslation();
  return (
    <div className="h-full overflow-y-auto bg-surface p-8">
      <div className="max-w-5xl mx-auto">
        <h1 className="text-headline font-bold text-on-surface">{t('create.title')}</h1>
        <p className="text-body-sm text-on-surface-variant mt-1">{t('create.subtitle')}</p>
      </div>
    </div>
  );
}
