/**
 * 需求简报与规划书的统一确认动作（WP-0.3）。
 *
 * 抽离自 AgentPanel 与 ReviewPanel 的重复确认逻辑，保证：
 * 1. 两处「确认实施」都透传完整参数（creative_prompt / creative_avoid /
 *    shot_floor_policy / shot_cap_policy / reasoning_effort / dry_run / cut_on_beat）；
 * 2. 两处「确认创意简报」都走 `requirementsApi.dispatchPlan` 主 Agent 派发链路，
 *    不再回退到老的同步 chat 阻塞调用。
 */
import { t as i18nT } from '@/i18n';
import { requirementsApi } from '@/services/api';
import { useAgentStore } from '@/stores/agentStore';
import { useProjectStore } from '@/stores/projectStore';
import { useTaskStore } from '@/stores/taskStore';
import { useSessionTimelineStore } from '@/stores/sessionTimelineStore';
import type { CreativeBrief, ProductionPlan } from '@/types/persona';
import { uid } from '@/lib/utils';
import { applyProceedResult } from './proceedResult';

type ProceedProjectSlice = Pick<
  ReturnType<typeof useProjectStore.getState>,
  | 'dryRun'
  | 'cutOnBeat'
  | 'beatBpm'
  | 'creativePrompt'
  | 'creativeAvoid'
  | 'shotFloorPolicy'
  | 'shotCapPolicy'
  | 'reasoningEffort'
>;

/** 构造 /proceed 的 extra_params（与 AgentPanel 口径一致，仅非空/非默认才下发；默认交给后端 merge + split 保总时长）。 */
export function buildProceedExtraParams(st: ProceedProjectSlice): Record<string, unknown> {
  return {
    dry_run: st.dryRun,
    ...(st.cutOnBeat && st.beatBpm ? { cut_on_beat: true, bpm: st.beatBpm } : {}),
    ...(st.creativePrompt ? { creative_prompt: st.creativePrompt } : {}),
    ...(st.creativeAvoid.length > 0 ? { creative_avoid: st.creativeAvoid } : {}),
    ...(st.shotFloorPolicy && st.shotFloorPolicy !== 'default'
      ? { shot_floor_policy: st.shotFloorPolicy }
      : {}),
    ...(st.shotCapPolicy && st.shotCapPolicy !== 'default'
      ? { shot_cap_policy: st.shotCapPolicy }
      : {}),
    ...(st.reasoningEffort ? { reasoning_effort: st.reasoningEffort } : {}),
  };
}

export interface ConfirmPlanOptions {
  sessionId: string | null;
  noSessionMessage?: string;
  startMessage?: string;
}

export async function confirmPlanAction(opts: ConfirmPlanOptions): Promise<boolean> {
  const ag = useAgentStore.getState();
  const { sessionId } = opts;
  if (ag.requirementsStatus === 'pipeline_running') {
    ag.addRequirementsMessage({
      id: uid('m'),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: i18nT('feat_agent.k_619e7e60'),
    });
    return false;
  }
  if (!sessionId) {
    ag.setRequirementsStatus('plan_ready');
    ag.addRequirementsMessage({
      id: uid('m'),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: opts.noSessionMessage ?? i18nT('feat_agent.k_2d8aacbf'),
    });
    return false;
  }
  ag.setRequirementsStatus('pipeline_running');
  ag.setError(null);
  ag.addRequirementsMessage({
    id: uid('m'),
    role: 'assistant',
    timestamp: new Date().toISOString(),
    content: opts.startMessage ?? i18nT('feat_agent.k_91ef5bf1'),
  });
  const st = useProjectStore.getState();
  try {
    const res = await requirementsApi.proceed(
      sessionId,
      st.personaId ?? 'default',
      st.pluginId ?? 'knowledge_longform',
      buildProceedExtraParams(st),
      st.projectId ?? undefined,
    ) as { pipeline_id?: string; task_id?: string; workspace_root?: string };
    const target = applyProceedResult(res);
    if (target?.mode === 'task') {
      useAgentStore.getState().setRequirementsStatus('pipeline_running');
      useAgentStore.getState().updatePhase('structure', 5);
      void useTaskStore.getState().load(target.id);
    } else if (target) {
      useAgentStore.getState().setPipelineId(target.id);
      useAgentStore.getState().updatePhase('structure', 5);
    }
    return true;
  } catch {
    const planErr = i18nT('feat_agent.k_7203ae20');
    useAgentStore.getState().setRequirementsStatus('plan_ready');
    useSessionTimelineStore.getState().pushLocalNotice?.(sessionId, { kind: 'error', text: planErr });
    useAgentStore.getState().addRequirementsMessage({
      id: uid('m'),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: planErr,
    });
    return false;
  }
}

export interface ConfirmBriefOptions {
  sessionId: string | null;
  onRefreshQuestions?: (sid: string) => void;
}

/**
 * 确认创意简报 → 主 Agent 派发规划任务（dispatchPlan）并异步轮询会话状态。
 * 返回 true 表示已进入异步派发（busy 将在轮询离开 planning 后释放）；
 * 返回 false 表示同步失败或无会话（调用方应立刻释放 busy）。
 */
export async function confirmBriefAction(opts: ConfirmBriefOptions): Promise<boolean> {
  const ag = useAgentStore.getState();
  const sid = opts.sessionId;
  ag.setRequirementsStatus('planning');
  ag.addRequirementsMessage({
    id: uid('m'),
    role: 'assistant',
    timestamp: new Date().toISOString(),
    content: i18nT('feat_agent.k_bf46138e'),
  });
  if (!sid) {
    ag.addRequirementsMessage({
      id: uid('m'),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: i18nT('feat_agent.k_fa57bf2d'),
    });
    ag.setRequirementsStatus('gathering');
    return false;
  }
  try {
    const res = await requirementsApi.dispatchPlan(sid, false) as {
      task_id?: string;
      status?: string;
      reused?: boolean;
    };
    if (res?.task_id) {
      void useTaskStore.getState().load(String(res.task_id));
    }
    useAgentStore.getState().setRequirementsStatus('planning');
    void (async () => {
      const stillCurrent = () => useAgentStore.getState().requirementsSessionId === sid;
      for (let i = 0; i < 900; i += 1) {
        await new Promise((r) => { setTimeout(r, 2000); });
        if (!stillCurrent()) return;
        let st = '';
        try {
          const s = await requirementsApi.getSession(sid) as {
            status?: string;
            creative_brief?: CreativeBrief;
            production_plan?: ProductionPlan;
          };
          st = String(s?.status || '');
          if (!stillCurrent()) return;
          if (s?.production_plan) useAgentStore.getState().setProductionPlan(s.production_plan);
          if (s?.creative_brief) useAgentStore.getState().setCreativeBrief(s.creative_brief);
        } catch {
          /* 后端暂时不可用：继续等，不谎报状态 */
        }
        if (!stillCurrent()) return;
        if (st && st !== 'planning') {
          useAgentStore.getState().setRequirementsStatus(
            st as Parameters<typeof ag.setRequirementsStatus>[0],
          );
          if (typeof requirementsApi.timeline === 'function') {
            void requirementsApi.timeline(sid, { sinceSeq: 0, limit: 500 })
              .then((tl) => {
                useSessionTimelineStore.getState().hydrate(
                  sid,
                  tl.items ?? [],
                  {
                    latestSeq: tl.latest_seq ?? 0,
                    hasMore: Boolean(tl.has_more),
                  },
                );
              })
              .catch(() => { /* ignore */ });
          }
          opts.onRefreshQuestions?.(sid);
          break;
        }
      }
      if (stillCurrent()) useAgentStore.getState().setRequirementsBusy(false);
    })();
    return true;
  } catch (e) {
    const detail = (e as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
    const reason = typeof detail === 'object' && detail
      ? String((detail as { reason?: string }).reason || '')
      : '';
    const briefErr = reason === 'no_brief'
      ? i18nT('feat_agent.k_db691183')
      : i18nT('residual.planDispatchFailed', { v0: (e as Error)?.message || i18nT('export.k_5f76edc5') });
    if (sid) {
      useSessionTimelineStore.getState().pushLocalNotice?.(sid, { kind: 'error', text: briefErr });
    }
    useAgentStore.getState().addRequirementsMessage({
      id: uid('m'),
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content: briefErr,
    });
    useAgentStore.getState().setRequirementsStatus('brief_ready');
    return false;
  }
}
