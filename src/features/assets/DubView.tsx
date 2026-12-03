import { useEffect, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { useProjectStore } from '@/stores/projectStore';
import { useTimelineStore } from '@/stores/timelineStore';
import { useHistoryStore } from '@/stores/historyStore';
import { voiceApi } from '@/services/api';
import { mediaManager } from '@/services/media/mediaManager';
import { AudioPlayer } from '@/components/shared/AudioPlayer';
import { Button } from '@/components/ui';
import { uid } from '@/lib/utils';
import { asText } from '@/lib/render';
import { VoicePage } from '@/pages/VoicePage';
import type { VoiceRecord, VoiceDubSegment } from '@/types/voice';
import { Mic, Plus, Loader2, Check, X, Volume2 } from 'lucide-react';

function voiceRecordId(v: VoiceRecord): string {
  return String((v as VoiceRecord & { voice_id?: string }).voice_id || v.id || '');
}

export function DubView() {
  useTranslation();
  const voiceId = useProjectStore((s) => s.voiceId);
  const scriptText = useProjectStore((s) => s.scriptText);
  const setVoiceId = useProjectStore((s) => s.setVoiceId);
  const setScriptText = useProjectStore((s) => s.setScriptText);

  const [voices, setVoices] = useState<VoiceRecord[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dubbing, setDubbing] = useState(false);
  const [dubError, setDubError] = useState<string | null>(null);
  const [dubSegments, setDubSegments] = useState<VoiceDubSegment[]>([]);
  const [dubAudioUrl, setDubAudioUrl] = useState<string | null>(null);
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const [dubTotal, setDubTotal] = useState(0);
  const [added, setAdded] = useState(false);

  const [voicesError, setVoicesError] = useState<string | null>(null);
  const refreshVoices = () => {
    setVoicesError(null);
    voiceApi.list()
      .then((list) => { setVoices(list); setVoicesError(null); })
      .catch((e: unknown) => {
        setVoicesError(e instanceof Error ? e.message : i18nT('feat_assets.k_14250002'));
      });
  };
  useEffect(() => {
    voiceApi.list().then(setVoices).catch((e: unknown) => {
      setVoicesError(e instanceof Error ? e.message : i18nT('feat_assets.k_14250002'));
    });
  }, []);

  const handleConfirm = async () => {
    if (!voiceId) { setDubError(i18nT('feat_assets.k_d0e88e60')); return; }
    if (!scriptText.trim()) { setDubError(i18nT('feat_assets.k_94098a96')); return; }
    setDubbing(true);
    setDubError(null);
    setDubSegments([]);
    setDubAudioUrl(null);
    setActiveSegIdx(0);
    setAdded(false);
    try {
      const res = await voiceApi.dub({ voice_id: voiceId, text: scriptText });
      setDubSegments(res.segments);
      setDubTotal(res.total_duration_sec);
      const firstIdx = res.segments.findIndex((s) => s.audio_url);
      if (firstIdx >= 0 && res.segments[firstIdx].audio_url) {
        setActiveSegIdx(firstIdx);
        setDubAudioUrl(voiceApi.getAudioUrl(res.segments[firstIdx].audio_url!));
      } else {
        setDubError(i18nT('feat_assets.k_16ed0468'));
      }
      let cursor = 0;
      const mapped = res.segments.map((s) => {
        const dur = s.duration_sec && s.duration_sec > 0 ? s.duration_sec : 3;
        const seg = { start: cursor, end: cursor + dur, text: s.text };
        cursor += dur;
        return seg;
      });
      useProjectStore.getState().setDubSegments(mapped);
    } catch (e: unknown) {
      const detail =
        (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
        (e instanceof Error ? e.message : i18nT('feat_assets.k_a25491b0'));
      setDubError(detail);
    } finally {
      setDubbing(false);
    }
  };

  const handleAddToTimeline = () => {
    const segs = dubSegments.filter((s) => s.audio_url);
    if (segs.length === 0) {
      setDubError(i18nT('feat_assets.k_76994765'));
      return;
    }
    const store = useTimelineStore.getState();
    useHistoryStore.getState().pushState(store.timeline, 'add-dub');
    let track = store.timeline.tracks.find((t) => t.kind === 'audio' && !t.locked);
    if (!track) {
      const tid = store.addTrack('audio');
      track = useTimelineStore.getState().timeline.tracks.find((t) => t.id === tid);
    }
    if (!track) return;
    let atSec = track.clips.reduce((m, c) => Math.max(m, c.start_sec + c.duration_sec), 0);
    const fallbackDur = 3;
    for (const seg of segs) {
      const assetId = uid('dub');
      const url = voiceApi.getAudioUrl(seg.audio_url!);
      mediaManager.registerUrl(assetId, url, 'audio');
      const dur = seg.duration_sec && seg.duration_sec > 0 ? seg.duration_sec : fallbackDur;
      store.addClip(track.id, {
        kind: 'audio' as const,
        asset_id: assetId,
        duration_sec: dur,
        start_sec: atSec,
        // WP-3.2: 写入持久化 metadata.url 防刷新断链
        metadata: { title: seg.text?.slice(0, 20) || i18nT('feat_assets.k_af6e978d'), url },
      });
      atSec += dur;
    }
    setAdded(true);
  };

  const playableSegs = dubSegments.filter((s) => s.audio_url);

  return (
    <div className="p-3 space-y-4">
      <div>
        <label className="flex items-center gap-1.5 text-label font-medium text-on-surface-variant mb-2">
          <Mic className="w-3.5 h-3.5 text-track-audio" /> {i18nT('components.k_c4301894')} <span className="text-error">*</span>
        </label>
        <div className="flex gap-1.5">
          <select
            value={voiceId ?? ''}
            onChange={(e) => setVoiceId(e.target.value || null)}
            className="flex-1 bg-surface-container rounded-cw-xs px-2.5 py-1.5 text-body-sm text-on-surface
              outline-none border border-outline-variant/30 focus:border-primary cursor-pointer"
          >
            <option value="">{i18nT('feat_assets.k_d7094e36')}</option>
            {voices.map((v) => {
              const vid = voiceRecordId(v);
              return (
                <option key={vid} value={vid}>{asText(v.voice_name)} ({asText(v.provider)})</option>
              );
            })}
          </select>
          <button
            onClick={() => setPickerOpen(true)}
            title={i18nT('feat_assets.k_acd5bc0a')}
            className="shrink-0 w-9 flex items-center justify-center bg-surface-container rounded-cw-xs
              border border-outline-variant/30 text-on-surface-variant hover:text-primary hover:border-primary
              transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
        {voicesError && (
          <p className="mt-1 text-caption text-error" data-testid="dub-voices-error">
            {i18nT('feat_assets.k_292cebb7')}{voicesError}
            <button type="button" onClick={refreshVoices}
              className="ml-1.5 underline text-primary hover:no-underline cursor-pointer">
              {i18nT('common.retry')}
            </button>
          </p>
        )}
      </div>

      <div>
        <label className="text-label font-medium text-on-surface-variant block mb-1.5">{i18nT('feat_assets.k_a564acb4')}</label>
        <textarea
          value={scriptText}
          onChange={(e) => setScriptText(e.target.value)}
          rows={5}
          placeholder={i18nT('feat_assets.k_ff0b6a52')}
          className="w-full bg-surface-container rounded-cw-xs px-2.5 py-1.5 text-label-sm text-on-surface
            outline-none border border-outline-variant/30 focus:border-primary resize-none placeholder:text-on-surface-variant/50"
        />
      </div>

      <Button onClick={handleConfirm} disabled={dubbing || !voiceId} className="w-full">
        {dubbing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
        {dubbing ? i18nT('feat_assets.k_e6338f67') : i18nT('feat_assets.k_9395f44b')}
      </Button>

      {dubError && (
        <div className="space-y-1" data-testid="dub-error">
          <p className="text-caption text-error">{dubError}</p>
          <button type="button" onClick={handleConfirm} disabled={dubbing || !voiceId}
            className="text-caption text-primary underline hover:no-underline disabled:opacity-50 cursor-pointer">
            {i18nT('feat_assets.k_346f6903')}
          </button>
        </div>
      )}

      {dubAudioUrl && (
        <div className="space-y-2 border-t border-outline-variant/20 pt-3">
          <p className="text-caption text-on-surface-variant">
            {i18nT('feat_assets.k_3b6ef811')} {playableSegs.length} {i18nT('feat_assets.k_f3162664')} {dubTotal.toFixed(0)}s
          </p>
          <AudioPlayer src={dubAudioUrl} />
          {/* WP-3.2: 多段配音逐段试听列表 */}
          {playableSegs.length > 1 && (
            <ul className="max-h-36 overflow-y-auto space-y-1">
              {dubSegments.map((seg, idx) => {
                if (!seg.audio_url) return null;
                const active = idx === activeSegIdx;
                return (
                  <li key={idx}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSegIdx(idx);
                        setDubAudioUrl(voiceApi.getAudioUrl(seg.audio_url!));
                      }}
                      className={`flex w-full items-center gap-1.5 rounded-cw-xs px-2 py-1 text-left text-caption transition-colors cursor-pointer ${
                        active ? 'bg-primary/15 text-primary' : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      <Volume2 className="h-3 w-3 shrink-0" />
                      <span className="flex-1 truncate">{asText(seg.text)}</span>
                      <span className="shrink-0 font-mono text-[10px]">
                        {(seg.duration_sec ?? 3).toFixed(1)}s
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <Button size="sm" variant="outline" onClick={handleAddToTimeline} disabled={added} className="w-full">
            {added ? i18nT('feat_assets.k_1bb55450') : i18nT('feat_assets.k_cdb1bd1c')}
          </Button>
        </div>
      )}

      {pickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setPickerOpen(false)}>
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto bg-surface rounded-cw-lg border border-outline-variant/40 shadow-2xl"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-outline-variant/30">
              <span className="text-body-sm font-medium text-on-surface">{i18nT('feat_assets.k_acd5bc0a')}</span>
              <button onClick={() => setPickerOpen(false)} className="p-1 rounded-cw-xs text-on-surface-variant hover:text-on-surface cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4">
              <VoicePage />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
