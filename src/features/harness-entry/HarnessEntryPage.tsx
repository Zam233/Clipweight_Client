import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { Slot } from '@/features/plugins/Slot';
import { assetApi, projectApi, typeMakerApi, voiceApi, workspaceApi } from '@/services/api';
import { useProjectStore } from '@/stores/projectStore';
import { useHarnessEntryStore } from '@/stores/harnessEntryStore';
import { toast } from '@/stores/toastStore';
import { asText } from '@/lib/render';
import { RecognitionCard } from './RecognitionCard';
import type { HarnessAsset } from '@/types/harnessEntry';

const POLL_INTERVAL_MS = 1500;
const POLL_MAX_ATTEMPTS = 96;
const UPLOAD_CONCURRENCY = 3;
const TERMINAL_RECOGNITION_STATUSES = new Set(['ready', 'partial', 'failed']);

function fileLocalId(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

interface VoiceOptionItem {
  voice_id: string;
  voice_name?: string;
  provider?: string;
}

/** Harness 化创作入口（#13）：主输入框复合内容 + 多模态上传识别回显 + 下置配置栏。 */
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
  const [types, setTypes] = useState<Array<{ id: string; name: string }>>([]);
  const [voices, setVoices] = useState<VoiceOptionItem[]>([]);
  const [materialSources, setMaterialSources] = useState<Array<{ id: string; name: string }>>([]);
  const [dubValues, setDubValues] = useState<Record<string, unknown>>({});
  const [dubUploading, setDubUploading] = useState(false);
  const [dubReceipt, setDubReceipt] = useState('');
  const [dubError, setDubError] = useState('');
  const [uploadedDub, setUploadedDub] = useState<{
    assetId: string; relPath: string; saved: string; fileName: string;
  } | null>(null);
  const dubFileRef = useRef<File | null>(null);
  const dubFileKeyRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const aliveRef = useRef(true);
  const ensureWorkspacePromiseRef = useRef<Promise<{ projectId: string; root: string } | null> | null>(null);
  const sseConnectedRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // 按需懒创建草稿项目与工作区：仅在真实上传素材/配音或点击「开始创作」时创建，
  // 杜绝用户仅浏览 /create 即在磁盘留下大量孤儿空项目；并发调用合并为单次创建。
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

  // 加载视频类型、音色列表（供 create.dub 插件 optionSources）与真实素材库源列表
  useEffect(() => {
    let cancelled = false;
    typeMakerApi.list?.()
      .then((rows) => {
        if (cancelled || !Array.isArray(rows)) return;
        const out = rows
          .filter((r) => !!r && typeof r === 'object')
          .map((r) => {
            const row = r as unknown as { id?: unknown; name?: unknown };
            return { id: asText(row.id), name: asText(row.name) || asText(row.id) };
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

  // 不变量 #25：为 create.dub 插件提供白名单 voices 动态选项源，避免音色下拉框出现「暂无可用选项」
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

  // 轮询兜底：仅在 SSE 不可用或尚未推送终态时工作，一旦卡片已被 SSE 推至终态立即停止
  const pollRecognition = useCallback(
    async (projectId: string, assetId: string, localId: string) => {
      for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt++) {
        if (!aliveRef.current) return;
        const cur = useHarnessEntryStore.getState().assets.find((a) => a.id === localId);
        if (!cur || TERMINAL_RECOGNITION_STATUSES.has(String(cur.status))) return;
        // 首次立即拉一次状态；后续若 SSE 已连通则降低轮询频率仅作兜底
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

  // 多文件受限并发上传（UPLOAD_CONCURRENCY = 3），替代原先串行阻塞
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

  const uploadDubFile = useCallback(async (file: File) => {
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
  }, [ensureDraftWorkspace, t]);

  // 稳定回调：Slot/PluginLayoutRenderer 依赖回调身份；内联箭头函数会导致重渲染循环
  const handleDubValues = useCallback((vals: Record<string, unknown>) => {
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
  }, [uploadDubFile]);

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
      const voiceId = typeof dubValues.voice_id === 'string' ? dubValues.voice_id : '';
      st.setVoiceId(voiceId || null);
      if (typeof dubValues.auto_dub === 'boolean') st.setAutoDub(dubValues.auto_dub);
      if (uploadedDub) {
        st.setAudioPath(uploadedDub.relPath || uploadedDub.saved);
        st.setAudioDurationSec(0);
      }
      await navigate({ to: '/editor/$projectId', params: { projectId: targetProjectId } });
      // 跳转成功后立即重置草稿，确保再次进入 /create 开启全新项目而不污染旧工作区
      useHarnessEntryStore.getState().resetHarnessEntry();
      dubFileRef.current = null;
      dubFileKeyRef.current = null;
      setUploadedDub(null);
      setDubReceipt('');
      setDubError('');
    } catch (e) {
      toast(asText((e as { message?: unknown })?.message ?? e), 'error');
    } finally {
      if (aliveRef.current) setStarting(false);
    }
  }, [
    assets,
    dubValues,
    ensureDraftWorkspace,
    intakeText,
    navigate,
    prepareError,
    selectedMaterialIds,
    t,
    uploadedDub,
    videoTypeId,
  ]);

  const videoTypeOptions = types.length > 0
    ? types
    : [{ id: 'knowledge_longform', name: 'knowledge_longform' }];

  return (
    <div className="h-full overflow-y-auto bg-surface text-on-surface">
      <div className="max-w-[980px] mx-auto px-6 py-8 space-y-5">
        <header className="space-y-1.5">
          <h1 className="text-[26px] font-bold tracking-tight">{t('harnessEntry.title')}</h1>
          <p className="text-body-sm text-on-surface-variant">{t('harnessEntry.subtitle')}</p>
        </header>

        {prepareError && (
          <div className="rounded-cw-md border border-error/40 bg-error/10 px-4 py-3 text-body-sm text-error">
            {t('harnessEntry.workspaceFailed', { v0: prepareError })}
          </div>
        )}

        {/* 主输入框复合内容 */}
        <section
          data-testid="harness-composer"
          className="rounded-cw-lg border border-outline-variant/30 bg-surface-container/70 p-4 space-y-3"
        >
          <textarea
            data-testid="harness-intake-text"
            value={intakeText}
            onChange={(e) => setIntakeText(e.target.value)}
            placeholder={t('harnessEntry.placeholder')}
            rows={4}
            className="w-full resize-y rounded-cw-md bg-surface border border-outline-variant/35 px-3.5 py-3 text-body-sm text-on-surface outline-none focus:border-primary"
          />
          <div className="flex items-center gap-2 flex-wrap">
            <input
              ref={fileInputRef}
              data-testid="harness-file-input"
              type="file"
              multiple
              accept="video/*,audio/*,image/*"
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={uploading || preparing}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? t('harnessEntry.uploading') : t('harnessEntry.addFiles')}
            </Button>
            <span className="text-caption text-on-surface-variant">{t('harnessEntry.uploadHint')}</span>
            {preparing && (
              <span className="text-caption text-on-surface-variant">
                {t('harnessEntry.workspacePreparing')}
              </span>
            )}
          </div>
        </section>

        {/* 识别回显区 */}
        {assets.length > 0 && (
          <section className="space-y-3" data-testid="harness-recognition-list">
            {assets.map((asset) => (
              <RecognitionCard
                key={asset.id}
                asset={asset}
                onRemove={(id) => removeAsset(id)}
                onRetry={(a) => void handleRetry(a)}
              />
            ))}
          </section>
        )}

        {/* 下置核心配置栏 */}
        <section
          data-testid="harness-config-bar"
          className="rounded-cw-lg border border-outline-variant/30 bg-surface-container/70 p-4 space-y-3"
        >
          <div className="grid gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <label className="text-label-sm text-on-surface-variant block">
                {t('harnessEntry.materialsLabel')}
              </label>
              {materialSources.length === 0 ? (
                <p className="text-caption text-on-surface-variant/70">{t('harnessEntry.noMaterials')}</p>
              ) : (
                <div className="flex flex-wrap gap-2" data-testid="harness-material-picker">
                  {materialSources.map((src) => (
                    <label key={src.id} className="flex items-center gap-1.5 text-caption cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedMaterialIds.includes(src.id)}
                        onChange={() => toggleMaterial(src.id)}
                      />
                      <span className="truncate max-w-[160px]">{src.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <label className="text-label-sm text-on-surface-variant block" htmlFor="harness-video-type">
                {t('harnessEntry.videoTypeLabel')}
              </label>
              <select
                id="harness-video-type"
                data-testid="harness-video-type"
                value={videoTypeId}
                onChange={(e) => setVideoType(e.target.value)}
                className="w-full rounded-cw-sm bg-surface border border-outline-variant/35 px-2 py-1.5 text-body-sm"
              >
                {videoTypeOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <span className="text-label-sm text-on-surface-variant block">
                {t('harnessEntry.ttsLabel')}
              </span>
              <Slot
                name="create.dub"
                context={{ backendOnline: true, hasTimeline: false }}
                optionSources={dubOptionSources}
                fallback={<p className="text-caption text-on-surface-variant/70">{t('harnessEntry.ttsFallback')}</p>}
                onValuesChange={handleDubValues}
              />
              {(dubUploading || dubReceipt || dubError) && (
                <p
                  data-testid="harness-dub-receipt"
                  className={`text-caption ${dubError ? 'text-error' : 'text-on-surface-variant'}`}
                >
                  {dubUploading
                    ? t('harnessEntry.dubUploading')
                    : dubError
                      ? t('harnessEntry.dubUploadFailed', { v0: dubError })
                      : dubReceipt}
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              data-testid="harness-start"
              disabled={starting || uploading || preparing}
              onClick={() => void handleStart()}
            >
              {starting ? t('harnessEntry.starting') : t('harnessEntry.startCreate')}
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
