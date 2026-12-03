import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { LayoutTemplate, RotateCcw } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import {
  useCreationDraftStore,
  DEFAULT_CATEGORY_PLUGIN_ID,
} from '@/stores/creationDraftStore';
import { clearRequirementsDraft } from '@/stores/agentStore';
import { usePluginSlots } from '@/features/plugins/usePluginSlots';
import { usableContributions } from '@/features/plugins/slots';
import {
  useBackendHealthDetail,
  buildHealthComponents,
} from './useBackendHealth';
import {
  assetApi, healthApi, personaApi, pipelineApi, projectApi,
  typeMakerApi, voiceApi, workspaceApi,
} from '@/services/api';
import type { VoiceRecord } from '@/types/voice';
import { Button } from '@/components/ui';
import { TemplateGallery } from '@/components/shared/TemplateGallery';
import { ChatForgeDrawer } from '@/features/chatforge/ChatForgeDrawer';
import { CreativePromptField } from '@/features/creation/CreativePromptField';
import { ScriptStep, type ScriptPrediction } from '@/features/creation/ScriptStep';
import { StyleStep, type PersonaOption, type CategoryPluginOption } from '@/features/creation/StyleStep';
import { DubStep } from '@/features/creation/DubStep';
import {
  AdvancedOptionsAccordion,
  type MaterialSourceOpt,
  type WorkspaceRootChoice,
} from '@/features/creation/AdvancedOptionsAccordion';
import { LaunchpadSidebar } from '@/features/creation/LaunchpadSidebar';
import { detectAudioDuration, splitScriptToCaptions } from '@/features/creation/splitScript';
import { uid } from '@/lib/utils';
import { asText } from '@/lib/render';
import { toast } from '@/stores/toastStore';

const PLUGIN_PALETTE = ['#4F8CFF', '#FF6B6B', '#A855F7', '#34D399', '#FBBF24', '#F59E0B'];

/**
 * CreatePage — `/create` 独立创作工作台（M2 · PRD §4.4）。
 *
 * - 左栏：4 步渐进核心表单 + 折叠高级选项；
 * - 右栏：Sticky Launchpad（首屏可见启动按钮、实时摘要、引擎就绪度、折叠工作流）；
 * - 全部状态托管在 `useCreationDraftStore`，切去音色库/人格页/设置页再回来零丢失。
 */
export function CreatePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const healthState = useBackendHealthDetail();
  const backend = healthState.status;
  const healthComponents = useMemo(
    () => buildHealthComponents(healthState.detail),
    [healthState.detail],
  );

  // 跨页持久创作草稿
  const draft = useCreationDraftStore();

  // 远端目录数据（每次进入静默刷新，确保新建人格/克隆音色后立即可见）
  const [personas, setPersonas] = useState<PersonaOption[]>([]);
  const [plugins, setPlugins] = useState<CategoryPluginOption[]>([]);
  const [typesLoading, setTypesLoading] = useState(true);
  const [voices, setVoices] = useState<VoiceRecord[]>([]);
  const [materialSources, setMaterialSources] = useState<MaterialSourceOpt[]>([]);
  const [wsRootChoices, setWsRootChoices] = useState<WorkspaceRootChoice[]>([]);

  // 瞬态交互状态
  const [chatOpen, setChatOpen] = useState(false);
  const [templateGalleryOpen, setTemplateGalleryOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [launchErr, setLaunchErr] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [topicIdeas, setTopicIdeas] = useState<Array<{ title: string; reason: string }>>([]);
  const [topicSuggestErr, setTopicSuggestErr] = useState<string | null>(null);
  const [prediction, setPrediction] = useState<ScriptPrediction | null>(null);
  const predictionGenRef = useRef(0);
  const audioInputRef = useRef<HTMLInputElement>(null);

  // 编排路径派生：有上传配音或（自动配音 + 已选音色）→ voiceover，否则 visual
  const mode: 'voiceover' | 'visual' = useMemo(() => {
    const canTts = draft.autoDubPref && Boolean(draft.voicePick);
    return draft.audio || canTts ? 'voiceover' : 'visual';
  }, [draft.audio, draft.autoDubPref, draft.voicePick]);

  const loadTypes = useCallback(async () => {
    setTypesLoading(true);
    try {
      const data = await typeMakerApi.list();
      if (Array.isArray(data) && data.length > 0) {
        setPlugins(
          data.map((item: { id: string; name: string; description?: string }, i: number) => ({
            id: item.id,
            name: item.name || item.id,
            desc: item.description || '',
            color: PLUGIN_PALETTE[i % PLUGIN_PALETTE.length],
          })),
        );
      }
    } catch {
      /* offline */
    } finally {
      setTypesLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void loadTypes();

    personaApi.list()
      .then((ps) => {
        if (alive && Array.isArray(ps)) {
          setPersonas(ps.map((p) => ({
            id: p.persona_id,
            name: p.persona_name,
            tone: asText(p.parameter?.identity?.tone) || i18nT('shortcuts.catGeneral'),
          })));
        }
      })
      .catch(() => {});

    voiceApi.list()
      .then((vs) => { if (alive && Array.isArray(vs)) setVoices(vs); })
      .catch(() => {});

    assetApi.listSources()
      .then((srcs) => { if (alive && Array.isArray(srcs)) setMaterialSources(srcs); })
      .catch(() => {});

    workspaceApi.roots()
      .then((res) => {
        if (!alive) return;
        const items = res?.roots ?? [];
        setWsRootChoices(items);
        const preferred = items.find((r) => r.default && r.writable) ?? items.find((r) => r.writable);
        if (preferred && !useCreationDraftStore.getState().wsRootChoice) {
          useCreationDraftStore.getState().setWsRootChoice(preferred.path);
        }
      })
      .catch(() => {});

    return () => { alive = false; };
  }, [loadTypes]);

  // F-03：防抖调用 predict-script（800ms），带代际号防过期响应覆写
  useEffect(() => {
    const gen = ++predictionGenRef.current;
    const forScript = draft.script.trim();
    if (backend !== 'online' || forScript.length < 50) {
      setPrediction(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await pipelineApi.predictScript(forScript);
        if (gen !== predictionGenRef.current) return;
        if (useCreationDraftStore.getState().script.trim() !== forScript) return;
        if (res && typeof res === 'object') setPrediction(res as ScriptPrediction);
      } catch (e) {
        console.warn('[CreatePage] predictScript failed:', e);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [draft.script, backend]);

  // 裁定 C：create.dub 插件插槽（P11：用 usableContributions 过滤 visibleWhen 与有效布局，避免无内容贡献隐藏内置配音控件）
  const dubSlotContribs = usePluginSlots('create.dub');
  const visibleDubSlots = useMemo(
    () =>
      usableContributions(
        dubSlotContribs,
        { mode, hasTimeline: false },
        (c) => Boolean(c.layout || ((c.payload as { bundle?: unknown } | undefined)?.bundle === true && c.owner)),
      ),
    [dubSlotContribs, mode],
  );
  const [pluginDub, setPluginDub] = useState<Record<string, unknown>>({});
  const dubOptionSources = useMemo(
    () => ({
      voices: voices.map((v) => ({
        value: v.voice_id,
        label: `${asText(v.voice_name)}（${asText(v.provider)}）`,
      })),
    }),
    [voices],
  );

  // 稳定回调引用防止 PluginLayoutRenderer 重渲染循环
  const handlePluginDubChange = useCallback((vals: Record<string, unknown>) => {
    setPluginDub(vals);
  }, []);

  useEffect(() => {
    const vid = typeof pluginDub.voice_id === 'string' ? pluginDub.voice_id : '';
    const auto = typeof pluginDub.auto_dub === 'boolean' ? pluginDub.auto_dub : undefined;
    if (vid) {
      useCreationDraftStore.getState().setVoicePick(vid);
      useProjectStore.getState().setVoiceId(vid || null);
    }
    if (auto !== undefined) {
      useCreationDraftStore.getState().setAutoDubPref(auto);
      useProjectStore.getState().setAutoDub(auto);
    }
  }, [pluginDub]);

  const pickAudio = useCallback(async (file: File) => {
    setUploading(true);
    setUploadErr(null);
    setUploadNote(null);
    try {
      const clientDuration = await detectAudioDuration(file);
      const res = await assetApi.upload(file);
      const path = res.file_path ?? res.path ?? '';
      const duration = clientDuration || res.duration_sec || 0;
      useCreationDraftStore.getState().setAudio({ path, name: res.filename ?? file.name, duration });
      if (res.deduplicated) setUploadNote(t('create.uploadDeduplicated'));
    } catch (e) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
        ?? (e instanceof Error ? e.message : t('create.uploadFailed'));
      setUploadErr(detail);
    } finally {
      setUploading(false);
    }
  }, [t]);

  // 裁定 C：宿主接管插件 `file` 控件回传的 File 对象（同一对象去重），并双向同步清除操作（P11）
  const pluginPickedFileRef = useRef<File | null>(null);
  const pluginFileKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const fileEntry = Object.entries(pluginDub).find(
      ([, v]) => typeof File !== 'undefined' && v instanceof File,
    ) as [string, File] | undefined;
    if (fileEntry) {
      const [key, picked] = fileEntry;
      pluginFileKeyRef.current = key;
      if (pluginPickedFileRef.current === picked) return;
      pluginPickedFileRef.current = picked;
      void pickAudio(picked);
      return;
    }
    if (pluginFileKeyRef.current && pluginDub[pluginFileKeyRef.current] === null && pluginPickedFileRef.current) {
      pluginPickedFileRef.current = null;
      useCreationDraftStore.getState().setAudio(null);
      setUploadNote(null);
    }
  }, [pluginDub, pickAudio]);

  const captions = useMemo(
    () => splitScriptToCaptions(draft.script, draft.splitMode),
    [draft.script, draft.splitMode],
  );

  const captionTimes = useMemo(() => {
    const weights = captions.map((c) => Math.max(1, c.length));
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    const dur = draft.audio?.duration || 0;
    let acc = 0;
    return weights.map((w) => {
      const start = dur ? (acc / total) * dur : 0;
      acc += w;
      return { start, end: dur ? (acc / total) * dur : 0 };
    });
  }, [captions, draft.audio?.duration]);

  const estDuration = useMemo(() => {
    if (draft.audio?.duration) return draft.audio.duration;
    if (draft.durationOverride && draft.durationOverride > 0) {
      return Math.max(30, Math.min(1800, Math.round(draft.durationOverride)));
    }
    if (draft.script.trim()) return Math.max(30, Math.min(1800, draft.script.trim().length / 5));
    return 60;
  }, [draft.audio, draft.script, draft.durationOverride]);

  const stepDone = {
    script: Boolean(draft.topic.trim() || draft.script.trim()),
    style: Boolean(draft.personaId) || (Boolean(draft.pluginId) && draft.pluginId !== DEFAULT_CATEGORY_PLUGIN_ID),
    dub: mode === 'visual'
      ? true
      : (Object.keys(pluginDub).length > 0
          ? Boolean(pluginDub.voice_id) || Boolean(pluginDub.auto_dub) || Boolean(draft.audio)
          : Boolean(draft.audio) || Boolean(draft.voicePick)),
  };

  // F-09：一键填入预判（同步覆盖类型与估算时长）
  const applyPrediction = () => {
    if (!prediction) return;
    const wanted = (prediction.video_type ?? '').trim().toLowerCase();
    if (wanted) {
      const byList = plugins.find(
        (p) => String(p.name ?? '').toLowerCase() === wanted || String(p.id).toLowerCase() === wanted,
      );
      if (byList) {
        draft.setPluginId(byList.id);
      } else {
        const mapping: Record<string, string> = {
          knowledge: 'knowledge_longform',
          知识: 'knowledge_longform',
          long: 'knowledge_longform',
          fastcut: 'kichiku_fastcut',
          鬼畜: 'kichiku_fastcut',
          review: 'digital_review',
          评测: 'digital_review',
          vlog: 'vlog_daily',
        };
        const byName = plugins.find(
          (p) => wanted.includes(String(p.name ?? '').toLowerCase())
            || String(p.name ?? '').toLowerCase().includes(wanted),
        );
        if (byName) draft.setPluginId(byName.id);
        else {
          for (const [key, pid] of Object.entries(mapping)) {
            if (wanted.includes(key)) { draft.setPluginId(pid); break; }
          }
        }
      }
    }
    const est = prediction.estimated_duration_sec;
    if (!draft.audio?.duration && typeof est === 'number' && Number.isFinite(est) && est > 0) {
      draft.setDurationOverride(est);
    }
    setPrediction(null);
  };

  const suggestTopics = async () => {
    setSuggesting(true);
    setTopicSuggestErr(null);
    try {
      const res = await pipelineApi.topicSuggest({ category: draft.pluginId, count: 5 });
      if (!res.topics.length) {
        setTopicSuggestErr(t('create.topicSuggestEmpty'));
        setTopicIdeas([]);
      } else {
        setTopicIdeas(res.topics);
      }
    } catch (e) {
      const detail = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail
        ?? (e instanceof Error ? e.message : t('create.topicSuggestFailed'));
      setTopicSuggestErr(detail);
      setTopicIdeas([]);
    } finally {
      setSuggesting(false);
    }
  };

  const launch = async () => {
    if (!draft.topic.trim() && !draft.script.trim()) {
      setLaunchErr(t('create.errNoInput'));
      return;
    }
    setLaunching(true);
    setLaunchErr(null);
    const st = useProjectStore.getState();
    st.setProjectName(draft.topic.trim() || i18nT('create.k_060f1435'));
    st.setPersonaId(draft.personaId || 'default');
    st.setPluginId(draft.pluginId);
    st.setRequirementsTopic(draft.topic.trim());
    st.setRequirementsScript(draft.script.trim());
    st.setRequirementsAudioDuration(estDuration);
    st.setScriptText(draft.script.trim());
    st.setVideoMode(mode);
    st.setCreativePrompt(draft.creativePrompt.trim());
    st.setCreativeAvoid(draft.creativeAvoid);
    st.setSplitMode(draft.splitMode);
    st.setAudioPath(draft.audio?.path || '');
    st.setAudioDurationSec(draft.audio?.duration || 0);
    st.setMaterialSourceIds(draft.selectedSources);
    st.setWorkspaceAutoIndex(draft.wsAutoIndex);
    st.setWorkspaceVisionIndex(draft.wsVision);
    st.setWorkspaceRoot('');
    st.setDryRun(draft.dryRun);
    st.setShotFloorPolicy(draft.shotFloorPolicy);
    st.setShotCapPolicy(draft.shotCapPolicy);
    st.setCutOnBeat(draft.cutOnBeat);
    st.setBeatBpm(draft.beatBpm);

    // F-01：以当前表单状态为准，仅当表单为空时回填 localStorage 旧偏好
    const formVoiceId = useProjectStore.getState().voiceId || draft.voicePick || '';
    if (formVoiceId) {
      st.setVoiceId(formVoiceId);
      st.setAutoDub(draft.autoDubPref);
    } else {
      try {
        const prefs = JSON.parse(localStorage.getItem('clipwright_voice_prefs') || '{}');
        if (prefs.voiceId) st.setVoiceId(prefs.voiceId);
        if (typeof prefs.autoDub === 'boolean') st.setAutoDub(prefs.autoDub);
      } catch (e) {
        console.warn('[CreatePage] 本地偏好读取失败:', e);
      }
    }

    if (backend === 'online' || backend === 'checking') {
      let online = backend === 'online';
      if (!online) {
        try { await healthApi.check(); online = true; } catch { online = false; }
      }
      if (online) {
        try {
          const project = await projectApi.create({
            name: draft.topic.trim() || i18nT('create.k_060f1435'),
            timeline: null,
            persona_id: draft.personaId || undefined,
            plugin_id: draft.pluginId || undefined,
          });
          st.setProjectId(project.id);
          try {
            const ws = await workspaceApi.create({
              project_id: project.id,
              name: draft.topic.trim() || project.id,
              auto_index: draft.wsAutoIndex,
              vision: draft.wsVision,
              ...(draft.wsRootChoice ? { root: draft.wsRootChoice } : {}),
            });
            if (ws?.root) {
              draft.setWsRoot(ws.root);
              st.setWorkspaceRoot(ws.root);
            }
          } catch (e) {
            console.warn('[CreatePage] 工作区创建失败（不阻断启动）:', e);
            const d = (e as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
            toast(
              t('create.warnWorkspaceInit', { detail: typeof d === 'string' && d ? `：${d}` : '' }),
              'error',
            );
          }
          clearRequirementsDraft();
          draft.resetDraft();
          void navigate({ to: '/editor/$projectId', params: { projectId: project.id } });
          return;
        } catch (e) {
          const anyE = e as { response?: { data?: { detail?: string } }; code?: string };
          const isNetwork = anyE?.code === 'ERR_NETWORK' || anyE?.code === 'ECONNABORTED';
          if (!isNetwork) {
            const detail = anyE?.response?.data?.detail;
            toast(
              t('create.errCreateProject', { detail: typeof detail === 'string' && detail ? detail : t('create.errRetryLater') }),
              'error',
            );
            setLaunching(false);
            return;
          }
        }
      }
    }

    if (!useSettingsStore.getState().allowDemoFallback) {
      toast(t('create.errOfflineBlocked'), 'error');
      setLaunching(false);
      return;
    }
    const localId = uid('proj');
    st.setProjectId(localId);
    clearRequirementsDraft();
    draft.resetDraft();
    void navigate({ to: '/editor/$projectId', params: { projectId: localId } });
  };

  const openBlank = async () => {
    setLaunching(true);
    const st = useProjectStore.getState();
    st.setProjectName(i18nT('create.k_060f1435'));
    if (backend === 'online' || backend === 'checking') {
      let online = backend === 'online';
      if (!online) {
        try { await healthApi.check(); online = true; } catch { online = false; }
      }
      if (online) {
        try {
          const project = await projectApi.create({ name: i18nT('create.k_060f1435'), timeline: null });
          st.setProjectId(project.id);
          void navigate({ to: '/editor/$projectId', params: { projectId: project.id } });
          return;
        } catch (e) {
          const anyE = e as { response?: { data?: { detail?: string } }; code?: string };
          const isNetwork = anyE?.code === 'ERR_NETWORK' || anyE?.code === 'ECONNABORTED';
          if (!isNetwork) {
            const detail = anyE?.response?.data?.detail;
            useProjectStore.setState({
              requirementsTopic: '', requirementsScript: '', requirementsAudioDuration: 0,
            });
            toast(
              t('home.blankCreateFailed', { detail: typeof detail === 'string' && detail ? detail : t('create.errRetryLater') }),
              'error',
            );
            setLaunching(false);
            return;
          }
        }
      }
    }
    if (!useSettingsStore.getState().allowDemoFallback) {
      toast(t('home.offlineBlankBlocked'), 'error');
      setLaunching(false);
      return;
    }
    const localId = uid('proj');
    st.setProjectId(localId);
    useProjectStore.setState({
      requirementsTopic: '', requirementsScript: '', requirementsAudioDuration: 0,
    });
    void navigate({ to: '/editor/$projectId', params: { projectId: localId } });
  };

  const dubSummary = mode !== 'voiceover'
    ? t('create.summaryDubVisual')
    : draft.audio
      ? t('create.summaryDubUploaded')
      : draft.voicePick
        ? t('create.summaryDubAuto', {
            voice: voices.find((v) => v.voice_id === draft.voicePick)?.voice_name ?? draft.voicePick,
          })
        : t('create.summaryDubNone');

  const typeSummary = draft.pluginId && draft.pluginId !== DEFAULT_CATEGORY_PLUGIN_ID
    ? (plugins.find((p) => p.id === draft.pluginId)?.name ?? draft.pluginId)
    : plugins.length === 0
      ? t('create.summaryTypeFailed')
      : t('create.summaryTypeDefault', {
          name: plugins.find((p) => p.id === draft.pluginId)?.name ?? t('create.summaryDefaultTypeName'),
        });

  const handleResetDraft = () => {
    if (!draft.hasDraft()) return;
    if (window.confirm(t('create.resetDraftConfirm'))) {
      draft.resetDraft();
      setPrediction(null);
      setTopicIdeas([]);
      setUploadNote(null);
      setUploadErr(null);
      setLaunchErr(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-surface text-on-surface">
      <div className="max-w-[1260px] mx-auto px-6 lg:px-8 py-6 space-y-6">
        {/* 紧凑页头（去重复 Hero） */}
        <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-outline-variant/20">
          <div>
            <h1 className="text-headline font-bold text-on-surface tracking-tight">
              {t('create.title')}
            </h1>
            <p className="text-body-sm text-on-surface-variant mt-0.5">
              {t('create.subtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setTemplateGalleryOpen(true)}>
              <LayoutTemplate className="w-3.5 h-3.5" />
              {t('create.fromTemplate')}
            </Button>
            {draft.hasDraft() && (
              <Button size="sm" variant="ghost" onClick={handleResetDraft} className="text-on-surface-variant hover:text-error">
                <RotateCcw className="w-3.5 h-3.5" />
                {t('create.resetDraft')}
              </Button>
            )}
          </div>
        </header>

        {/* 双栏：左渐进式表单（7/12） + 右 Sticky Launchpad（5/12） */}
        <div className="grid grid-cols-12 gap-6 items-start pb-8">
          <div className="col-span-12 lg:col-span-7 xl:col-span-8 space-y-5">
            <ScriptStep
              topic={draft.topic}
              script={draft.script}
              estDuration={estDuration}
              done={stepDone.script}
              suggesting={suggesting}
              topicIdeas={topicIdeas}
              topicSuggestErr={topicSuggestErr}
              prediction={prediction}
              onTopicChange={draft.setTopic}
              onScriptChange={draft.setScript}
              onSuggestTopics={() => void suggestTopics()}
              onPickTopicIdea={(title) => { draft.setTopic(title); setTopicIdeas([]); }}
              onApplyPrediction={applyPrediction}
            />

            <StyleStep
              personas={personas}
              plugins={plugins}
              personaId={draft.personaId}
              pluginId={draft.pluginId}
              done={stepDone.style}
              typesLoading={typesLoading}
              onSelectPersona={draft.setPersonaId}
              onCreatePersona={() => void navigate({ to: '/persona/forge' })}
              onSelectPlugin={draft.setPluginId}
              onRetryTypes={() => void loadTypes()}
            />

            <DubStep
              mode={mode}
              done={stepDone.dub}
              audio={draft.audio}
              uploading={uploading}
              uploadErr={uploadErr}
              uploadNote={uploadNote}
              voices={voices}
              voicePick={draft.voicePick}
              autoDubPref={draft.autoDubPref}
              cutOnBeat={draft.cutOnBeat}
              beatBpm={draft.beatBpm}
              splitMode={draft.splitMode}
              captions={captions}
              captionTimes={captionTimes}
              hasDubPluginSlot={visibleDubSlots.length > 0}
              dubOptionSources={dubOptionSources}
              audioInputRef={audioInputRef}
              onPluginDubChange={handlePluginDubChange}
              onVoicePickChange={(vid) => {
                draft.setVoicePick(vid);
                const st = useProjectStore.getState();
                st.setVoiceId(vid || null);
                st.setAutoDub(draft.autoDubPref);
                try {
                  localStorage.setItem('clipwright_voice_prefs', JSON.stringify({ voiceId: vid || null, autoDub: draft.autoDubPref }));
                } catch { /* ignore */ }
              }}
              onAutoDubChange={(checked) => {
                draft.setAutoDubPref(checked);
                useProjectStore.getState().setAutoDub(checked);
                try {
                  const prefs = JSON.parse(localStorage.getItem('clipwright_voice_prefs') || '{}');
                  localStorage.setItem('clipwright_voice_prefs', JSON.stringify({ voiceId: prefs.voiceId ?? null, autoDub: checked }));
                } catch { /* ignore */ }
              }}
              onCutOnBeatChange={(checked) => {
                draft.setCutOnBeat(checked);
                useProjectStore.getState().setCutOnBeat(checked);
              }}
              onBeatBpmChange={(bpm) => {
                draft.setBeatBpm(bpm);
                useProjectStore.getState().setBeatBpm(bpm);
              }}
              onSplitModeChange={draft.setSplitMode}
              onPickAudioFile={(f) => void pickAudio(f)}
              onClearAudio={() => { draft.setAudio(null); setUploadNote(null); }}
            />

            <div className="rounded-cw-lg border border-outline-variant/25 bg-surface-container/80 p-5">
              <CreativePromptField
                value={draft.creativePrompt}
                avoid={draft.creativeAvoid}
                onChange={draft.setCreativePrompt}
                onAvoidChange={draft.setCreativeAvoid}
                onOpenChat={() => setChatOpen(true)}
              />
            </div>

            <AdvancedOptionsAccordion
              wsAutoIndex={draft.wsAutoIndex}
              wsVision={draft.wsVision}
              wsRootChoices={wsRootChoices}
              wsRootChoice={draft.wsRootChoice}
              wsRoot={draft.wsRoot}
              materialSources={materialSources}
              selectedSources={draft.selectedSources}
              dryRun={draft.dryRun}
              shotFloorPolicy={draft.shotFloorPolicy}
              shotCapPolicy={draft.shotCapPolicy}
              onWsAutoIndexChange={(v) => {
                draft.setWsAutoIndex(v);
                useProjectStore.getState().setWorkspaceAutoIndex(v);
              }}
              onWsVisionChange={(v) => {
                draft.setWsVision(v);
                useProjectStore.getState().setWorkspaceVisionIndex(v);
              }}
              onWsRootChoiceChange={draft.setWsRootChoice}
              onSelectedSourcesChange={draft.setSelectedSources}
              onDryRunChange={draft.setDryRun}
              onShotFloorPolicyChange={draft.setShotFloorPolicy}
              onShotCapPolicyChange={draft.setShotCapPolicy}
            />
          </div>

          <div className="col-span-12 lg:col-span-5 xl:col-span-4">
            <LaunchpadSidebar
              stepDone={stepDone}
              captionCount={captions.length}
              estDuration={estDuration}
              dubSummary={dubSummary}
              typeSummary={typeSummary}
              launching={launching}
              launchErr={launchErr}
              backend={backend}
              contractMismatch={healthState.contractMismatch}
              contractVersion={healthState.detail?.contract_version}
              healthComponents={healthComponents}
              onLaunch={() => void launch()}
              onOpenBlank={() => void openBlank()}
              onOpenTemplates={() => setTemplateGalleryOpen(true)}
            />
          </div>
        </div>
      </div>

      <TemplateGallery
        open={templateGalleryOpen}
        onClose={() => setTemplateGalleryOpen(false)}
        onApplyProject={(projectId) => void navigate({ to: '/editor/$projectId', params: { projectId } })}
      />

      {chatOpen && (
        <ChatForgeDrawer
          context={{
            type: draft.pluginId,
            topic: draft.topic.trim(),
            has_audio: Boolean(draft.audio),
            existing_prompt: draft.creativePrompt,
            existing_avoid: draft.creativeAvoid,
          }}
          onApply={({ prompt, avoid }) => {
            draft.setCreativePrompt(prompt);
            draft.setCreativeAvoid(avoid);
          }}
          onClose={() => setChatOpen(false)}
        />
      )}
    </div>
  );
}
