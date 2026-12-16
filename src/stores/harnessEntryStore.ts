import { create } from 'zustand';
import type { StagedHarnessFile } from '@/types/harnessEntry';

/** Harness 化创作入口草稿（2026-12-16 真 Harness 重构：发前纯本地暂存，零后端副作用）。 */
export interface HarnessEntryState {
  intakeText: string;
  stagedFiles: StagedHarnessFile[];
  selectedMaterialIds: string[];
  videoTypeId: string;
  personaId: string;
  pluginId: string;
  ttsMode: 'auto' | 'force_tts';
  stagedDubFile: File | null;

  setIntakeText: (v: string) => void;
  addStagedFiles: (items: StagedHarnessFile[]) => void;
  removeStagedFile: (id: string) => void;
  setSelectedMaterials: (ids: string[]) => void;
  setVideoType: (id: string) => void;
  setPersonaId: (id: string) => void;
  setPluginId: (id: string) => void;
  setTtsMode: (mode: 'auto' | 'force_tts') => void;
  setStagedDubFile: (file: File | null) => void;
  resetHarnessEntry: () => void;
}

const DEFAULT_VIDEO_TYPE = 'knowledge_longform';

function revokePreview(url?: string): void {
  if (url && url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // 忽略已释放或环境不支持的 URL
    }
  }
}

export const useHarnessEntryStore = create<HarnessEntryState>((set) => ({
  intakeText: '',
  stagedFiles: [],
  selectedMaterialIds: [],
  videoTypeId: DEFAULT_VIDEO_TYPE,
  personaId: 'default',
  pluginId: DEFAULT_VIDEO_TYPE,
  ttsMode: 'auto',
  stagedDubFile: null,

  setIntakeText: (v) => set({ intakeText: v }),
  addStagedFiles: (items) =>
    set((s) => {
      if (!items.length) return s;
      const existing = new Set(s.stagedFiles.map((f) => f.id));
      const added: StagedHarnessFile[] = [];
      for (const item of items) {
        if (existing.has(item.id)) {
          revokePreview(item.previewUrl);
          continue;
        }
        existing.add(item.id);
        added.push(item);
      }
      return added.length ? { stagedFiles: [...s.stagedFiles, ...added] } : s;
    }),
  removeStagedFile: (id) =>
    set((s) => {
      const target = s.stagedFiles.find((f) => f.id === id);
      if (target?.previewUrl) revokePreview(target.previewUrl);
      return { stagedFiles: s.stagedFiles.filter((f) => f.id !== id) };
    }),
  setSelectedMaterials: (ids) => set({ selectedMaterialIds: ids }),
  setVideoType: (id) => set({ videoTypeId: id }),
  setPersonaId: (id) => set({ personaId: id }),
  setPluginId: (id) => set({ pluginId: id }),
  setTtsMode: (mode) => set({ ttsMode: mode }),
  setStagedDubFile: (file) => set({ stagedDubFile: file }),
  resetHarnessEntry: () =>
    set((s) => {
      for (const f of s.stagedFiles) {
        if (f.previewUrl) revokePreview(f.previewUrl);
      }
      return {
        intakeText: '',
        stagedFiles: [],
        selectedMaterialIds: [],
        videoTypeId: DEFAULT_VIDEO_TYPE,
        personaId: 'default',
        pluginId: DEFAULT_VIDEO_TYPE,
        ttsMode: 'auto',
        stagedDubFile: null,
      };
    }),
}));
