/**
 * SubtitleStudioPanel — 编辑器底部「字幕工作台」（S4-FE-2）。
 *
 * 与时间轴并列停靠在编辑器底栏（共享上方实时 16:9 监视器）：
 * - Tab 1「字幕列表与精修」：虚拟滚动字幕表 + 行内主/双语编辑 +
 *   导入/导出（SRT/VTT/ASS/JSON）、错字校对 Diff、查找替换（含正则与双语）、
 *   重新对齐、按标点重切、合并选中、时间平移、选中全轨联动右侧批量改样式；
 * - Tab 2「全局字幕与章节设置」：嵌入共享 SubtitleChapterSettingsPanel(mode="editor")，
 *   连接按需惰性生成与永久留存状态机。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import { t as i18nT } from '@/i18n';
import {
  AlignCenter,
  Captions,
  Check,
  CheckCheck,
  Clock,
  Download,
  FileCheck2,
  ListChecks,
  Loader2,
  Merge,
  Scissors,
  Search,
  Settings2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';
import { asText, textList } from '@/lib/render';
import { useTimelineStore } from '@/stores/timelineStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { usePreviewStore } from '@/stores/previewStore';
import { useHistoryStore } from '@/stores/historyStore';
import { useProjectStore } from '@/stores/projectStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { toast } from '@/stores/toastStore';
import { Slot } from '@/features/plugins/Slot';
import { useSubtitleCapabilities } from '@/features/plugins/useSubtitleCapabilities';
import {
  projectSubtitlesApi,
  type ProofreadCorrection,
} from '@/services/api/projectSubtitles';
import {
  findReplaceCaptions,
  mergeAdjacentCaptions,
  shiftCaptionsTime,
} from './batchOps';
import { SubtitleChapterSettingsPanel } from './SubtitleChapterSettingsPanel';
import type {
  ChapterProductionConfig,
  Clip,
  SubtitleProductionConfig,
} from '@/types/timeline';
import { DEFAULT_CHAPTER_CONFIG, DEFAULT_SUBTITLE_CONFIG } from '@/types/timeline';

type StudioTab = 'list' | 'settings';

function formatSec(sec: number): string {
  const safe = Number.isFinite(sec) ? Math.max(0, sec) : 0;
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

function extractSubtitleApiError(err: unknown, fallback: string): string {
  const e = err as {
    userMessage?: string;
    message?: string;
    response?: { status?: number; data?: { detail?: unknown } };
  };
  const detail = e?.response?.data?.detail;
  if (detail && typeof detail === 'object') {
    const rec = detail as Record<string, unknown>;
    const parts = [rec.message, rec.hint]
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    if (parts.length > 0) return parts.join(' — ');
  }
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (typeof e?.userMessage === 'string' && e.userMessage.trim()) return e.userMessage;
  if (typeof e?.message === 'string' && e.message.trim()) return e.message;
  return fallback;
}

export function SubtitleStudioPanel() {
  useTranslation();

  const timeline = useTimelineStore((s) => s.timeline);
  const setSubtitleConfig = useTimelineStore((s) => s.setSubtitleConfig);
  const setChapterConfig = useTimelineStore((s) => s.setChapterConfig);
  const setSubtitleFeatureState = useTimelineStore((s) => s.setSubtitleFeatureState);
  const replaceCaptionClips = useTimelineStore((s) => s.replaceCaptionClips);
  const batchUpdateClips = useTimelineStore((s) => s.batchUpdateClips);
  const updateClip = useTimelineStore((s) => s.updateClip);

  const selectedClipIds = useSelectionStore((s) => s.selectedClipIds);
  const selectClip = useSelectionStore((s) => s.selectClip);
  const projectId = useProjectStore((s) => s.projectId);
  const caps = useSubtitleCapabilities();

  const [tab, setTab] = useState<StudioTab>('list');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [busyFeature, setBusyFeature] = useState<string | null>(null);

  // Import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');

  // Export panel
  const [showExport, setShowExport] = useState(false);
  const [exportFormat, setExportFormat] = useState<'srt' | 'vtt' | 'ass' | 'json'>('srt');
  const [exportIncludeBi, setExportIncludeBi] = useState(true);
  const [exportStyled, setExportStyled] = useState(true);

  // Find / replace bar
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [includeBilingual, setIncludeBilingual] = useState(true);
  const [findScope, setFindScope] = useState<'all' | 'selected'>('all');

  // Proofread diff modal + optional reference script override
  const [showProofreadInput, setShowProofreadInput] = useState(false);
  const [proofreadRefScript, setProofreadRefScript] = useState('');
  const [proofreadItems, setProofreadItems] = useState<ProofreadCorrection[] | null>(null);
  const [proofreadSelected, setProofreadSelected] = useState<Record<number, boolean>>({});

  // 水合项目字幕配置与状态账本（#4）
  const hydratedProjectRef = useRef<string | null>(null);
  useEffect(() => {
    if (!projectId || hydratedProjectRef.current === projectId) return;
    hydratedProjectRef.current = projectId;
    let alive = true;
    void projectSubtitlesApi
      .getConfig(projectId)
      .then((res) => {
        if (!alive || !res) return;
        if (res.subtitle_config) setSubtitleConfig(res.subtitle_config);
        if (res.chapter_config) setChapterConfig(res.chapter_config);
        if (res.feature_state) setSubtitleFeatureState(res.feature_state);
      })
      .catch(() => {
        // 离线或单测无后端时静默跳过，保留本地 timelineStore 状态
      });
    return () => {
      alive = false;
    };
  }, [projectId, setSubtitleConfig, setChapterConfig, setSubtitleFeatureState]);

  // Resegment popover
  const [showResegment, setShowResegment] = useState(false);
  const [resegMaxChars, setResegMaxChars] = useState(18);
  const [resegMode, setResegMode] = useState<'punctuation' | 'sentence'>('punctuation');
  const [resegPreview, setResegPreview] = useState<{ before: number; after: number } | null>(null);

  const subtitleConfig = useMemo<SubtitleProductionConfig>(
    () => ({ ...DEFAULT_SUBTITLE_CONFIG, ...(timeline.subtitle_config ?? {}) }),
    [timeline.subtitle_config],
  );
  const chapterConfig = useMemo<ChapterProductionConfig>(
    () => ({ ...DEFAULT_CHAPTER_CONFIG, ...(timeline.chapter_config ?? {}) }),
    [timeline.chapter_config],
  );

  const captionClips = useMemo<Clip[]>(() => {
    const out: Clip[] = [];
    for (const track of timeline.tracks) {
      if (track.kind !== 'caption') continue;
      for (const clip of track.clips) out.push(clip);
    }
    return out.sort((a, b) => a.start_sec - b.start_sec);
  }, [timeline.tracks]);

  const captionIdSet = useMemo(() => new Set(captionClips.map((c) => c.id)), [captionClips]);
  const selectedCaptionIds = useMemo(
    () => selectedClipIds.filter((id) => captionIdSet.has(id)),
    [selectedClipIds, captionIdSet],
  );

  const showBilingualCol = subtitleConfig.bilingual_lang !== 'off';

  // Virtualizer
  const scrollParentRef = useRef<HTMLDivElement | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: captionClips.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => 40,
    overscan: 8,
  });

  // Live find/replace preview (respecting all vs selected scope)
  const effectiveFindScopeIds = useMemo(
    () => (findScope === 'selected' && selectedCaptionIds.length > 0 ? selectedCaptionIds : undefined),
    [findScope, selectedCaptionIds],
  );
  const findPreview = useMemo(() => {
    if (!showFindReplace || !findText) {
      return { matches: [], updatesById: {}, hitCount: 0 };
    }
    return findReplaceCaptions(captionClips, {
      find: findText,
      replace: replaceText,
      regex: useRegex,
      caseSensitive,
      includeBilingual,
      scopeIds: effectiveFindScopeIds,
    });
  }, [showFindReplace, findText, replaceText, useRegex, caseSensitive, includeBilingual, effectiveFindScopeIds, captionClips]);

  const pushHistory = useCallback((label: string) => {
    useHistoryStore.getState().pushState(useTimelineStore.getState().timeline, label);
  }, []);

  // ── 1. 导入字幕 ───────────────────────────────────────
  const handleImportFile = useCallback(async (file: File) => {
    if (!projectId) {
      toast(i18nT('subtitleProd.noProject'), 'error');
      return;
    }
    setBusyAction('import');
    try {
      const content = await file.text();
      const ext = file.name.split('.').pop()?.toLowerCase();
      const format = ext && ['srt', 'vtt', 'ass', 'json'].includes(ext) ? ext : 'auto';
      const res = await projectSubtitlesApi.importSubtitles(projectId, {
        content,
        format,
        mode: importMode,
      });
      pushHistory('Import subtitles');
      replaceCaptionClips(res.clips);
      toast(
        i18nT('subtitleProd.importDone', { count: res.imported_count }),
        'success',
      );
    } catch (err) {
      toast(extractSubtitleApiError(err, i18nT('subtitleProd.actionFailed')), 'error');
    } finally {
      setBusyAction(null);
    }
  }, [projectId, importMode, pushHistory, replaceCaptionClips]);

  // ── 2. 导出字幕 ───────────────────────────────────────
  const handleExport = useCallback(async () => {
    if (!projectId) {
      toast(i18nT('subtitleProd.noProject'), 'error');
      return;
    }
    setBusyAction('export');
    try {
      const res = await projectSubtitlesApi.exportSubtitles(projectId, {
        format: exportFormat,
        include_bilingual: exportIncludeBi,
        styled: exportStyled,
      });
      const blob = new Blob([res.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename || `subtitles.${exportFormat}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setShowExport(false);
      toast(i18nT('subtitleProd.exportDone', { format: exportFormat.toUpperCase() }), 'success');
    } catch (err) {
      toast(extractSubtitleApiError(err, i18nT('subtitleProd.actionFailed')), 'error');
    } finally {
      setBusyAction(null);
    }
  }, [projectId, exportFormat, exportIncludeBi, exportStyled]);

  // ── 3. 错字校对 Diff ──────────────────────────────────
  const handleProofread = useCallback(async (overrideScript?: string) => {
    if (!projectId) {
      toast(i18nT('subtitleProd.noProject'), 'error');
      return;
    }
    setBusyAction('proofread');
    try {
      const refText = (overrideScript ?? proofreadRefScript).trim();
      const res = await projectSubtitlesApi.proofread(projectId, {
        apply: false,
        ...(refText ? { reference_script: refText } : {}),
      });
      if (!res.corrections || res.corrections.length === 0) {
        toast(i18nT('subtitleProd.proofreadClean'), 'success');
        return;
      }
      const checked: Record<number, boolean> = {};
      res.corrections.forEach((c) => { checked[c.index] = true; });
      setProofreadSelected(checked);
      setProofreadItems(res.corrections);
      setShowProofreadInput(false);
    } catch (err) {
      toast(extractSubtitleApiError(err, i18nT('subtitleProd.actionFailed')), 'error');
    } finally {
      setBusyAction(null);
    }
  }, [projectId, proofreadRefScript]);

  const handleApplyProofread = useCallback(async () => {
    if (!proofreadItems) return;
    const chosen = proofreadItems.filter((c) => proofreadSelected[c.index]);
    if (chosen.length === 0) {
      setProofreadItems(null);
      return;
    }
    const updatesById: Record<string, Partial<Clip>> = {};
    const edits: Array<{ clip_id: string; text: string }> = [];
    for (const item of chosen) {
      const clipId = item.clip_id ?? captionClips[item.index]?.id;
      if (!clipId) continue;
      updatesById[clipId] = { text: item.after };
      edits.push({ clip_id: clipId, text: item.after });
    }
    if (Object.keys(updatesById).length > 0) {
      pushHistory('Proofread subtitles');
      batchUpdateClips(updatesById);
      if (projectId && edits.length > 0) {
        try {
          await projectSubtitlesApi.batch(projectId, { edits });
        } catch {
          // 本地已写入，保留撤销栈
        }
      }
      toast(i18nT('subtitleProd.proofreadApplied', { count: edits.length }), 'success');
    }
    setProofreadItems(null);
  }, [proofreadItems, proofreadSelected, captionClips, pushHistory, batchUpdateClips, projectId]);

  // ── 4. 查找替换（替换下一处 / 全部替换）────────────────
  const handleReplaceNext = useCallback(async () => {
    if (findPreview.error) {
      toast(findPreview.error, 'error');
      return;
    }
    const firstMatch = findPreview.matches[0];
    if (!firstMatch) {
      toast(i18nT('subtitleProd.findNoHit'), 'info');
      return;
    }
    const patch = findPreview.updatesById[firstMatch.clipId];
    if (!patch) return;
    pushHistory('Replace next subtitle');
    batchUpdateClips({ [firstMatch.clipId]: patch });
    const targetClip = captionClips.find((c) => c.id === firstMatch.clipId);
    if (targetClip) {
      selectClip(targetClip.id, false);
      usePreviewStore.getState().setCurrentTime(targetClip.start_sec);
    }
    if (projectId) {
      try {
        await projectSubtitlesApi.batch(projectId, {
          scope: { clip_ids: [firstMatch.clipId] },
          find_replace: {
            find: findText,
            replace: replaceText,
            regex: useRegex,
            case_sensitive: caseSensitive,
            include_bilingual: includeBilingual,
          },
        });
      } catch {
        // 本地状态已生效
      }
    }
    toast(i18nT('subtitleProd.replaceDone', { count: firstMatch.count }), 'success');
  }, [
    findPreview,
    pushHistory,
    batchUpdateClips,
    captionClips,
    selectClip,
    projectId,
    findText,
    replaceText,
    useRegex,
    caseSensitive,
    includeBilingual,
  ]);

  const handleReplaceAll = useCallback(async () => {
    if (findPreview.error) {
      toast(findPreview.error, 'error');
      return;
    }
    if (findPreview.hitCount === 0) {
      toast(i18nT('subtitleProd.findNoHit'), 'info');
      return;
    }
    pushHistory('Find & replace subtitles');
    batchUpdateClips(findPreview.updatesById);
    if (projectId) {
      try {
        await projectSubtitlesApi.batch(projectId, {
          scope: effectiveFindScopeIds ? { clip_ids: effectiveFindScopeIds } : undefined,
          find_replace: {
            find: findText,
            replace: replaceText,
            regex: useRegex,
            case_sensitive: caseSensitive,
            include_bilingual: includeBilingual,
          },
        });
      } catch {
        // 本地状态已生效
      }
    }
    toast(i18nT('subtitleProd.replaceDone', { count: findPreview.hitCount }), 'success');
  }, [
    findPreview,
    pushHistory,
    batchUpdateClips,
    projectId,
    effectiveFindScopeIds,
    findText,
    replaceText,
    useRegex,
    caseSensitive,
    includeBilingual,
  ]);

  // ── 5. 重新对齐 ───────────────────────────────────────
  const handleRealign = useCallback(async () => {
    if (!projectId) {
      toast(i18nT('subtitleProd.noProject'), 'error');
      return;
    }
    setBusyAction('realign');
    try {
      const res = await projectSubtitlesApi.realign(projectId);
      pushHistory('Re-align subtitles');
      replaceCaptionClips(res.clips);
      toast(
        i18nT('subtitleProd.realignDone', {
          count: res.aligned_count,
          drift: res.max_drift_sec.toFixed(2),
        }),
        'success',
      );
    } catch (err) {
      toast(extractSubtitleApiError(err, i18nT('subtitleProd.actionFailed')), 'error');
    } finally {
      setBusyAction(null);
    }
  }, [projectId, pushHistory, replaceCaptionClips]);

  // ── 6. 按标点重切 ─────────────────────────────────────
  const handleResegment = useCallback(async (apply: boolean) => {
    if (!projectId) {
      toast(i18nT('subtitleProd.noProject'), 'error');
      return;
    }
    setBusyAction('resegment');
    try {
      const res = await projectSubtitlesApi.resegment(projectId, {
        max_chars_per_line: resegMaxChars,
        split_mode: resegMode,
        apply,
      });
      if (!apply) {
        setResegPreview({ before: res.before_count, after: res.after_count });
      } else {
        pushHistory('Re-segment subtitles');
        replaceCaptionClips(res.clips);
        setShowResegment(false);
        setResegPreview(null);
        toast(
          i18nT('subtitleProd.resegmentDone', {
            before: res.before_count,
            after: res.after_count,
          }),
          'success',
        );
      }
    } catch (err) {
      toast(extractSubtitleApiError(err, i18nT('subtitleProd.actionFailed')), 'error');
    } finally {
      setBusyAction(null);
    }
  }, [projectId, resegMaxChars, resegMode, pushHistory, replaceCaptionClips]);

  // ── 7. 合并选中 / 时间平移 / 选中全轨联动批量改样式 ──
  const handleMergeSelected = useCallback(async () => {
    if (selectedCaptionIds.length < 2) return;
    pushHistory('Merge captions');
    const next = mergeAdjacentCaptions(captionClips, selectedCaptionIds);
    replaceCaptionClips(next);
    if (projectId) {
      try {
        await projectSubtitlesApi.batch(projectId, { merge_ids: selectedCaptionIds });
      } catch {
        // 本地合并已生效
      }
    }
    toast(i18nT('subtitleProd.mergeDone', { count: selectedCaptionIds.length }), 'success');
  }, [selectedCaptionIds, pushHistory, captionClips, replaceCaptionClips, projectId]);

  const handleShiftTime = useCallback(async (deltaMs: number) => {
    if (captionClips.length === 0) return;
    const scope = selectedCaptionIds.length > 0 ? selectedCaptionIds : null;
    const updates = shiftCaptionsTime(captionClips, scope, deltaMs);
    if (Object.keys(updates).length === 0) return;
    pushHistory(`Shift captions ${deltaMs}ms`);
    batchUpdateClips(updates);
    if (projectId) {
      try {
        await projectSubtitlesApi.batch(projectId, {
          scope: scope ? { clip_ids: scope } : undefined,
          shift_ms: deltaMs,
        });
      } catch {
        // 本地平移已生效
      }
    }
  }, [captionClips, selectedCaptionIds, pushHistory, batchUpdateClips, projectId]);

  const handleSelectAllCaptions = useCallback(() => {
    if (captionClips.length === 0) return;
    useSelectionStore.setState({
      selectedClipIds: captionClips.map((c) => c.id),
      selectedKeyframe: null,
    });
    useWorkspaceStore.getState().openRightTab('properties');
  }, [captionClips]);

  // ── 8. 行内编辑主字幕 / 双语译文 ─────────────────────
  const handleInlineTextChange = useCallback((clip: Clip, nextText: string) => {
    updateClip(clip.id, { text: nextText });
  }, [updateClip]);

  const handleInlineTextBlur = useCallback(async (clip: Clip, nextText: string) => {
    if (!projectId) return;
    try {
      await projectSubtitlesApi.batch(projectId, {
        edits: [{ clip_id: clip.id, text: nextText }],
      });
    } catch {
      // 忽略单行失焦后台同步失败
    }
  }, [projectId]);

  const handleInlineBilingualChange = useCallback((clip: Clip, lang: string, val: string) => {
    const prevBi =
      clip.metadata && typeof clip.metadata.bilingual === 'object' && clip.metadata.bilingual
        ? (clip.metadata.bilingual as Record<string, string>)
        : {};
    updateClip(clip.id, {
      metadata: { ...(clip.metadata ?? {}), bilingual: { ...prevBi, [lang]: val } },
    });
  }, [updateClip]);

  // ── 9. 全局字幕/章节设置 + 惰性生成状态机联动 ─────────
  const handleChangeSubtitle = useCallback(async (patch: Partial<SubtitleProductionConfig>) => {
    pushHistory('Update subtitle config');
    setSubtitleConfig(patch);

    if (!projectId) return;
    const triggerFeature =
      patch.enabled === true
        ? 'subtitles'
        : patch.bilingual_lang && patch.bilingual_lang !== 'off'
          ? `bilingual:${patch.bilingual_lang}`
          : patch.keyword_highlight === true
            ? 'keyword_highlight'
            : patch.word_highlight === true
              ? 'word_highlight'
              : null;

    if (triggerFeature) setBusyFeature(triggerFeature);
    try {
      const res = await projectSubtitlesApi.patchConfig(projectId, {
        subtitle_config: patch,
        auto_ensure: true,
      });
      setSubtitleConfig(res.subtitle_config);
      setSubtitleFeatureState(res.feature_state);
      if (Array.isArray(res.clips)) replaceCaptionClips(res.clips);

      const actions = res.ensured_actions ?? [];
      if (actions.some((a) => a.status === 'generated' || a.status === 'incremental_updated')) {
        toast(i18nT('subtitleProd.lazyGenerated'), 'success');
      } else if (actions.some((a) => a.status === 'cached')) {
        toast(i18nT('subtitleProd.lazyCached'), 'info');
      }
    } catch (err) {
      toast(extractSubtitleApiError(err, i18nT('subtitleProd.actionFailed')), 'error');
    } finally {
      setBusyFeature(null);
    }
  }, [pushHistory, setSubtitleConfig, projectId, setSubtitleFeatureState, replaceCaptionClips]);

  const handleChangeChapter = useCallback(async (patch: Partial<ChapterProductionConfig>) => {
    pushHistory('Update chapter config');
    setChapterConfig(patch);

    if (!projectId) return;
    const trigger =
      patch.chapter_tag_enabled === true || patch.chapter_card_enabled === true
        ? 'chapters'
        : null;
    if (trigger) setBusyFeature(trigger);
    try {
      const res = await projectSubtitlesApi.patchConfig(projectId, {
        chapter_config: patch,
        auto_ensure: true,
      });
      setChapterConfig(res.chapter_config);
      setSubtitleFeatureState(res.feature_state);

      const actions = res.ensured_actions ?? [];
      if (actions.some((a) => a.status === 'generated')) {
        toast(i18nT('subtitleProd.lazyGenerated'), 'success');
      } else if (actions.some((a) => a.status === 'cached')) {
        toast(i18nT('subtitleProd.lazyCached'), 'info');
      }
    } catch (err) {
      toast(extractSubtitleApiError(err, i18nT('subtitleProd.actionFailed')), 'error');
    } finally {
      setBusyFeature(null);
    }
  }, [pushHistory, setChapterConfig, projectId, setSubtitleFeatureState]);

  const handleForceRegenerate = useCallback(async (
    feature: 'subtitles' | 'bilingual' | 'keyword_highlight' | 'word_highlight' | 'chapters',
    lang?: string,
  ) => {
    if (!projectId) {
      toast(i18nT('subtitleProd.noProject'), 'error');
      return;
    }
    const key = feature === 'bilingual' && lang ? `bilingual:${lang}` : feature;
    setBusyFeature(key);
    try {
      const res = await projectSubtitlesApi.ensureFeature(projectId, {
        feature,
        lang,
        force: true,
      });
      setSubtitleFeatureState(res.feature_state);
      if (res.chapter_config) setChapterConfig(res.chapter_config);
      if (Array.isArray(res.clips)) replaceCaptionClips(res.clips);
      toast(i18nT('subtitleProd.lazyGenerated'), 'success');
    } catch (err) {
      toast(extractSubtitleApiError(err, i18nT('subtitleProd.actionFailed')), 'error');
    } finally {
      setBusyFeature(null);
    }
  }, [projectId, setSubtitleFeatureState, setChapterConfig, replaceCaptionClips]);

  return (
    <div
      className="flex flex-col h-full bg-surface text-on-surface overflow-hidden"
      data-testid="subtitle-studio-panel"
    >
      {/* Hidden file input for subtitle import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".srt,.vtt,.ass,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportFile(f);
          e.target.value = '';
        }}
      />

      {/* Top sub-tab header + quick stats */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-outline-variant/20 bg-surface-container-low shrink-0">
        <div className="flex items-center gap-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'list'}
            data-testid="subtitle-studio-tab-list"
            onClick={() => setTab('list')}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-cw-xs text-label-sm transition-colors cursor-pointer',
              tab === 'list'
                ? 'bg-primary-container text-on-primary-container font-medium'
                : 'text-on-surface-variant hover:text-on-surface',
            )}
          >
            <Captions className="w-3.5 h-3.5" />
            {i18nT('subtitleProd.tabList')}
            <span className="text-[10px] opacity-80">({captionClips.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'settings'}
            data-testid="subtitle-studio-tab-settings"
            onClick={() => setTab('settings')}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-cw-xs text-label-sm transition-colors cursor-pointer',
              tab === 'settings'
                ? 'bg-primary-container text-on-primary-container font-medium'
                : 'text-on-surface-variant hover:text-on-surface',
            )}
          >
            <Settings2 className="w-3.5 h-3.5" />
            {i18nT('subtitleProd.tabGlobalSettings')}
          </button>
        </div>

        <div className="flex items-center gap-2 text-caption text-on-surface-variant">
          <span
            className={cn(
              'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px]',
              subtitleConfig.enabled
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                : 'bg-surface-container-high text-on-surface-variant',
            )}
          >
            {subtitleConfig.enabled ? i18nT('subtitleProd.enabled') : i18nT('subtitleProd.disabled')}
          </span>
          {selectedCaptionIds.length > 0 && (
            <span>{i18nT('subtitleProd.selectedCount', { count: selectedCaptionIds.length })}</span>
          )}
        </div>
      </div>

      {/* Tab 1: Subtitle List & Editing */}
      {tab === 'list' && (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 border-b border-outline-variant/20 bg-surface-container-lowest shrink-0">
            {/* Import */}
            <div className="inline-flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                data-testid="subtitle-btn-import"
                disabled={busyAction !== null || !caps.has('subtitle_import')}
                title={
                  caps.has('subtitle_import')
                    ? i18nT('subtitleProd.importTooltip')
                    : i18nT('subtitleProd.capMissingHint')
                }
                onClick={() => fileInputRef.current?.click()}
              >
                {busyAction === 'import' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                {i18nT('subtitleProd.import')}
              </Button>
              <select
                aria-label={i18nT('subtitleProd.importMode')}
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
                className="h-7 rounded-cw-xs border border-outline-variant/30 bg-surface-container px-1.5 text-[11px] text-on-surface"
              >
                <option value="replace">{i18nT('subtitleProd.importReplace')}</option>
                <option value="append">{i18nT('subtitleProd.importAppend')}</option>
              </select>
            </div>

            {/* Export */}
            <Button
              variant={showExport ? 'secondary' : 'outline'}
              size="sm"
              data-testid="subtitle-btn-export"
              disabled={busyAction !== null || !caps.has('subtitle_export')}
              title={caps.has('subtitle_export') ? '' : i18nT('subtitleProd.capMissingHint')}
              onClick={() => {
                setShowExport((v) => !v);
                setShowResegment(false);
              }}
            >
              <Download className="w-3.5 h-3.5" />
              {i18nT('subtitleProd.export')}
            </Button>

            {/* Proofread + optional paste reference script */}
            <div className="inline-flex items-center gap-0.5">
              <Button
                variant="outline"
                size="sm"
                data-testid="subtitle-btn-proofread"
                disabled={busyAction !== null || !caps.has('subtitle_align')}
                title={caps.has('subtitle_align') ? '' : i18nT('subtitleProd.capMissingHint')}
                onClick={() => void handleProofread()}
              >
                {busyAction === 'proofread' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileCheck2 className="w-3.5 h-3.5" />}
                {i18nT('subtitleProd.proofread')}
              </Button>
              <Button
                variant={showProofreadInput ? 'secondary' : 'ghost'}
                size="sm"
                data-testid="subtitle-btn-proofread-script"
                disabled={busyAction !== null || !caps.has('subtitle_align')}
                title={i18nT('subtitleProd.proofreadPasteScript')}
                onClick={() => setShowProofreadInput((v) => !v)}
                className="px-1.5 text-[11px]"
              >
                {i18nT('subtitleProd.refScriptShort')}
              </Button>
            </div>

            {/* Find & Replace */}
            <Button
              variant={showFindReplace ? 'secondary' : 'outline'}
              size="sm"
              data-testid="subtitle-btn-find-replace"
              onClick={() => setShowFindReplace((v) => !v)}
            >
              <Search className="w-3.5 h-3.5" />
              {i18nT('subtitleProd.findReplace')}
            </Button>

            {/* Re-align */}
            <Button
              variant="outline"
              size="sm"
              data-testid="subtitle-btn-realign"
              disabled={busyAction !== null || !caps.has('subtitle_align')}
              title={caps.has('subtitle_align') ? '' : i18nT('subtitleProd.capMissingHint')}
              onClick={() => void handleRealign()}
            >
              {busyAction === 'realign' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <AlignCenter className="w-3.5 h-3.5" />}
              {i18nT('subtitleProd.realign')}
            </Button>

            {/* Re-segment by punctuation */}
            <Button
              variant={showResegment ? 'secondary' : 'outline'}
              size="sm"
              data-testid="subtitle-btn-resegment"
              disabled={busyAction !== null || !caps.has('subtitle_segment')}
              title={caps.has('subtitle_segment') ? '' : i18nT('subtitleProd.capMissingHint')}
              onClick={() => {
                setShowResegment((v) => !v);
                setShowExport(false);
                setResegPreview(null);
              }}
            >
              <Scissors className="w-3.5 h-3.5" />
              {i18nT('subtitleProd.resegment')}
            </Button>

            <div className="h-4 w-px bg-outline-variant/30 mx-0.5" />

            {/* Batch tools: Merge / Time shift / Select all for batch style */}
            <Button
              variant="ghost"
              size="sm"
              disabled={selectedCaptionIds.length < 2}
              onClick={() => void handleMergeSelected()}
            >
              <Merge className="w-3.5 h-3.5" />
              {i18nT('subtitleProd.mergeSelected')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={captionClips.length === 0}
              onClick={() => void handleShiftTime(-100)}
              title={i18nT('subtitleProd.shiftBackward')}
            >
              <Clock className="w-3 h-3" />
              -0.1s
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={captionClips.length === 0}
              onClick={() => void handleShiftTime(100)}
              title={i18nT('subtitleProd.shiftForward')}
            >
              <Clock className="w-3 h-3" />
              +0.1s
            </Button>
            <Button
              variant="ghost"
              size="sm"
              data-testid="subtitle-btn-batch-style"
              disabled={captionClips.length === 0}
              onClick={handleSelectAllCaptions}
            >
              <ListChecks className="w-3.5 h-3.5" />
              {i18nT('subtitleProd.batchStyle')}
            </Button>
            {/* 第三方字幕插件扩展工具条插槽（PRD §7.3） */}
            <Slot
              name="subtitle.toolbar"
              context={{
                hasSelection: selectedCaptionIds.length > 0,
                clipKind: 'caption',
                trackKind: 'caption',
                hasTimeline: true,
              }}
            />
          </div>

          {/* Proofread optional reference script bar */}
          {showProofreadInput && (
            <div
              className="flex items-start gap-2 px-3 py-2 border-b border-outline-variant/20 bg-surface-container text-caption shrink-0"
              data-testid="subtitle-proofread-script-bar"
            >
              <textarea
                rows={2}
                value={proofreadRefScript}
                onChange={(e) => setProofreadRefScript(e.target.value)}
                placeholder={i18nT('subtitleProd.proofreadRefPlaceholder')}
                data-testid="subtitle-proofread-ref-input"
                className="flex-1 px-2 py-1 rounded-cw-xs border border-outline-variant/30 bg-surface text-body-sm text-on-surface outline-none focus:border-primary resize-none"
              />
              <Button
                size="sm"
                data-testid="subtitle-proofread-run-custom"
                disabled={busyAction === 'proofread'}
                onClick={() => void handleProofread(proofreadRefScript)}
              >
                {i18nT('subtitleProd.proofreadRun')}
              </Button>
              <button
                type="button"
                onClick={() => setShowProofreadInput(false)}
                className="text-on-surface-variant hover:text-on-surface cursor-pointer p-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Export inline bar */}
          {showExport && (
            <div className="flex flex-wrap items-center gap-3 px-3 py-2 border-b border-outline-variant/20 bg-surface-container text-caption shrink-0">
              <span className="font-medium text-on-surface">{i18nT('subtitleProd.exportFormat')}</span>
              <div className="flex items-center gap-1">
                {(['srt', 'vtt', 'ass', 'json'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setExportFormat(fmt)}
                    className={cn(
                      'px-2 py-0.5 rounded-cw-xs border text-[11px] uppercase cursor-pointer',
                      exportFormat === fmt
                        ? 'border-primary bg-primary/15 text-primary font-medium'
                        : 'border-outline-variant/30 text-on-surface-variant',
                    )}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportIncludeBi}
                  onChange={(e) => setExportIncludeBi(e.target.checked)}
                />
                {i18nT('subtitleProd.exportIncludeBilingual')}
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportStyled}
                  onChange={(e) => setExportStyled(e.target.checked)}
                />
                {i18nT('subtitleProd.exportStyled')}
              </label>
              <Button size="sm" onClick={() => void handleExport()} disabled={busyAction === 'export'}>
                {busyAction === 'export' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                {i18nT('subtitleProd.downloadNow')}
              </Button>
              <button type="button" onClick={() => setShowExport(false)} className="ml-auto text-on-surface-variant hover:text-on-surface cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Re-segment inline bar */}
          {showResegment && (
            <div className="flex flex-wrap items-center gap-3 px-3 py-2 border-b border-outline-variant/20 bg-surface-container text-caption shrink-0">
              <label className="inline-flex items-center gap-1.5">
                <span>{i18nT('subtitleProd.resegMaxChars')}</span>
                <input
                  type="number"
                  min={8}
                  max={40}
                  value={resegMaxChars}
                  onChange={(e) => setResegMaxChars(Math.max(8, Math.min(40, Number(e.target.value) || 18)))}
                  className="w-14 px-1.5 py-0.5 rounded-cw-xs border border-outline-variant/30 bg-surface text-on-surface"
                />
              </label>
              <div className="inline-flex items-center gap-1">
                {(['punctuation', 'sentence'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setResegMode(m)}
                    className={cn(
                      'px-2 py-0.5 rounded-cw-xs border text-[11px] cursor-pointer',
                      resegMode === m
                        ? 'border-primary bg-primary/15 text-primary font-medium'
                        : 'border-outline-variant/30 text-on-surface-variant',
                    )}
                  >
                    {m === 'punctuation' ? i18nT('subtitleProd.splitPunctuation') : i18nT('subtitleProd.splitSentence')}
                  </button>
                ))}
              </div>
              <Button size="sm" variant="outline" onClick={() => void handleResegment(false)} disabled={busyAction === 'resegment'}>
                {i18nT('subtitleProd.previewAction')}
              </Button>
              {resegPreview && (
                <span className="text-primary font-medium">
                  {resegPreview.before} → {resegPreview.after}
                </span>
              )}
              <Button size="sm" onClick={() => void handleResegment(true)} disabled={busyAction === 'resegment'}>
                <Check className="w-3.5 h-3.5" />
                {i18nT('subtitleProd.applyAction')}
              </Button>
              <button type="button" onClick={() => setShowResegment(false)} className="ml-auto text-on-surface-variant hover:text-on-surface cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Find & Replace bar */}
          {showFindReplace && (
            <div
              className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-outline-variant/20 bg-surface-container text-caption shrink-0"
              data-testid="subtitle-find-replace-bar"
            >
              <input
                type="text"
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                placeholder={i18nT('subtitleProd.findPlaceholder')}
                data-testid="subtitle-find-input"
                className="w-40 px-2 py-1 rounded-cw-xs border border-outline-variant/30 bg-surface text-body-sm text-on-surface outline-none focus:border-primary"
              />
              <input
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder={i18nT('subtitleProd.replacePlaceholder')}
                data-testid="subtitle-replace-input"
                className="w-40 px-2 py-1 rounded-cw-xs border border-outline-variant/30 bg-surface text-body-sm text-on-surface outline-none focus:border-primary"
              />
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={useRegex} onChange={(e) => setUseRegex(e.target.checked)} />
                Regex
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} />
                Aa
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={includeBilingual} onChange={(e) => setIncludeBilingual(e.target.checked)} />
                {i18nT('subtitleProd.includeBilingual')}
              </label>
              <select
                aria-label={i18nT('subtitleProd.findScope')}
                data-testid="subtitle-find-scope"
                value={findScope}
                onChange={(e) => setFindScope(e.target.value as 'all' | 'selected')}
                className="h-7 rounded-cw-xs border border-outline-variant/30 bg-surface px-1.5 text-[11px] text-on-surface"
              >
                <option value="all">{i18nT('subtitleProd.scopeAll')}</option>
                <option value="selected" disabled={selectedCaptionIds.length === 0}>
                  {i18nT('subtitleProd.scopeSelected')} ({selectedCaptionIds.length})
                </option>
              </select>
              {findPreview.error ? (
                <span className="text-error">{findPreview.error}</span>
              ) : (
                <span className="text-on-surface-variant" data-testid="subtitle-find-hits">
                  {i18nT('subtitleProd.findHits', { count: findPreview.hitCount })}
                </span>
              )}
              <Button
                size="sm"
                variant="outline"
                data-testid="subtitle-btn-replace-next"
                disabled={findPreview.hitCount === 0 || Boolean(findPreview.error)}
                onClick={() => void handleReplaceNext()}
              >
                {i18nT('subtitleProd.replaceNext')}
              </Button>
              <Button
                size="sm"
                data-testid="subtitle-btn-replace-all"
                disabled={findPreview.hitCount === 0 || Boolean(findPreview.error)}
                onClick={() => void handleReplaceAll()}
              >
                {i18nT('subtitleProd.replaceAll')}
              </Button>
              <button type="button" onClick={() => setShowFindReplace(false)} className="ml-auto text-on-surface-variant hover:text-on-surface cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Proofread Diff review panel */}
          {proofreadItems && (
            <div
              className="border-b border-outline-variant/30 bg-surface-container-high/80 px-3 py-2 max-h-48 overflow-y-auto shrink-0"
              data-testid="subtitle-proofread-diff"
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-label-sm font-medium text-on-surface flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  {i18nT('subtitleProd.proofreadDiffTitle', { count: proofreadItems.length })}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" onClick={() => void handleApplyProofread()} data-testid="subtitle-proofread-apply">
                    <CheckCheck className="w-3.5 h-3.5" />
                    {i18nT('subtitleProd.proofreadApplySelected')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setProofreadItems(null)}>
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                {proofreadItems.map((item) => (
                  <label
                    key={item.index}
                    className="flex items-start gap-2 rounded-cw-xs bg-surface px-2 py-1 text-caption cursor-pointer border border-outline-variant/20"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(proofreadSelected[item.index])}
                      onChange={(e) =>
                        setProofreadSelected((prev) => ({ ...prev, [item.index]: e.target.checked }))
                      }
                      className="mt-0.5"
                    />
                    <span className="text-on-surface-variant shrink-0">#{item.index + 1}</span>
                    <span className="flex-1 break-all">
                      {Array.isArray(item.diffs) && item.diffs.length > 0 ? (
                        item.diffs.map((d, idx) => (
                          <span
                            key={idx}
                            className={cn(
                              d.type === 'delete' && 'line-through bg-error/15 text-error px-0.5',
                              d.type === 'insert' && 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-0.5 font-medium',
                            )}
                          >
                            {asText(d.text)}
                          </span>
                        ))
                      ) : (
                        <>
                          <span className="line-through text-error mr-1">{asText(item.before)}</span>
                          <span className="text-emerald-700 dark:text-emerald-300 font-medium">{asText(item.after)}</span>
                        </>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Caption virtualized table */}
          {captionClips.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center px-4 text-on-surface-variant">
              <Captions className="w-6 h-6 opacity-40" />
              <p className="text-body-sm">{i18nT('subtitleProd.emptyList')}</p>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setTab('settings')}>
                  <Settings2 className="w-3.5 h-3.5" />
                  {i18nT('subtitleProd.openGlobalSettings')}
                </Button>
                {caps.has('subtitle_import') && (
                  <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                    <Upload className="w-3.5 h-3.5" />
                    {i18nT('subtitleProd.import')}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div ref={scrollParentRef} className="flex-1 min-h-0 overflow-y-auto">
              {/* Header row */}
              <div className="sticky top-0 z-10 grid grid-cols-[40px_112px_48px_40px_1fr] gap-2 px-3 py-1 bg-surface-container border-b border-outline-variant/20 text-[11px] font-medium text-on-surface-variant">
                <span>#</span>
                <span>{i18nT('subtitleProd.colTime')}</span>
                <span>{i18nT('subtitleProd.colDuration')}</span>
                <span>{i18nT('subtitleProd.colChars')}</span>
                <span>
                  {showBilingualCol
                    ? `${i18nT('subtitleProd.colPrimary')} / ${i18nT('subtitleProd.colBilingual')}`
                    : i18nT('subtitleProd.colPrimary')}
                </span>
              </div>

              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const clip = captionClips[vRow.index];
                  if (!clip) return null;
                  const isSelected = selectedClipIds.includes(clip.id);
                  const text = asText(clip.text);
                  const biMap =
                    clip.metadata && typeof clip.metadata.bilingual === 'object' && clip.metadata.bilingual
                      ? (clip.metadata.bilingual as Record<string, unknown>)
                      : null;
                  const biLang = subtitleConfig.bilingual_lang;
                  const biVal = biLang !== 'off' && biMap ? asText(biMap[biLang]) : '';
                  const keywords = textList(clip.metadata?.keywords);

                  return (
                    <div
                      key={clip.id}
                      data-index={vRow.index}
                      ref={rowVirtualizer.measureElement}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${vRow.start}px)`,
                      }}
                      onClick={(e) => {
                        selectClip(clip.id, e.ctrlKey || e.metaKey || e.shiftKey);
                        usePreviewStore.getState().setCurrentTime(clip.start_sec);
                      }}
                      className={cn(
                        'grid grid-cols-[40px_112px_48px_40px_1fr] items-center gap-2 px-3 py-1 border-b border-outline-variant/15 text-caption transition-colors cursor-pointer',
                        isSelected ? 'bg-primary-container/35' : 'hover:bg-surface-container-low',
                      )}
                    >
                      <span className="font-mono text-on-surface-variant">{vRow.index + 1}</span>
                      <span className="font-mono text-[11px] text-on-surface-variant">
                        {formatSec(clip.start_sec)}–{formatSec(clip.start_sec + clip.duration_sec)}
                      </span>
                      <span className="font-mono text-[11px] text-on-surface-variant">
                        {Number(clip.duration_sec || 0).toFixed(1)}s
                      </span>
                      <span className="font-mono text-on-surface-variant">{text.length}</span>
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="text"
                          value={text}
                          data-caption-row={vRow.index}
                          aria-label={`caption-${vRow.index + 1}`}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => handleInlineTextChange(clip, e.target.value)}
                          onBlur={(e) => void handleInlineTextBlur(clip, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || (e.key === 'Tab' && !showBilingualCol)) {
                              e.preventDefault();
                              const delta = e.shiftKey ? -1 : 1;
                              const nextIdx = vRow.index + delta;
                              if (nextIdx >= 0 && nextIdx < captionClips.length) {
                                rowVirtualizer.scrollToIndex(nextIdx);
                                window.requestAnimationFrame(() => {
                                  const nextEl = scrollParentRef.current?.querySelector<HTMLInputElement>(
                                    `input[data-caption-row="${nextIdx}"]`,
                                  );
                                  nextEl?.focus();
                                  nextEl?.select();
                                });
                              }
                            }
                          }}
                          className="flex-1 min-w-0 bg-transparent border border-transparent hover:border-outline-variant/30 focus:border-primary focus:bg-surface-container rounded-cw-xs px-1.5 py-0.5 text-body-sm text-on-surface outline-none"
                        />
                        {showBilingualCol && (
                          <input
                            type="text"
                            value={biVal}
                            placeholder={i18nT('subtitleProd.bilingualPlaceholder')}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => handleInlineBilingualChange(clip, biLang, e.target.value)}
                            className="w-56 shrink-0 bg-transparent border border-transparent hover:border-outline-variant/30 focus:border-primary focus:bg-surface-container rounded-cw-xs px-1.5 py-0.5 text-caption text-on-surface-variant outline-none"
                          />
                        )}
                        {keywords.length > 0 && (
                          <div className="hidden xl:flex items-center gap-1 shrink-0">
                            {keywords.slice(0, 3).map((kw) => (
                              <span
                                key={kw}
                                className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[10px]"
                              >
                                {kw}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Global Subtitle & Chapter Settings */}
      {tab === 'settings' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3">
          <SubtitleChapterSettingsPanel
            mode="editor"
            subtitleConfig={subtitleConfig}
            chapterConfig={chapterConfig}
            featureState={timeline.subtitle_feature_state}
            busyFeature={busyFeature}
            onChangeSubtitle={(patch) => void handleChangeSubtitle(patch)}
            onChangeChapter={(patch) => void handleChangeChapter(patch)}
            onForceRegenerate={(feature, lang) => void handleForceRegenerate(feature, lang)}
          />
        </div>
      )}
    </div>
  );
}
