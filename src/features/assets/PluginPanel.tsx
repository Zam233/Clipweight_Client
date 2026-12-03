import { useCallback, useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { pluginApi } from '@/services/api';
import { usePluginUI, PluginLayoutRenderer } from '@/features/plugins';
import { onPluginSlotsInvalidated } from '@/features/plugins/usePluginSlots';
import { Image, Video, Music, Loader2, Puzzle } from 'lucide-react';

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
 * PluginPanel — 插件编辑器 UI 面板（WP-3.2：订阅 onPluginSlotsInvalidated 即时刷新，消除双滚动层）。
 */
export function PluginPanel() {
  useTranslation();
  const [tabs, setTabs] = useState<PluginInfo[]>([]);
  const [activeTab, setActiveTab] = useState<string>('');
  const [checking, setChecking] = useState(true);

  const loadPlugins = useCallback(async () => {
    try {
      const plugins = await pluginApi.list();
      const loaded = (Array.isArray(plugins) ? plugins : [])
        .filter((p: Record<string, unknown>) => p.has_ui === true)
        .map((p: Record<string, unknown>) => {
          const m = (p.manifest as Record<string, unknown>) || {};
          const id = String(m.id || '');
          const name = String(m.name || id);
          const prefix = id.replace(/_gen$/, '').replace(/^ai_/, '');
          return { id: prefix, label: name, pluginId: id };
        });
      setTabs(loaded);
      setActiveTab((prev) => (loaded.some((t) => t.pluginId === prev) ? prev : (loaded[0]?.pluginId ?? '')));
    } catch {
      setTabs([]);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void loadPlugins();
    const unsub = onPluginSlotsInvalidated(() => {
      void loadPlugins();
    });
    return () => { unsub(); };
  }, [loadPlugins]);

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
    <div className="flex flex-col bg-surface-container-low">
      <div className="flex border-b border-outline-variant/30 shrink-0">
        {tabs.map((t) => {
          const Icon = PLUGIN_ICONS[t.pluginId] || Puzzle;
          return (
            <button
              key={t.pluginId}
              onClick={() => setActiveTab(t.pluginId)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-label-sm font-medium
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

      <div className="p-2">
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
      <div className="flex items-center justify-center py-8 text-on-surface-variant gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span className="text-caption">{i18nT('feat_assets.loadingPluginUi')}</span>
      </div>
    );
  }

  if (error || !layout) {
    return (
      <div className="py-6 text-center text-caption text-on-surface-variant/70">
        {error || i18nT('feat_assets.pluginUiUnavailable')}
      </div>
    );
  }

  return (
    <PluginLayoutRenderer
      layout={layout}
      owner={pluginId}
      stateKey={`${pluginId}:panel`}
      contributionId={`${pluginId}_panel`}
    />
  );
}
