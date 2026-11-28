import { memo, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { t as i18nT } from '@/i18n';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { InsideAppShellContext } from '@/layouts/AppShellLayout';
import { useVoiceStore } from '@/stores/voiceStore';
import { useProjectStore } from '@/stores/projectStore';
import { voiceApi } from '@/services/api';
import { Button, Badge } from '@/components/ui';
import { AudioPlayer } from '@/components/shared/AudioPlayer';
import type { VoiceRecord } from '@/types/voice';
import { providersApi } from '@/services/api';
import {
  Mic, Plus, Trash2, Loader2, Upload, X, Play, AudioLines, Check,
} from 'lucide-react';

/** 内置显示元数据（颜色/短名）：仅作**兜底**，label 以插件 `provider_meta.name` 为准 */
const PROVIDER_PRESENTATION: Record<string, { label: string; color: string }> = {
  'qwen-tts': { label: 'Qwen TTS', color: '#4F8CFF' },
  cosyvoice: { label: 'CosyVoice', color: '#A855F7' },
  minimax: { label: 'MiniMax', color: '#F97316' },
  elevenlabs: { label: 'ElevenLabs', color: '#10B981' },
  azure: { label: 'Azure Speech', color: '#0EA5E9' },
};
const FALLBACK_PRESENTATION = { label: '', color: '#4F8CFF' };

interface TtsProviderOption {
  id: string;
  label: string;
  color: string;
  /** undefined = 后端未声明该能力位（不显示提示，不猜） */
  needsUploader?: boolean;
}

/**
 * P4：provider 选项来自门面（`/api/providers/available`，含插件注册的 TTS provider）。
 * B7/B8 后 provider 实现归插件：显示名与能力位（needs_uploader）也由后端 `provider_meta`
 * 下发，前端不再按厂商名硬编码 label/提示。
 */
function useTtsProviders(): TtsProviderOption[] {
  // PL-09（审计 PRD §5D P2）：旧实现把 ['qwen-tts','cosyvoice','minimax'] 写死为
  // 初始值——后端离线或插件卸载后，界面仍会显示并不存在的厂商选项。
  // 现在初始为空，一律从 `/api/providers/available` 派生；拿不到就如实为空。
  const [ids, setIds] = useState<string[]>([]);
  const [meta, setMeta] = useState<Record<string, { name?: string; needs_uploader?: boolean }>>({});
  useEffect(() => {
    let alive = true;
    providersApi.available()
      .then((avail) => {
        if (!alive) return;
        const list = Array.isArray(avail.tts_provider) ? avail.tts_provider : [];
        if (list.length) setIds(list);
        setMeta(avail.provider_meta?.tts_provider ?? {});
      })
      .catch(() => { /* 后端离线：保留内置兜底 */ });
    return () => { alive = false; };
  }, []);
  return ids.map((id) => {
    const m = meta[id] ?? {};
    const pres = PROVIDER_PRESENTATION[id] ?? FALLBACK_PRESENTATION;
    return {
      id,
      label: m.name || pres.label || id,
      color: pres.color,
      needsUploader: m.needs_uploader,
    };
  });
}

const ACCEPTED_TYPES = ['.wav', '.mp3', '.m4a', '.flac', '.ogg'];
const MAX_SIZE = 10 * 1024 * 1024;

export function VoicePage({ embedded = false, onSelect }: { embedded?: boolean; onSelect?: (v: VoiceRecord) => void } = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const insideAppShell = useContext(InsideAppShellContext);
  const voices = useVoiceStore((s) => s.voices);
  const loading = useVoiceStore((s) => s.loading);
  const error = useVoiceStore((s) => s.error);
  const fetchVoices = useVoiceStore((s) => s.fetchVoices);
  const deleteVoice = useVoiceStore((s) => s.deleteVoice);
  const clearError = useVoiceStore((s) => s.clearError);

  const [cloneOpen, setCloneOpen] = useState(false);

  useEffect(() => { fetchVoices(); }, [fetchVoices]);

  // Persist voice selection for pipeline (skipped in embedded/modal mode).
  // 持久化的是用户实际选择的 voiceId（projectStore），而不是列表第一项。
  // P1-26: autoDub 由本地设置驱动（不再硬编码 true）。
  useEffect(() => {
    if (embedded) return;
    const persistVoicePreferences = (state: ReturnType<typeof useProjectStore.getState>) => {
      const voiceId = state.voiceId ?? null;
      let autoDub = true;
      try {
        const prefs = JSON.parse(localStorage.getItem('clipwright_voice_prefs') || '{}');
        if (typeof prefs.autoDub === 'boolean') autoDub = prefs.autoDub;
      } catch { /* ignore */ }
      localStorage.setItem('clipwright_voice_prefs', JSON.stringify({ voiceId, autoDub }));
    };

    const unsub = useProjectStore.subscribe(persistVoicePreferences);
    persistVoicePreferences(useProjectStore.getState());
    return () => unsub();
  }, [embedded]);

  return (
    <div className="h-full overflow-y-auto bg-surface">
      {embedded ? (
        <div className="flex items-center justify-between px-5 py-3 border-b border-outline-variant/25 shrink-0">
          <div>
            <h2 className="text-title-sm font-bold text-on-surface">{t('voice.title')}</h2>
            <p className="text-caption text-on-surface-variant">{t('voice.embeddedDesc')}</p>
          </div>
          <Button size="sm" onClick={() => setCloneOpen(true)}>
            <Plus className="w-3.5 h-3.5" /> {t('voice.cloneNew')}
          </Button>
        </div>
      ) : (
        <div className="relative border-b border-outline-variant/20 overflow-hidden">
          <div className="relative max-w-[1160px] mx-auto px-6 lg:px-8 py-7">
            {!insideAppShell && (
              <button onClick={() => navigate({ to: '/' })}
                className="text-label-sm text-on-surface-variant hover:text-primary transition-colors mb-4 cursor-pointer">
                ← {t('common.backWorkspace')}
              </button>
            )}
            <div className="flex items-end justify-between flex-wrap gap-4">
              <div>
                <p className="font-mono text-label-sm tracking-[0.22em] text-primary uppercase mb-1">{t('voice.kicker')}</p>
                <h1 className="font-display text-headline font-bold text-on-surface tracking-tight">{t('voice.title')}</h1>
                <p className="text-body-sm text-on-surface-variant mt-1 max-w-[520px]">
                  {t('voice.desc')}
                </p>
              </div>
              <Button onClick={() => setCloneOpen(true)}>
                <Plus className="w-4 h-4" /> {t('voice.cloneNew')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className={embedded ? 'px-5 py-5' : 'max-w-[1100px] mx-auto px-8 py-8'}>
        {error && (
          <div className="mb-4 flex items-center gap-2 bg-error/10 border border-error/30 rounded-cw-sm px-4 py-2.5 text-label-sm text-error">
            <span className="flex-1">{error}</span>
            <button onClick={clearError} className="cursor-pointer hover:opacity-70"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-48 bg-surface-container rounded-cw-md animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {voices.map((v) => (
              <VoiceCard key={v.id} voice={v} onDelete={() => deleteVoice(v.id)} onSelect={onSelect} />
            ))}
            <button
              onClick={() => setCloneOpen(true)}
              className="group min-h-[200px] rounded-cw-md border-2 border-dashed border-outline-variant/40 hover:border-primary/60
                flex flex-col items-center justify-center gap-3 transition-all duration-short3 cursor-pointer
                hover:bg-primary/5 text-on-surface-variant hover:text-primary"
            >
              <span className="w-12 h-12 rounded-cw-full border border-current flex items-center justify-center group-hover:scale-110 transition-transform">
                <Mic className="w-5 h-5" />
              </span>
              <span className="text-body-sm font-medium">{i18nT('voice.cloneNew')}</span>
              <span className="text-caption opacity-70">{i18nT('voice.k_d42391bb')}</span>
            </button>
          </div>
        )}
      </div>

      {cloneOpen && <CloneDialog onClose={() => setCloneOpen(false)} />}
    </div>
  );
}

const VoiceCard = memo(function VoiceCard({ voice, onDelete, onSelect }: { voice: VoiceRecord; onDelete: () => void; onSelect?: (v: VoiceRecord) => void }) {
  useTranslation();
  // 展示元数据按 provider id 查表（插件 provider 用 id 兜底）—— P4
  const presentation = PROVIDER_PRESENTATION[voice.provider] ?? FALLBACK_PRESENTATION;
  const provider = { id: voice.provider, label: presentation.label || voice.provider, color: presentation.color };
  const [previewText, setPreviewText] = useState(i18nT('voice.k_4f08dbde'));
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [synthesizing, setSynthesizing] = useState(false);
  const [synthError, setSynthError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const synthesize = async () => {
    if (!previewText.trim()) return;
    setSynthesizing(true);
    setSynthError(null);
    setPreviewUrl(null);
    try {
      const res = await voiceApi.synthesize({ voice_id: voice.id, text: previewText });
      setPreviewUrl(voiceApi.getAudioUrl(res.audio_url));
    } catch (e: unknown) {
      const detail =
        (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
        (e instanceof Error ? e.message : i18nT('voice.k_3be03f53'));
      setSynthError(detail);
    } finally {
      setSynthesizing(false);
    }
  };

  return (
    <div className="bg-surface-container border border-outline-variant/30 rounded-cw-md p-4 space-y-3
      hover:border-outline-variant/60 transition-colors">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-cw-full flex items-center justify-center shrink-0"
            style={{ background: `${provider?.color ?? '#4F8CFF'}18` }}>
            <AudioLines className="w-4 h-4" style={{ color: provider?.color ?? '#4F8CFF' }} />
          </span>
          <div>
            <p className="text-body-sm font-medium text-on-surface leading-tight">{voice.voice_name}</p>
            <p className="text-caption text-on-surface-variant font-mono mt-0.5">
              {new Date(voice.created_at).toLocaleDateString('zh-CN')}
            </p>
          </div>
        </div>
        {confirmDelete ? (
          <div className="flex items-center gap-1">
            <button onClick={onDelete}
              className="px-2 py-1 rounded-cw-xs bg-error text-on-error text-caption font-medium cursor-pointer hover:bg-error/90">
              {i18nT('common.confirm')} </button>
            <button onClick={() => setConfirmDelete(false)}
              className="px-2 py-1 rounded-cw-xs text-caption text-on-surface-variant cursor-pointer hover:text-on-surface">
              {i18nT('common.cancel')} </button>
          </div>
        ) : (
          <button onClick={() => setConfirmDelete(true)}
            className="p-1.5 rounded-cw-xs text-on-surface-variant/50 hover:text-error hover:bg-error/10 transition-colors cursor-pointer">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Badge variant="info" style={{ borderColor: provider?.color, color: provider?.color }}>
          {provider?.label ?? voice.provider}
        </Badge>
        <span className="text-caption text-on-surface-variant font-mono truncate">{voice.target_model}</span>
      </div>

      <div className="border-t border-outline-variant/20 pt-3 space-y-2">
        <div className="flex gap-1.5">
          <input
            value={previewText}
            onChange={(e) => setPreviewText(e.target.value)}
            placeholder={i18nT('voice.k_6ec48885')}
            className="flex-1 bg-surface rounded-cw-xs px-2.5 py-1.5 text-label-sm text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary placeholder:text-on-surface-variant/50"
          />
          <Button size="icon-sm" onClick={synthesize} disabled={synthesizing || !previewText.trim()}>
            {synthesizing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
          </Button>
        </div>
        {synthError && <p className="text-caption text-error">{synthError}</p>}
        {previewUrl && <AudioPlayer src={previewUrl} />}
      </div>

      {onSelect ? (
        <Button size="sm" onClick={() => onSelect(voice)} className="w-full">
          <Check className="w-3.5 h-3.5" /> {i18nT('voice.k_3df58db7')} </Button>
      ) : (
        // P1-26: 独立 /voice 页没有「选择」入口——提供设为默认音色（写入
        // projectStore 并持久化，首页「配音驱动」启动时消费）
        <Button
          size="sm" variant="outline"
          onClick={() => {
            const st = useProjectStore.getState();
            st.setVoiceId(voice.voice_id);
            try {
              let autoDub = true;
              const prefs = JSON.parse(localStorage.getItem('clipwright_voice_prefs') || '{}');
              if (typeof prefs.autoDub === 'boolean') autoDub = prefs.autoDub;
              localStorage.setItem('clipwright_voice_prefs', JSON.stringify({ voiceId: voice.voice_id, autoDub }));
            } catch { /* ignore */ }
          }}
          className="w-full"
        >
          <Check className="w-3.5 h-3.5" /> {i18nT('voice.k_8cfc6a26')} </Button>
      )}
    </div>
  );
});

function CloneDialog({ onClose }: { onClose: () => void }) {
  useTranslation();
  const cloneStep = useVoiceStore((s) => s.cloneStep);
  const error = useVoiceStore((s) => s.error);
  const cloneVoice = useVoiceStore((s) => s.cloneVoice);
  const clearError = useVoiceStore((s) => s.clearError);

  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const providers = useTtsProviders();
  // PL-09：默认 provider 取后端下发的第一项（不再写死 'qwen-tts'）；
  // 拿不到列表时保持空串，由提交流程拦下并提示，而不是猜一个厂商。
  const [provider, setProvider] = useState('');
  useEffect(() => {
    if (provider) {
      // 已选 provider 不在列表里（插件被禁用）→ 回落到第一项
      if (providers.some((p) => p.id === provider)) return;
    }
    setProvider(providers[0]?.id ?? '');
  }, [providers, provider]);
  const [dragOver, setDragOver] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Clear stale error/step left over from a previous dialog session
  useEffect(() => {
    useVoiceStore.setState({ cloneStep: 'idle', error: null });
  }, []);

  const validateFile = useCallback((f: File): boolean => {
    const ext = '.' + (f.name.split('.').pop()?.toLowerCase() ?? '');
    if (!ACCEPTED_TYPES.includes(ext)) {
      setFileError(i18nT('voice.k_740da11c', { v0: ACCEPTED_TYPES.join(' / ') }));
      return false;
    }
    if (f.size > MAX_SIZE) {
      setFileError(i18nT('voice.k_b78bb719'));
      return false;
    }
    setFileError(null);
    return true;
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f && validateFile(f)) setFile(f);
  }, [validateFile]);

  const handleSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f && validateFile(f)) setFile(f);
  };

  const submit = async () => {
    if (!file || !name.trim()) return;
    // PL-09：没有可用 provider 时不发请求，给可读提示（旧实现会带硬编码厂商名发出）
    if (!provider) {
      useVoiceStore.setState({ error: i18nT('voice.k_8d39d788') });
      return;
    }
    const ok = await cloneVoice(file, name.trim(), provider);
    if (ok) onClose();
  };

  const busy = cloneStep === 'uploading' || cloneStep === 'cloning';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={() => { if (!busy) onClose(); }}>
      <div
        className="w-full max-w-md bg-surface-container border border-outline-variant/40 rounded-cw-lg p-6 space-y-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-title-sm font-semibold text-on-surface">{i18nT('voice.cloneNew')}</h2>
          <button onClick={onClose} disabled={busy}
            className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          className={`border-2 border-dashed rounded-cw-md p-6 flex flex-col items-center gap-2 cursor-pointer transition-colors
            ${dragOver ? 'border-primary bg-primary/5' : file ? 'border-track-audio/60 bg-track-audio/5' : 'border-outline-variant/40 hover:border-primary/50'}`}
        >
          <input ref={inputRef} type="file" accept={ACCEPTED_TYPES.join(',')} onChange={handleSelect} className="hidden" />
          {file ? (
            <>
              <AudioLines className="w-6 h-6 text-track-audio" />
              <span className="text-body-sm text-on-surface font-medium">{file.name}</span>
              <span className="text-caption text-on-surface-variant">{(file.size / 1024).toFixed(0)} KB</span>
            </>
          ) : (
            <>
              <Upload className="w-6 h-6 text-on-surface-variant" />
              <span className="text-body-sm text-on-surface-variant">{i18nT('voice.k_b579e3ca')}</span>
              <span className="text-caption text-on-surface-variant/60">{i18nT('voice.k_4e2bdfa4')}</span>
            </>
          )}
        </div>
        {fileError && <p className="text-caption text-error">{fileError}</p>}

        <div>
          <label className="block text-label text-on-surface-variant mb-1.5">{i18nT('voice.k_ba037516')}</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={i18nT('voice.k_ed13e12a')}
            className="w-full bg-surface rounded-cw-xs px-3 py-2 text-body-sm text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary placeholder:text-on-surface-variant/50"
          />
        </div>

        <div>
          <label className="block text-label text-on-surface-variant mb-1.5">{i18nT('voice.k_6d13e4a0')}</label>
          <div className="flex gap-2">
            {providers.length === 0 && (
              <p className="text-caption text-on-surface-variant/70">
                {i18nT('voice.k_9ad9f5de')} </p>
            )}
            {providers.map((p) => (
              <button
                key={p.id}
                onClick={() => setProvider(p.id)}
                className={`flex-1 px-3 py-2 rounded-cw-xs text-label-sm border transition-colors cursor-pointer ${
                  provider === p.id
                    ? 'border-primary bg-primary/10 text-primary font-medium'
                    : 'border-outline-variant/40 text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {(() => {
            const selected = providers.find((p) => p.id === provider);
            if (!selected || selected.needsUploader === undefined) return null;
            return (
              <p className="text-caption text-on-surface-variant mt-1.5">
                {selected.needsUploader
                  ? i18nT('voice.k_1a9ceff2')
                  : i18nT('voice.k_246e07bf')}
              </p>
            );
          })()}
          {/* C2：说明与「模型提供商 → 语音 TTS」角色绑定的关系 */}
          <p className="text-caption text-on-surface-variant/70 mt-1">
            {i18nT('voice.k_efb7f72f')} </p>
        </div>

        {error && cloneStep === 'error' && (
          <div className="flex items-center gap-2 bg-error/10 border border-error/30 rounded-cw-xs px-3 py-2 text-label-sm text-error">
            <span className="flex-1">{error}</span>
            <button onClick={clearError} className="cursor-pointer hover:opacity-70"><X className="w-3 h-3" /></button>
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <Button variant="outline" onClick={onClose} className="flex-1" disabled={busy}>{i18nT('common.cancel')}</Button>
          <Button onClick={submit} disabled={!file || !name.trim() || busy} className="flex-1">
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {cloneStep === 'uploading' ? i18nT('create.uploading') : i18nT('voice.k_4699ebd9')}
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" /> {i18nT('voice.k_38554c05')} </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
