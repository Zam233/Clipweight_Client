import { useEffect, useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight, FolderOpen, LayoutTemplate, Mic, Puzzle, Scissors,
  Search, Shapes, Sparkles, User, X, Settings,
} from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useCreationDraftStore } from '@/stores/creationDraftStore';
import { useHarnessEntryStore } from '@/stores/harnessEntryStore';
import { useBackendHealthDetail } from './useBackendHealth';
import {
  healthApi, personaApi, pluginApi, projectApi, typeMakerApi, voiceApi,
} from '@/services/api';
import { ProjectCard, type ProjectCardData } from '@/components/shared/ProjectCard';
import { TemplateGallery } from '@/components/shared/TemplateGallery';
import { Badge, Button } from '@/components/ui';
import { SkeletonCardGrid } from '@/components/ui/skeleton';
import { fmtDur, relTime, uid } from '@/lib/utils';
import { toast } from '@/stores/toastStore';

// 向后兼容导出（HomePage.splitScript.test.ts 直接从此导入）
export { splitScriptToCaptions } from '@/features/creation/splitScript';

const PROJECT_GRADS: [string, string][] = [
  ['#A855F7', '#4F8CFF'],
  ['#4F8CFF', '#34D399'],
  ['#FF6B6B', '#FBBF24'],
  ['#34D399', '#F59E0B'],
];

interface StudioCounts {
  types: number | null;
  personas: number | null;
  voices: number | null;
  plugins: number | null;
}

/**
 * HomePage — `/` 创作总控台（M2 Studio Editorial 精修版）。
 *
 * 彻底告别原 1821 行单文件伪 Tab 巨石：
 *  - 主导航交由持久外壳 `AppShellLayout` / `AppSidebar`；
 *  - 制作向导拆分为独立真实路由 `/create`（`CreatePage`）；
 *  - 首页聚焦「Quick-Start 选题直达 + 3 级启动入口 + 最近项目 + 创作资产盘点」。
 */
export function HomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const healthState = useBackendHealthDetail();
  const backend = healthState.status;

  const [guardNotice, setGuardNotice] = useState<string | null>(null);
  const [quickTopic, setQuickTopic] = useState('');
  const [projects, setProjects] = useState<ProjectCardData[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [dataMode, setDataMode] = useState<'live' | 'demo'>('live');
  const [recentQuery, setRecentQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'name'>('updated');
  const [templateGalleryOpen, setTemplateGalleryOpen] = useState(false);
  const [launchingBlank, setLaunchingBlank] = useState(false);
  const [counts, setCounts] = useState<StudioCounts>({
    types: null,
    personas: null,
    voices: null,
    plugins: null,
  });

  useEffect(() => {
    let alive = true;
    const notice = sessionStorage.getItem('cw_guard_notice');
    if (notice) {
      sessionStorage.removeItem('cw_guard_notice');
      queueMicrotask(() => alive && setGuardNotice(notice));
    }

    // 主项目列表
    (async () => {
      try {
        const projs = await projectApi.list();
        if (!alive) return;
        setDataMode('live');
        if (Array.isArray(projs)) {
          const valid = projs.filter((pr) => pr && pr.id);
          setProjects(valid.map((pr, i) => ({
            id: pr.id,
            name: pr.name,
            type: pr.plugin_id ?? '—',
            duration: fmtDur(pr.duration_sec ?? 0),
            tracks: pr.track_count ?? 0,
            edited: relTime(pr.updated_at),
            updatedAt: pr.updated_at,
            grad: PROJECT_GRADS[i % PROJECT_GRADS.length],
            thumbnail: pr.has_thumbnail ? projectApi.getThumbnailUrl(pr.id, pr.updated_at) : undefined,
          })));
        }
      } catch {
        if (alive) setDataMode('demo');
      } finally {
        if (alive) setProjectsLoading(false);
      }
    })();

    // 创作资产盘点（静默并行拉取，失败留空不阻塞首屏）
    void Promise.allSettled([
      typeMakerApi.list(),
      personaApi.list(),
      voiceApi.list(),
      pluginApi.list(),
    ]).then(([tRes, pRes, vRes, plRes]) => {
      if (!alive) return;
      setCounts({
        types: tRes.status === 'fulfilled' && Array.isArray(tRes.value) ? tRes.value.length : null,
        personas: pRes.status === 'fulfilled' && Array.isArray(pRes.value) ? pRes.value.length : null,
        voices: vRes.status === 'fulfilled' && Array.isArray(vRes.value) ? vRes.value.length : null,
        plugins: plRes.status === 'fulfilled' && Array.isArray(plRes.value)
          ? plRes.value.filter((item) => item?.enabled !== false).length
          : null,
      });
    });

    return () => { alive = false; };
  }, []);

  const visibleProjects = useMemo(() => {
    let list = [...projects];
    if (recentQuery.trim()) {
      const q = recentQuery.trim().toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q) || p.type.toLowerCase().includes(q));
    }
    if (sortBy === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    } else {
      list.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    }
    return list.slice(0, 8);
  }, [projects, recentQuery, sortBy]);

  // 裁定 D4：回车预填选题并无缝进入 `/create`（确认后再启动）
  const handleQuickStart = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = quickTopic.trim();
    if (trimmed) {
      useCreationDraftStore.getState().setTopic(trimmed);
      // #13：新的 Harness 创作入口读取 intakeText（同时保留旧草稿以兼容旧测试/旧路径）
      useHarnessEntryStore.getState().setIntakeText(trimmed);
    }
    void navigate({ to: '/create' });
  };

  const openBlank = async () => {
    if (launchingBlank) return;
    setLaunchingBlank(true);
    const st = useProjectStore.getState();
    st.setProjectName(i18nT('create.k_060f1435'));
    if (backend === 'online' || backend === 'checking') {
      let online = backend === 'online';
      if (!online) {
        try { await healthApi.check(); online = true; } catch { online = false; }
      }
      if (online) {
        try {
          const project = await projectApi.create({ name: i18nT('create.k_060f1435'), timeline: null });
          st.setProjectId(project.id);
          void navigate({ to: '/editor/$projectId', params: { projectId: project.id } });
          return;
        } catch (err) {
          const anyE = err as { response?: { data?: { detail?: string } }; code?: string };
          const isNetwork = anyE?.code === 'ERR_NETWORK' || anyE?.code === 'ECONNABORTED';
          if (!isNetwork) {
            const detail = anyE?.response?.data?.detail;
            useProjectStore.setState({
              requirementsTopic: '', requirementsScript: '', requirementsAudioDuration: 0,
            });
            toast(
              t('home.blankCreateFailed', { detail: typeof detail === 'string' && detail ? detail : t('create.errRetryLater') }),
              'error',
            );
            setLaunchingBlank(false);
            return;
          }
        }
      }
    }
    if (!useSettingsStore.getState().allowDemoFallback) {
      toast(t('home.offlineBlankBlocked'), 'error');
      setLaunchingBlank(false);
      return;
    }
    const localId = uid('proj');
    st.setProjectId(localId);
    useProjectStore.setState({
      requirementsTopic: '', requirementsScript: '', requirementsAudioDuration: 0,
    });
    void navigate({ to: '/editor/$projectId', params: { projectId: localId } });
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      await projectApi.trashProject(projectId);
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
      toast(t('home.projectTrashed'), 'success');
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      toast(t('home.projectDeleteFailed', { reason }), 'error');
    }
  };

  const handleDuplicateProject = async (proj: ProjectCardData) => {
    try {
      await projectApi.duplicate(proj.id);
      const projs = await projectApi.list();
      if (Array.isArray(projs)) {
        const valid = projs.filter((pr) => pr && pr.id);
        setProjects(valid.map((pr, i) => ({
          id: pr.id,
          name: pr.name,
          type: pr.plugin_id ?? '—',
          duration: fmtDur(pr.duration_sec ?? 0),
          tracks: pr.track_count ?? 0,
          edited: relTime(pr.updated_at),
          updatedAt: pr.updated_at,
          grad: PROJECT_GRADS[i % PROJECT_GRADS.length],
          thumbnail: pr.has_thumbnail ? projectApi.getThumbnailUrl(pr.id, pr.updated_at) : undefined,
        })));
      }
    } catch {
      toast(t('home.projectDuplicateFailed'), 'error');
    }
  };

  const assetCards = [
    { key: 'types', to: '/types', icon: Shapes, label: t('home.assetTypes'), count: counts.types, unit: t('home.assetTypesUnit'), accent: 'text-track-video bg-track-video/12' },
    { key: 'personas', to: '/persona', icon: User, label: t('home.assetPersonas'), count: counts.personas, unit: t('home.assetPersonasUnit'), accent: 'text-track-image bg-track-image/12' },
    { key: 'voices', to: '/voice', icon: Mic, label: t('home.assetVoices'), count: counts.voices, unit: t('home.assetVoicesUnit'), accent: 'text-track-audio bg-track-audio/12' },
    { key: 'plugins', to: '/plugins', icon: Puzzle, label: t('home.assetPlugins'), count: counts.plugins, unit: t('home.assetPluginsUnit'), accent: 'text-track-text bg-track-text/12' },
  ] as const;

  return (
    <div className="h-full overflow-y-auto bg-surface text-on-surface">
      <div className="max-w-[1240px] mx-auto px-6 lg:px-8 py-7 space-y-8">
        {guardNotice && (
          <div className="flex items-center gap-3 rounded-cw-md bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-amber-200 text-body-sm">
            <span className="flex-1">{guardNotice}</span>
            <button
              type="button"
              onClick={() => setGuardNotice(null)}
              className="text-amber-200/70 hover:text-amber-200 transition-colors cursor-pointer"
              aria-label={t('common.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ── 区块 A：Studio Editorial Quick-Start Hero ── */}
        <section className="rounded-cw-lg border border-outline-variant/25 bg-surface-container/80 p-6 lg:p-7 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <p className="font-mono text-[11px] tracking-[0.22em] text-primary uppercase">
                {t('home.kicker')}
              </p>
              <h1 className="font-display text-[30px] lg:text-[34px] leading-[1.2] font-bold tracking-tight text-on-surface">
                {t('home.headlinePrefix')}
                <span className="text-primary">{t('home.headlineAccent')}</span>
                {t('home.headlineSuffix')}
              </h1>
              <p className="text-body-sm text-on-surface-variant max-w-[560px]">
                {t('home.subtitle')}
              </p>
            </div>
            {!projectsLoading && (
              <Badge variant={dataMode === 'live' ? 'success' : 'default'}>
                {dataMode === 'live' ? t('home.liveBadge') : t('home.demoBadge')}
              </Badge>
            )}
          </div>

          {/* Quick-Start 选题输入栏（回车预填选题无缝进 /create） */}
          <form onSubmit={handleQuickStart} className="flex flex-col sm:flex-row gap-2.5">
            <div className="flex-1 flex items-center gap-2.5 rounded-cw-md bg-surface border border-outline-variant/35 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 px-3.5 transition-all">
              <Sparkles className="w-4 h-4 text-primary shrink-0" />
              <input
                data-testid="home-quick-prompt"
                value={quickTopic}
                onChange={(e) => setQuickTopic(e.target.value)}
                placeholder={t('home.quickPromptPlaceholder')}
                className="flex-1 bg-transparent py-3 text-body-sm text-on-surface outline-none placeholder:text-on-surface-variant/50"
              />
              {quickTopic && (
                <button
                  type="button"
                  onClick={() => setQuickTopic('')}
                  aria-label={t('common.clear')}
                  className="p-1 text-on-surface-variant/60 hover:text-on-surface cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <Button type="submit" size="lg" className="shrink-0 min-w-[152px] group">
              {t('home.quickPromptSubmit')}
              <ArrowRight className="w-4 h-4 transition-transform duration-short3 group-hover:translate-x-0.5" />
            </Button>
          </form>

          {/* 3 级启动入口卡 */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <button
              type="button"
              onClick={() => handleQuickStart()}
              className="flex items-start gap-3 p-3.5 rounded-cw-md border border-outline-variant/25 bg-surface/60 hover:border-primary/45 hover:bg-surface transition-all text-left cursor-pointer group"
            >
              <span className="w-9 h-9 rounded-cw-sm bg-primary/12 text-primary flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-body-sm font-semibold text-on-surface group-hover:text-primary transition-colors">
                  {t('home.cardCreateTitle')}
                </p>
                <p className="text-caption text-on-surface-variant mt-0.5 leading-relaxed">
                  {t('home.cardCreateDesc')}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => void openBlank()}
              disabled={launchingBlank}
              className="flex items-start gap-3 p-3.5 rounded-cw-md border border-outline-variant/25 bg-surface/60 hover:border-primary/45 hover:bg-surface transition-all text-left cursor-pointer group disabled:opacity-60"
            >
              <span className="w-9 h-9 rounded-cw-sm bg-surface-container-high text-on-surface-variant group-hover:text-primary flex items-center justify-center shrink-0 transition-colors">
                <Scissors className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-body-sm font-semibold text-on-surface group-hover:text-primary transition-colors">
                  {t('home.cardBlankTitle')}
                </p>
                <p className="text-caption text-on-surface-variant mt-0.5 leading-relaxed">
                  {t('home.cardBlankDesc')}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTemplateGalleryOpen(true)}
              className="flex items-start gap-3 p-3.5 rounded-cw-md border border-outline-variant/25 bg-surface/60 hover:border-primary/45 hover:bg-surface transition-all text-left cursor-pointer group"
            >
              <span className="w-9 h-9 rounded-cw-sm bg-surface-container-high text-on-surface-variant group-hover:text-primary flex items-center justify-center shrink-0 transition-colors">
                <LayoutTemplate className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-body-sm font-semibold text-on-surface group-hover:text-primary transition-colors">
                  {t('home.cardTemplateTitle')}
                </p>
                <p className="text-caption text-on-surface-variant mt-0.5 leading-relaxed">
                  {t('home.cardTemplateDesc')}
                </p>
              </div>
            </button>
          </div>
        </section>

        {/* ── 区块 B：最近项目（统一 16:9 网格 + 内联搜索排序） ── */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] tracking-[0.22em] text-on-surface-variant/70 uppercase">
                {t('home.recentKicker')}
              </p>
              <h2 className="text-title font-semibold text-on-surface tracking-tight">
                {t('home.recentTitle')}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {projects.length > 0 && (
                <>
                  <div className="flex items-center gap-1.5 rounded-cw-sm border border-outline-variant/30 bg-surface-container px-2.5 py-1.5 focus-within:border-primary transition-colors">
                    <Search className="w-3.5 h-3.5 text-on-surface-variant/60 shrink-0" />
                    <input
                      value={recentQuery}
                      onChange={(e) => setRecentQuery(e.target.value)}
                      placeholder={t('home.recentSearchPlaceholder')}
                      className="w-36 bg-transparent text-caption text-on-surface outline-none placeholder:text-on-surface-variant/50"
                    />
                    {recentQuery && (
                      <button
                        type="button"
                        onClick={() => setRecentQuery('')}
                        aria-label={t('common.clear')}
                        className="text-on-surface-variant/60 hover:text-on-surface cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'updated' | 'name')}
                    className="rounded-cw-sm border border-outline-variant/30 bg-surface-container px-2.5 py-1.5 text-caption text-on-surface outline-none cursor-pointer"
                  >
                    <option value="updated">{t('home.sortUpdated')}</option>
                    <option value="name">{t('home.sortName')}</option>
                  </select>
                </>
              )}

              <button
                type="button"
                onClick={() => void navigate({ to: '/projects' })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-cw-sm text-caption font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer"
              >
                {t('home.recentAll')}
                {projects.length > 0 && <span className="font-mono tabular-nums">({projects.length})</span>}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {projectsLoading ? (
            <SkeletonCardGrid count={4} className="grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" />
          ) : visibleProjects.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {visibleProjects.map((proj) => (
                <ProjectCard
                  key={proj.id}
                  proj={proj}
                  mode="simple"
                  onOpen={() => void navigate({ to: '/editor/$projectId', params: { projectId: proj.id } })}
                  onDelete={() => void handleDeleteProject(proj.id)}
                  onDuplicate={() => void handleDuplicateProject(proj)}
                />
              ))}
            </div>
          ) : recentQuery.trim() ? (
            <div className="flex flex-col items-center justify-center py-12 text-center gap-2 border border-dashed border-outline-variant/30 rounded-cw-md">
              <Search className="w-7 h-7 text-on-surface-variant/35" />
              <p className="text-body-sm text-on-surface-variant">{t('home.emptyFilterTitle')}</p>
              <p className="text-caption text-on-surface-variant/60">{t('home.emptyFilterDesc')}</p>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-14 text-center gap-2.5 border border-dashed border-outline-variant/30 rounded-cw-md">
              <FolderOpen className="w-8 h-8 text-on-surface-variant/35" />
              <p className="text-body-sm font-medium text-on-surface">
                {dataMode === 'demo' ? t('home.emptyOfflineTitle') : t('home.emptyTitle')}
              </p>
              <p className="text-caption text-on-surface-variant/75 max-w-md">
                {dataMode === 'demo' ? t('home.emptyOfflineDesc') : t('home.emptyDesc')}
              </p>
              {dataMode === 'demo' && (
                <Button size="sm" variant="outline" onClick={() => void navigate({ to: '/settings' })} className="mt-1">
                  <Settings className="w-3.5 h-3.5" />
                  {t('home.goSettings')}
                </Button>
              )}
            </div>
          )}
        </section>

        {/* ── 区块 C：创作资产盘点条（Studio Overview Strip） ── */}
        <section className="space-y-3 pb-4">
          <h2 className="text-label font-semibold uppercase tracking-[0.14em] text-on-surface-variant/75">
            {t('home.overviewTitle')}
          </h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {assetCards.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => void navigate({ to: item.to })}
                  className="flex items-center gap-3.5 p-4 rounded-cw-md border border-outline-variant/25 bg-surface-container/75 hover:border-primary/45 hover:bg-surface-container transition-all text-left cursor-pointer group"
                >
                  <span className={`w-10 h-10 rounded-cw-sm flex items-center justify-center shrink-0 ${item.accent}`}>
                    <Icon className="w-4.5 h-4.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-caption text-on-surface-variant truncate">{item.label}</p>
                    <p className="font-mono tabular-nums text-title-sm font-bold text-on-surface group-hover:text-primary transition-colors">
                      {item.count !== null ? `${item.count}${item.unit ? ` ${item.unit}` : ''}` : '—'}
                    </p>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-on-surface-variant/40 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* A3: 模板画廊 */}
      <TemplateGallery
        open={templateGalleryOpen}
        onClose={() => setTemplateGalleryOpen(false)}
        onApplyProject={(projectId) => void navigate({ to: '/editor/$projectId', params: { projectId } })}
      />
    </div>
  );
}
