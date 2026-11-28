import { useCallback, useEffect, useRef, useState } from 'react';
import { t as i18nT } from '@/i18n';
import { useTranslation } from 'react-i18next';
import { ConsoleShell, ConsoleHeading } from './ConsoleShell';
import {
  animationApi,
  type MgGenerationInfo,
  type MgGenerationRecord,
  type MgPreviewResult,
  type MgTemplateInfo,
} from '@/services/api/project';
import { Play, X, Loader2, Sparkles, History, Pause, Zap } from 'lucide-react';
import {
  buildMgPreviewDoc,
  formatPreviewTime,
  mgPreviewMessage,
  parseMgPreviewMessage,
  type MgPreviewState,
} from '@/features/preview/mgHtmlPreview';

/**
 * MgPreviewPage — 单镜头 MG 动画预览工坊（Phase 2.6）。
 *
 * 两种预览档：
 * - **HTML 即时预览**（默认，秒级）：`POST /api/animation/mg/html` 取合成 HTML，
 *   塞进 sandbox iframe 由 `window.__timelines['main'].seek(t)` 驱动播放，
 *   不起 Chromium、不渲染 MP4 —— 与主管线同源的真效果预览。
 * - **渲染 MP4**：`POST /api/animation/preview` 由 Hyperframes 直出短视频，
 *   用于确认编码/透明通道等最终形态。
 * 全程不进入主渲染队列；Hyperframes 不可用时渲染档返回 503，这里给出明确提示。
 * M6: 另列出最近 LLM 生成记录（generation_id），可一键回看。
 */
export function MgPreviewPage() {
  useTranslation();
  const [templates, setTemplates] = useState<MgTemplateInfo[]>([]);
  const [generations, setGenerations] = useState<MgGenerationInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // 预览状态：{template, params} 弹层
  const [active, setActive] = useState<MgTemplateInfo | null>(null);
  // M6: 生成记录回看弹层（title + 已带 mg_json 的预览回调）
  const [activeGen, setActiveGen] = useState<{ title: string; record: MgGenerationRecord } | null>(null);
  const [params, setParams] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<MgPreviewResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // P2-3: HTML 即时预览状态
  const [htmlDoc, setHtmlDoc] = useState('');
  const [htmlLoading, setHtmlLoading] = useState(false);
  const [htmlState, setHtmlState] = useState<MgPreviewState>({ duration: 3, time: 0, playing: false });
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await animationApi.mgList();
        if (alive) setTemplates(res ?? []);
      } catch {
        if (alive) setError(i18nT('admin_mgPreview.k_2c1e6bf2'));
      } finally {
        if (alive) setLoading(false);
      }
      try {
        const gens = await animationApi.mgGenerations(12);
        if (alive) setGenerations(gens ?? []);
      } catch { /* 生成记录列表失败不阻塞模板区 */ }
    })();
    return () => { alive = false; };
  }, []);

  // 接收 iframe 驱动回传的状态（iframe 为不透明源，只能 postMessage）
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (iframeRef.current && ev.source !== iframeRef.current.contentWindow) return;
      const parsed = parseMgPreviewMessage(ev.data);
      if (parsed) setHtmlState(parsed.state);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  /** 向 iframe 发送控制指令 */
  const sendToIframe = useCallback((action: 'seek' | 'play' | 'pause', time?: number) => {
    try {
      iframeRef.current?.contentWindow?.postMessage(mgPreviewMessage(action, time), '*');
    } catch { /* 跨源限制下静默 */ }
  }, []);

  /** P2-3: HTML 即时预览（不渲染、不起 Chromium，秒级出真效果） */
  const loadHtmlPreview = useCallback(async (
    body: { animation_id?: string; mg_json?: unknown; params?: Record<string, string> },
  ) => {
    setHtmlLoading(true);
    setPreviewError('');
    try {
      const res = await animationApi.mgHtml({ ...body, width: 1280, height: 720, fps: 30 });
      setHtmlDoc(buildMgPreviewDoc(res.html));
      setHtmlState({ duration: res.duration_sec || 3, time: 0, playing: false });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setPreviewError(i18nT('admin_mgPreview.k_16dc0ed2', { v0: msg }));
    } finally {
      setHtmlLoading(false);
    }
  }, []);

  const openPreview = (t: MgTemplateInfo) => {
    const defaults: Record<string, string> = {};
    for (const [k, v] of Object.entries(t.params ?? {})) {
      if (v && typeof v === 'object' && 'default' in v && v.default != null) {
        defaults[k] = String(v.default);
      }
    }
    setActive(t);
    setParams(defaults);
    setPreview(null);
    setHtmlDoc('');
    setPreviewError('');
    void loadHtmlPreview({ animation_id: t.animation_id, params: defaults });
  };

  // M6: 打开一条生成记录回看（无参数占位，直接用存储的 mg_def 渲染）
  const openGeneration = async (g: MgGenerationInfo) => {
    setPreviewing(true);
    setPreviewError('');    try {
      const record = await animationApi.mgGeneration(g.generation_id);
      setActiveGen({ title: g.animation_id || g.generation_id, record });
      const res = await animationApi.preview({
        mg_json: record.mg_def,
        width: 1280,
        height: 720,
        fps: 30,
      });
      setActive(null);
      setPreview(res);
      requestAnimationFrame(() => {
        videoRef.current?.load();
        void videoRef.current?.play().catch(() => { /* 自动播放被拦截则静音播放 */ });
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setPreviewError(msg.includes('503') ? i18nT('admin_mgPreview.k_c70f47a6') : i18nT('admin_mgPreview.k_6daa7853', { v0: msg }));
    } finally {
      setPreviewing(false);
    }
  };

  const runPreview = async () => {
    if (!active) return;
    setPreviewing(true);
    setPreviewError('');
    setPreview(null);
    try {
      const res = await animationApi.preview({
        animation_id: active.animation_id,
        params,
        width: 1280,
        height: 720,
        fps: 30,
      });
      setPreview(res);
      requestAnimationFrame(() => {
        videoRef.current?.load();
        void videoRef.current?.play().catch(() => { /* 自动播放被拦截则静音播放 */ });
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setPreviewError(msg.includes('503') ? i18nT('admin_mgPreview.k_c70f47a6') : i18nT('admin_mgPreview.k_60574982', { v0: msg }));
    } finally {
      setPreviewing(false);
    }
  };

  // M6: 生成记录重渲染（同一 mg_def 再跑一次 Hyperframes）
  const rerunGeneration = async () => {
    if (!activeGen) return;
    setPreviewing(true);
    setPreviewError('');
    setPreview(null);
    try {
      const res = await animationApi.preview({
        mg_json: activeGen.record.mg_def,
        width: 1280,
        height: 720,
        fps: 30,
      });
      setPreview(res);
      requestAnimationFrame(() => {
        videoRef.current?.load();
        void videoRef.current?.play().catch(() => { /* 自动播放被拦截则静音播放 */ });
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setPreviewError(msg.includes('503') ? i18nT('admin_mgPreview.k_c70f47a6') : i18nT('admin_mgPreview.k_6daa7853', { v0: msg }));
    } finally {
      setPreviewing(false);
    }
  };

  const closeDialog = () => {
    setActive(null);
    setActiveGen(null);
    setPreview(null);
    setHtmlDoc('');
    setPreviewError('');
  };

  return (
    <ConsoleShell>
      <ConsoleHeading kicker="Animation / MG Preview" title={i18nT('admin_mgPreview.k_a89ce4bf')}
        desc={i18nT('admin_mgPreview.k_037683c6')} />

      {loading && <p className="text-caption text-on-surface-variant">{i18nT('admin_mgPreview.k_a2f37101')}</p>}
      {error && <p className="text-caption text-error">{error}</p>}

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {templates.map((t) => (
          <button key={t.animation_id} onClick={() => openPreview(t)}
            className="flex flex-col items-start gap-1.5 p-3 rounded-cw-md bg-surface-container border border-outline-variant/30
              hover:border-primary/50 hover:bg-primary/10 transition-all duration-short3 cursor-pointer text-left">
            <span className="flex items-center gap-1.5 text-body-sm font-medium text-on-surface">
              <Sparkles className="w-3.5 h-3.5 text-primary" /> {t.name}
            </span>
            {t.shot_type && <span className="text-caption text-on-surface-variant/70">{t.shot_type}</span>}
            <span className="text-caption text-on-surface-variant/60 line-clamp-2">{t.description || t.animation_id}</span>
            <span className="text-caption text-primary/80 mt-auto pt-1">{t.duration_sec}s · {Object.keys(t.params ?? {}).length} {i18nT('export.k_749d7652')}</span>
          </button>
        ))}
      </div>
      {!loading && templates.length === 0 && !error && (
        <p className="text-caption text-on-surface-variant">{i18nT('admin_mgPreview.k_e25ef5d4')}</p>
      )}

      {/* M6: 最近生成记录（管线产出的 LLM MG，按 generation_id 回看） */}
      {generations.length > 0 && (
        <section className="mt-6">
          <h3 className="flex items-center gap-1.5 text-body-sm font-medium text-on-surface mb-2">
            <History className="w-3.5 h-3.5 text-primary" /> {i18nT('admin_mgPreview.k_f115c5b7')} </h3>
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {generations.map((g) => (
              <button key={g.generation_id} onClick={() => openGeneration(g)}
                className="flex flex-col items-start gap-1 p-3 rounded-cw-md bg-surface-container border border-outline-variant/30
                  hover:border-primary/50 hover:bg-primary/10 transition-all duration-short3 cursor-pointer text-left">
                <span className="text-body-sm font-medium text-on-surface truncate w-full">{g.animation_id || g.generation_id}</span>
                <span className="text-caption text-on-surface-variant/60">{new Date(g.created_at).toLocaleString()}</span>
                <span className="text-caption text-primary/80 mt-auto">{g.element_count} {i18nT('admin_mgPreview.k_0df053c4')} {g.duration_sec}s</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 预览弹层（模板参数预览 / M6 生成记录回看共用） */}
      {(active || activeGen) && (() => {
        const dialogTitle = active ? active.name : activeGen!.title;
        const hasParams = !!active;
        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={closeDialog}>
          <div className="w-full max-w-[720px] bg-surface-container rounded-cw-lg border border-outline-variant/40 shadow-xl"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-outline-variant/30">
              <span className="text-body-sm font-medium text-on-surface">{dialogTitle}</span>
              <button onClick={closeDialog} className="p-1 rounded-cw-xs hover:bg-surface-container-high cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4">
              {/* P2-3: HTML 即时预览（iframe 不透明源 + postMessage 驱动时间轴） */}
              {htmlDoc ? (
                <div className="flex flex-col gap-2">
                  <iframe
                    ref={iframeRef}
                    title={i18nT('admin_mgPreview.k_ad596cd1')}
                    srcDoc={htmlDoc}
                    sandbox="allow-scripts"
                    className="w-full aspect-video rounded-cw-md bg-black border-0"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => sendToIframe(htmlState.playing ? 'pause' : 'play')}
                      className="p-1.5 rounded-cw-xs hover:bg-surface-container-high cursor-pointer"
                      aria-label={htmlState.playing ? i18nT('admin_mgPreview.k_130448bc') : i18nT('admin_mgPreview.k_21925350')}>
                      {htmlState.playing
                        ? <Pause className="w-3.5 h-3.5" />
                        : <Play className="w-3.5 h-3.5" />}
                    </button>
                    <input
                      type="range" min={0} max={Math.max(htmlState.duration, 0.1)} step={0.05}
                      value={htmlState.time}
                      onChange={(e) => { sendToIframe('pause'); sendToIframe('seek', Number(e.target.value)); }}
                      className="flex-1 accent-primary"
                      aria-label={i18nT('admin_mgPreview.k_e16cc2b8')} />
                    <span className="text-caption text-on-surface-variant tabular-nums">
                      {formatPreviewTime(htmlState.time)} / {formatPreviewTime(htmlState.duration)}
                    </span>
                  </div>
                  <p className="text-caption text-on-surface-variant/60">
                    {i18nT('admin_mgPreview.k_b8d39a06')} </p>
                </div>
              ) : preview ? (
                <video ref={videoRef} src={preview.url} controls autoPlay muted loop
                  className="w-full rounded-cw-md bg-black aspect-video" />
              ) : (
                <div className="w-full aspect-video bg-black rounded-cw-md flex items-center justify-center text-caption text-on-surface-variant/60">
                  {htmlLoading ? i18nT('admin_mgPreview.k_2052bdc9') : previewing ? i18nT('admin_mgPreview.k_e13b6b53') : i18nT('admin_mgPreview.k_10a0effd')}
                </div>
              )}
              {previewError && <p className="text-caption text-error mt-2">{previewError}</p>}

              {/* 参数编辑（仅模板预览） */}
              {hasParams && (
                <div className="grid grid-cols-2 gap-2 mt-3">
                  {Object.keys(active!.params ?? {}).length === 0 && (
                    <p className="col-span-2 text-caption text-on-surface-variant/70">{i18nT('admin_mgPreview.k_81eab9af')}</p>
                  )}
                  {Object.entries(active!.params ?? {}).map(([k, v]) => (
                    <label key={k} className="flex flex-col gap-1">
                      <span className="text-caption text-on-surface-variant">{k}</span>
                      <input value={params[k] ?? ''} onChange={(e) => setParams((p) => ({ ...p, [k]: e.target.value }))}
                        placeholder={v && typeof v === 'object' && 'default' in v ? String(v.default ?? '') : ''}
                        className="bg-surface rounded-cw-sm px-2.5 py-1.5 text-body-sm text-on-surface outline-none border border-outline-variant/30 focus:border-primary" />
                    </label>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 mt-4">
                <button
                  onClick={() => {
                    if (hasParams) void loadHtmlPreview({ animation_id: active!.animation_id, params });
                    else if (activeGen) void loadHtmlPreview({ mg_json: activeGen.record.mg_def });
                  }}
                  disabled={htmlLoading}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-cw-sm bg-surface-container-high text-on-surface text-label-sm
                    hover:bg-surface-container-highest disabled:opacity-50 cursor-pointer">
                  {htmlLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                  {i18nT('admin_mgPreview.k_5609a850')} </button>
                <button onClick={hasParams ? runPreview : rerunGeneration} disabled={previewing}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-cw-sm bg-primary text-on-primary text-label-sm hover:bg-primary/90
                    disabled:opacity-50 cursor-pointer">
                  {previewing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  {previewing ? i18nT('admin_mgPreview.k_e13b6b53') : i18nT('admin_mgPreview.k_57e6e6d7')}
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}
    </ConsoleShell>
  );
}
