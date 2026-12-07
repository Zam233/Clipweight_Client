import { useMemo } from 'react';
import { CheckCircle2, AlertCircle, Loader2, Layers } from 'lucide-react';
import { t as i18nT } from '@/i18n';
import { asText } from '@/lib/render';
import { usePreviewStore } from '@/stores/previewStore';
import { useTimelineStore } from '@/stores/timelineStore';

export interface SceneTeamMember {
  subagent_id: string;
  scene_id: string;
  role?: string;
  state: 'running' | 'idle' | 'failed' | 'cancelled' | string;
  total_attempts?: number;
  total_cost_usd?: number;
}

export interface SceneTeamBoardProps {
  scenes: SceneTeamMember[];
  onSelectSubagent?: (subagentId: string, sceneId: string) => void;
}

/**
 * M2-FE-1：D2 窄栏（320–420px）幕并发团队微胶囊矩阵。
 * 顶部单行进度条 + 4 列紧凑幕胶囊网格，点击可钻取子 Agent 复活详情或定位时间轴。
 */
export function SceneTeamBoard({ scenes, onSelectSubagent }: SceneTeamBoardProps) {
  const timelineScenes = useTimelineStore((s) => s.timeline.scenes);

  const stats = useMemo(() => {
    const total = scenes.length;
    const done = scenes.filter((s) => s.state === 'idle' || s.state === 'ready' || s.state === 'done').length;
    const running = scenes.filter((s) => s.state === 'running').length;
    const failed = scenes.filter((s) => s.state === 'failed').length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { total, done, running, failed, pct };
  }, [scenes]);

  if (scenes.length === 0) return null;

  const seekToScene = (sceneId: string) => {
    const span = timelineScenes?.find((sp) => sp.scene_id === sceneId);
    if (span && Number.isFinite(span.start_sec)) {
      usePreviewStore.getState().setPlaying(false);
      usePreviewStore.getState().setCurrentTime(span.start_sec);
    }
  };

  return (
    <div
      data-testid="scene-team-board"
      className="rounded-cw-sm border border-outline-variant/40 bg-surface-container p-2.5 space-y-2"
    >
      <div className="flex items-center justify-between gap-2 text-caption">
        <span className="inline-flex items-center gap-1.5 font-medium text-on-surface">
          <Layers className="w-3.5 h-3.5 text-primary" />
          <span>{i18nT('sceneTeam.title')}</span>
        </span>
        <span className="font-mono text-on-surface-variant">
          {stats.done}/{stats.total}
          {stats.running > 0 ? ` · ${i18nT('sceneTeam.runningCount', { v0: stats.running })}` : ''}
          {stats.failed > 0 ? ` · ${i18nT('sceneTeam.failedCount', { v0: stats.failed })}` : ''}
        </span>
      </div>

      <div className="h-1.5 w-full rounded-cw-full bg-surface-container-highest overflow-hidden">
        <div
          className="h-full bg-primary transition-all duration-300"
          style={{ width: `${stats.pct}%` }}
        />
      </div>

      <div className="grid grid-cols-4 gap-1">
        {scenes.map((sc) => {
          const isRunning = sc.state === 'running';
          const isFailed = sc.state === 'failed';
          const isDone = sc.state === 'idle' || sc.state === 'ready' || sc.state === 'done';
          const chipCls = isFailed
            ? 'border-error/50 bg-error/10 text-error'
            : isRunning
              ? 'border-primary/50 bg-primary/10 text-primary'
              : isDone
                ? 'border-success/40 bg-success/10 text-success'
                : 'border-outline-variant/40 bg-surface-container-high text-on-surface-variant';
          const label = asText(sc.scene_id || sc.role || sc.subagent_id);
          return (
            <button
              key={sc.subagent_id || sc.scene_id}
              type="button"
              data-testid={`scene-chip-${label}`}
              onClick={() => {
                seekToScene(sc.scene_id);
                onSelectSubagent?.(sc.subagent_id, sc.scene_id);
              }}
              className={`flex items-center justify-center gap-1 px-1.5 py-1 rounded-cw-xs border text-[11px] font-mono truncate cursor-pointer hover:brightness-110 transition ${chipCls}`}
              title={`${label} (${asText(sc.state)})`}
            >
              {isRunning && <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />}
              {isDone && <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />}
              {isFailed && <AlertCircle className="w-2.5 h-2.5 shrink-0" />}
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
