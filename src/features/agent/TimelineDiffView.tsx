/**
 * TimelineDiffView（D3 非遮挡对比抽屉 — WP-1.4）：
 *
 * 1. 不再占满全屏黑幕，改为底部可调节高度的非遮挡对比抽屉（预览与时间线画布全程可见可拖动播放头）；
 * 2. 点击任意差异行自动 seek 播放头到该片段位置，并在修改行展开前后字段值对比；
 * 3. 合并模式提供「全选 / 清空」，支持按单条勾选合并；
 * 4. `acceptAll` 保留画布参数与现有同 id 轨道的锁定/静音/隐藏状态。
 */
import { useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { computeTimelineDiff, mergeTimeline, type ModifiedClip } from './timelineDiff';
import { asText } from '@/lib/render';
import { useTimelineStore } from '@/stores/timelineStore';
import { useHistoryStore } from '@/stores/historyStore';
import { useAgentStore } from '@/stores/agentStore';
import { usePreviewStore } from '@/stores/previewStore';
import { requirementsApi } from '@/services/api';
import { TRACK_COLORS } from '@/types/timeline';
import type { Timeline, Clip, ClipKind } from '@/types/timeline';
import { Button, Badge } from '@/components/ui';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';
import { mediaManager } from '@/services/media/mediaManager';
import {
  Check, ChevronDown, ChevronRight, GitCompare, Plus, Minus, Pencil, X, Merge, Wrench, Loader2,
} from 'lucide-react';

function fmtFieldVal(v: unknown): string {
  if (v === undefined) return '—';
  if (v === null) return 'null';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === 'string') return v.length > 36 ? `${v.slice(0, 36)}…` : v;
  try {
    const s = JSON.stringify(v);
    return s.length > 44 ? `${s.slice(0, 44)}…` : s;
  } catch {
    return String(v);
  }
}

export function TimelineDiffView({
  agentTimeline,
  onDone,
}: {
  agentTimeline: Timeline;
  onDone: () => void;
}) {
  useTranslation();
  const currentTimeline = useTimelineStore((s) => s.timeline);
  const setTimeline = useTimelineStore((s) => s.setTimeline);

  const diff = useMemo(
    () => computeTimelineDiff(currentTimeline, agentTimeline),
    [currentTimeline, agentTimeline],
  );

  const [mergeMode, setMergeMode] = useState(false);
  const [sceneFilter, setSceneFilter] = useState<string>('ALL');
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const [removals, setRemovals] = useState<Set<string>>(new Set());
  const [expandedModIds, setExpandedModIds] = useState<Set<string>>(new Set());
  const [reworkOpen, setReworkOpen] = useState(false);
  const [reworkSelected, setReworkSelected] = useState<Set<string>>(new Set());
  const [reworkText, setReworkText] = useState('');
  const [reworkBusy, setReworkBusy] = useState(false);
  const [reworkMsg, setReworkMsg] = useState<string | null>(null);

  // D3：浏览对比抽屉时不锁全局播放键（Space/J/K/L 仍可操作），仅在重做输入框打开时加锁
  useModalKeybindingGuard(reworkOpen);

  const reworkCandidates = useMemo(() => {
    const out: Clip[] = [];
    for (const c of diff.addedClips) out.push(c);
    for (const m of diff.modifiedClips) out.push(m.proposed);
    return out;
  }, [diff]);

  const toggleRework = (id: string) => {
    const next = new Set(reworkSelected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setReworkSelected(next);
  };

  const toggleExpandMod = (id: string) => {
    setExpandedModIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const seekToClip = (sec: number) => {
    if (Number.isFinite(sec) && sec >= 0) {
      usePreviewStore.getState().setCurrentTime(sec);
    }
  };

  const selectAllMerge = () => {
    const nextAcc = new Set<string>();
    for (const c of diff.addedClips) nextAcc.add(c.id);
    for (const m of diff.modifiedClips) nextAcc.add(m.proposed.id);
    const nextRem = new Set<string>();
    for (const c of diff.removedClips) nextRem.add(c.id);
    setAccepted(nextAcc);
    setRemovals(nextRem);
  };

  const clearAllMerge = () => {
    setAccepted(new Set());
    setRemovals(new Set());
  };

  // M2-FE-2：按 scene_id 分组统计，支持按幕筛选与按幕批量勾选合并
  const sceneIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of diff.addedClips) if (c.scene_id) set.add(c.scene_id);
    for (const m of diff.modifiedClips) if (m.proposed.scene_id || m.current.scene_id) set.add(m.proposed.scene_id || m.current.scene_id || '');
    for (const c of diff.removedClips) if (c.scene_id) set.add(c.scene_id);
    set.delete('');
    return Array.from(set).sort();
  }, [diff]);

  const toggleSceneBatch = (sid: string) => {
    const nextAcc = new Set(accepted);
    const nextRem = new Set(removals);
    const sceneAddIds = diff.addedClips.filter((c) => c.scene_id === sid).map((c) => c.id);
    const sceneModIds = diff.modifiedClips
      .filter((m) => (m.proposed.scene_id || m.current.scene_id) === sid)
      .map((m) => m.proposed.id);
    const sceneRemIds = diff.removedClips.filter((c) => c.scene_id === sid).map((c) => c.id);
    const allSelected = [...sceneAddIds, ...sceneModIds].every((id) => nextAcc.has(id))
      && sceneRemIds.every((id) => nextRem.has(id));
    for (const id of [...sceneAddIds, ...sceneModIds]) {
      if (allSelected) nextAcc.delete(id); else nextAcc.add(id);
    }
    for (const id of sceneRemIds) {
      if (allSelected) nextRem.delete(id); else nextRem.add(id);
    }
    setAccepted(nextAcc);
    setRemovals(nextRem);
  };

  const visibleAdded = sceneFilter === 'ALL'
    ? diff.addedClips
    : diff.addedClips.filter((c) => c.scene_id === sceneFilter);
  const visibleModified = sceneFilter === 'ALL'
    ? diff.modifiedClips
    : diff.modifiedClips.filter((m) => (m.proposed.scene_id || m.current.scene_id) === sceneFilter);
  const visibleRemoved = sceneFilter === 'ALL'
    ? diff.removedClips
    : diff.removedClips.filter((c) => c.scene_id === sceneFilter);

  const submitRework = async () => {
    const sid = useAgentStore.getState().requirementsSessionId;
    if (!sid) {
      setReworkMsg(i18nT('feat_agent.k_213a6255'));
      return;
    }
    if (!reworkText.trim() && reworkSelected.size === 0) {
      setReworkMsg(i18nT('feat_agent.k_e35c157f'));
      return;
    }
    setReworkBusy(true);
    setReworkMsg(null);
    try {
      const res = await requirementsApi.edit({
        session_id: sid,
        message: reworkText.trim() || i18nT('feat_agent.k_c239f6c8'),
        timeline: agentTimeline,
        selected_clip_ids: [...reworkSelected],
      });
      if (res?.proposed_timeline) {
        useAgentStore.getState().setAgentTimeline(res.proposed_timeline);
      }
      setReworkOpen(false);
      setReworkSelected(new Set());
      setReworkText('');
    } catch (e) {
      setReworkMsg(i18nT('residual.reworkFailed', { v0: (e as { message?: string })?.message ?? i18nT('export.k_5f76edc5') }));
    } finally {
      setReworkBusy(false);
    }
  };

  const toggle = (set: Set<string>, id: string, fn: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    fn(next);
  };

  const acceptAll = () => {
    useHistoryStore.getState().pushState(currentTimeline, 'accept-agent');
    const curTrackState = new Map(
      currentTimeline.tracks.map((t) => [t.id, { locked: t.locked, muted: t.muted, hidden: t.hidden }]),
    );
    const nextTracks = structuredClone(agentTimeline.tracks).map((t) => {
      const prev = curTrackState.get(t.id);
      if (!prev) return t;
      return {
        ...t,
        locked: t.locked ?? prev.locked,
        muted: t.muted ?? prev.muted,
        hidden: t.hidden ?? prev.hidden,
      };
    });
    let maxEnd = 0;
    for (const track of nextTracks) {
      for (const clip of track.clips) {
        maxEnd = Math.max(maxEnd, clip.start_sec + clip.duration_sec);
      }
    }
    const nextTimeline: Timeline = {
      ...currentTimeline,
      tracks: nextTracks,
      duration_sec: maxEnd,
    };
    setTimeline(nextTimeline);
    mediaManager.registerTimeline(nextTimeline);
    onDone();
  };

  const mergeSelected = () => {
    const merged = mergeTimeline(currentTimeline, diff, accepted, removals);
    useHistoryStore.getState().pushState(currentTimeline, 'merge-agent');
    setTimeline(merged);
    mediaManager.registerTimeline(merged);
    onDone();
  };

  const ignore = () => {
    if (!window.confirm(i18nT('feat_agent.k_5452925f'))) return;
    onDone();
  };

  if (diff.isEmpty) {
    return (
      <div
        data-testid="timeline-diff-drawer"
        className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4 text-center"
      >
        <GitCompare className="w-6 h-6 text-on-surface-variant/50 mx-auto mb-2" />
        <p className="text-body-sm text-on-surface-variant">{i18nT('feat_agent.k_3fe485a3')}</p>
        <div className="mt-3 flex items-center justify-center gap-2">
          <Button size="sm" variant="outline" onClick={acceptAll}>{i18nT('feat_agent.k_9724526c')}</Button>
          <Button size="sm" variant="outline" onClick={ignore}>{i18nT('common.close')}</Button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="timeline-diff-drawer"
      className="bg-surface-container border border-primary/40 rounded-cw-md overflow-hidden flex flex-col max-h-full"
    >
      {/* header */}
      <div className="flex items-center gap-2 px-3.5 py-2 bg-primary/10 border-b border-primary/25 shrink-0">
        <GitCompare className="w-4 h-4 text-primary" />
        <span className="text-body-sm font-semibold text-on-surface">{i18nT('feat_agent.k_5d072c22')}</span>
        <span className="hidden sm:inline text-caption text-on-surface-variant/70">
          {i18nT('feat_agent.diffClickToSeekHint')}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          {diff.summary.added > 0 && <Badge variant="success">+{diff.summary.added}</Badge>}
          {diff.summary.modified > 0 && <Badge variant="info">~{diff.summary.modified}</Badge>}
          {diff.summary.removed > 0 && <Badge variant="error">-{diff.summary.removed}</Badge>}
          {diff.impact && (
            <span className="text-caption text-on-surface-variant font-mono" data-testid="diff-impact-summary">
              {diff.impact.durationDeltaSec === 0
                ? '总长不变'
                : `时长 ${diff.impact.durationDeltaSec > 0 ? '+' : ''}${diff.impact.durationDeltaSec.toFixed(2)}s`}
              {diff.impact.audioAffected ? ' · 含音频' : ''}
              {diff.impact.captionsAffected ? ' · 含字幕' : ''}
              {diff.impact.animationsAffected ? ' · 含动画' : ''}
            </span>
          )}
          {mergeMode && (
            <>
              <Button size="sm" variant="ghost" onClick={selectAllMerge} data-testid="diff-select-all">
                {i18nT('feat_agent.diffSelectAll')}
              </Button>
              <Button size="sm" variant="ghost" onClick={clearAllMerge} data-testid="diff-clear-all">
                {i18nT('common.clear')}
              </Button>
            </>
          )}
          <Button size="sm" variant="outline" onClick={() => { setReworkOpen(!reworkOpen); setReworkMsg(null); }}>
            <Wrench className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_dab8e878')}
          </Button>
        </div>
      </div>

      {diff.impact && diff.impact.lockConflicts.length > 0 && (
        <div
          data-testid="diff-lock-conflicts"
          className="px-3.5 py-1.5 bg-amber-500/10 border-b border-amber-500/30 text-body-xs text-amber-300 shrink-0"
        >
          检测到 {diff.impact.lockConflicts.length} 处锁定冲突（合并时将自动保留原片段）：
          {diff.impact.lockConflicts.slice(0, 3).map((c) => asText(c.message)).join('；')}
        </div>
      )}

      {sceneIds.length > 0 && (
        <div
          data-testid="diff-scene-groups"
          className="flex flex-wrap items-center gap-1 border-b border-outline-variant/20 bg-surface-container-low px-3 py-1.5 shrink-0"
        >
          <button
            type="button"
            onClick={() => setSceneFilter('ALL')}
            className={`rounded-cw-xs px-2 py-0.5 text-[11px] cursor-pointer ${
              sceneFilter === 'ALL' ? 'bg-primary text-on-primary' : 'bg-surface text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {i18nT('diffScene.allScenes')}
          </button>
          {sceneIds.map((sid) => (
            <div key={sid} className="inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setSceneFilter(sid)}
                className={`rounded-cw-xs px-2 py-0.5 font-mono text-[11px] cursor-pointer ${
                  sceneFilter === sid ? 'bg-primary text-on-primary' : 'bg-surface text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {sid}
              </button>
              {mergeMode && (
                <button
                  type="button"
                  onClick={() => toggleSceneBatch(sid)}
                  title={i18nT('diffScene.toggleSceneBatch')}
                  className="rounded-cw-xs border border-outline-variant/40 px-1 py-0.5 text-[10px] text-primary hover:bg-primary/10 cursor-pointer"
                >
                  ✓
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="p-3 space-y-1.5 max-h-60 overflow-y-auto flex-1 min-h-0">
        {/* added */}
        {visibleAdded.map((c) => (
          <DiffRow
            key={`add-${c.id}`}
            kind={c.kind}
            verb="add"
            label={c.scene_id ? `[${c.scene_id}] ${clipName(c)}` : clipName(c)}
            detail={`+${c.duration_sec.toFixed(1)}s @ ${c.start_sec.toFixed(1)}s`}
            mergeMode={mergeMode}
            checked={accepted.has(c.id)}
            onToggle={() => toggle(accepted, c.id, setAccepted)}
            onSeek={() => seekToClip(c.start_sec)}
          />
        ))}
        {/* modified (with expandable before -> after field diffs) */}
        {visibleModified.map((m) => (
          <ModifiedDiffRow
            key={`mod-${m.proposed.id}`}
            mod={m}
            mergeMode={mergeMode}
            checked={accepted.has(m.proposed.id)}
            expanded={expandedModIds.has(m.proposed.id)}
            onToggle={() => toggle(accepted, m.proposed.id, setAccepted)}
            onToggleExpand={() => toggleExpandMod(m.proposed.id)}
            onSeek={() => seekToClip(m.proposed.start_sec)}
          />
        ))}
        {/* removed */}
        {visibleRemoved.map((c) => (
          <DiffRow
            key={`rem-${c.id}`}
            kind={c.kind}
            verb="remove"
            label={c.scene_id ? `[${c.scene_id}] ${clipName(c)}` : clipName(c)}
            detail={`-${c.duration_sec.toFixed(1)}s @ ${c.start_sec.toFixed(1)}s`}
            mergeMode={mergeMode}
            checked={removals.has(c.id)}
            onToggle={() => toggle(removals, c.id, setRemovals)}
            onSeek={() => seekToClip(c.start_sec)}
          />
        ))}
      </div>

      {/* actions */}
      <div className="px-3 py-2 border-t border-outline-variant/20 shrink-0">
        {!mergeMode ? (
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" onClick={acceptAll}>
              <Check className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_f13ead84')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setMergeMode(true)}>
              <Merge className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_7e03078c')}
            </Button>
            <Button size="sm" variant="ghost" onClick={ignore}>
              <X className="w-3.5 h-3.5" />
            </Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" onClick={mergeSelected} disabled={accepted.size + removals.size === 0}>
              <Merge className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_36e12e31')}{accepted.size + removals.size})
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMergeMode(false)}>{i18nT('commonExtra.k_11d02415')}</Button>
          </div>
        )}
      </div>

      {/* G10: 重做反馈面板 */}
      {reworkOpen && (
        <div className="px-3 pb-3 border-t border-outline-variant/20 pt-3 space-y-2.5 shrink-0">
          <p className="text-label-sm font-medium text-on-surface">{i18nT('feat_agent.k_4ce34cf5')}</p>
          {reworkCandidates.length === 0 ? (
            <p className="text-caption text-on-surface-variant/60">{i18nT('feat_agent.k_bf951c26')}</p>
          ) : (
            <div className="max-h-32 overflow-y-auto space-y-1">
              {reworkCandidates.map((c) => (
                <label key={c.id} className="flex items-center gap-2 px-2 py-1.5 rounded-cw-xs bg-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reworkSelected.has(c.id)}
                    onChange={() => toggleRework(c.id)}
                    className="accent-primary"
                  />
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: TRACK_COLORS[c.kind] ?? '#4F8CFF' }} />
                  <span className="text-label-sm text-on-surface truncate flex-1">{clipName(c)}</span>
                </label>
              ))}
            </div>
          )}
          <textarea
            value={reworkText}
            onChange={(e) => setReworkText(e.target.value)}
            rows={3}
            placeholder={i18nT('feat_agent.k_8bbbfeef')}
            className="w-full bg-surface rounded-cw-xs border border-outline-variant/30 p-2 text-label-sm text-on-surface outline-none resize-none focus:border-primary"
          />
          {reworkMsg && <p className="text-caption text-error">{reworkMsg}</p>}
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" onClick={submitRework} disabled={reworkBusy}>
              {reworkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
              {i18nT('feat_agent.k_a93987f9')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setReworkOpen(false)}>{i18nT('common.cancel')}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ModifiedDiffRow({
  mod, mergeMode, checked, expanded, onToggle, onToggleExpand, onSeek,
}: {
  mod: ModifiedClip;
  mergeMode: boolean;
  checked: boolean;
  expanded: boolean;
  onToggle: () => void;
  onToggleExpand: () => void;
  onSeek: () => void;
}) {
  const color = TRACK_COLORS[mod.proposed.kind] ?? '#4F8CFF';
  return (
    <div
      className={`rounded-cw-sm border transition-all duration-short3 ${
        mergeMode && checked ? 'bg-primary/10 border-primary/40' : 'bg-surface border-transparent'
      }`}
    >
      <div className="flex items-center gap-2 px-2.5 py-2">
        <button
          type="button"
          onClick={() => {
            onSeek();
            if (mergeMode) onToggle();
            else onToggleExpand();
          }}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
        >
          {mergeMode && (
            <span className={`w-4 h-4 rounded-cw-xs border flex items-center justify-center shrink-0 transition-colors
              ${checked ? 'bg-primary border-primary text-on-primary' : 'border-outline-variant'}`}>
              {checked && <Check className="w-3 h-3" />}
            </span>
          )}
          <span className="shrink-0 text-primary"><Pencil className="w-3 h-3" /></span>
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
          <span className="text-label-sm text-on-surface truncate flex-1">{clipName(mod.proposed)}</span>
          <span className="text-caption font-mono text-on-surface-variant shrink-0">
            {mod.fields.slice(0, 3).join(', ') + (mod.fields.length > 3 ? '…' : '')}
          </span>
        </button>
        <button
          type="button"
          data-diff-expand={mod.proposed.id}
          onClick={onToggleExpand}
          className="p-0.5 text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0"
          aria-expanded={expanded}
        >
          {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
      </div>
      {expanded && (
        <div
          data-testid={`diff-fields-${mod.proposed.id}`}
          className="border-t border-outline-variant/20 px-3 py-1.5 space-y-0.5 text-caption font-mono"
        >
          {mod.fields.map((field) => {
            const before = (mod.current as unknown as Record<string, unknown>)[field];
            const after = (mod.proposed as unknown as Record<string, unknown>)[field];
            return (
              <div key={field} className="flex items-baseline gap-2">
                <span className="text-on-surface-variant shrink-0">{field}:</span>
                <span className="text-error/80 line-through truncate">{fmtFieldVal(before)}</span>
                <span className="text-on-surface-variant">→</span>
                <span className="text-track-audio truncate">{fmtFieldVal(after)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DiffRow({
  kind, verb, label, detail, mergeMode, checked, onToggle, onSeek,
}: {
  kind: ClipKind;
  verb: 'add' | 'modify' | 'remove';
  label: string;
  detail: string;
  mergeMode: boolean;
  checked: boolean;
  onToggle: () => void;
  onSeek: () => void;
}) {
  useTranslation();
  const color = TRACK_COLORS[kind] ?? '#4F8CFF';
  const icon = verb === 'add' ? <Plus className="w-3 h-3" /> : verb === 'remove' ? <Minus className="w-3 h-3" /> : <Pencil className="w-3 h-3" />;
  const tone = verb === 'add' ? 'text-track-audio' : verb === 'remove' ? 'text-error' : 'text-primary';

  return (
    <button
      type="button"
      onClick={() => {
        onSeek();
        if (mergeMode) onToggle();
      }}
      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-cw-sm text-left transition-all duration-short3 cursor-pointer hover:bg-surface-container-high
        ${mergeMode && checked ? 'bg-primary/10 border border-primary/40' : 'bg-surface border border-transparent'}`}
    >
      {mergeMode && (
        <span className={`w-4 h-4 rounded-cw-xs border flex items-center justify-center shrink-0 transition-colors
          ${checked ? 'bg-primary border-primary text-on-primary' : 'border-outline-variant'}`}>
          {checked && <Check className="w-3 h-3" />}
        </span>
      )}
      <span className={`shrink-0 ${tone}`}>{icon}</span>
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
      <span className="text-label-sm text-on-surface truncate flex-1">{label}</span>
      <span className="text-caption font-mono text-on-surface-variant shrink-0">{detail}</span>
    </button>
  );
}

function clipName(c: { kind: ClipKind; text?: string | null; asset_id?: string; metadata?: Record<string, unknown> }): string {
  if ((c.kind === 'text' || c.kind === 'caption') && c.text) return c.text;
  if (c.metadata && typeof c.metadata.title === 'string') return c.metadata.title as string;
  return c.asset_id || c.kind;
}
