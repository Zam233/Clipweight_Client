import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { pluginApi } from '@/services/api';
import { usePluginUI } from '@/features/plugins';
import { PluginLayoutRenderer } from '@/features/plugins';
import { Image, Video, Music, Loader2, Puzzle } from 'lucide-react';

/** Plugin icon map — maps plugin_id to icon component */
const PLUGIN_ICONS: Record<string, typeof Image> = {
  ai_video_gen: Video,
  ai_music_gen: Music,
};

interface PluginInfo {
  id: string;
  label: string;
  pluginId: string;
}

/**
 * PluginPanel — 插件编辑器 UI 面板。
 * 从后端获取已加载的能力插件列表，每个插件的 UI 由其 ui.json 定义驱动。
 */
export function PluginPanel() {
  useTranslation();
  const [tabs, setTabs] = useState<PluginInfo[]>([]);
  const [activeTab, setActiveTab] = useState<string>('');
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const plugins = await pluginApi.list();
        if (!alive) return;
        const loaded = (Array.isArray(plugins) ? plugins : [])
          .filter((p: Record<string, unknown>) => p.has_ui === true)
          .map((p: Record<string, unknown>) => {
            const m = (p.manifest as Record<string, unknown>) || {};
            const id = String(m.id || '');
            const name = String(m.name || id);
            // Derive tab ID prefix from plugin ID
            const prefix = id.replace(/_gen$/, '').replace(/^ai_/, '');
            return { id: prefix, label: name, pluginId: id };
          });
        if (alive) {
          setTabs(loaded);
          if (loaded.length > 0) setActiveTab(loaded[0].pluginId);
          setChecking(false);
        }
      } catch {
        // Offline: fall back to empty (no hardcoded tabs)
        if (alive) {
          setTabs([]);
          setChecking(false);
        }
      }
    })();
    return () => { alive = false; };
  }, []);

  if (checking) {
    return (
      <div className="flex items-center justify-center py-10 text-on-surface-variant gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span className="text-caption">{i18nT('feat_assets.k_eb0db00d')}</span>
      </div>
    );
  }

  if (tabs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-on-surface-variant gap-2">
        <Puzzle className="w-8 h-8 opacity-30" />
        <span className="text-caption">{i18nT('feat_assets.k_c85c0912')}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-surface-container-low">
      {/* TAB 栏 */}
      <div className="flex border-b border-outline-variant/30 shrink-0">
        {tabs.map((t) => {
          const Icon = PLUGIN_ICONS[t.pluginId] || Puzzle;
          return (
            <button
              key={t.pluginId}
              onClick={() => setActiveTab(t.pluginId)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-label font-medium
                border-b-2 transition-colors duration-short3 cursor-pointer ${
                  activeTab === t.pluginId
                    ? 'border-primary text-primary bg-primary/5'
                    : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 插件内容区 — 每个 tab 使用 usePluginUI 动态渲染。
          M-09（PRD §5B P3）：旧实现**全部** tab 立即挂载并各自请求 UI；
          现在只挂载激活的 tab（懒加载），且 key 用 pluginId（旧 key 用派生前缀
          `image/music/video`，两个插件前缀撞车时会复用错误的状态）。 */}
      <div className="flex-1 overflow-y-auto p-3 min-h-0">
        {tabs.filter((t) => t.pluginId === activeTab).map((t) => (
          <div key={t.pluginId}>
            <PluginTabView pluginId={t.pluginId} />
          </div>
        ))}
      </div>
    </div>
  );
}

function PluginTabView({ pluginId }: { pluginId: string }) {
  useTranslation();
  const { layout, loading, error } = usePluginUI(pluginId);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-6">
        <Loader2 className="w-4 h-4 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !layout) {
    return (
      <div className="text-caption text-on-surface-variant/60 text-center py-6">
        {error || i18nT('feat_assets.k_9fc442d9')}
      </div>
    );
  }

  // C4：legacy ui.json 面板同样带 owner 走受限代理（pluginId 即已加载插件 id）。
  // B6：贡献 id 用后端为旧 ui.json 合成的 `<plugin>_legacy`，不是 `plugin:legacy`。
  return <PluginLayoutRenderer
    key={`${pluginId}:legacy`}
    layout={layout}
    owner={pluginId}
    stateKey={`${pluginId}:legacy`}
    contributionId={`${pluginId}_legacy`}
  />;
}
