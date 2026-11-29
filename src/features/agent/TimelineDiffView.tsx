import { useMemo, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { computeTimelineDiff, mergeTimeline } from './timelineDiff';
import { useTimelineStore } from '@/stores/timelineStore';
import { useHistoryStore } from '@/stores/historyStore';
import { useAgentStore } from '@/stores/agentStore';
import { requirementsApi } from '@/services/api';
import { TRACK_COLORS } from '@/types/timeline';
import type { Timeline, Clip, ClipKind } from '@/types/timeline';
import { Button, Badge } from '@/components/ui';
import { useModalKeybindingGuard } from '@/features/keyboard/useModalKeybindingGuard';
import { mediaManager } from '@/services/media/mediaManager';
import { Check, GitCompare, Plus, Minus, Pencil, X, Merge, Wrench, Loader2 } from 'lucide-react';

/**
 * TimelineDiffView — reviews an Agent-proposed timeline against the current
 * one. Supports Accept All, selective Merge, and Ignore.
 */
export function TimelineDiffView({
  agentTimeline,
  onDone,
}: {
  agentTimeline: Timeline;
  onDone: () => void;
}) {
  useTranslation();
  useModalKeybindingGuard(true);
  const currentTimeline = useTimelineStore((s) => s.timeline);
  const setTimeline = useTimelineStore((s) => s.setTimeline);

  const diff = useMemo(
    () => computeTimelineDiff(currentTimeline, agentTimeline),
    [currentTimeline, agentTimeline],
  );

  // Selection state for merge mode
  const [mergeMode, setMergeMode] = useState(false);
  const [accepted, setAccepted] = useState<Set<string>>(new Set());
  const [removals, setRemovals] = useState<Set<string>>(new Set());
  // G10: 审阅重做入口——选 proposed 片段 + 文本反馈 → /edit 触发新一轮审阅
  const [reworkOpen, setReworkOpen] = useState(false);
  const [reworkSelected, setReworkSelected] = useState<Set<string>>(new Set());
  const [reworkText, setReworkText] = useState('');
  const [reworkBusy, setReworkBusy] = useState(false);
  const [reworkMsg, setReworkMsg] = useState<string | null>(null);

  // G10: 可在 diff 中重做的 proposed 片段（新增 + 修改）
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
    // 保留当前项目的 id/分辨率/fps，仅采纳 Agent 的轨道内容，并重算时长，
    // 避免 Agent 时间线的 id/fps/分辨率/陈旧 duration 覆盖项目设置。
    let maxEnd = 0;
    for (const track of agentTimeline.tracks) {
      for (const clip of track.clips) {
        maxEnd = Math.max(maxEnd, clip.start_sec + clip.duration_sec);
      }
    }
    setTimeline({
      ...currentTimeline,
      tracks: structuredClone(agentTimeline.tracks),
      duration_sec: maxEnd,
    });
    // 注册 Agent 素材为真实媒体，供预览真实渲染（video/audio/image）
    mediaManager.registerTimeline(agentTimeline);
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
        // 批B：忽略 = 丢弃管线产出的时间线（60s 后无法找回），二次确认
        if (!window.confirm(i18nT('feat_agent.k_5452925f'))) return;
        onDone();
      };

  if (diff.isEmpty) {
    // P1-05：无差异时也允许「采用 Agent 版本」——用户可能就是要用 Agent 的时间线
    // 覆盖本地（例如本地改乱后想要 Agent 产出），只给「关闭」等于堵死入口
    return (
      <div className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4 text-center">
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
    <div className="bg-surface-container border border-primary/40 rounded-cw-md overflow-hidden">
      {/* header */}
      <div className="flex items-center gap-2 px-3.5 py-2.5 bg-primary/10 border-b border-primary/25">
        <GitCompare className="w-4 h-4 text-primary" />
        <span className="text-body-sm font-semibold text-on-surface">{i18nT('feat_agent.k_5d072c22')}</span>
        <div className="ml-auto flex items-center gap-1.5">
          {diff.summary.added > 0 && <Badge variant="success">+{diff.summary.added}</Badge>}
          {diff.summary.modified > 0 && <Badge variant="info">~{diff.summary.modified}</Badge>}
          {diff.summary.removed > 0 && <Badge variant="error">-{diff.summary.removed}</Badge>}
          <Button size="sm" variant="outline" onClick={() => { setReworkOpen(!reworkOpen); setReworkMsg(null); }}>
            <Wrench className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_dab8e878')} </Button>
        </div>
      </div>

      <div className="p-3 space-y-2 max-h-64 overflow-y-auto">
        {/* added */}
        {diff.addedClips.map((c) => (
          <DiffRow key={`add-${c.id}`} kind={c.kind} verb="add" label={clipName(c)}
            detail={`+${c.duration_sec.toFixed(1)}s @ ${c.start_sec.toFixed(1)}s`}
            mergeMode={mergeMode} checked={accepted.has(c.id)}
            onToggle={() => toggle(accepted, c.id, setAccepted)} />
        ))}
        {/* modified */}
        {diff.modifiedClips.map((m) => (
          <DiffRow key={`mod-${m.proposed.id}`} kind={m.proposed.kind} verb="modify" label={clipName(m.proposed)}
            detail={m.fields.slice(0, 3).join(', ') + (m.fields.length > 3 ? '…' : '')}
            mergeMode={mergeMode} checked={accepted.has(m.proposed.id)}
            onToggle={() => toggle(accepted, m.proposed.id, setAccepted)} />
        ))}
        {/* removed */}
        {diff.removedClips.map((c) => (
          <DiffRow key={`rem-${c.id}`} kind={c.kind} verb="remove" label={clipName(c)}
            detail={`-${c.duration_sec.toFixed(1)}s`}
            mergeMode={mergeMode} checked={removals.has(c.id)}
            onToggle={() => toggle(removals, c.id, setRemovals)} />
        ))}
      </div>

      {/* actions */}
      <div className="px-3 pb-3 space-y-2">
        {!mergeMode ? (
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" onClick={acceptAll}>
              <Check className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_f13ead84')} </Button>
            <Button size="sm" variant="outline" onClick={() => setMergeMode(true)}>
              <Merge className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_7e03078c')} </Button>
            <Button size="sm" variant="ghost" onClick={ignore}>
              <X className="w-3.5 h-3.5" />
            </Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" onClick={mergeSelected}
              disabled={accepted.size + removals.size === 0}>
              <Merge className="w-3.5 h-3.5" /> {i18nT('feat_agent.k_36e12e31')}{accepted.size + removals.size})
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMergeMode(false)}>{i18nT('commonExtra.k_11d02415')}</Button>
          </div>
        )}
      </div>

      {/* G10: 重做反馈面板 */}
      {reworkOpen && (
        <div className="px-3 pb-3 border-t border-outline-variant/20 pt-3 space-y-2.5">
          <p className="text-label-sm font-medium text-on-surface">{i18nT('feat_agent.k_4ce34cf5')}</p>
          {reworkCandidates.length === 0 ? (
            <p className="text-caption text-on-surface-variant/60">{i18nT('feat_agent.k_bf951c26')}</p>
          ) : (
            <div className="max-h-32 overflow-y-auto space-y-1">
              {reworkCandidates.map((c) => (
                <label key={c.id} className="flex items-center gap-2 px-2 py-1.5 rounded-cw-xs bg-surface cursor-pointer">
                  <input type="checkbox" checked={reworkSelected.has(c.id)}
                    onChange={() => toggleRework(c.id)}
                    className="accent-primary" />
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
              {i18nT('feat_agent.k_a93987f9')} </Button>
            <Button size="sm" variant="ghost" onClick={() => setReworkOpen(false)}>{i18nT('common.cancel')}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function DiffRow({
  kind, verb, label, detail, mergeMode, checked, onToggle,
}: {
  kind: ClipKind; verb: 'add' | 'modify' | 'remove'; label: string; detail: string;
  mergeMode: boolean; checked: boolean; onToggle: () => void;
}) {
  useTranslation();
  const color = TRACK_COLORS[kind] ?? '#4F8CFF';
  const icon = verb === 'add' ? <Plus className="w-3 h-3" /> : verb === 'remove' ? <Minus className="w-3 h-3" /> : <Pencil className="w-3 h-3" />;
  const tone = verb === 'add' ? 'text-track-audio' : verb === 'remove' ? 'text-error' : 'text-primary';

  return (
    <button
      onClick={mergeMode ? onToggle : undefined}
      disabled={!mergeMode}
      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-cw-sm text-left transition-all duration-short3
        ${mergeMode ? 'cursor-pointer hover:bg-surface-container-high' : 'cursor-default'}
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
