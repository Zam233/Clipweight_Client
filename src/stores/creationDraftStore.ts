import { create } from 'zustand';

export interface DubAudioDraft {
  path: string;
  name: string;
  duration: number;
}

export const DEFAULT_CATEGORY_PLUGIN_ID = 'knowledge_longform';
const DRAFT_STORAGE_KEY = 'cw_creation_draft_v1';

interface PersistedDraftFields {
  topic: string;
  script: string;
  personaId: string;
  pluginId: string;
  creativePrompt: string;
  creativeAvoid: string[];
  splitMode: 'period' | 'punctuation';
  voicePick: string;
  autoDubPref: boolean;
  cutOnBeat: boolean;
  beatBpm: number | null;
  selectedSources: string[];
  wsRootChoice: string;
  wsAutoIndex: boolean;
  wsVision: boolean;
  dryRun: boolean;
  shotFloorPolicy: string;
  shotCapPolicy: string;
  durationOverride: number | null;
}

interface CreationDraftState extends PersistedDraftFields {
  /** 已上传配音元数据（仅当前会话内存） */
  audio: DubAudioDraft | null;
  /** 最近创建成功的工作区路径（仅展示用） */
  wsRoot: string;

  setTopic: (v: string) => void;
  setScript: (v: string) => void;
  setPersonaId: (v: string) => void;
  setPluginId: (v: string) => void;
  setCreativePrompt: (v: string) => void;
  setCreativeAvoid: (v: string[]) => void;
  setSplitMode: (v: 'period' | 'punctuation') => void;
  setVoicePick: (v: string) => void;
  setAutoDubPref: (v: boolean) => void;
  setCutOnBeat: (v: boolean) => void;
  setBeatBpm: (v: number | null) => void;
  setSelectedSources: (v: string[]) => void;
  setWsRootChoice: (v: string) => void;
  setWsAutoIndex: (v: boolean) => void;
  setWsVision: (v: boolean) => void;
  setDryRun: (v: boolean) => void;
  setShotFloorPolicy: (v: string) => void;
  setShotCapPolicy: (v: string) => void;
  setDurationOverride: (v: number | null) => void;
  setAudio: (v: DubAudioDraft | null) => void;
  setWsRoot: (v: string) => void;

  /** 是否存在用户已填写的非空创作草稿 */
  hasDraft: () => boolean;
  /** 清空草稿（启动成功后或用户手动清空） */
  resetDraft: () => void;
}

function readVoicePrefsFallback(): { voiceId: string; autoDub: boolean } {
  try {
    if (typeof localStorage === 'undefined') return { voiceId: '', autoDub: true };
    const raw = JSON.parse(localStorage.getItem('clipwright_voice_prefs') || '{}') as Record<string, unknown>;
    return {
      voiceId: typeof raw.voiceId === 'string' ? raw.voiceId : '',
      autoDub: typeof raw.autoDub === 'boolean' ? raw.autoDub : true,
    };
  } catch {
    return { voiceId: '', autoDub: true };
  }
}

function makeDefaults(): PersistedDraftFields {
  const voicePrefs = readVoicePrefsFallback();
  return {
    topic: '',
    script: '',
    personaId: '',
    pluginId: DEFAULT_CATEGORY_PLUGIN_ID,
    creativePrompt: '',
    creativeAvoid: [],
    splitMode: 'period',
    voicePick: voicePrefs.voiceId,
    autoDubPref: voicePrefs.autoDub,
    cutOnBeat: false,
    beatBpm: null,
    selectedSources: [],
    wsRootChoice: '',
    wsAutoIndex: true,
    wsVision: true,
    dryRun: false,
    shotFloorPolicy: 'default',
    shotCapPolicy: 'default',
    durationOverride: null,
  };
}

function loadSessionDraft(): PersistedDraftFields {
  const base = makeDefaults();
  try {
    if (typeof sessionStorage === 'undefined') return base;
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<PersistedDraftFields>;
    if (!parsed || typeof parsed !== 'object') return base;
    return {
      ...base,
      topic: typeof parsed.topic === 'string' ? parsed.topic : base.topic,
      script: typeof parsed.script === 'string' ? parsed.script : base.script,
      personaId: typeof parsed.personaId === 'string' ? parsed.personaId : base.personaId,
      pluginId: typeof parsed.pluginId === 'string' && parsed.pluginId ? parsed.pluginId : base.pluginId,
      creativePrompt: typeof parsed.creativePrompt === 'string' ? parsed.creativePrompt : base.creativePrompt,
      creativeAvoid: Array.isArray(parsed.creativeAvoid)
        ? parsed.creativeAvoid.filter((x): x is string => typeof x === 'string')
        : base.creativeAvoid,
      splitMode: parsed.splitMode === 'punctuation' ? 'punctuation' : 'period',
      voicePick: typeof parsed.voicePick === 'string' ? parsed.voicePick : base.voicePick,
      autoDubPref: typeof parsed.autoDubPref === 'boolean' ? parsed.autoDubPref : base.autoDubPref,
      cutOnBeat: typeof parsed.cutOnBeat === 'boolean' ? parsed.cutOnBeat : base.cutOnBeat,
      beatBpm: typeof parsed.beatBpm === 'number' && Number.isFinite(parsed.beatBpm) ? parsed.beatBpm : null,
      selectedSources: Array.isArray(parsed.selectedSources)
        ? parsed.selectedSources.filter((x): x is string => typeof x === 'string')
        : base.selectedSources,
      wsRootChoice: typeof parsed.wsRootChoice === 'string' ? parsed.wsRootChoice : base.wsRootChoice,
      wsAutoIndex: typeof parsed.wsAutoIndex === 'boolean' ? parsed.wsAutoIndex : base.wsAutoIndex,
      wsVision: typeof parsed.wsVision === 'boolean' ? parsed.wsVision : base.wsVision,
      dryRun: typeof parsed.dryRun === 'boolean' ? parsed.dryRun : base.dryRun,
      shotFloorPolicy: typeof parsed.shotFloorPolicy === 'string' ? parsed.shotFloorPolicy : base.shotFloorPolicy,
      shotCapPolicy: typeof parsed.shotCapPolicy === 'string' ? parsed.shotCapPolicy : base.shotCapPolicy,
      durationOverride: typeof parsed.durationOverride === 'number' && Number.isFinite(parsed.durationOverride)
        ? parsed.durationOverride
        : null,
    };
  } catch {
    return base;
  }
}

function saveSessionDraft(s: PersistedDraftFields) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const payload: PersistedDraftFields = {
      topic: s.topic,
      script: s.script,
      personaId: s.personaId,
      pluginId: s.pluginId,
      creativePrompt: s.creativePrompt,
      creativeAvoid: s.creativeAvoid,
      splitMode: s.splitMode,
      voicePick: s.voicePick,
      autoDubPref: s.autoDubPref,
      cutOnBeat: s.cutOnBeat,
      beatBpm: s.beatBpm,
      selectedSources: s.selectedSources,
      wsRootChoice: s.wsRootChoice,
      wsAutoIndex: s.wsAutoIndex,
      wsVision: s.wsVision,
      dryRun: s.dryRun,
      shotFloorPolicy: s.shotFloorPolicy,
      shotCapPolicy: s.shotCapPolicy,
      durationOverride: s.durationOverride,
    };
    sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* sessionStorage quota / unavailable */
  }
}

const initial = loadSessionDraft();

export const useCreationDraftStore = create<CreationDraftState>((set, get) => {
  const patch = (partial: Partial<PersistedDraftFields>) => {
    set(partial);
    saveSessionDraft(get());
  };

  return {
    ...initial,
    audio: null,
    wsRoot: '',

    setTopic: (topic) => patch({ topic }),
    setScript: (script) => patch({ script }),
    setPersonaId: (personaId) => patch({ personaId }),
    setPluginId: (pluginId) => patch({ pluginId }),
    setCreativePrompt: (creativePrompt) => patch({ creativePrompt }),
    setCreativeAvoid: (creativeAvoid) => patch({ creativeAvoid }),
    setSplitMode: (splitMode) => patch({ splitMode }),
    setVoicePick: (voicePick) => patch({ voicePick }),
    setAutoDubPref: (autoDubPref) => patch({ autoDubPref }),
    setCutOnBeat: (cutOnBeat) => patch({ cutOnBeat }),
    setBeatBpm: (beatBpm) => patch({ beatBpm }),
    setSelectedSources: (selectedSources) => patch({ selectedSources }),
    setWsRootChoice: (wsRootChoice) => patch({ wsRootChoice }),
    setWsAutoIndex: (wsAutoIndex) => patch({ wsAutoIndex }),
    setWsVision: (wsVision) => patch({ wsVision }),
    setDryRun: (dryRun) => patch({ dryRun }),
    setShotFloorPolicy: (shotFloorPolicy) => patch({ shotFloorPolicy }),
    setShotCapPolicy: (shotCapPolicy) => patch({ shotCapPolicy }),
    setDurationOverride: (durationOverride) => patch({ durationOverride }),
    setAudio: (audio) => set({ audio }),
    setWsRoot: (wsRoot) => set({ wsRoot }),

    hasDraft: () => {
      const s = get();
      return Boolean(
        s.topic.trim()
        || s.script.trim()
        || s.creativePrompt.trim()
        || s.creativeAvoid.length > 0
        || s.audio,
      );
    },

    resetDraft: () => {
      const fresh = makeDefaults();
      set({ ...fresh, audio: null, wsRoot: '' });
      try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch { /* ignore */ }
    },
  };
});
