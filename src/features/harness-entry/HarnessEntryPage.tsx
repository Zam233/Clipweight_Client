import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui';
import { Slot } from '@/features/plugins/Slot';
import { projectApi, typeMakerApi, workspaceApi } from '@/services/api';
import { useProjectStore } from '@/stores/projectStore';
import { useHarnessEntryStore } from '@/stores/harnessEntryStore';
import { toast } from '@/stores/toastStore';
import { asText } from '@/lib/render';
import { RecognitionCard } from './RecognitionCard';
import type { HarnessAsset } from '@/types/harnessEntry';

const POLL_INTERVAL_MS = 1200;
const POLL_MAX_ATTEMPTS = 120;

function fileLocalId(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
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
  const [dubValues, setDubValues] = useState<Record<string, unknown>>({});
  const [dubUploading, setDubUploading] = useState(false);
  const [dubReceipt, setDubReceipt] = useState('');
  const [dubError, setDubError] = useState('');
  const [uploadedDub, setUploadedDub] = useState<{
    assetId: string; relPath: string; saved: string; fileName: string;
  } | null>(null);
  const dubFileRef = useRef<File | null>(null);
  const dubFileKeyRef = useRef<string | null>(null);
  const projectIdRef = useRef('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    projectIdRef.current = draftProjectId;
  }, [draftProjectId]);

  // 进入入口：确保草稿项目 + 工作区存在（上传走 workspace materials）
  useEffect(() => {
    if (workspaceReady && draftProjectId) return;
    let cancelled = false;
    setPreparing(true);
    setPrepareError('');
    (async () => {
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
        if (cancelled) return;
        setDraftProject(project.id, ws?.root || '');
      } catch (e) {
        if (cancelled) return;
        setPrepareError(asText((e as { message?: unknown })?.message ?? e));
      } finally {
        if (!cancelled) setPreparing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 视频类型列表（失败时使用默认类型）
  useEffect(() => {
    let cancelled = false;
    typeMakerApi.list()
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
    return () => {
      cancelled = true;
    };
  }, []);

  const pollRecognition = useCallback(
    async (projectId: string, assetId: string, localId: string) => {
      for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt++) {
        if (!aliveRef.current) return;
        try {
          const rec = await workspaceApi.recognition(projectId, assetId);
          updateAsset(localId, {
            status: rec.status || 'pending',
            recognition: rec,
            error: rec.error ? asText(rec.error) : undefined,
          });
          if (['ready', 'partial', 'failed'].includes(String(rec.status))) return;
        } catch (e) {
          const status = (e as { response?: { status?: number } })?.response?.status;
          if (status !== 404) {
            updateAsset(localId, {
              status: 'failed',
              error: asText((e as { message?: unknown })?.message ?? e),
            });
            return;
          }
        }
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
      if (!aliveRef.current) return;
      updateAsset(localId, { status: 'failed', error: t('harnessEntry.recognitionTimeout') });
    },
    [t, updateAsset],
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
        updateAsset(localId, {
          assetId,
          relPath: String(res.rel_path || ''),
          kind: String(res.kind || ''),
          status: String(res.recognition?.status || 'pending'),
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

  const handleFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files) return;
      const list = Array.from(files).filter((f) => f && f.size >= 0);
      if (list.length === 0) return;
      if (!draftProjectId || !workspaceReady) {
        toast(prepareError || t('harnessEntry.workspacePreparing'), 'info');
        return;
      }
      setUploading(true);
      try {
        for (const file of list) {
          await uploadOne(draftProjectId, file);
        }
      } finally {
        if (aliveRef.current) setUploading(false);
      }
    },
    [draftProjectId, prepareError, setUploading, t, uploadOne, workspaceReady],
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
    (assetId: string) => {
      if (!assetId) return;
      setSelectedMaterials(
        selectedMaterialIds.includes(assetId)
          ? selectedMaterialIds.filter((x) => x !== assetId)
          : [...selectedMaterialIds, assetId],
      );
    },
    [selectedMaterialIds, setSelectedMaterials],
  );

  const uploadDubFile = useCallback(async (file: File) => {
    const pid = projectIdRef.current;
    if (!pid) {
      setDubError(t('harnessEntry.workspacePreparing'));
      return;
    }
    setDubUploading(true);
    setDubError('');
    setDubReceipt('');
    try {
      const res = await workspaceApi.upload(pid, file);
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
  }, [t]);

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
    if (!draftProjectId || !workspaceReady) {
      toast(prepareError || t('harnessEntry.workspacePreparing'), 'error');
      return;
    }
    const text = intakeText.trim();
    const uploadedAssets = assets.filter((a) => a.assetId && a.status !== 'uploading');
    if (!text && uploadedAssets.length === 0) {
      toast(t('harnessEntry.emptyInput'), 'error');
      return;
    }
    setStarting(true);
    try {
      const st = useProjectStore.getState();
      const firstLine = text.split('\n')[0].trim().slice(0, 40);
      st.setProjectId(draftProjectId);
      st.setProjectName(firstLine || t('harnessEntry.draftName'));
      st.setPluginId(videoTypeId || 'knowledge_longform');
      st.setPersonaId('default');
      st.setWorkspaceRoot(useHarnessEntryStore.getState().workspaceRoot);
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
      await navigate({ to: '/editor/$projectId', params: { projectId: draftProjectId } });
    } catch (e) {
      toast(asText((e as { message?: unknown })?.message ?? e), 'error');
    } finally {
      setStarting(false);
    }
  }, [
    assets,
    draftProjectId,
    dubValues,
    uploadedDub,
    intakeText,
    navigate,
    prepareError,
    selectedMaterialIds,
    t,
    videoTypeId,
    workspaceReady,
  ]);

  const uploadedAssets = assets.filter((a) => a.assetId);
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
              disabled={uploading || preparing || !workspaceReady}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? t('harnessEntry.uploading') : t('harnessEntry.addFiles')}
            </Button>
            <span className="text-caption text-on-surface-variant">{t('harnessEntry.uploadHint')}</span>
            {(preparing || (!workspaceReady && !prepareError)) && (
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
              {uploadedAssets.length === 0 ? (
                <p className="text-caption text-on-surface-variant/70">{t('harnessEntry.noMaterials')}</p>
              ) : (
                <div className="flex flex-wrap gap-2" data-testid="harness-material-picker">
                  {uploadedAssets.map((a) => (
                    <label key={a.id} className="flex items-center gap-1.5 text-caption cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedMaterialIds.includes(a.assetId)}
                        onChange={() => toggleMaterial(a.assetId)}
                      />
                      <span className="truncate max-w-[160px]">{a.fileName}</span>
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
                context={{ backendOnline: true }}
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
              disabled={starting || uploading || preparing || !workspaceReady}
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
