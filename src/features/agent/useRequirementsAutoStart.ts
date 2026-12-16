import { useEffect, useRef } from 'react';
import { t as i18nT } from '@/i18n';
import { useProjectStore } from '@/stores/projectStore';
import { useAgentStore } from '@/stores/agentStore';
import { useTaskStore } from '@/stores/taskStore';
import { requirementsApi } from '@/services/api';
import { StreamTimeoutError } from '@/services/api/ssePost';
import { uid } from '@/lib/utils';
import { asText } from '@/lib/render';
import { demoBrief } from './AgentPanel';
import { useSettingsStore } from '@/stores/settingsStore';
import { resolveMessageAttachments } from './requirementsAttachments';
import type { CreativeBrief, ProductionPlan } from '@/types/persona';

/**
 * useRequirementsAutoStart — 从 HomePage「开始创作」进入编辑器后自动启动需求 Agent。
 *
 * 挂在 EditorPage 顶层（始终挂载），不依赖 Agent 面板是否展开。
 * 必须等到项目加载完成（ready=true，EditorPage 已恢复 requirements 数据）再消费，
 * 否则会抢在 EditorPage 恢复数据之前清空 topic，导致文案/时长等信息丢失。
 * 当 projectStore.requirementsTopic 有值且尚无对话消息时，自动初始化需求会话、
 * 发送选题并请求生成创意简报 / 规划书。全程仅使用全局 store action。
 */
export function useRequirementsAutoStart(ready: boolean) {
  // 仍订阅 topic 供 render 期语义使用，但**不进依赖数组**（见文末说明）。
  const requirementsTopic = useProjectStore((s) => s.requirementsTopic);
  // E-01（PRD §5A P1）：旧实现把 requirementsTopic 放进依赖数组，但 effect 内部
  // 又同步 `setRequirementsTopic('')` 消费它 → 依赖变化触发 cleanup → `cancelled=true`
  // → 异步主流程每次 await 后都提前 return，且 finally 在 cancelled 时不清 busy
  // → 用户只看到自己的首条消息和永远转圈。
  //
  // 修法：**依赖只留 ready**，topic 在 effect 执行时从 store 读取一次；取消判定改为
  // 「项目 id 是否变化」——项目切换时旧请求才作废，消费 topic 不再自杀。
  const projectId = useProjectStore((s) => s.projectId);
  const autoStartedRef = useRef(false);

  useEffect(() => {
    if (!ready) return; // 等待项目加载并恢复 requirements 数据后再启动
    if (autoStartedRef.current) return;
    const stInit = useProjectStore.getState();
    const topicNow = stInit.requirementsTopic;
    const intakeNow = stInit.requirementsIntakeText;
    const sourceAssetsNow = stInit.requirementsSourceAssets || [];
    const harnessEntryNow = Boolean(stInit.requirementsHarnessEntry);
    const ttsPrefNow = stInit.requirementsTtsPreference;
    // 2026-12-16：允许「0 字输入 + 纯上传素材」触发自动启动
    if (!topicNow && !intakeNow && sourceAssetsNow.length === 0) return;
    if (useAgentStore.getState().requirementsMessages.length > 0) return;
    autoStartedRef.current = true;

    const st = useProjectStore.getState();
    const t = topicNow || intakeNow;
    // 记录启动时归属的项目：只有项目被换掉才算"过期"，本 effect 的 cleanup 不取消自己。
    const forProjectId = st.projectId;
    st.setRequirementsTopic(''); // consume so it won't re-trigger
    st.setRequirementsIntakeText('');
    st.setRequirementsHarnessEntry(false);

    // ── 真 Harness 首轮启动路径（来自 /create）：点击发送后立即唤醒主 Agent 自主识别与决策 ──
    if (harnessEntryNow && forProjectId && typeof requirementsApi.harnessStart === 'function') {
      const ag = useAgentStore.getState();
      ag.setRequirementsBusy(true);
      ag.setRequirementsStatus('planning');
      let unmounted = false;
      const stale = () => unmounted || useProjectStore.getState().projectId !== forProjectId;
      (async () => {
        try {
          const started = await requirementsApi.harnessStart({
            project_id: forProjectId,
            intake_text: intakeNow || '',
            source_assets: sourceAssetsNow,
            tts_preference: ttsPrefNow ? (ttsPrefNow as unknown as Record<string, unknown>) : undefined,
            category_plugin_id: st.pluginId || undefined,
            persona_id: st.personaId || 'default',
            material_source_ids: st.materialSourceIds || [],
            workspace_name: st.projectName || undefined,
          });
          if (stale()) return;
          const ag2 = useAgentStore.getState();
          ag2.setRequirementsSession(started.session_id);
          ag2.setRequirementsStatus('planning');
          // 不变量 #15：拿到新 Task 后原子切换 taskStore.load(taskId)
          if (started.task_id) {
            void useTaskStore.getState().load(started.task_id);
          }
        } catch (err) {
          if (stale()) return;
          const ag2 = useAgentStore.getState();
          ag2.addRequirementsMessage({
            id: uid('m'),
            role: 'assistant',
            timestamp: new Date().toISOString(),
            content: asText((err as { message?: unknown })?.message ?? err) || i18nT('feat_agent.k_37aac9aa'),
          });
          ag2.setRequirementsStatus('idle');
        } finally {
          if (!stale()) useAgentStore.getState().setRequirementsBusy(false);
        }
      })();
      return () => { unmounted = true; };
    }

    const ag = useAgentStore.getState();
    ag.setRequirementsBusy(true);
    ag.setRequirementsStatus('gathering');
    // B15: 仅保留一条 user 消息（合并选题/文稿/时长），避免双气泡冗余
    let firstMsg = i18nT('feat_agent.k_ec62b3ee', { v0: t });
    if (st.requirementsScript) firstMsg += i18nT('feat_agent.k_8e95414f', { v0: st.requirementsScript });
    firstMsg += i18nT('feat_agent.k_72fa1e4a', { v0: st.requirementsAudioDuration });
    ag.addRequirementsMessage({ id: uid('m'), role: 'user', content: firstMsg, timestamp: new Date().toISOString() });

    // 过期判定：项目被换掉 / 组件卸载（unmounted 标志）。消费 topic 本身不再触发取消。
    let unmounted = false;
    const controller = new AbortController();
    const stale = () => unmounted || controller.signal.aborted || useProjectStore.getState().projectId !== forProjectId;
    (async () => {
      try {
        const res = await requirementsApi.init({
          topic: t,
          persona_id: st.personaId || undefined,
          category_plugin_id: st.pluginId || undefined,
          script_text: st.requirementsScript || undefined,
          audio_duration_sec: st.requirementsAudioDuration || undefined,
          intake_text: intakeNow || undefined,
          source_assets: (st.requirementsSourceAssets || []).length
            ? st.requirementsSourceAssets : undefined,
          extra: {
            material_source_ids: st.materialSourceIds || [],
            audio_path: st.audioPath || undefined,
            video_mode: st.videoMode || undefined,
            split_mode: st.splitMode || undefined,
            auto_dub: st.autoDub,
            voice_id: st.voiceId || undefined,
            // B21: 配音段传入需求会话，StructureAgent 场景时间与之对齐
            dub_segments: st.dubSegments ?? undefined,
            // 工作区（PRD workspace-prd-2026-10-24）：名称/开关随会话走，
            // 后端 proceed 双轨据此建 Task 并确保工作区存在
            workspace_name: st.projectName || undefined,
            workspace_auto_index: st.workspaceAutoIndex,
            workspace_vision: st.workspaceVisionIndex,
          },
        });
        // 初始化期间切了项目/卸载：旧会话不能写进新项目的全局 store。
        if (stale()) return;
        useAgentStore.getState().setRequirementsSession(res.session_id);
        try {
          // unified-stream PRD §M1：首轮必须走**流式**，否则思考与逐字输出在自动开始的
          // 那一段完全不存在（旧实现用非流式 chat，前端只能看到"整段蹦出来"）。
          // 失败时回退非流式，行为与旧实现一致。
          let chatRes: Record<string, unknown> = {};
          let streamedId: string | null = null;
          let receivedAnyChunk = false;
          try {
            chatRes = await requirementsApi.streamChat(res.session_id, firstMsg, (chunk) => {
              if (stale()) return;
              receivedAnyChunk = true;
              const ag2 = useAgentStore.getState();
              if (chunk.type === 'delta' && typeof chunk.data === 'string') {
                if (!streamedId) {
                  streamedId = uid('m');
                  ag2.addRequirementsMessage({
                    id: streamedId, role: 'assistant', content: chunk.data as string,
                    timestamp: new Date().toISOString(), streaming: true,
                  });
                } else {
                  ag2.appendRequirementsDelta(streamedId, chunk.data as string);
                }
              }
            }, controller.signal, forProjectId || undefined);
          } catch (streamErr) {
            if (stale()) return;
            // S8/S9：已收到任何分片或空闲超时时，严禁再发一次 chat 造成双发
            if (receivedAnyChunk || streamErr instanceof StreamTimeoutError) {
              if (streamedId) {
                const existing = useAgentStore.getState().requirementsMessages.find((m) => m.id === streamedId)?.content ?? '';
                const suffix = streamErr instanceof StreamTimeoutError
                  ? i18nT('feat_agent.streamTimeout')
                  : i18nT('feat_agent.k_37aac9aa');
                useAgentStore.getState().updateRequirementsMessage(streamedId, {
                  content: existing ? `${existing}\n\n${suffix}` : suffix,
                  streaming: false,
                });
                return;
              }
              throw streamErr;
            }
            chatRes = await requirementsApi.chat({ session_id: res.session_id, message: firstMsg }, controller.signal);
          }
          if (stale()) return;
          const brief = (chatRes.creative_brief ?? null) as CreativeBrief | null;
          const plan = (chatRes.production_plan ?? null) as ProductionPlan | null;
          const ag2 = useAgentStore.getState();
          if (brief) { ag2.setCreativeBrief(brief); ag2.setRequirementsStatus('brief_ready'); }
          if (plan) { ag2.setProductionPlan(plan); ag2.setRequirementsStatus('plan_ready'); }
          const att = resolveMessageAttachments(chatRes.status as string, brief, plan);
          const rawReply = chatRes.reply ?? chatRes.message;
          const finalText = rawReply != null && rawReply !== '' ? asText(rawReply) : i18nT('feat_agent.k_ba519aac');
          if (streamedId) {
            // 收尾：用权威 reply 替换打字气泡，不再新增一条
            useAgentStore.getState().updateRequirementsMessage(streamedId, {
              content: finalText, streaming: false,
              creative_brief: att.creative_brief, production_plan: att.production_plan,
            });
          } else {
            ag2.addRequirementsMessage({
              id: uid('m'), role: 'assistant', content: finalText,
              timestamp: new Date().toISOString(), creative_brief: att.creative_brief, production_plan: att.production_plan,
            });
          }
        } catch {
          if (stale()) return;
          if (!useSettingsStore.getState().allowDemoFallback) {
            useAgentStore.getState().addRequirementsMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(), content: i18nT('feat_agent.k_37aac9aa') });
            useAgentStore.getState().setRequirementsStatus('idle');
            return;
          }
          const brief = demoBrief(t);
          const ag2 = useAgentStore.getState();
          ag2.setCreativeBrief(brief);
          ag2.setRequirementsStatus('brief_ready');
          ag2.addRequirementsMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(), content: i18nT('feat_agent.k_8257345a'), creative_brief: brief });
        }
      } catch {
        if (stale()) return;
        if (!useSettingsStore.getState().allowDemoFallback) {
          const ag2 = useAgentStore.getState();
          ag2.addRequirementsMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(), content: i18nT('feat_agent.k_37aac9aa') });
          ag2.setRequirementsStatus('idle');
          return;
        }
        const brief = demoBrief(t);
        const ag2 = useAgentStore.getState();
        ag2.setCreativeBrief(brief);
        ag2.setRequirementsStatus('brief_ready');
        ag2.addRequirementsMessage({ id: uid('m'), role: 'assistant', timestamp: new Date().toISOString(), content: i18nT('feat_agent.k_8257345a'), creative_brief: brief });
      } finally {
        if (!stale()) useAgentStore.getState().setRequirementsBusy(false);
      }
    })();
    return () => { unmounted = true; controller.abort(); };
    // 依赖只留 ready 与 projectId：topic 在 effect 内从 store 读取。
    // 把 requirementsTopic 放进依赖会让「消费 topic」本身重新触发本例程并自取消（E-01 根因）。
    // projectId 变化时允许重新尝试（切项目应能启动新项目的需求会话）。
  }, [ready, projectId]);
}
