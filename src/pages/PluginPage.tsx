/**
 * D-3b：插件页面壳（slot `page`）。
 *
 * 设计（方案 §6）：插件页面**不支持任意 JS**——`page` 贡献以 UILayout
 * 声明式描述内容，本壳按路由参数 `pageId` 匹配贡献并渲染。路由无需为
 * 插件动态注册（26 条内核路由保持不变），统一走 `/plugin/$pageId`。
 */
import { useState } from 'react';
import { useParams, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { StandardLayout } from '@/layouts/StandardLayout';
import { Button } from '@/components/ui';
import { Loader2, Puzzle, ShieldAlert } from 'lucide-react';
import { PluginLayoutRenderer } from '@/features/plugins/PluginLayoutRenderer';
import { usePluginSlotsState } from '@/features/plugins/usePluginSlots';
import { usableContributions, type SlotContribution } from '@/features/plugins/slots';
import { asText } from '@/lib/render';

function resolvePageLayout(c: SlotContribution): unknown {
  return c.layout ?? (c.payload as { layout?: unknown } | undefined)?.layout;
}

export function PluginPage() {
  const { t } = useTranslation();
  const { pageId = '' } = useParams({ strict: false }) as { pageId?: string };
  const navigate = useNavigate();
  const { items: rawPages, loading } = usePluginSlotsState('page');

  // 账号系统已剥离：本地/单用户模式下一律视为管理员（admin_only 贡献照常可见）。
  const [isAdmin] = useState(true);

  // P7：过滤与渲染统一读取 `page.layout ?? page.payload?.layout`，避免两套位置分裂。
  const pages = usableContributions(rawPages, {}, (c) => {
    const payload = c.payload as { path?: unknown } | undefined;
    return Boolean(resolvePageLayout(c)) || Boolean(payload?.path);
  });

  // 匹配规则：贡献 id 或 payload.path 与路由参数一致
  const page = pages.find((c) => {
    const path = String((c.payload as { path?: unknown } | undefined)?.path ?? '');
    const normalized = path.replace(/^\/+/, '').replace(/^plugin\//, '');
    return c.id === pageId || normalized === pageId;
  });

  // P19：直达插件页首屏请求尚未完成时显示加载态，避免闪现 404。
  if (!page && loading) {
    return (
      <StandardLayout title={t('pluginPage.title')}>
        <div className="max-w-2xl mx-auto py-16 flex items-center justify-center gap-2 text-body-sm text-on-surface-variant">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      </StandardLayout>
    );
  }

  const declaredAdminOnly =
    (page?.payload as { admin_only?: unknown } | undefined)?.admin_only === true;
  if (page && declaredAdminOnly && !isAdmin) {
    return (
      <StandardLayout title={t('pluginPage.title')}>
        <div className="max-w-2xl mx-auto py-16 text-center space-y-3">
          <ShieldAlert className="w-8 h-8 mx-auto text-on-surface-variant/60" />
          <p className="text-body text-on-surface">{t('pluginPage.adminOnly')}</p>
          <p className="text-label-sm text-on-surface-variant">{t('pluginPage.adminOnlyDesc')}</p>
          <Button size="sm" variant="outline" onClick={() => navigate({ to: '/' })}>
            {t('common.backHome')}
          </Button>
        </div>
      </StandardLayout>
    );
  }

  if (!page) {
    return (
      <StandardLayout title={t('pluginPage.title')}>
        <div className="max-w-2xl mx-auto py-16 text-center space-y-3">
          <Puzzle className="w-8 h-8 mx-auto text-on-surface-variant/60" />
          <p className="text-body text-on-surface">{t('pluginPage.notFound')}</p>
          <p className="text-label-sm text-on-surface-variant">{t('pluginPage.notFoundDesc')}</p>
          <Button size="sm" variant="outline" onClick={() => navigate({ to: '/' })}>
            {t('common.backHome')}
          </Button>
        </div>
      </StandardLayout>
    );
  }

  const pageLayout = resolvePageLayout(page);

  return (
    <StandardLayout title={asText(page.title)}>
      <div className="max-w-3xl mx-auto space-y-4">
        {pageLayout ? (
          <PluginLayoutRenderer
            key={`${page.owner ?? ''}:${page.id}`}
            layout={pageLayout as never}
            owner={page.owner}
            stateKey={`${page.owner ?? ''}:${page.id}`}
            contributionId={page.id}
          />
        ) : (
          <p className="text-body-sm text-on-surface-variant">{t('pluginPage.noLayout')}</p>
        )}
      </div>
    </StandardLayout>
  );
}
