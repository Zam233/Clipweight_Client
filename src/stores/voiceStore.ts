import { create } from 'zustand';
import { t as i18nT } from '@/i18n';
import { voiceApi } from '@/services/api/voice';
import type { VoiceRecord } from '@/types/voice';

type CloneStep = 'idle' | 'uploading' | 'cloning' | 'done' | 'error';

interface VoiceState {
  voices: VoiceRecord[];
  loading: boolean;
  error: string | null;
  cloneStep: CloneStep;
  previewUrl: string | null;
  previewLoading: boolean;
  /** 合成请求序号，用于丢弃过期响应 */
  previewSeq: number;

  fetchVoices: () => Promise<void>;
  cloneVoice: (file: File, name: string, provider?: string) => Promise<boolean>;
  deleteVoice: (id: string) => Promise<void>;
  synthesizePreview: (voiceId: string, text: string) => Promise<void>;
  clearPreview: () => void;
  clearError: () => void;
  resetVoices: () => void;
}

export const useVoiceStore = create<VoiceState>((set, get) => ({
  voices: [],
  loading: false,
  error: null,
  cloneStep: 'idle',
  previewUrl: null,
  previewLoading: false,
  previewSeq: 0,

  fetchVoices: async () => {
    set({ loading: true, error: null });
    try {
      const voices = await voiceApi.list();
      set({ voices, loading: false });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : i18nT('runtime.k_9cf9efa5');
      set({ error: msg, loading: false });
    }
  },

  cloneVoice: async (file, name, provider = '') => {
    // PL-09：不再把 provider 默认成具体厂商名（原 'qwen_tts'）。调用方必须显式传
    // 当前选中的 provider；缺省留空由后端按已配置 provider 决定。
    set({ cloneStep: 'uploading', error: null });
    try {
      const uploaded = await voiceApi.upload(file);
      set({ cloneStep: 'cloning' });
      await voiceApi.clone({
        voice_name: name,
        data_uri: uploaded.data_uri,
        ...(provider ? { provider } : {}),
      });
      set({ cloneStep: 'done' });
      await get().fetchVoices();
      return true;
    } catch (e: unknown) {
      const detail =
        (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
        (e instanceof Error ? e.message : i18nT('runtime.k_8b9b37c1'));
      set({ cloneStep: 'error', error: detail });
      return false;
    }
  },

  deleteVoice: async (id) => {
    try {
      await voiceApi.remove(id);
      set((s) => ({ voices: s.voices.filter((v) => v.id !== id) }));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : i18nT('persona.k_72250c59');
      set({ error: msg });
    }
  },

  synthesizePreview: async (voiceId, text) => {
    const seq = ++get().previewSeq;
    set({ previewLoading: true, previewUrl: null, error: null });
    try {
      const res = await voiceApi.synthesize({ voice_id: voiceId, text });
      if (seq !== get().previewSeq) return; // 过期响应（用户已切换音色）不覆盖新状态
      set({ previewUrl: voiceApi.getAudioUrl(res.audio_url), previewLoading: false });
    } catch (e: unknown) {
      if (seq !== get().previewSeq) return;
      const detail =
        (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
        (e instanceof Error ? e.message : i18nT('voice.k_3be03f53'));
      set({ error: detail, previewLoading: false });
    }
  },

  clearPreview: () => set({ previewUrl: null }),
  clearError: () => set({ error: null }),
  resetVoices: () => set({ voices: [], loading: false, error: null, cloneStep: 'idle', previewUrl: null, previewLoading: false }),
}));
