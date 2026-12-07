/**
 * 成片 / 增量交付报告卡（M3-FE-2 + M4-FE-1）：
 * - 专为 320–380px 窄副驾驶面板设计，零横向滚动溢出；
 * - 展示分幕改动表（点击时间码一键跳转预览播放头）、素材命中率与未采用项如实说明；
 * - 兼容 M4 VLM 视觉体检汇总与动画产物（plan.json / prompt.md）溯源跳转；
 * - 所有模型/后端字段严格经 `asText()` 清洗（AGENTS.md 不变量 #13）。
 */
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { CheckCircle2, AlertTriangle, FileText, Play, ShieldCheck } from 'lucide-react';
import { asText } from '@/lib/render';
import { usePreviewStore } from '@/stores/previewStore';
import { useCopilotStore } from '@/stores/copilotStore';

export interface SceneDiffRow {
  scene_id: string;
  title?: string;
  summary: string;
  time_sec?: number;
  status?: 'updated' | 'unchanged' | 'warning';
}

export interface UnassignedMaterialNote {
  path: string;
  description?: string;
  reason: string;
}

export interface VisualJudgeSummary {
  checked: number;
  passed: number;
  repaired: number;
  avg_score?: number;
  artifact_paths?: string[];
}

export interface DeliverySummaryData {
  headline?: string;
  duration_sec?: number;
  scene_count?: number;
  scenes: SceneDiffRow[];
  assigned_count?: number;
  total_materials?: number;
  unassigned?: UnassignedMaterialNote[];
  visual_judge?: VisualJudgeSummary | null;
  animation_artifacts?: Array<{ clip_id: string; plan_path?: string; prompt_path?: string }>;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function DeliverySummaryCard({ data }: { data: DeliverySummaryData }) {
  useTranslation();

  const jumpTo = (sec: number) => {
    const prev = usePreviewStore.getState();
    prev.setPlaying(false);
    prev.setCurrentTime(Math.max(0, sec));
  };

  const openArtifact = (path: string) => {
    if (!path) return;
    const base = path.split(/[/\\]/).pop() || path;
    useCopilotStore.getState().openTab({
      id: `artifact:${path}`,
      kind: 'artifact',
      title: base,
      closable: true,
      payload: { path },
    });
  };

  const totalMats = Number(data.total_materials ?? 0);
  const assignedMats = Number(data.assigned_count ?? 0);
  const unassigned = data.unassigned ?? [];

  return (
    <section
      data-testid="delivery-summary-card"
      className="rounded-cw-md border border-outline-variant/35 bg-surface-container p-3 space-y-2.5 text-caption"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
          <h4 className="text-label-sm font-semibold text-on-surface truncate">
            {asText(data.headline) || i18nT('deliverySummary.title')}
          </h4>
        </div>
        {(data.scene_count != null || data.duration_sec != null) && (
          <span className="shrink-0 font-mono text-[11px] text-on-surface-variant">
            {data.scene_count != null ? `${data.scene_count}${i18nT('deliverySummary.scenesUnit')}` : ''}
            {data.scene_count != null && data.duration_sec != null ? ' · ' : ''}
            {data.duration_sec != null ? formatSec(data.duration_sec) : ''}
          </span>
        )}
      </div>

      {/* 素材命中率 & VLM 视觉体检条 */}
      {(totalMats > 0 || data.visual_judge) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {totalMats > 0 && (
            <span
              data-testid="delivery-hit-rate"
              className="inline-flex items-center gap-1 rounded-cw-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary font-medium"
            >
              {i18nT('deliverySummary.hitRate', { v0: assignedMats, v1: totalMats })}
            </span>
          )}
          {data.visual_judge && (
            <span
              data-testid="delivery-judge-badge"
              className="inline-flex items-center gap-1 rounded-cw-full bg-surface-container-high border border-outline-variant/30 px-2 py-0.5 text-[11px] text-on-surface"
            >
              <ShieldCheck className="w-3 h-3 text-primary" />
              {i18nT('deliverySummary.judgeSummary', {
                v0: data.visual_judge.passed,
                v1: data.visual_judge.checked,
              })}
              {data.visual_judge.avg_score != null && (
                <span className="font-mono text-on-surface-variant">
                  ({data.visual_judge.avg_score.toFixed(1)})
                </span>
              )}
            </span>
          )}
        </div>
      )}

      {/* 分幕改动表 */}
      {data.scenes.length > 0 && (
        <div className="divide-y divide-outline-variant/20 rounded-cw-sm border border-outline-variant/25 bg-surface">
          {data.scenes.map((row) => (
            <div
              key={`${asText(row.scene_id)}_${asText(row.summary).slice(0, 16)}`}
              className="flex items-start gap-2 px-2 py-1.5 min-w-0"
            >
              <span className="shrink-0 rounded bg-primary/12 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                {asText(row.scene_id)}
              </span>
              <div className="min-w-0 flex-1">
                {row.title && (
                  <p className="text-[11px] font-medium text-on-surface truncate">
                    {asText(row.title)}
                  </p>
                )}
                <p className="text-[11px] text-on-surface-variant break-words">
                  {asText(row.summary)}
                </p>
              </div>
              {typeof row.time_sec === 'number' && Number.isFinite(row.time_sec) && (
                <button
                  type="button"
                  data-testid={`delivery-seek-${asText(row.scene_id)}`}
                  onClick={() => jumpTo(row.time_sec!)}
                  className="shrink-0 inline-flex items-center gap-0.5 rounded-cw-xs border border-outline-variant/35 px-1.5 py-0.5 font-mono text-[10px] text-on-surface-variant hover:border-primary hover:text-primary cursor-pointer"
                  title={i18nT('deliverySummary.jumpToTime')}
                >
                  <Play className="w-2.5 h-2.5" />
                  {formatSec(row.time_sec)}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 未采用素材如实说明 */}
      {unassigned.length > 0 && (
        <div
          data-testid="delivery-unassigned"
          className="rounded-cw-sm border border-warning/35 bg-warning/8 p-2 space-y-1"
        >
          <div className="flex items-center gap-1 text-[11px] font-medium text-warning">
            <AlertTriangle className="w-3 h-3 shrink-0" />
            <span>{i18nT('deliverySummary.unassignedTitle', { v0: unassigned.length })}</span>
          </div>
          <ul className="space-y-0.5 pl-4 list-disc text-[11px] text-on-surface-variant">
            {unassigned.map((u) => (
              <li key={asText(u.path)} className="break-words">
                <span className="font-mono text-on-surface">{asText(u.path)}</span>
                {' — '}
                <span>{asText(u.reason)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* M4 动画两阶段产物溯源入口（只读打开 plan.json / prompt.md，绝不执行 HTML） */}
      {data.animation_artifacts && data.animation_artifacts.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-medium text-on-surface-variant">
            {i18nT('deliverySummary.animationArtifactsTitle')}
          </p>
          <div className="flex flex-wrap gap-1">
            {data.animation_artifacts.map((art) => (
              <div key={asText(art.clip_id)} className="inline-flex items-center gap-1">
                {art.plan_path && (
                  <button
                    type="button"
                    onClick={() => openArtifact(art.plan_path!)}
                    className="inline-flex items-center gap-1 rounded-cw-xs border border-outline-variant/35 bg-surface px-1.5 py-0.5 font-mono text-[10px] text-on-surface hover:border-primary hover:text-primary cursor-pointer"
                  >
                    <FileText className="w-2.5 h-2.5" />
                    {asText(art.clip_id)}.plan.json
                  </button>
                )}
                {art.prompt_path && (
                  <button
                    type="button"
                    onClick={() => openArtifact(art.prompt_path!)}
                    className="inline-flex items-center gap-1 rounded-cw-xs border border-outline-variant/35 bg-surface px-1.5 py-0.5 font-mono text-[10px] text-on-surface hover:border-primary hover:text-primary cursor-pointer"
                  >
                    <FileText className="w-2.5 h-2.5" />
                    {asText(art.clip_id)}.prompt.md
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
