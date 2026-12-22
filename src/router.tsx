import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { t as i18nT } from '@/i18n';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { HomePage } from './pages/HomePage';
import { AppShellLayout } from './layouts/AppShellLayout';
import { SettingsLayout } from './layouts/SettingsLayout';
import { RouteErrorFallback } from './components/RouteErrorFallback';
import { CommandPalette } from './components/shared/CommandPalette';

// Route-level code splitting: every page (except the landing HomePage & persistent shells)
// is lazy-loaded into its own chunk to keep the initial bundle small.
const lazyPage = <T extends Record<string, React.ComponentType>>(
  factory: () => Promise<T>,
  exportName: keyof T,
) => lazy(() => factory().then((m) => ({ default: m[exportName] })));

const CreatePage = lazyPage(() => import('./pages/CreatePage'), 'CreatePage');
const HarnessEntryPage = lazyPage(() => import('./features/harness-entry/HarnessEntryPage'), 'HarnessEntryPage');
const TypesPage = lazyPage(() => import('./pages/TypesPage'), 'TypesPage');
const PluginsPage = lazyPage(() => import('./pages/PluginsPage'), 'PluginsPage');
const EditorPage = lazyPage(() => import('./pages/EditorPage'), 'EditorPage');
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'), 'SettingsPage');
const ExportPage = lazyPage(() => import('./pages/ExportPage'), 'ExportPage');
const PersonaPage = lazyPage(() => import('./pages/PersonaPage'), 'PersonaPage');
const PersonaDetailPage = lazyPage(() => import('./pages/PersonaDetailPage'), 'PersonaDetailPage');
const PersonaForgePage = lazyPage(() => import('./pages/PersonaForgePage'), 'PersonaForgePage');
const PersonaManualCreatePage = lazyPage(
  () => import('./pages/PersonaManualCreatePage'),
  'PersonaManualCreatePage',
);
const HelpPage = lazyPage(() => import('./pages/HelpPage'), 'HelpPage');
const PluginPage = lazyPage(() => import('./pages/PluginPage'), 'PluginPage');
const ModelsPage = lazyPage(() => import('./pages/admin/ModelsPage'), 'ModelsPage');
const ProvidersPage = lazyPage(() => import('./pages/admin/ProvidersPage'), 'ProvidersPage');
const ToolsPage = lazyPage(() => import('./pages/admin/ToolsPage'), 'ToolsPage');
const TypeMakerPage = lazyPage(() => import('./pages/admin/TypeMakerPage'), 'TypeMakerPage');
const TypeForgePage = lazyPage(() => import('./pages/admin/TypeForgePage'), 'TypeForgePage');
const TypeDetailPage = lazyPage(() => import('./pages/admin/TypeDetailPage'), 'TypeDetailPage');
const TemplatesPage = lazyPage(() => import('./pages/admin/TemplatesPage'), 'TemplatesPage');
const LearningPage = lazyPage(() => import('./pages/admin/LearningPage'), 'LearningPage');
const VideoEditorPage = lazyPage(() => import('./pages/admin/VideoEditorPage'), 'VideoEditorPage');
const WebhooksPage = lazyPage(() => import('./pages/admin/WebhooksPage'), 'WebhooksPage');
const FontsPage = lazyPage(() => import('./pages/admin/FontsPage'), 'FontsPage');
const MgPreviewPage = lazyPage(() => import('./pages/admin/MgPreviewPage'), 'MgPreviewPage');
const ScriptToolsPage = lazyPage(() => import('./pages/admin/ScriptToolsPage'), 'ScriptToolsPage');
const SchedulerPage = lazyPage(() => import('./pages/admin/SchedulerPage'), 'SchedulerPage');
const BackendConfigPage = lazyPage(() => import('./pages/admin/BackendConfigPage'), 'BackendConfigPage');
const PreprocessPage = lazyPage(() => import('./pages/admin/PreprocessPage'), 'PreprocessPage');
const PipelineAdminPage = lazyPage(() => import('./pages/admin/PipelineAdminPage'), 'PipelineAdminPage');
const SupervisorAdminPage = lazyPage(() => import('./pages/admin/SupervisorAdminPage'), 'SupervisorAdminPage');
const VoicePage = lazyPage(() => import('./pages/VoicePage'), 'VoicePage');
const ProjectsPage = lazyPage(() => import('./pages/ProjectsPage'), 'ProjectsPage');

/** E1: 404 页 */
function NotFoundView() {
  const { t } = useTranslation();
  return (
    <div className="h-full w-full flex flex-col items-center justify-center gap-4 bg-surface text-on-surface">
      <span className="font-mono text-6xl font-bold text-on-surface-variant">{t('errors.notFoundCode')}</span>
      <span className="text-body">{t('errors.notFoundMsg')}</span>
      <Link
        to="/"
        preload="intent"
        className="px-4 py-2 rounded-lg bg-primary text-on-primary text-body cursor-pointer"
      >
        {t('common.backHome')}
      </Link>
    </div>
  );
}

/** 仅用于全屏沉浸式路由（Editor / Export）的局部加载兜底 */
function FullscreenFallback() {
  const { t } = useTranslation();
  return (
    <div className="h-full w-full flex items-center justify-center bg-surface">
      <div className="flex flex-col items-center gap-3">
        <span className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        <span className="font-mono text-caption text-on-surface-variant tracking-widest">{t('common.loading')}</span>
      </div>
    </div>
  );
}

const rootRoute = createRootRoute({
  // 去掉顶层全屏 Suspense：外壳内路由由 AppShellLayout / SettingsLayout 局部 Suspense 承接，
  // 切页不再把侧栏和顶栏一起闪白成居中转圈；CommandPalette 全局挂载支持 Ctrl+K 任意页瞬切。
  component: () => (
    <>
      <Outlet />
      <CommandPalette />
    </>
  ),
  notFoundComponent: NotFoundView,
});

// ── 持久主工作台外壳（Pathless Layout Route）──────────────────────────
const appShellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_app-shell',
  component: AppShellLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/',
  component: HomePage,
  errorComponent: RouteErrorFallback,
});

const createRouteEntry = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/create',
  component: HarnessEntryPage,
  errorComponent: RouteErrorFallback,
});

// #13：旧分步向导保留为显式 legacy 入口（验收通过后再评估移除）
const createLegacyRouteEntry = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/create-legacy',
  component: CreatePage,
  errorComponent: RouteErrorFallback,
});

const projectsRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/projects',
  component: ProjectsPage,
  errorComponent: RouteErrorFallback,
});

// 裁定 D2：规范唯一独立直达入口 /types 与 /plugins
const typesRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/types',
  component: TypesPage,
  errorComponent: RouteErrorFallback,
});

const pluginsStandaloneRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/plugins',
  component: PluginsPage,
  errorComponent: RouteErrorFallback,
});

const personaRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/persona',
  component: PersonaPage,
  errorComponent: RouteErrorFallback,
});

const personaNewRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/persona/new',
  component: PersonaManualCreatePage,
  errorComponent: RouteErrorFallback,
});

const personaDetailRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/persona/$personaId',
  component: PersonaDetailPage,
  errorComponent: RouteErrorFallback,
});

const personaForgeRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/persona/forge',
  component: PersonaForgePage,
  errorComponent: RouteErrorFallback,
});

const voiceRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/voice',
  component: VoicePage,
  errorComponent: RouteErrorFallback,
});

const helpRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/help',
  component: HelpPage,
  errorComponent: RouteErrorFallback,
});

const pluginPageRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/plugin/$pageId',
  component: PluginPage,
  errorComponent: RouteErrorFallback,
});

// ── 持久设置中心二级外壳（嵌套于 AppShellLayout 内）─────────────────────
const settingsLayoutRoute = createRoute({
  getParentRoute: () => appShellRoute,
  id: '_settings-layout',
  component: SettingsLayout,
});

const settingsRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings',
  component: SettingsPage,
  errorComponent: RouteErrorFallback,
});

// 裁定 D2：历史 URL `/settings/types` 与 `/settings/plugins` 兼容重定向至规范页
const legacyTypesRedirectRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/settings/types',
  beforeLoad: () => {
    throw redirect({ to: '/types', replace: true });
  },
});

const legacyPluginsRedirectRoute = createRoute({
  getParentRoute: () => appShellRoute,
  path: '/settings/plugins',
  beforeLoad: () => {
    throw redirect({ to: '/plugins', replace: true });
  },
});

const modelsRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/models',
  component: ModelsPage,
  errorComponent: RouteErrorFallback,
});

const providersRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/providers',
  component: ProvidersPage,
  errorComponent: RouteErrorFallback,
});

const backendConfigRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/backend-config',
  component: BackendConfigPage,
  errorComponent: RouteErrorFallback,
});

const toolsRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/tools',
  component: ToolsPage,
  errorComponent: RouteErrorFallback,
});

const scriptToolsRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/script-tools',
  component: ScriptToolsPage,
  errorComponent: RouteErrorFallback,
});

const schedulerRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/scheduler',
  component: SchedulerPage,
  errorComponent: RouteErrorFallback,
});

const typeMakerRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/type-maker',
  component: TypeMakerPage,
  errorComponent: RouteErrorFallback,
});

const typeForgeRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/type-maker/forge',
  component: TypeForgePage,
  errorComponent: RouteErrorFallback,
});

const typeDetailRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/type-maker/$typeId',
  component: TypeDetailPage,
  errorComponent: RouteErrorFallback,
});

const templatesRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/templates',
  component: TemplatesPage,
  errorComponent: RouteErrorFallback,
});

const webhooksRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/webhooks',
  component: WebhooksPage,
  errorComponent: RouteErrorFallback,
});

const learningRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/learning',
  component: LearningPage,
  errorComponent: RouteErrorFallback,
});

const videoEditorRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/video-editor',
  component: VideoEditorPage,
  errorComponent: RouteErrorFallback,
});

const fontsRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/fonts',
  component: FontsPage,
  errorComponent: RouteErrorFallback,
});

const mgPreviewRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/mg-preview',
  component: MgPreviewPage,
  errorComponent: RouteErrorFallback,
});

const preprocessRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/preprocess',
  component: PreprocessPage,
  errorComponent: RouteErrorFallback,
});

const pipelineAdminRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/pipeline-admin',
  component: PipelineAdminPage,
  errorComponent: RouteErrorFallback,
});

const supervisorAdminRoute = createRoute({
  getParentRoute: () => settingsLayoutRoute,
  path: '/settings/supervisor',
  component: SupervisorAdminPage,
  errorComponent: RouteErrorFallback,
});

// ── 全屏沉浸域：编辑器与导出控制台 ───────────────────────────────────
const editorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/editor/$projectId',
  beforeLoad: async ({ params }) => {
    const { projectId } = params;
    if (!projectId || !/^proj_[A-Za-z0-9_-]{1,63}$/.test(projectId)) {
      sessionStorage.setItem('cw_guard_notice', i18nT('errors.invalidProjectLink'));
      throw redirect({ to: '/' });
    }
  },
  component: () => (
    <Suspense fallback={<FullscreenFallback />}>
      <EditorPage />
    </Suspense>
  ),
  errorComponent: RouteErrorFallback,
});

const exportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/export/$projectId',
  component: () => (
    <Suspense fallback={<FullscreenFallback />}>
      <ExportPage />
    </Suspense>
  ),
  errorComponent: RouteErrorFallback,
});

const routeTree = rootRoute.addChildren([
  appShellRoute.addChildren([
    indexRoute,
    createRouteEntry,
    createLegacyRouteEntry,
    projectsRoute,
    typesRoute,
    pluginsStandaloneRoute,
    personaRoute,
    personaNewRoute,
    personaDetailRoute,
    personaForgeRoute,
    voiceRoute,
    helpRoute,
    pluginPageRoute,
    legacyTypesRedirectRoute,
    legacyPluginsRedirectRoute,
    settingsLayoutRoute.addChildren([
      settingsRoute,
      modelsRoute,
      providersRoute,
      backendConfigRoute,
      toolsRoute,
      scriptToolsRoute,
      schedulerRoute,
      typeMakerRoute,
      typeForgeRoute,
      typeDetailRoute,
      templatesRoute,
      webhooksRoute,
      learningRoute,
      videoEditorRoute,
      fontsRoute,
      mgPreviewRoute,
      preprocessRoute,
      pipelineAdminRoute,
      supervisorAdminRoute,
    ]),
  ]),
  editorRoute,
  exportRoute,
]);

export const router = createRouter({
  routeTree,
  // 悬停/聚焦即预加载懒加载 chunk，消除切页延迟
  defaultPreload: 'intent',
  defaultPreloadDelay: 50,
  // 180ms 内完成加载不闪骨架屏，超过后平滑维持至少 250ms 防抖动
  defaultPendingMs: 180,
  defaultPendingMinMs: 250,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
