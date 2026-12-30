import { create } from 'zustand';
import type { Persona } from '@/types/persona';
import type { TtsPreference } from '@/types/harnessEntry';

interface ProjectState {
  projectId: string | null;
  projectName: string;
  personaId: string | null;
  pluginId: string | null;
  personas: Persona[];
  isSaving: boolean;
  lastSavedAt: string | null;
  saveError: boolean;
  saveNonce: number;
  /** M4-01：项目单调修订号与 409 冲突告警（不覆盖本地编辑） */
  projectRevision: number | null;
  saveConflict: { expected: number; actual: number; message: string } | null;
  /** MAT-02：独立来源限制与本地处理开关（两者分开设置、后端取交集） */
  scopeProjectOnly: boolean;
  scopeLocalOnly: boolean;

  voiceId: string | null;
  autoDub: boolean;
  scriptText: string;
  videoMode: string;
  splitMode: string;
  audioPath: string;
  audioDurationSec: number;

  /** 工作区（PRD workspace-prd-2026-10-24）：项目唯一产物根 */
  workspaceRoot: string;
  workspaceAutoIndex: boolean;
  workspaceVisionIndex: boolean;

  requirementsTopic: string;
  requirementsScript: string;
  requirementsAudioDuration: number;
  /** #13：Harness 创作入口复合输入原文、原素材引用、配音偏好与入口标记 */
  requirementsIntakeText: string;
  requirementsSourceAssets: Array<Record<string, unknown>>;
  requirementsTtsPreference: TtsPreference | null;
  requirementsHarnessEntry: boolean;
  /** F-04：创作页的「视频提示词」（自由文本，随任务下发） */
  creativePrompt: string;
  /** F-04：提示词里的「不要什么」（映射到类型 anti_patterns / avoid） */
  creativeAvoid: string[];
  materialSourceIds: string[];
  dubSegments: Array<{ start: number; end: number; text: string }> | null;
  /** P8: dry-run 预览模式 — 管线只生成粗剪时间线，不执行动画/音频/质检 */
  dryRun: boolean;
  /**
   * 推理强度（2026-10-28 PRD B5）：'' = 不下发（跟随模型配置）；
   * low/medium/high = 显式请求；provider 不支持时后端记降级并在事件流里说明。
   */
  reasoningEffort: '' | 'low' | 'medium' | 'high';
  // P2-04: 踩点剪辑（beat-sync）——音色驱动的需求表单入口
  cutOnBeat: boolean;
  beatBpm: number | null;
  /**
   * D23 镜头节奏策略：`default`（跟随类型节奏——低于下限合并、高于上限切分，
   * 两者都保总时长）/ off / record / extend / loop。
   * 默认 `default` = **不显式下发**，由后端按它自己的默认（merge + split）执行。
   */
  shotFloorPolicy: string;
  /**
   * D23 上界策略：`default`（不下发，后端 split）/ off / record。
   * 超过 `max_shot_ms` 的场景切成多镜，总时长不变（V35 的落地机制）。
   */
  shotCapPolicy: string;

  // Actions
  setProjectId: (id: string | null) => void;
  setProjectName: (name: string) => void;
  setPersonaId: (id: string | null) => void;
  setPluginId: (id: string | null) => void;
  setPersonas: (personas: Persona[]) => void;
  setSaving: (saving: boolean) => void;
  setLastSaved: (at: string | null) => void;
  setSaveError: (error: boolean) => void;
  setProjectRevision: (rev: number | null) => void;
  setSaveConflict: (conflict: { expected: number; actual: number; message: string } | null) => void;
  setScopeProjectOnly: (v: boolean) => void;
  setScopeLocalOnly: (v: boolean) => void;
  requestSave: () => void;
  setVoiceId: (id: string | null) => void;
  setAutoDub: (v: boolean) => void;
  setScriptText: (v: string) => void;
  setVideoMode: (v: string) => void;
  setSplitMode: (v: string) => void;
  setAudioPath: (v: string) => void;
  setAudioDurationSec: (v: number) => void;
  setWorkspaceRoot: (v: string) => void;
  setWorkspaceAutoIndex: (v: boolean) => void;
  setWorkspaceVisionIndex: (v: boolean) => void;
  setRequirementsTopic: (v: string) => void;
  setRequirementsScript: (v: string) => void;
  setRequirementsAudioDuration: (v: number) => void;
  setRequirementsIntakeText: (v: string) => void;
  setRequirementsSourceAssets: (v: Array<Record<string, unknown>>) => void;
  setRequirementsTtsPreference: (v: TtsPreference | null) => void;
  setRequirementsHarnessEntry: (v: boolean) => void;
  setCreativePrompt: (v: string) => void;
  setCreativeAvoid: (v: string[]) => void;
  setMaterialSourceIds: (ids: string[]) => void;
  setDubSegments: (segments: Array<{ start: number; end: number; text: string }> | null) => void;
  setDryRun: (v: boolean) => void;
  setReasoningEffort: (v: '' | 'low' | 'medium' | 'high') => void;
  setCutOnBeat: (v: boolean) => void;
  setShotFloorPolicy: (v: string) => void;
  setShotCapPolicy: (v: string) => void;
  setBeatBpm: (v: number | null) => void;
  resetProject: () => void;
}

export const useProjectStore = create<ProjectState>((set) => ({
  projectId: null,
  projectName: 'Untitled Project',
  personaId: null,
  pluginId: null,
  personas: [],
  isSaving: false,
  lastSavedAt: null,
  saveError: false,
  saveNonce: 0,
  projectRevision: null,
  saveConflict: null,
  scopeProjectOnly: false,
  scopeLocalOnly: false,

  voiceId: null,
  autoDub: true,
  scriptText: '',
  videoMode: 'voiceover',
  splitMode: 'period',
  audioPath: '',
  audioDurationSec: 0,
  workspaceRoot: '',
  workspaceAutoIndex: true,
  workspaceVisionIndex: true,

  requirementsTopic: '',
  requirementsScript: '',
  requirementsAudioDuration: 0,
  requirementsIntakeText: '',
  requirementsSourceAssets: [],
  requirementsTtsPreference: null,
  requirementsHarnessEntry: false,
  creativePrompt: '',
  creativeAvoid: [],
  materialSourceIds: [],
  dubSegments: null,
  dryRun: false,
  reasoningEffort: '',
  cutOnBeat: false,
  beatBpm: null,
  shotFloorPolicy: 'default',
  shotCapPolicy: 'default',

  setProjectId: (id) => set({ projectId: id }),
  setProjectName: (name) => set({ projectName: name }),
  setPersonaId: (id) => set({ personaId: id }),
  setPluginId: (id) => set({ pluginId: id }),
  setPersonas: (personas) => set({ personas }),
  setSaving: (saving) => set({ isSaving: saving }),
  setLastSaved: (at) => set({ lastSavedAt: at }),
  setSaveError: (error) => set({ saveError: error }),
  setProjectRevision: (rev) => set({ projectRevision: rev }),
  setSaveConflict: (conflict) => set({ saveConflict: conflict }),
  setScopeProjectOnly: (v) => set({ scopeProjectOnly: v }),
  setScopeLocalOnly: (v) => set({ scopeLocalOnly: v }),
  requestSave: () => set((s) => ({ saveNonce: s.saveNonce + 1 })),
  setVoiceId: (id) => set({ voiceId: id }),
  setAutoDub: (v) => set({ autoDub: v }),
  setScriptText: (v) => set({ scriptText: v }),
  setVideoMode: (v) => set({ videoMode: v }),
  setSplitMode: (v) => set({ splitMode: v }),
  setAudioPath: (v) => set({ audioPath: v }),
  setAudioDurationSec: (v) => set({ audioDurationSec: v }),
  setWorkspaceRoot: (v) => set({ workspaceRoot: v }),
  setWorkspaceAutoIndex: (v) => set({ workspaceAutoIndex: v }),
  setWorkspaceVisionIndex: (v) => set({ workspaceVisionIndex: v }),
  setRequirementsTopic: (v) => set({ requirementsTopic: v }),
  setRequirementsScript: (v) => set({ requirementsScript: v }),
  setRequirementsAudioDuration: (v) => set({ requirementsAudioDuration: v }),
  setRequirementsIntakeText: (v) => set({ requirementsIntakeText: v }),
  setRequirementsSourceAssets: (v) => set({ requirementsSourceAssets: v }),
  setRequirementsTtsPreference: (v) => set({ requirementsTtsPreference: v }),
  setRequirementsHarnessEntry: (v) => set({ requirementsHarnessEntry: v }),
  setCreativePrompt: (v) => set({ creativePrompt: v }),
  setCreativeAvoid: (v) => set({ creativeAvoid: v }),
  setMaterialSourceIds: (ids) => set({ materialSourceIds: ids }),
  setDubSegments: (segments) => set({ dubSegments: segments }),
  setDryRun: (v) => set({ dryRun: v }),
  setReasoningEffort: (v) => set({ reasoningEffort: v }),
  setCutOnBeat: (v) => set({ cutOnBeat: v }),
  setBeatBpm: (v) => set({ beatBpm: v }),
  setShotFloorPolicy: (v) => set({ shotFloorPolicy: v }),
  setShotCapPolicy: (v) => set({ shotCapPolicy: v }),
  resetProject: () =>
    set({
      // E-02（PRD §5A P1）：reset 必须覆盖**全部**字段。旧实现漏了
      // creativePrompt/creativeAvoid/cutOnBeat/beatBpm/shot*Policy/personas/reasoningEffort
      // → 上一个项目的创作提示词与镜头策略会悄悄带进下一个项目。
      projectId: null,
      projectName: 'Untitled Project',
      personaId: null,
      pluginId: null,
      personas: [],
      isSaving: false,
      lastSavedAt: null,
      saveError: false,
      saveNonce: 0,
      projectRevision: null,
      saveConflict: null,
      scopeProjectOnly: false,
      scopeLocalOnly: false,
      voiceId: null,
      autoDub: true,
      scriptText: '',
      videoMode: 'voiceover',
      splitMode: 'period',
      audioPath: '',
      audioDurationSec: 0,
      workspaceRoot: '',
      workspaceAutoIndex: true,
      workspaceVisionIndex: true,
      requirementsTopic: '',
      requirementsScript: '',
      requirementsAudioDuration: 0,
      requirementsIntakeText: '',
      requirementsSourceAssets: [],
      requirementsTtsPreference: null,
      requirementsHarnessEntry: false,
      creativePrompt: '',
      creativeAvoid: [],
      materialSourceIds: [],
      dubSegments: null,
      dryRun: false,
      reasoningEffort: '',
      cutOnBeat: false,
      beatBpm: null,
      shotFloorPolicy: 'default',
      shotCapPolicy: 'default',
    }),
}));
