import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Mic, Sparkles } from 'lucide-react';
import { assetApi, projectApi, typeMakerApi, voiceApi, workspaceApi } from '@/services/api';
import type { TypeListItem } from '@/services/api/typeMaker';
import { useProjectStore } from '@/stores/projectStore';
import { useHarnessEntryStore } from '@/stores/harnessEntryStore';
import { toast } from '@/stores/toastStore';
import { asText, textList } from '@/lib/render';
import { HarnessComposer } from './HarnessComposer';
import { HarnessTypeGrid } from './HarnessTypeGrid';
import { RecognitionCard } from './RecognitionCard';
import type { HarnessAsset } from '@/types/harnessEntry';

const POLL_INTERVAL_MS = 1500;
const POLL_MAX_ATTEMPTS = 96;
const UPLOAD_CONCURRENCY = 3;
const TERMINAL_RECOGNITION_STATUSES = new Set(['ready', 'partial', 'failed']);

function fileLocalId(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function createLocalPreviewUrl(file: File): string | undefined {
  if (
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    (!file.type.startsWith('image/') && !file.type.startsWith('video/'))
  ) {
    return undefined;
  }
  try {
    return URL.createObjectURL(file);
  } catch {
    return undefined;
  }
}

interface VoiceOptionItem {
  voice_id: string;
  voice_name?: string;
  provider?: string;
}

/** Harness 化旗舰创作台：居中 Slogan + 一体化多模态创作框（口播智能免配音）+ 紧凑识别条 + 4 列类型卡片网。 */
export function HarnessEntryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const intakeText = useHarnessEntryStore((s) => s.intakeText);
  const setIntakeText = useHarnessEntryStore((s) => s.setIntakeText);
  const assets = useHarnessEntryStore((s) => s.assets);
  const addAsset = useHarnessEntryStore((s) => s.addAsset);
  const updateAsset = useHarnessEntryStore((s) => s.updateAsset);
  const removeAsset = useHarnessEntryStore((s) => s.removeAsset);
  const selectedMaterialIds = useHarnessEntryStore((s) => s.selectedMaterialIds);
  const setSelectedMaterials = useHarnessEntryStore((s) => s.setSelectedMaterials);
  const videoTypeId = useHarnessEntryStore((s) => s.videoTypeId);
  const setVideoType = useHarnessEntryStore((s) => s.setVideoType);
  const draftProjectId = useHarnessEntryStore((s) => s.draftProjectId);
  const workspaceReady = useHarnessEntryStore((s) => s.workspaceReady);
  const uploading = useHarnessEntryStore((s) => s.uploading);
  const setUploading = useHarnessEntryStore((s) => s.setUploading);
  const setDraftProject = useHarnessEntryStore((s) => s.setDraftProject);

  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState('');
  const [starting, setStarting] = useState(false);
  const [types, setTypes] = useState<TypeListItem[]>([]);
  const [voices, setVoices] = useState<VoiceOptionItem[]>([]);
  const [materialSources, setMaterialSources] = useState<Array<{ id: string; name: string }>>([]);
  const [dubValues, setDubValues] = useState<Record<string, unknown>>({});
  const [dubUploading, setDubUploading] = useState(false);
  const [dubReceipt, setDubReceipt] = useState('');
  const [dubError, setDubError] = useState('');
  const [ttsManualOverride, setTtsManualOverride] = useState(false);
  const [uploadedDub, setUploadedDub] = useState<{
    assetId: string;
    relPath: string;
    saved: string;
    fileName: string;
  } | null>(null);
  const dubFileRef = useRef<File | null>(null);
  const dubFileKeyRef = useRef<string | null>(null);
  const aliveRef = useRef(true);
  const ensureWorkspacePromiseRef = useRef<Promise<{ projectId: string; root: string } | null> | null>(null);
  const sseConnectedRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // 按需懒创建草稿项目与工作区：仅在真实上传素材/配音或点击「发送」时创建，
  // 杜绝仅浏览 /create 即在磁盘留下孤儿空项目；并发调用合并为单次创建。
  const ensureDraftWorkspace = useCallback(async (): Promise<{ projectId: string; root: string } | null> => {
    const cur = useHarnessEntryStore.getState();
    if (cur.workspaceReady && cur.draftProjectId) {
      return { projectId: cur.draftProjectId, root: cur.workspaceRoot };
    }
    if (ensureWorkspacePromiseRef.current) {
      return ensureWorkspacePromiseRef.current;
    }
    const run = (async () => {
      if (aliveRef.current) {
        setPreparing(true);
        setPrepareError('');
      }
      try {
        const draft = useHarnessEntryStore.getState();
        const name = draft.intakeText.trim().slice(0, 24) || t('harnessEntry.draftName');
        const project = await projectApi.create({ name, timeline: null });
        const ws = await workspaceApi.create({
          project_id: project.id,
          name,
          auto_index: true,
          vision: true,
        });
        const root = ws?.root || '';
        setDraftProject(project.id, root);
        return { projectId: project.id, root };
      } catch (e) {
        if (aliveRef.current) {
          setPrepareError(asText((e as { message?: unknown })?.message ?? e));
        }
        return null;
      } finally {
        ensureWorkspacePromiseRef.current = null;
        if (aliveRef.current) setPreparing(false);
      }
    })();
    ensureWorkspacePromiseRef.current = run;
    return run;
  }, [setDraftProject, t]);

  // 加载完整视频类型（含 description/tags/cover_url）、音色列表与真实素材库源
  useEffect(() => {
    let cancelled = false;
    typeMakerApi.list?.()
      .then((rows) => {
        if (cancelled || !Array.isArray(rows)) return;
        const out: TypeListItem[] = rows
          .filter((r) => !!r && typeof r === 'object')
          .map((r) => {
            const row = r as unknown as Partial<TypeListItem>;
            const id = asText(row.id);
            return {
              id,
              name: asText(row.name) || id,
              description: asText(row.description),
              builtin: Boolean(row.builtin),
              tags: textList(row.tags),
              cover_url: asText(row.cover_url),
              sort_order: typeof row.sort_order === 'number' ? row.sort_order : 100,
            };
          })
          .filter((r) => r.id);
        if (out.length > 0) setTypes(out);
      })
      .catch(() => {});

    voiceApi?.list?.()
      .then((vs) => {
        if (!cancelled && Array.isArray(vs)) setVoices(vs as VoiceOptionItem[]);
      })
      .catch(() => {});

    assetApi?.listSources?.()
      .then((srcs) => {
        if (!cancelled && Array.isArray(srcs)) {
          setMaterialSources(
            srcs
              .filter((s) => !!s && typeof s === 'object')
              .map((s) => ({ id: asText(s.id), name: asText(s.name) || asText(s.id) }))
              .filter((s) => s.id),
          );
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  // 不变量 #25：为 create.dub 插件提供白名单 voices 动态选项源
  const dubOptionSources = useMemo(
    () => ({
      voices: voices.map((v) => ({
        value: v.voice_id,
        label: v.provider
          ? `${asText(v.voice_name) || v.voice_id}（${asText(v.provider)}）`
          : (asText(v.voice_name) || v.voice_id),
      })),
    }),
    [voices],
  );

  // Harness 口播原声自动感知：资源识别出 audio.has_speech === true 时默认免 TTS 配音
  const detectedSpeechNames = useMemo(
    () =>
      assets
        .filter((a) => a.recognition?.audio?.has_speech === true)
        .map((a) => a.fileName),
    [assets],
  );

  const hasRecognizingAssets = useMemo(
    () =>
      assets.some(
        (a) => a.status === 'uploading' || a.status === 'pending' || a.status === 'running',
      ),
    [assets],
  );

  const readyCount = useMemo(
    () => assets.filter((a) => a.status === 'ready' || a.status === 'partial').length,
    [assets],
  );

  const selectedVoiceLabel = useMemo(() => {
    const vid = typeof dubValues.voice_id === 'string' ? dubValues.voice_id : '';
    if (!vid) return '';
    const hit = voices.find((v) => v.voice_id === vid);
    return hit ? asText(hit.voice_name) || vid : vid;
  }, [dubValues.voice_id, voices]);

  const fetchRecognitionOnce = useCallback(
    async (projectId: string, assetId: string, localId: string): Promise<string | null> => {
      try {
        const rec = await workspaceApi.recognition(projectId, assetId);
        if (!aliveRef.current) return null;
        const st = String(rec.status || 'pending');
        updateAsset(localId, {
          status: st,
          recognition: rec,
          error: rec.error ? asText(rec.error) : undefined,
        });
        return st;
      } catch (e) {
        const status = (e as { response?: { status?: number } })?.response?.status;
        if (status !== 404 && aliveRef.current) {
          updateAsset(localId, {
            status: 'failed',
            error: asText((e as { message?: unknown })?.message ?? e),
          });
          return 'failed';
        }
        return null;
      }
    },
    [updateAsset],
  );

  // 工作区 SSE 实时订阅识别事件（recognition_started|updated|ready|failed），优先于轮询
  useEffect(() => {
    if (!draftProjectId || !workspaceReady) return;
    if (typeof EventSource === 'undefined' || typeof workspaceApi.eventsStreamUrl !== 'function') {
      sseConnectedRef.current = false;
      return;
    }
    let closed = false;
    const es = new EventSource(workspaceApi.eventsStreamUrl(draftProjectId, 0));
    es.onopen = () => {
      if (!closed) sseConnectedRef.current = true;
    };
    es.onmessage = (evt) => {
      if (closed || !aliveRef.current) return;
      try {
        const parsed = JSON.parse(String(evt.data || '{}')) as {
          detail?: { type?: string; asset_id?: string };
          events?: Array<{ detail?: { type?: string; asset_id?: string } }>;
        };
        const list = Array.isArray(parsed.events) ? parsed.events : [parsed];
        const currentAssets = useHarnessEntryStore.getState().assets;
        for (const item of list) {
          const detail = item?.detail;
          const evType = String(detail?.type || '');
          const aid = String(detail?.asset_id || '');
          if (!aid || !evType.startsWith('recognition_')) continue;
          const target = currentAssets.find((a) => a.assetId === aid);
          if (target) {
            void fetchRecognitionOnce(draftProjectId, aid, target.id);
          }
        }
      } catch {
        // 忽略 ping/非 JSON 帧
      }
    };
    es.onerror = () => {
      sseConnectedRef.current = false;
    };
    return () => {
      closed = true;
      sseConnectedRef.current = false;
      es.close();
    };
  }, [draftProjectId, workspaceReady, fetchRecognitionOnce]);

  // 轮询兜底：仅在 SSE 不可用或尚未推送终态时工作
  const pollRecognition = useCallback(
    async (projectId: string, assetId: string, localId: string) => {
      for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt++) {
        if (!aliveRef.current) return;
        const cur = useHarnessEntryStore.getState().assets.find((a) => a.id === localId);
        if (!cur || TERMINAL_RECOGNITION_STATUSES.has(String(cur.status))) return;
        if (attempt === 0 || !sseConnectedRef.current || attempt % 4 === 0) {
          const st = await fetchRecognitionOnce(projectId, assetId, localId);
          if (st && TERMINAL_RECOGNITION_STATUSES.has(st)) return;
        }
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
      if (!aliveRef.current) return;
      const latest = useHarnessEntryStore.getState().assets.find((a) => a.id === localId);
      if (latest && !TERMINAL_RECOGNITION_STATUSES.has(String(latest.status))) {
        updateAsset(localId, { status: 'failed', error: t('harnessEntry.recognitionTimeout') });
      }
    },
    [fetchRecognitionOnce, t, updateAsset],
  );

  const uploadOne = useCallback(
    async (projectId: string, file: File) => {
      const localId = fileLocalId(file);
      const existing = useHarnessEntryStore.getState().assets.find((a) => a.id === localId);
      if (existing) return;
      const previewUrl = createLocalPreviewUrl(file);
      addAsset({
        id: localId,
        assetId: '',
        relPath: '',
        fileName: file.name,
        kind: file.type.startsWith('video')
          ? 'video'
          : file.type.startsWith('audio')
            ? 'audio'
            : file.type.startsWith('image')
              ? 'image'
              : '',
        size: file.size,
        status: 'uploading',
        previewUrl,
      });
      try {
        const res = await workspaceApi.upload(projectId, file);
        if (!aliveRef.current) return;
        const assetId = String(res.asset_id || res.sha256 || res.rel_path || '');
        const initialStatus = String(res.recognition?.status || 'pending');
        updateAsset(localId, {
          assetId,
          relPath: String(res.rel_path || ''),
          kind: String(res.kind || ''),
          status: initialStatus,
        });
        if (assetId) {
          void pollRecognition(projectId, assetId, localId);
        }
      } catch (e) {
        if (!aliveRef.current) return;
        updateAsset(localId, {
          status: 'failed',
          error: asText((e as { message?: unknown })?.message ?? e),
        });
      }
    },
    [addAsset, pollRecognition, updateAsset],
  );

  // 多文件受限并发上传（UPLOAD_CONCURRENCY = 3）
  const handleFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files) return;
      const list = Array.from(files).filter((f) => f && f.size >= 0);
      if (list.length === 0) return;
      const wsInfo = await ensureDraftWorkspace();
      if (!wsInfo) {
        toast(prepareError || t('harnessEntry.workspacePreparing'), 'error');
        return;
      }
      setUploading(true);
      try {
        let cursor = 0;
        const workerCount = Math.min(UPLOAD_CONCURRENCY, list.length);
        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (cursor < list.length) {
              const file = list[cursor++];
              await uploadOne(wsInfo.projectId, file);
            }
          }),
        );
      } finally {
        if (aliveRef.current) setUploading(false);
      }
    },
    [ensureDraftWorkspace, prepareError, setUploading, t, uploadOne],
  );

  const handleRetry = useCallback(
    async (asset: HarnessAsset) => {
      if (!draftProjectId || !workspaceReady || !asset.assetId) return;
      updateAsset(asset.id, { status: 'pending', error: undefined });
      try {
        await workspaceApi.recognize(draftProjectId, asset.assetId, { force: true });
        void pollRecognition(draftProjectId, asset.assetId, asset.id);
      } catch (e) {
        updateAsset(asset.id, {
          status: 'failed',
          error: asText((e as { message?: unknown })?.message ?? e),
        });
      }
    },
    [draftProjectId, pollRecognition, updateAsset, workspaceReady],
  );

  const toggleMaterial = useCallback(
    (sourceId: string) => {
      if (!sourceId) return;
      setSelectedMaterials(
        selectedMaterialIds.includes(sourceId)
          ? selectedMaterialIds.filter((x) => x !== sourceId)
          : [...selectedMaterialIds, sourceId],
      );
    },
    [selectedMaterialIds, setSelectedMaterials],
  );

  const uploadDubFile = useCallback(
    async (file: File) => {
      const wsInfo = await ensureDraftWorkspace();
      if (!wsInfo) {
        setDubError(t('harnessEntry.workspacePreparing'));
        return;
      }
      setDubUploading(true);
      setDubError('');
      setDubReceipt('');
      try {
        const res = await workspaceApi.upload(wsInfo.projectId, file);
        if (!aliveRef.current) return;
        const info = {
          assetId: String(res.asset_id || res.sha256 || res.rel_path || ''),
          relPath: String(res.rel_path || ''),
          saved: String(res.saved || ''),
          fileName: file.name,
        };
        setUploadedDub(info);
        setDubReceipt(t('harnessEntry.dubUploaded', { v0: file.name }));
      } catch (e) {
        if (!aliveRef.current) return;
        setDubError(asText((e as { message?: unknown })?.message ?? e));
      } finally {
        if (aliveRef.current) setDubUploading(false);
      }
    },
    [ensureDraftWorkspace, t],
  );

  // 稳定回调：Slot/PluginLayoutRenderer 依赖回调身份；内联箭头函数会导致重渲染循环
  const handleDubValues = useCallback(
    (vals: Record<string, unknown>) => {
      setDubValues(vals);
      const entry = Object.entries(vals).find(
        ([, v]) => typeof File !== 'undefined' && v instanceof File,
      ) as [string, File] | undefined;
      if (!entry) {
        if (dubFileRef.current) {
          dubFileRef.current = null;
          dubFileKeyRef.current = null;
          setUploadedDub(null);
          setDubReceipt('');
          setDubError('');
        }
        return;
      }
      const [key, file] = entry;
      if (dubFileRef.current === file) return;
      dubFileRef.current = file;
      dubFileKeyRef.current = key;
      void uploadDubFile(file);
    },
    [uploadDubFile],
  );

  const handleToggleTtsOverride = useCallback(() => {
    setTtsManualOverride((v) => !v);
  }, []);

  const handleStart = useCallback(async () => {
    const text = intakeText.trim();
    const uploadedAssets = assets.filter((a) => a.assetId && a.status !== 'uploading');
    if (!text && uploadedAssets.length === 0) {
      toast(t('harnessEntry.emptyInput'), 'error');
      return;
    }
    setStarting(true);
    try {
      const wsInfo = await ensureDraftWorkspace();
      if (!wsInfo) {
        toast(prepareError || t('harnessEntry.workspacePreparing'), 'error');
        return;
      }
      const targetProjectId = wsInfo.projectId;
      const st = useProjectStore.getState();
      const firstLine = text.split('\n')[0].trim().slice(0, 40);
      st.setProjectId(targetProjectId);
      st.setProjectName(firstLine || t('harnessEntry.draftName'));
      st.setPluginId(videoTypeId || 'knowledge_longform');
      st.setPersonaId('default');
      st.setWorkspaceRoot(wsInfo.root);
      st.setWorkspaceAutoIndex(true);
      st.setWorkspaceVisionIndex(true);
      st.setRequirementsTopic('');
      st.setRequirementsScript('');
      st.setRequirementsAudioDuration(0);
      st.setRequirementsIntakeText(text);
      st.setRequirementsSourceAssets(
        uploadedAssets.map((a) => ({
          asset_id: a.assetId,
          rel_path: a.relPath,
          kind: a.kind,
        })),
      );
      st.setMaterialSourceIds(selectedMaterialIds);
      st.setCreativePrompt('');
      st.setCreativeAvoid([]);

      // Harness 自动口播感知：检测到原声口播且用户未手动覆盖、未另行上传配音时，默认关闭 TTS
      const suppressTtsForSpeech =
        detectedSpeechNames.length > 0 && !ttsManualOverride && !uploadedDub;
      if (suppressTtsForSpeech) {
        st.setVoiceId(null);
        st.setAutoDub(false);
      } else {
        const voiceId = typeof dubValues.voice_id === 'string' ? dubValues.voice_id : '';
        st.setVoiceId(voiceId || null);
        if (typeof dubValues.auto_dub === 'boolean') st.setAutoDub(dubValues.auto_dub);
      }
      if (uploadedDub) {
        st.setAudioPath(uploadedDub.relPath || uploadedDub.saved);
        st.setAudioDurationSec(0);
      }

      await navigate({ to: '/editor/$projectId', params: { projectId: targetProjectId } });
      // 跳转成功后立即重置草稿并释放本地缩略图 ObjectURL
      useHarnessEntryStore.getState().resetHarnessEntry();
      dubFileRef.current = null;
      dubFileKeyRef.current = null;
      setUploadedDub(null);
      setDubReceipt('');
      setDubError('');
      setTtsManualOverride(false);
    } catch (e) {
      toast(asText((e as { message?: unknown })?.message ?? e), 'error');
    } finally {
      if (aliveRef.current) setStarting(false);
    }
  }, [
    assets,
    detectedSpeechNames.length,
    dubValues,
    ensureDraftWorkspace,
    intakeText,
    navigate,
    prepareError,
    selectedMaterialIds,
    t,
    ttsManualOverride,
    uploadedDub,
    videoTypeId,
  ]);

  const videoTypeOptions: TypeListItem[] =
    types.length > 0
      ? types
      : [
          {
            id: 'knowledge_longform',
            name: '知识区长片',
            description: '高密度信息输出与强逻辑拆解，配结构化章节、信息卡与 B-roll',
            builtin: true,
            tags: ['知识', '科学科普'],
            cover_url: '/api/type-maker/covers/knowledge_longform',
            sort_order: 10,
          },
        ];

  const canStart = Boolean(intakeText.trim()) || assets.some((a) => a.assetId && a.status !== 'uploading');

  return (
    <div className="h-full overflow-y-auto bg-surface text-on-surface">
      <div className="max-w-[1220px] mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-8">
        {/* 极轻量右上角次级导航（绝不喧宾夺主） */}
        <div className="flex items-center justify-end gap-3 text-[11px] text-on-surface-variant">
          <Link to="/voice" className="hover:text-on-surface transition-colors">
            {t('harnessEntry.goVoiceLibrary')}
          </Link>
          <span className="opacity-35" aria-hidden="true">·</span>
          <Link to="/types" className="hover:text-on-surface transition-colors">
            {t('harnessEntry.goTypeMaker')}
          </Link>
          <span className="opacity-35" aria-hidden="true">·</span>
          <Link to="/create-legacy" className="hover:text-on-surface transition-colors">
            {t('harnessEntry.goLegacyWizard')}
          </Link>
        </div>

        {/* 居中旗舰 Slogan Hero */}
        <header className="text-center space-y-2 pt-2">
          <h1
            data-testid="harness-hero-slogan"
            className="font-display text-[28px] sm:text-[34px] font-bold tracking-tight text-on-surface leading-tight"
          >
            {t('harnessEntry.slogan')}
          </h1>
          <p className="text-body-sm text-on-surface-variant max-w-xl mx-auto">
            {t('harnessEntry.heroSubtitle')}
          </p>
        </header>

        {prepareError && (
          <div className="max-w-[780px] mx-auto rounded-cw-md border border-error/40 bg-error/10 px-4 py-3 text-body-sm text-error">
            {t('harnessEntry.workspaceFailed', { v0: prepareError })}
          </div>
        )}

        {/* 中央一体化创作框（内嵌上传 / 素材库 / TTS 口播感知 / 发送） */}
        <div className="space-y-4">
          <HarnessComposer
            intakeText={intakeText}
            onIntakeTextChange={setIntakeText}
            onFiles={(f) => void handleFiles(f)}
            onStart={() => void handleStart()}
            uploading={uploading}
            preparing={preparing}
            starting={starting}
            canStart={canStart}
            materialSources={materialSources}
            selectedMaterialIds={selectedMaterialIds}
            onToggleMaterial={toggleMaterial}
            dubOptionSources={dubOptionSources}
            voicesCount={voices.length}
            selectedVoiceLabel={selectedVoiceLabel}
            uploadedDubName={uploadedDub?.fileName || ''}
            onDubValuesChange={handleDubValues}
            dubUploading={dubUploading}
            dubReceipt={dubReceipt}
            dubError={dubError}
            detectedSpeechNames={detectedSpeechNames}
            hasRecognizingAssets={hasRecognizingAssets}
            ttsManualOverride={ttsManualOverride}
            onToggleTtsOverride={handleToggleTtsOverride}
          />

          {/* 多模态识别回显区（有上传素材时优雅展开，与创作框同宽对齐） */}
          {assets.length > 0 && (
            <section
              data-testid="harness-recognition-list"
              className="w-full max-w-[780px] mx-auto space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
                <div className="flex items-center gap-2 flex-wrap text-[11px] text-on-surface-variant">
                  <span className="font-semibold text-on-surface">
                    {t('harnessEntry.recognitionSummary', { v0: assets.length })}
                  </span>
                  {readyCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                      {t('harnessEntry.recognitionReadyCount', { v0: readyCount })}
                    </span>
                  )}
                  {assets.length - readyCount > 0 && hasRecognizingAssets && (
                    <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                      {t('harnessEntry.recognitionPendingCount', { v0: assets.length - readyCount })}
                    </span>
                  )}
                  {detectedSpeechNames.length > 0 && !ttsManualOverride && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                      <Mic className="w-3 h-3" />
                      <span>{t('harnessEntry.speechDetectedSummary')}</span>
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] text-on-surface-variant/70">
                  <Sparkles className="w-3 h-3 text-primary" />
                  <span>SSE</span>
                </span>
              </div>

              <div className="space-y-2">
                {assets.map((asset) => (
                  <RecognitionCard
                    key={asset.id}
                    asset={asset}
                    onRemove={(id) => removeAsset(id)}
                    onRetry={(a) => void handleRetry(a)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>

        {/* 下方 4 列视频类型视觉卡片网格（封面 + 标题 + 描述 + Tag） */}
        <HarnessTypeGrid
          types={videoTypeOptions}
          selectedTypeId={videoTypeId}
          onSelect={setVideoType}
        />
      </div>
    </div>
  );
}
