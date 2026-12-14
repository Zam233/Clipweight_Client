import { create } from 'zustand';
import type { HarnessAsset } from '@/types/harnessEntry';

/** Harness 化创作入口草稿（#13）。 */
export interface HarnessEntryState {
  intakeText: string;
  assets: HarnessAsset[];
  selectedMaterialIds: string[];
  videoTypeId: string;
  personaId: string;
  pluginId: string;
  draftProjectId: string;
  workspaceRoot: string;
  workspaceReady: boolean;
  uploading: boolean;

  setIntakeText: (v: string) => void;
  addAsset: (a: HarnessAsset) => void;
  updateAsset: (id: string, patch: Partial<HarnessAsset>) => void;
  removeAsset: (id: string) => void;
  setSelectedMaterials: (ids: string[]) => void;
  setVideoType: (id: string) => void;
  setPersonaId: (id: string) => void;
  setPluginId: (id: string) => void;
  setDraftProject: (projectId: string, workspaceRoot: string) => void;
  setUploading: (v: boolean) => void;
  resetHarnessEntry: () => void;
}

const DEFAULT_VIDEO_TYPE = 'knowledge_longform';

export const useHarnessEntryStore = create<HarnessEntryState>((set) => ({
  intakeText: '',
  assets: [],
  selectedMaterialIds: [],
  videoTypeId: DEFAULT_VIDEO_TYPE,
  personaId: 'default',
  pluginId: DEFAULT_VIDEO_TYPE,
  draftProjectId: '',
  workspaceRoot: '',
  workspaceReady: false,
  uploading: false,

  setIntakeText: (v) => set({ intakeText: v }),
  addAsset: (a) => set((s) => ({ assets: [...s.assets, a] })),
  updateAsset: (id, patch) =>
    set((s) => ({ assets: s.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
  removeAsset: (id) => set((s) => ({ assets: s.assets.filter((a) => a.id !== id) })),
  setSelectedMaterials: (ids) => set({ selectedMaterialIds: ids }),
  setVideoType: (id) => set({ videoTypeId: id }),
  setPersonaId: (id) => set({ personaId: id }),
  setPluginId: (id) => set({ pluginId: id }),
  setDraftProject: (projectId, workspaceRoot) =>
    set({ draftProjectId: projectId, workspaceRoot, workspaceReady: true }),
  setUploading: (v) => set({ uploading: v }),
  resetHarnessEntry: () =>
    set({
      intakeText: '',
      assets: [],
      selectedMaterialIds: [],
      videoTypeId: DEFAULT_VIDEO_TYPE,
      personaId: 'default',
      pluginId: DEFAULT_VIDEO_TYPE,
      draftProjectId: '',
      workspaceRoot: '',
      workspaceReady: false,
      uploading: false,
    }),
}));
