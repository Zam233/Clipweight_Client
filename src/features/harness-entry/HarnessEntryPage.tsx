import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { assetApi, personaApi, projectApi, typeMakerApi, voiceApi, workspaceApi } from '@/services/api';
import type { TypeListItem } from '@/services/api/typeMaker';
import type { PersonaChipOption } from './HarnessComposer';
import { useProjectStore } from '@/stores/projectStore';
import { useHarnessEntryStore } from '@/stores/harnessEntryStore';
import { toast } from '@/stores/toastStore';
import { asText, textList } from '@/lib/render';
import { HarnessComposer } from './HarnessComposer';
import { HarnessTypeGrid } from './HarnessTypeGrid';
import { StagedAttachmentStrip } from './StagedAttachmentStrip';
import type { StagedHarnessFile, TtsPreference } from '@/types/harnessEntry';

const UPLOAD_CONCURRENCY = 3;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB

function fileLocalId(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function classifyFileKind(file: File): StagedHarnessFile['kind'] {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  if (file.type.startsWith('image/')) return 'image';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'm4a', 'flac', 'aac', 'ogg'].includes(ext)) return 'audio';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'].includes(ext)) return 'image';
  return 'other';
}

function createLocalPreviewUrl(file: File, kind: StagedHarnessFile['kind']): string | undefined {
  if (
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    (kind !== 'image' && kind !== 'video')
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

/**
 * Harness 化旗舰创作台（2026-12-16 真 Harness 重构）：
 * - 选文件 / 拖放 / 粘贴 / 选本地配音音频均仅在浏览器本地暂存，零后端副作用；
 * - 仅在点击「↑ 发送」后才创建项目与工作区、并发上传原始文件（auto_recognize=false），
 *   并跳转编辑器立即唤醒主 Agent 自主完成多模态识别与口播免配音裁决。
 */
export function HarnessEntryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const intakeText = useHarnessEntryStore((s) => s.intakeText);
  const setIntakeText = useHarnessEntryStore((s) => s.setIntakeText);
  const stagedFiles = useHarnessEntryStore((s) => s.stagedFiles);
  const addStagedFiles = useHarnessEntryStore((s) => s.addStagedFiles);
  const removeStagedFile = useHarnessEntryStore((s) => s.removeStagedFile);
  const selectedMaterialIds = useHarnessEntryStore((s) => s.selectedMaterialIds);
  const setSelectedMaterials = useHarnessEntryStore((s) => s.setSelectedMaterials);
  const videoTypeId = useHarnessEntryStore((s) => s.videoTypeId);
  const setVideoType = useHarnessEntryStore((s) => s.setVideoType);
  const personaId = useHarnessEntryStore((s) => s.personaId);
  const setPersonaId = useHarnessEntryStore((s) => s.setPersonaId);
  const ttsMode = useHarnessEntryStore((s) => s.ttsMode);
  const setTtsMode = useHarnessEntryStore((s) => s.setTtsMode);
  const stagedDubFile = useHarnessEntryStore((s) => s.stagedDubFile);
  const setStagedDubFile = useHarnessEntryStore((s) => s.setStagedDubFile);

  const [starting, setStarting] = useState(false);
  const [sendingLabel, setSendingLabel] = useState('');
  const [sendError, setSendError] = useState('');
  const [types, setTypes] = useState<TypeListItem[]>([]);
  const [personas, setPersonas] = useState<PersonaChipOption[]>([]);
  const [voices, setVoices] = useState<VoiceOptionItem[]>([]);
  const [materialSources, setMaterialSources] = useState<Array<{ id: string; name: string }>>([]);
  const [dubValues, setDubValues] = useState<Record<string, unknown>>({});

  const dubFileRef = useRef<File | null>(null);
  const aliveRef = useRef(true);
  // 若点发送后上传中途失败，缓存已建项目与已上传文件映射以便重试不重复建空项目
  const retryProjectRef = useRef<{ projectId: string; root: string } | null>(null);
  const uploadedMapRef = useRef<Map<string, Record<string, unknown>>>(new Map());

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // 加载视频类型、音色列表与素材库源（纯只读静态配置，不建项目）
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

    Promise.resolve(personaApi?.list?.())
      .then((ps) => {
        if (!cancelled && Array.isArray(ps)) {
          setPersonas(
            ps
              .filter((p) => Boolean(p && p.persona_id))
              .map((p) => ({
                persona_id: asText(p.persona_id),
                persona_name: asText(p.persona_name) || asText(p.persona_id),
                positioning: asText(p.positioning || p.bio || p.parameter?.identity?.positioning || ''),
              })),
          );
        }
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

  const selectedVoiceLabel = useMemo(() => {
    const vid = typeof dubValues.voice_id === 'string' ? dubValues.voice_id : '';
    if (!vid) return '';
    const hit = voices.find((v) => v.voice_id === vid);
    return hit ? asText(hit.voice_name) || vid : vid;
  }, [dubValues.voice_id, voices]);

  // 纯本地暂存文件（零后端请求）
  const handleFiles = useCallback(
    (files: FileList | File[] | null) => {
      if (!files) return;
      const list = Array.from(files).filter((f) => f && f.size >= 0);
      if (list.length === 0) return;
      const staged: StagedHarnessFile[] = [];
      for (const file of list) {
        if (file.size > MAX_UPLOAD_BYTES) {
          toast(t('harnessEntry.fileTooLarge', { v0: file.name }), 'error');
          continue;
        }
        const kind = classifyFileKind(file);
        staged.push({
          id: fileLocalId(file),
          file,
          fileName: file.name,
          kind,
          size: file.size,
          mimeType: file.type || '',
          previewUrl: createLocalPreviewUrl(file, kind),
        });
      }
      if (staged.length > 0) {
        addStagedFiles(staged);
        setSendError('');
      }
    },
    [addStagedFiles, t],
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

  // 稳定回调（不变量 #25）：选中本地配音音频仅暂存，点击发送时由宿主一并上传
  const handleDubValues = useCallback(
    (vals: Record<string, unknown>) => {
      setDubValues(vals);
      const entry = Object.entries(vals).find(
        ([, v]) => typeof File !== 'undefined' && v instanceof File,
      ) as [string, File] | undefined;
      if (!entry) {
        if (dubFileRef.current) {
          dubFileRef.current = null;
          setStagedDubFile(null);
        }
        return;
      }
      const [, file] = entry;
      if (dubFileRef.current === file) return;
      dubFileRef.current = file;
      setStagedDubFile(file);
    },
    [setStagedDubFile],
  );

  // 点击「↑ 发送」：原子建库 → 并发原始上传（auto_recognize=false）→ 跳转编辑器唤醒主 Agent
  const handleStart = useCallback(async () => {
    const text = intakeText.trim();
    if (!text && stagedFiles.length === 0) {
      toast(t('harnessEntry.emptyInput'), 'error');
      return;
    }
    const chosenType = types.find((item) => item.id === videoTypeId);
    if (chosenType && chosenType.plugins_ready === false) {
      const missing = textList(chosenType.missing_plugins);
      const disabled = textList(chosenType.disabled_plugins);
      const parts: string[] = [];
      if (missing.length > 0) parts.push(`需安装并启用插件: ${missing.join(', ')}`);
      if (disabled.length > 0) parts.push(`需启用插件: ${disabled.join(', ')}`);
      const msg = `使用视频类型「${asText(chosenType.name || chosenType.id)}」前${parts.join('；')}`;
      setSendError(msg);
      toast(msg, 'error');
      return;
    }
    setStarting(true);
    setSendError('');
    try {
      const firstLine = text.split('\n')[0]?.trim().slice(0, 40) || '';
      const fallbackName =
        stagedFiles[0]?.fileName?.replace(/\.[^.]+$/, '').slice(0, 32) || t('harnessEntry.draftName');
      const projectName = firstLine || fallbackName;

      // 1) 创建项目与工作区（auto_index=false, vision=false — 把识别完全交给主 Agent）
      let wsInfo = retryProjectRef.current;
      if (!wsInfo) {
        if (aliveRef.current) setSendingLabel(t('harnessEntry.sendingCreateWorkspace'));
        const project = await projectApi.create({ name: projectName, timeline: null });
        const ws = await workspaceApi.create({
          project_id: project.id,
          name: projectName,
          auto_index: false,
          vision: false,
        });
        wsInfo = { projectId: project.id, root: ws?.root || '' };
        retryProjectRef.current = wsInfo;
      }
      const targetProjectId = wsInfo.projectId;

      // 2) 并发原始上传暂存素材（autoIndex=false, autoRecognize=false）
      const uploadedAssets: Array<Record<string, unknown>> = [];
      if (stagedFiles.length > 0) {
        let completed = 0;
        const total = stagedFiles.length;
        if (aliveRef.current) {
          setSendingLabel(t('harnessEntry.sendingUploading', { v0: 0, v1: total }));
        }
        let cursor = 0;
        const workerCount = Math.min(UPLOAD_CONCURRENCY, total);
        const results = new Array<Record<string, unknown>>(total);

        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (cursor < total) {
              const idx = cursor++;
              const item = stagedFiles[idx];
              const cached = uploadedMapRef.current.get(item.id);
              if (cached) {
                results[idx] = cached;
                completed += 1;
                if (aliveRef.current) {
                  setSendingLabel(t('harnessEntry.sendingUploading', { v0: completed, v1: total }));
                }
                continue;
              }
              const res = await workspaceApi.upload(targetProjectId, item.file, {
                autoIndex: false,
                autoRecognize: false,
              });
              const record: Record<string, unknown> = {
                asset_id: String(res.asset_id || res.sha256 || res.rel_path || item.id),
                rel_path: String(res.rel_path || ''),
                file_name: item.fileName,
                kind: String(res.kind || item.kind),
                bytes: item.size,
                status: String(res.recognition?.status || 'unrecognized'),
              };
              uploadedMapRef.current.set(item.id, record);
              results[idx] = record;
              completed += 1;
              if (aliveRef.current) {
                setSendingLabel(t('harnessEntry.sendingUploading', { v0: completed, v1: total }));
              }
            }
          }),
        );
        uploadedAssets.push(...results.filter(Boolean));
      }

      // 3) 若用户在 create.dub 槽选了本地配音文件，此时由宿主一并上传（不变量 #25）
      let uploadedDubPath = '';
      if (stagedDubFile) {
        if (aliveRef.current) setSendingLabel(t('harnessEntry.sendingUploadingDub'));
        const dubRes = await workspaceApi.upload(targetProjectId, stagedDubFile, {
          autoIndex: false,
          autoRecognize: false,
        });
        uploadedDubPath = String(dubRes.rel_path || dubRes.saved || '');
      }

      if (aliveRef.current) setSendingLabel(t('harnessEntry.sendingWakingAgent'));

      const voiceId = typeof dubValues.voice_id === 'string' && dubValues.voice_id ? dubValues.voice_id : null;
      const autoDubPref = typeof dubValues.auto_dub === 'boolean' ? dubValues.auto_dub : true;
      const ttsPreference: TtsPreference = uploadedDubPath
        ? {
            mode: 'uploaded_dub',
            voice_id: voiceId,
            auto_dub: false,
            audio_path: uploadedDubPath,
          }
        : {
            mode: ttsMode,
            voice_id: voiceId,
            auto_dub: autoDubPref,
          };

      const st = useProjectStore.getState();
      st.setProjectId(targetProjectId);
      st.setProjectName(projectName);
      st.setPluginId(videoTypeId || 'knowledge_longform');
      st.setPersonaId(personaId || 'default');
      st.setWorkspaceRoot(wsInfo.root);
      st.setWorkspaceAutoIndex(false);
      st.setWorkspaceVisionIndex(false);
      st.setRequirementsTopic('');
      st.setRequirementsScript('');
      st.setRequirementsAudioDuration(0);
      st.setRequirementsIntakeText(text);
      st.setRequirementsSourceAssets(uploadedAssets);
      st.setRequirementsTtsPreference(ttsPreference);
      st.setRequirementsHarnessEntry(true);
      st.setMaterialSourceIds(selectedMaterialIds);
      st.setCreativePrompt('');
      st.setCreativeAvoid([]);
      st.setVoiceId(voiceId);
      st.setAutoDub(ttsPreference.auto_dub ?? true);
      if (uploadedDubPath) {
        st.setAudioPath(uploadedDubPath);
        st.setAudioDurationSec(0);
      }

      await navigate({ to: '/editor/$projectId', params: { projectId: targetProjectId } });

      // 跳转成功后清理本地草稿与 ObjectURL
      useHarnessEntryStore.getState().resetHarnessEntry();
      dubFileRef.current = null;
      retryProjectRef.current = null;
      uploadedMapRef.current.clear();
    } catch (e) {
      const msg = asText((e as { message?: unknown })?.message ?? e);
      if (aliveRef.current) setSendError(msg);
      toast(msg, 'error');
    } finally {
      if (aliveRef.current) {
        setStarting(false);
        setSendingLabel('');
      }
    }
  }, [
    dubValues,
    intakeText,
    navigate,
    personaId,
    selectedMaterialIds,
    stagedDubFile,
    stagedFiles,
    t,
    ttsMode,
    types,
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

  const canStart = Boolean(intakeText.trim()) || stagedFiles.length > 0;
  const selectedTypeObj = useMemo(
    () => videoTypeOptions.find((item) => item.id === videoTypeId),
    [videoTypeOptions, videoTypeId],
  );
  const selectedTypeUnready = selectedTypeObj?.plugins_ready === false;

  return (
    <div className="h-full overflow-y-auto bg-surface text-on-surface">
      <div className="max-w-[1220px] mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-8">
        {/* 极轻量右上角次级导航 */}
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

        {sendError && (
          <div className="max-w-[780px] mx-auto rounded-cw-md border border-error/40 bg-error/10 px-4 py-3 text-body-sm text-error">
            {t('harnessEntry.sendFailed', { v0: sendError })}
          </div>
        )}

        {selectedTypeUnready && selectedTypeObj && (
          <div
            data-testid="harness-type-plugin-warning"
            className="max-w-[780px] mx-auto rounded-cw-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              当前所选类型「{asText(selectedTypeObj.name || selectedTypeObj.id)}」依赖插件未就绪（
              {[
                ...(textList(selectedTypeObj.missing_plugins).length
                  ? [`未安装: ${textList(selectedTypeObj.missing_plugins).join(', ')}`]
                  : []),
                ...(textList(selectedTypeObj.disabled_plugins).length
                  ? [`未启用: ${textList(selectedTypeObj.disabled_plugins).join(', ')}`]
                  : []),
              ].join('；')}
              ），请先安装/启用后再开始创作。
            </span>
            <Link to="/settings/plugins" className="text-primary hover:underline font-medium shrink-0">
              前往插件管理 →
            </Link>
          </div>
        )}

        {/* 中央一体化创作框 + 本地暂存附件条 */}
        <div className="space-y-3.5">
          <HarnessComposer
            intakeText={intakeText}
            onIntakeTextChange={setIntakeText}
            onFiles={handleFiles}
            onStart={() => void handleStart()}
            starting={starting}
            sendingLabel={sendingLabel}
            canStart={canStart}
            materialSources={materialSources}
            selectedMaterialIds={selectedMaterialIds}
            onToggleMaterial={toggleMaterial}
            dubOptionSources={dubOptionSources}
            voicesCount={voices.length}
            selectedVoiceLabel={selectedVoiceLabel}
            stagedDubName={stagedDubFile?.name || ''}
            onDubValuesChange={handleDubValues}
            ttsMode={ttsMode}
            onTtsModeChange={setTtsMode}
            personas={personas}
            selectedPersonaId={personaId}
            onSelectPersona={setPersonaId}
          />

          <StagedAttachmentStrip
            files={stagedFiles}
            disabled={starting}
            onRemove={removeStagedFile}
          />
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
