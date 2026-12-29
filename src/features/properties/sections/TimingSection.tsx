/**
 * TimingSection — 时间区间（起点/时长/素材偏移）、备注与转场（WP-3.3）。
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import { Clock, FileText, ArrowRightLeft, Lock, ShieldCheck, Play, RotateCcw } from 'lucide-react';
import { Slider } from '@/components/ui';
import { asText } from '@/lib/render';
import { useTimelineStore } from '@/stores/timelineStore';
import { useProjectStore } from '@/stores/projectStore';
import { useTaskStore } from '@/stores/taskStore';
import { editProposalApi, projectApi, taskApi } from '@/services/api';
import { CollapsibleSection, Row } from '../controls/CollapsibleSection';
import { NumericField } from '../controls/NumericField';
import { round2 } from '../historyBridge';
import type {
  Clip,
  ClipLocks,
  CandidateAlternative,
  EditProposal,
  EditProposalApplyReceipt,
} from '@/types/timeline';

const TRANSITIONS = ['', 'hard_cut', 'fade', 'dissolve', 'glitch', 'pixel_dissolve', 'slide', 'wipe'];

const TRANSITION_LABELS: Record<string, string> = {
  get ''() { return i18nT('feat_properties.k_72077749'); },
  get hard_cut() { return i18nT('admin_typeMaker.k_96180841'); },
  get fade() { return i18nT('feat_properties.k_31f825ff'); },
  get dissolve() { return i18nT('feat_properties.k_854e15b9'); },
  get glitch() { return i18nT('feat_properties.k_5e3fe540'); },
  get pixel_dissolve() { return i18nT('feat_properties.k_46386cd3'); },
  get slide() { return i18nT('feat_properties.k_3723aab5'); },
  get wipe() { return i18nT('feat_properties.k_c6e6ccc1'); },
};

function TransitionSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-28 bg-surface-container rounded-cw-xs px-2 py-1 text-body-sm text-on-surface
        outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
    >
      {TRANSITIONS.map((tr) => (
        <option key={tr} value={tr}>{TRANSITION_LABELS[tr] ?? tr}</option>
      ))}
    </select>
  );
}

export function TimingSection({
  clip,
  pushHistory,
  set,
  reportLearn,
}: {
  clip: Clip;
  pushHistory: () => void;
  set: (u: Partial<Clip>) => void;
  reportLearn: (action: string, params: Record<string, unknown>) => void;
}) {
  useTranslation();

  const meta = (clip.metadata && typeof clip.metadata === 'object'
    ? clip.metadata
    : {}) as Record<string, unknown>;
  const locksRaw = (meta.locks && typeof meta.locks === 'object'
    ? meta.locks
    : {}) as ClipLocks;
  const trackLocked = useTimelineStore((s) =>
    Boolean(s.timeline.tracks.find((t) => t.id === clip.track_id)?.locked),
  );

  const toggleLock = (key: keyof ClipLocks) => {
    pushHistory();
    const nextLocks: ClipLocks = { ...locksRaw, [key]: !locksRaw[key] };
    set({ metadata: { ...meta, locks: nextLocks } });
  };

  const decisionId = asText(meta.decision_id);
  const actualWindowId = asText(meta.actual_window_id);
  const actualShotRef = asText(meta.actual_shot_ref);
  const verification = asText(meta.verification);
  const overrideReason = asText(meta.override_reason);
  const mediaMode = asText(meta.media_mode);
  const localPath = asText(meta.local_path);
  const baseAlternatives = Array.isArray(meta.alternatives)
    ? (meta.alternatives as CandidateAlternative[]).slice(0, 2)
    : [];

  const projectId = useProjectStore((s) => s.projectId);
  const projectRevision = useProjectStore((s) => s.projectRevision);
  const setProjectRevision = useProjectStore((s) => s.setProjectRevision);
  const activeTaskId = useTaskStore((s) => s.activeTaskId);

  const [extraAlts, setExtraAlts] = useState<CandidateAlternative[]>([]);
  const [altNextCursor, setAltNextCursor] = useState<number | null>(decisionId ? 2 : null);
  const [altLoading, setAltLoading] = useState(false);
  const [contextPreviewOpen, setContextPreviewOpen] = useState(false);
  const [proposal, setProposal] = useState<EditProposal | null>(null);
  const [appliedReceipt, setAppliedReceipt] = useState<EditProposalApplyReceipt | null>(null);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalMsg, setProposalMsg] = useState<string | null>(null);
  const opGenRef = useRef(0);

  // REV-03：切换任务或选中不同片段时立即清空旧提案与上下文预览
  useEffect(() => {
    opGenRef.current += 1;
    setExtraAlts([]);
    setAltNextCursor(decisionId ? 2 : null);
    setContextPreviewOpen(false);
    setProposal(null);
    setAppliedReceipt(null);
    setProposalMsg(null);
  }, [activeTaskId, clip.id, decisionId]);

  const alternatives = [...baseAlternatives, ...extraAlts];
  const hasProvenance = Boolean(
    decisionId || actualWindowId || actualShotRef || clip.source_start_sec != null || clip.source_end_sec != null,
  );
  const srcStart = clip.source_start_sec ?? clip.source_offset_sec ?? 0;
  const srcEnd = clip.source_end_sec ?? (srcStart + clip.duration_sec);
  const ctxPre = Math.max(0, round2(srcStart - 2));
  const ctxPost = round2(srcEnd + 2);

  const loadMoreAlternatives = async () => {
    if (!activeTaskId || !decisionId || altNextCursor == null) return;
    const gen = ++opGenRef.current;
    setAltLoading(true);
    try {
      const res = await taskApi.getEditDecision(activeTaskId, decisionId, {
        alt_cursor: altNextCursor,
        alt_limit: 2,
      });
      if (gen !== opGenRef.current) return;
      if (Array.isArray(res?.alternatives) && res.alternatives.length > 0) {
        setExtraAlts((prev) => [...prev, ...res.alternatives]);
      }
      setAltNextCursor(res?.next_cursor ?? null);
    } catch {
      if (gen === opGenRef.current) setAltNextCursor(null);
    } finally {
      if (gen === opGenRef.current) setAltLoading(false);
    }
  };

  const proposeAlternative = async (alt: CandidateAlternative) => {
    if (!projectId) {
      setProposalMsg('未关联后端项目，无法创建提案');
      return;
    }
    const gen = ++opGenRef.current;
    setProposalBusy(true);
    setProposalMsg(null);
    setAppliedReceipt(null);
    try {
      const baseRev = projectRevision ?? 1;
      const prop = await editProposalApi.create(projectId, {
        base_revision: baseRev,
        target_clip_ids: [clip.id],
        replacement: {
          asset_id: alt.asset_id,
          window_id: alt.window_id,
          shot_ref: alt.shot_ref,
          title: alt.title,
          source_in_sec: alt.source_in_sec ?? undefined,
          source_out_sec: alt.source_out_sec ?? undefined,
        },
        allow_fields: ['asset', 'source_window'],
        task_id: activeTaskId || '',
      });
      if (gen !== opGenRef.current) return;
      setProposal(prop);
    } catch (e: unknown) {
      if (gen !== opGenRef.current) return;
      const err = e as { response?: { status?: number; data?: { detail?: { message?: string } | string } }; message?: string };
      const detail = err?.response?.data?.detail;
      const msg = typeof detail === 'object' && detail?.message ? asText(detail.message) : asText(detail ?? err?.message ?? e);
      setProposalMsg(err?.response?.status === 409 ? `版本冲突（请先刷新）：${msg}` : `创建提案失败：${msg}`);
    } finally {
      if (gen === opGenRef.current) setProposalBusy(false);
    }
  };

  const applyActiveProposal = async () => {
    if (!projectId || !proposal) return;
    const gen = ++opGenRef.current;
    setProposalBusy(true);
    setProposalMsg(null);
    try {
      const rcpt = await editProposalApi.apply(projectId, proposal.proposal_id, {
        base_revision: proposal.base_revision,
        idempotency_key: `apply_${proposal.proposal_id}`,
      });
      if (gen !== opGenRef.current) return;
      setProjectRevision(rcpt.applied_revision);
      setAppliedReceipt(rcpt);
      setProposal(null);
      const reloaded = await projectApi.load(projectId);
      if (gen === opGenRef.current && reloaded?.timeline) {
        useTimelineStore.getState().setTimeline(reloaded.timeline);
      }
      setProposalMsg('已应用替换，可随时撤销');
    } catch (e: unknown) {
      if (gen !== opGenRef.current) return;
      const err = e as { response?: { status?: number; data?: { detail?: { message?: string } | string } }; message?: string };
      const detail = err?.response?.data?.detail;
      const msg = typeof detail === 'object' && detail?.message ? asText(detail.message) : asText(detail ?? err?.message ?? e);
      setProposalMsg(err?.response?.status === 409 ? `提案已过期（请刷新重算）：${msg}` : `应用失败：${msg}`);
    } finally {
      if (gen === opGenRef.current) setProposalBusy(false);
    }
  };

  const cancelActiveProposal = async () => {
    if (!projectId || !proposal) return;
    const gen = ++opGenRef.current;
    setProposalBusy(true);
    try {
      await editProposalApi.cancel(projectId, proposal.proposal_id);
      if (gen === opGenRef.current) {
        setProposal(null);
        setProposalMsg('已取消提案，原稿未改动');
      }
    } finally {
      if (gen === opGenRef.current) setProposalBusy(false);
    }
  };

  const undoAppliedProposal = async () => {
    if (!projectId || !appliedReceipt) return;
    const gen = ++opGenRef.current;
    setProposalBusy(true);
    setProposalMsg(null);
    try {
      const u = await editProposalApi.undo(projectId, appliedReceipt.proposal_id, {
        current_revision: projectRevision ?? appliedReceipt.applied_revision,
        idempotency_key: `undo_${appliedReceipt.proposal_id}`,
      });
      if (gen !== opGenRef.current) return;
      setProjectRevision(u.revision);
      setAppliedReceipt(null);
      const reloaded = await projectApi.load(projectId);
      if (gen === opGenRef.current && reloaded?.timeline) {
        useTimelineStore.getState().setTimeline(reloaded.timeline);
      }
      setProposalMsg('已恢复到替换前版本');
    } catch (e: unknown) {
      if (gen !== opGenRef.current) return;
      const err = e as { response?: { status?: number; data?: { detail?: { message?: string } | string } }; message?: string };
      const detail = err?.response?.data?.detail;
      const msg = typeof detail === 'object' && detail?.message ? asText(detail.message) : asText(detail ?? err?.message ?? e);
      setProposalMsg(err?.response?.status === 409 ? `存在后续编辑，保留新稿未撤销：${msg}` : `撤销失败：${msg}`);
    } finally {
      if (gen === opGenRef.current) setProposalBusy(false);
    }
  };
  const verificationLabel =
    verification === 'verified'
      ? '已核实'
      : verification === 'rejected'
        ? '状态不符'
        : verification === 'unavailable'
          ? '素材不可用'
          : verification
            ? '状态未核实'
            : '无历史依据';

  return (
    <>
      <CollapsibleSection title={i18nT('feat_properties.k_89b4aa63')} icon={<Clock className="w-3 h-3" />} sectionKey="timing">
        <Row label={i18nT('feat_properties.k_a8505d2d')}>
          <NumericField
            value={round2(clip.start_sec)}
            min={0}
            suffix="s"
            onChange={(v) => {
              pushHistory();
              const right = clip.start_sec + clip.duration_sec;
              useTimelineStore.getState().trimClipStart(clip.id, Math.max(0, v));
              const clamped = useTimelineStore.getState().getClip(clip.id);
              const newStart = clamped?.start_sec ?? Math.max(0, v);
              if (newStart !== clip.start_sec) {
                useTimelineStore.getState().updateClip(clip.id, {
                  duration_sec: Math.max(0.1, right - newStart),
                });
              }
            }}
          />
        </Row>
        <Row label={i18nT('feat_properties.k_21b8e3cd')}>
          <NumericField
            value={round2(clip.duration_sec)}
            min={0.1}
            suffix="s"
            onChange={(v) => {
              pushHistory();
              useTimelineStore.getState().trimClipEnd(clip.id, clip.start_sec + Math.max(0.1, v));
            }}
          />
        </Row>
        <Row label={i18nT('feat_properties.k_df58d9a2')}>
          <NumericField
            value={round2(clip.source_offset_sec)}
            min={0}
            suffix="s"
            onChange={(v) => { pushHistory(); set({ source_offset_sec: Math.max(0, v) }); }}
          />
        </Row>
      </CollapsibleSection>

      <CollapsibleSection title={i18nT('admin_typeMaker.k_82b64f99')} icon={<ArrowRightLeft className="w-3 h-3" />} sectionKey="transitions" defaultOpen={false}>
        <Row label={i18nT('feat_properties.k_044f9d31')}>
          <TransitionSelect
            value={clip.transition_in ?? ''}
            onChange={(v) => {
              pushHistory();
              reportLearn('apply_transition', { transition_type: v || 'hard_cut' });
              set({ transition_in: v || null });
            }}
          />
        </Row>
        <Row label={i18nT('feat_properties.k_2125eddd')}>
          <TransitionSelect
            value={clip.transition_out ?? ''}
            onChange={(v) => {
              pushHistory();
              reportLearn('apply_transition', { transition_type: v || 'hard_cut' });
              set({ transition_out: v || null });
            }}
          />
        </Row>
        {(clip.transition_in || clip.transition_out) && (
          <Slider
            label={i18nT('admin_typeDetail.k_37307d8c')}
            min={0.1}
            max={2}
            step={0.1}
            value={round2(clip.transition_duration_sec ?? 0.5)}
            onChange={(v) => { pushHistory(); set({ transition_duration_sec: v }); }}
          />
        )}
      </CollapsibleSection>

      <CollapsibleSection title="剪辑锁定保护" icon={<Lock className="w-3 h-3" />} sectionKey="clip_locks" defaultOpen={false}>
        {trackLocked && (
          <div className="text-body-xs text-amber-400 mb-1.5">
            当前轨道已锁定（轨道锁优先于片段锁）
          </div>
        )}
        <div className="space-y-1 text-body-xs text-on-surface">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>锁定素材（不换原片）</span>
            <input
              type="checkbox"
              checked={Boolean(locksRaw.lock_asset)}
              disabled={trackLocked}
              onChange={() => toggleLock('lock_asset')}
            />
          </label>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>锁定源区间（不改入出点）</span>
            <input
              type="checkbox"
              checked={Boolean(locksRaw.lock_source_window)}
              disabled={trackLocked}
              onChange={() => toggleLock('lock_source_window')}
            />
          </label>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>锁定成片位置与时长</span>
            <input
              type="checkbox"
              checked={Boolean(locksRaw.lock_timeline_slot)}
              disabled={trackLocked}
              onChange={() => toggleLock('lock_timeline_slot')}
            />
          </label>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="采用依据与备选" icon={<ShieldCheck className="w-3 h-3" />} sectionKey="provenance" defaultOpen={false}>
        {!hasProvenance ? (
          <div className="text-body-xs text-on-surface-variant">无历史依据</div>
        ) : (
          <div className="space-y-1.5 text-body-xs text-on-surface">
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant">核验状态</span>
              <span>{verificationLabel}</span>
            </div>
            {(clip.source_start_sec != null || clip.source_end_sec != null) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">原片区间</span>
                <span className="font-mono">
                  {round2(srcStart)}s – {round2(srcEnd)}s
                </span>
              </div>
            )}
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                data-testid="clip-context-preview-btn"
                onClick={() => setContextPreviewOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container hover:bg-surface-container-high text-primary text-[11px] cursor-pointer"
              >
                <Play className="w-3 h-3" />
                {contextPreviewOpen ? '收起原片上下文' : '带前后文试看原片'}
              </button>
            </div>
            {contextPreviewOpen && (
              <div
                data-testid="clip-context-preview-box"
                className="p-2 rounded bg-surface-container/80 border border-outline-variant/30 space-y-1"
              >
                <div className="text-[11px] text-on-surface-variant">
                  上下文试看范围（不写入成片）：<span className="font-mono text-on-surface">{ctxPre}s – {ctxPost}s</span>
                  （实际取用 <span className="font-mono">{round2(srcStart)}s – {round2(srcEnd)}s</span>）
                </div>
                {localPath && (
                  <div className="text-[10px] font-mono text-on-surface-variant/80 truncate" title={localPath}>
                    {localPath}
                  </div>
                )}
              </div>
            )}
            {mediaMode && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">取用方式</span>
                <span>{mediaMode === 'pretrimmed' ? '预裁片段' : '直读原片'}</span>
              </div>
            )}
            {(actualShotRef || actualWindowId) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">窗口引用</span>
                <span className="font-mono truncate max-w-[140px]" title={actualShotRef || actualWindowId}>
                  {actualShotRef || actualWindowId}
                </span>
              </div>
            )}
            {overrideReason && (
              <div className="text-on-surface-variant break-words">
                改选理由：{overrideReason}
              </div>
            )}
            {alternatives.length > 0 && (
              <div className="pt-1 border-t border-outline-variant/20 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-on-surface-variant">备选素材（{alternatives.length}）</span>
                  {activeTaskId && decisionId && altNextCursor != null && (
                    <button
                      type="button"
                      data-testid="load-more-alternatives"
                      disabled={altLoading}
                      onClick={() => void loadMoreAlternatives()}
                      className="text-[11px] text-primary hover:underline disabled:opacity-40 cursor-pointer"
                    >
                      {altLoading ? '加载中…' : '展开更多'}
                    </button>
                  )}
                </div>
                {alternatives.map((alt, idx) => (
                  <div
                    key={asText(alt.window_id || alt.asset_id) || idx}
                    className="flex items-center justify-between gap-1.5 text-body-xs"
                  >
                    <span className="truncate max-w-[115px]">{asText(alt.title || alt.asset_id || `备选 ${idx + 1}`)}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-on-surface-variant font-mono text-[10px]">
                        {alt.source_in_sec != null && alt.source_out_sec != null
                          ? `${round2(alt.source_in_sec)}-${round2(alt.source_out_sec)}s`
                          : asText(alt.verification || '未核实')}
                      </span>
                      <button
                        type="button"
                        data-testid={`propose-alt-${idx}`}
                        disabled={proposalBusy || trackLocked}
                        onClick={() => void proposeAlternative(alt)}
                        className="px-1.5 py-0.5 rounded bg-primary/15 text-primary hover:bg-primary/25 text-[10px] disabled:opacity-40 cursor-pointer"
                      >
                        替换
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {proposal && (
              <div
                data-testid="inline-proposal-card"
                className="p-2 rounded bg-primary/8 border border-primary/30 space-y-1.5"
              >
                <div className="font-medium text-on-surface">
                  局部替换提案（仅换画面 · {proposal.diff.duration_delta_sec === 0 ? '总长不变' : `时长 ${proposal.diff.duration_delta_sec}s`}）
                </div>
                <div className="text-[11px] text-on-surface-variant">
                  音轨与字幕：{proposal.diff.audio_affected || proposal.diff.captions_affected ? '有影响' : '保持不变'}
                </div>
                {proposal.conflicts.length > 0 && (
                  <div data-testid="inline-proposal-conflicts" className="text-[11px] text-amber-400">
                    冲突（禁止应用）：{proposal.conflicts.map((c) => asText(c.message)).join('；')}
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="inline-proposal-apply"
                    disabled={proposalBusy || proposal.conflicts.length > 0}
                    onClick={() => void applyActiveProposal()}
                    className="px-2 py-0.5 rounded bg-primary text-on-primary text-[11px] disabled:opacity-40 cursor-pointer"
                  >
                    应用
                  </button>
                  <button
                    type="button"
                    data-testid="inline-proposal-cancel"
                    disabled={proposalBusy}
                    onClick={() => void cancelActiveProposal()}
                    className="px-2 py-0.5 rounded bg-surface-container text-on-surface text-[11px] cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
            {appliedReceipt && (
              <div className="flex items-center justify-between gap-2 p-1.5 rounded bg-emerald-500/10 border border-emerald-500/30">
                <span className="text-[11px] text-emerald-400">已应用（r{appliedReceipt.applied_revision}）</span>
                <button
                  type="button"
                  data-testid="inline-proposal-undo"
                  disabled={proposalBusy}
                  onClick={() => void undoAppliedProposal()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container text-on-surface text-[11px] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> 撤销
                </button>
              </div>
            )}
            {proposalMsg && (
              <div data-testid="inline-proposal-msg" className="text-[11px] text-on-surface-variant">
                {proposalMsg}
              </div>
            )}
          </div>
        )}
      </CollapsibleSection>

      <CollapsibleSection title={i18nT('feat_properties.k_e0361480')} icon={<FileText className="w-3 h-3" />} sectionKey="notes" defaultOpen={false}>
        <textarea
          value={clip.notes ?? ''}
          onChange={(e) => { pushHistory(); set({ notes: e.target.value || null }); }}
          rows={3}
          placeholder={i18nT('feat_properties.k_e9b14809')}
          className="w-full bg-surface-container rounded-cw-xs px-2 py-1.5 text-body-sm text-on-surface
            outline-none border border-outline-variant/30 focus:border-primary resize-none
            placeholder:text-on-surface-variant/40"
        />
      </CollapsibleSection>
    </>
  );
}
