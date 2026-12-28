/**
 * MediaManager — real media playback, thumbnails and waveform extraction.
 *
 * Bridges uploaded Files (object URLs) and backend-hosted assets (proxy URLs)
 * into HTMLVideoElement / HTMLAudioElement / WebAudio analysis. Falls back
 * gracefully when no real media is available (demo assets).
 */

import type { Timeline, Clip } from '@/types/timeline';
import { useSettingsStore } from '@/stores/settingsStore';

/**
 * V5: <video>/<img> 无法携带 Authorization 头——by-path 代理 URL 附带
 * query token（后端中间件已兼容并在日志前抹除；无 token 时原样返回）。
 */
export function withMediaToken(url: string): string {
  const token = useSettingsStore.getState().authToken;
  if (!token || !url.includes('/api/asset/')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
}

/** Resolve a clip's real-media URL for preview playback. */
export function resolveMediaUrl(clip: Pick<Clip, 'metadata' | 'asset_id'>): string | undefined {
  const meta = clip.metadata ?? {};
  const rawUrl = typeof meta.url === 'string' ? meta.url : '';
  // 优先使用 HTTP URL（Agent 时间线可直接预览）；否则把本地路径/asset_id 包装成 by-path 代理
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  const localPath = typeof meta.local_path === 'string' ? meta.local_path : '';
  if (localPath) return withMediaToken(`/api/asset/by-path?path=${encodeURIComponent(localPath)}`);
  // P1-08：只有 asset_id（如 Agent 时间线）时走 /api/asset/{id}/file，
  // 而不是把 asset_id 当路径传给 by-path（必然 403/404）
  if (clip.asset_id && clip.asset_id.startsWith('asset_')) {
    return withMediaToken(`/api/asset/${encodeURIComponent(clip.asset_id)}/file`);
  }
  if (!clip.asset_id) return undefined;
  return withMediaToken(`/api/asset/by-path?path=${encodeURIComponent(clip.asset_id)}`);
}

/**
 * M-09（PRD §5B P3）：crossOrigin='anonymous' 只在**真跨源**（外部 CDN）时设置。
 *
 * 为什么不能无脑设：同源代理 URL（/api/asset/...、by-path、blob:）默认走
 * 同源凭据请求；一旦带上 CORS 模式，后端若没回 ACAO 头，媒体请求直接失败
 * → 封面/预览永远空。画布读取只对外部源需要 taint 保护（同源本就可读）。
 */
function applyCrossOrigin(el: HTMLVideoElement | HTMLAudioElement | HTMLImageElement, url: string): void {
  const u = String(url || '');
  const isCrossOrigin = /^https?:\/\//i.test(u)
    && typeof window !== 'undefined'
    && !u.startsWith(window.location.origin);
  if (isCrossOrigin) el.crossOrigin = 'anonymous';
}

interface MediaEntry {
  url: string;
  kind: 'video' | 'audio' | 'image';
  videoEl?: HTMLVideoElement;
  audioEl?: HTMLAudioElement;
  img?: HTMLImageElement;
  /** V7: 缩略图专用隐藏 video 元素——不 seek 预览元素，避免播放中跳帧闪烁 */
  thumbVideoEl?: HTMLVideoElement;
  durationSec: number;
  waveform?: number[];
  thumbnails: Map<number, string>;
  /** W16: 缩略图 LRU 访问顺序（bucket 时间戳 → 最近访问序），超限时淘汰最久未用的 */
  thumbLru: number[];
  /** true when url is a blob: object URL that must be revoked on unregister */
  isObjectUrl?: boolean;
  /** true when the media element fired an error event (404 / network) — keeps url for retry */
  error?: boolean;
  /** WP-2.2：每素材串行缩略图抓取队列，防止并发 seek 串帧 */
  thumbQueue?: Promise<unknown>;
  /** WP-2.2：requestVideoFrameCallback 句柄，unregister 时必须取消 */
  rvfcId?: number;
}

/** W16: 单素材缩略图缓存上限（数据 URL 可能很大，防内存无界增长）。
 *  V7b: 上限随时间轴缩放级别自适应（TimelineEngine 调 setThumbCacheLimit）。 */
const MAX_THUMBNAILS_PER_ENTRY = 24;
let thumbCacheLimit = MAX_THUMBNAILS_PER_ENTRY;

class MediaManager {
  private entries = new Map<string, MediaEntry>();
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private masterBus: GainNode | null = null;
  private sourceNodes = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private gainNodes = new WeakMap<HTMLMediaElement, GainNode>();

  // ── 播放解码池（devplan T1.2）──────────────────────────────────────────────
  // 为什么要有它：`registerTimeline()` 会给时间线里**每一个** video clip 建一个
  // `<video preload='auto'>`，全片 40 个镜头就是 40 个解码器；浏览器硬解路数有硬上限，
  // 一超就开始排队、seek 变慢、画面跳帧。这里把"谁真的在解码"收敛成一个显式集合，
  // 由预览循环按当前播放头驱动，超出预算的元素 pause 掉（保留最后一帧供合成）。
  /** 最近一次应用的活跃集合签名（避免每帧重复设置） */
  private activeKey = '';
  /** assetId → 该元素累计"已呈现帧"（rVFC 驱动；用于丢帧统计） */
  private presentedFrames = new Map<string, number>();
  /** assetId → 当前 active 元素解码超时后冻结（降级标识用） */
  private frozenIds = new Set<string>();

  /**
   * 应用"活跃解码集合"。
   *
   * - 在集合内：video 元素连续 play()（静音，声音由音频轨单独管），playbackRate 由调用方给；
   * - 不在集合内：pause() 保留最后一帧，**不再 seek**（旧实现每帧 seek 是卡顿根因）。
   *
   * 返回实际活跃/被冻结的列表，供诊断浮层与降级徽标使用。
   */
  setActiveVideos(
    activeIds: string[],
    opts: { budget?: number; rate?: number; rates?: Record<string, number> } = {},
  ): { active: string[]; frozen: string[] } {
    const budget = Math.max(1, opts.budget ?? 2);
    const defaultRate = opts.rate && Number.isFinite(opts.rate) ? opts.rate : 1;
    // 每个 clip 的变速可能不同（clip.speed × 全局播放速度），所以速率要按素材给
    const rateOf = (id: string): number => {
      const r = opts.rates?.[id];
      return typeof r === 'number' && Number.isFinite(r) && r > 0 ? r : defaultRate;
    };
    const wanted = activeIds.filter((id, i) => activeIds.indexOf(id) === i);
    // 速率写进签名：变速时若不更新 playbackRate，元素会越跑越偏
    const key = `${wanted.map((id) => `${id}:${rateOf(id).toFixed(3)}`).join('|')}@${budget}`;
    if (key === this.activeKey) {
      return { active: wanted.slice(0, budget), frozen: wanted.slice(budget) };
    }
    this.activeKey = key;
    const active: string[] = [];
    const frozen: string[] = [];
    for (const [id, entry] of this.entries) {
      const v = entry.videoEl;
      if (!v) continue;
      const idx = wanted.indexOf(id);
      const inBudget = idx >= 0 && idx < budget;
      if (inBudget) {
        active.push(id);
        this.frozenIds.delete(id);
        const rate = rateOf(id);
        if (Math.abs(v.playbackRate - rate) > 0.01) {
          try { v.playbackRate = rate; } catch { /* 部分浏览器限制极端速率 */ }
        }
        if (v.paused) {
          // 播放期间才连续解码；暂停态由预览循环把集合置空
          v.play().catch(() => { /* autoplay 限制：留待用户手势后再试 */ });
        }
      } else {
        if (idx >= 0) frozen.push(id);
        if (!v.paused) {
          try { v.pause(); } catch { /* ignore */ }
        }
        if (idx >= 0) this.frozenIds.add(id);
      }
    }
    for (const id of this.frozenIds) {
      if (!wanted.includes(id)) this.frozenIds.delete(id);
    }
    return { active, frozen };
  }

  /** 当前真正在解码的视频元素数（诊断用）。 */
  activeDecodeCount(): number {
    let n = 0;
    for (const entry of this.entries.values()) {
      const v = entry.videoEl;
      if (v && !v.paused && v.readyState >= 2) n += 1;
    }
    return n;
  }

  /** 被预算挤出、只能显示冻结帧的素材（降级徽标用）。 */
  frozenAssets(): string[] {
    return [...this.frozenIds];
  }

  /** 累计已呈现帧（rVFC）：用于算丢帧率。 */
  frameStats(): { presented: number; assets: number } {
    let presented = 0;
    for (const n of this.presentedFrames.values()) presented += n;
    return { presented, assets: this.presentedFrames.size };
  }

  resetFrameStats(): void {
    this.presentedFrames.clear();
  }

  /** 给一个 video 元素挂上 rVFC 计数（WP-2.2：记录句柄以便 unregister 取消）。 */
  private hookFrameCounter(assetId: string, v: HTMLVideoElement, entry?: MediaEntry): void {
    type VideoWithRvfc = HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: unknown) => void) => number;
    };
    const el = v as VideoWithRvfc;
    if (typeof el.requestVideoFrameCallback !== 'function') return;
    const step = () => {
      const cur = this.entries.get(assetId);
      if (!cur || cur.videoEl !== v) return;
      if (!this.presentedFrames.has(assetId)) this.presentedFrames.set(assetId, 0);
      this.presentedFrames.set(assetId, (this.presentedFrames.get(assetId) || 0) + 1);
      try {
        cur.rvfcId = el.requestVideoFrameCallback?.(step);
      } catch { /* 元素被移除 */ }
    };
    try {
      const id = el.requestVideoFrameCallback(step);
      if (entry) entry.rvfcId = id;
    } catch { /* ignore */ }
  }


  /** Register an uploaded File so its real media becomes available. */
  registerFile(assetId: string, file: File): void {
    // P2-11: 重复注册先释放旧 entry（旧 blob URL 与媒体元素曾泄漏）
    if (this.entries.has(assetId)) this.unregister(assetId);
    const url = URL.createObjectURL(file);
    const kind: MediaEntry['kind'] = file.type.startsWith('video')
      ? 'video'
      : file.type.startsWith('audio')
        ? 'audio'
        : 'image';
    const entry: MediaEntry = { url, kind, durationSec: 0, thumbnails: new Map(), thumbLru: [], isObjectUrl: true };

    if (kind === 'video') {
      const v = document.createElement('video');
      v.src = url;
      // devplan T1.2：默认**不** auto——`registerTimeline()` 会把整条时间线的 clip 全注册，
      // 全片 auto 等于同时开几十路解码。真正播放的那 1–2 路由 setActiveVideos() 升级。
      v.preload = 'metadata';
      v.muted = true;
      v.playsInline = true;
      v.addEventListener('loadedmetadata', () => {
        entry.durationSec = v.duration;
        this.notify(assetId);
      });
      v.addEventListener('error', () => {
        entry.error = true;
        this.notify(assetId);
      });
      entry.videoEl = v;
      this.hookFrameCounter(assetId, v, entry);
    } else if (kind === 'audio') {
      const a = new Audio();
      a.src = url;
      a.preload = 'auto';
      a.addEventListener('loadedmetadata', () => {
        entry.durationSec = a.duration;
        this.notify(assetId);
      });
      a.addEventListener('error', () => {
        entry.error = true;
        this.notify(assetId);
      });
      entry.audioEl = a;
    } else {
      // image: probe dimensions via an Image
      const img = new Image();
      applyCrossOrigin(img, url);
      img.src = url;
      img.onload = () => this.notify(assetId);
      img.onerror = () => {
        entry.error = true;
        this.notify(assetId);
      };
      entry.img = img;
    }

    this.entries.set(assetId, entry);
  }

  /** Register a backend-hosted asset by proxy URL. */
  registerUrl(assetId: string, url: string, kind: MediaEntry['kind']): void {
    if (this.entries.has(assetId)) return;
    const entry: MediaEntry = { url, kind, durationSec: 0, thumbnails: new Map(), thumbLru: [] };
    if (kind === 'video') {
      const v = document.createElement('video');
      v.src = url;
      v.preload = 'metadata';
      v.muted = true;
      applyCrossOrigin(v, url);
      v.addEventListener('loadedmetadata', () => { entry.durationSec = v.duration; this.notify(assetId); });
      v.addEventListener('error', () => {
        entry.error = true;
        this.notify(assetId);
      });
      entry.videoEl = v;
      this.hookFrameCounter(assetId, v, entry);
    } else if (kind === 'audio') {
      const a = new Audio();
      a.src = url;
      a.preload = 'metadata';
      applyCrossOrigin(a, url);
      a.addEventListener('loadedmetadata', () => { entry.durationSec = a.duration; this.notify(assetId); });
      a.addEventListener('error', () => {
        entry.error = true;
        this.notify(assetId);
      });
      entry.audioEl = a;
    } else if (kind === 'image') {
      const img = new Image();
      applyCrossOrigin(img, url); // must precede src assignment
      img.src = url;
      img.onload = () => this.notify(assetId);
      img.onerror = () => {
        entry.error = true;
        this.notify(assetId);
      };
      entry.img = img;
    }
    this.entries.set(assetId, entry);
  }

  /**
   * registerTimeline — 把时间线上所有媒体片段（video/audio/image）注册为真实媒体。
   *
   * 幂等：已注册且 URL 未变的 asset_id 跳过；URL 变化（如代理切换/代理生成）
   * 时刷新媒体元素（V6）；无法解析 URL 的片段静默跳过（预览回退占位块）。
   * blob: 对象 URL（本地上传）不参与刷新。
   */
  registerTimeline(timeline: Timeline, depth = 0): void {
    for (const track of timeline.tracks) {
      for (const clip of track.clips) {
        if (clip.nested_timeline) {
          if (depth < 4) this.registerTimeline(clip.nested_timeline, depth + 1);
          continue;
        }
        if (clip.kind !== 'video' && clip.kind !== 'audio' && clip.kind !== 'image') continue;
        const url = resolveMediaUrl(clip);
        if (!url) continue;
        const existing = this.entries.get(clip.asset_id);
        if (existing) {
          if (existing.isObjectUrl || existing.url === url) continue;
          // V6: URL 变了（代理切换）——先卸载旧元素再按新 URL 重注册
          this.unregister(clip.asset_id);
        }
        this.registerUrl(clip.asset_id, url, clip.kind);
      }
    }
  }

  get(assetId: string): MediaEntry | undefined {
    return this.entries.get(assetId);
  }

  // ── O5：派生数据快照（缩略图/波形/时长）────────────────────
  //
  // 媒体**文件**句柄没法持久化（blob URL 刷新即失效，本地文件句柄也不该悄悄存），
  // 但**派生数据**可以：刷新后先用手上的快照把缩略图/波形画出来，再去后端取真实媒体。
  // 这部分只读/只写内存里的 Map，因此由上层（EditorPage）负责落 IndexedDB。

  /** 导出可持久化的派生数据（只导出真的有数据的条目） */
  exportSnapshots(): Array<{
    assetId: string;
    durationSec: number;
    thumbnails: Record<string, string>;
    waveform?: number[];
  }> {
    const out: Array<{ assetId: string; durationSec: number; thumbnails: Record<string, string>; waveform?: number[] }> = [];
    for (const [assetId, entry] of this.entries) {
      if (entry.isObjectUrl) continue; // 本地上传：刷新后 URL 已失效，快照没有意义
      const thumbnails: Record<string, string> = {};
      for (const [bucket, dataUrl] of entry.thumbnails) thumbnails[String(bucket)] = dataUrl;
      if (Object.keys(thumbnails).length === 0 && !entry.waveform?.length && !entry.durationSec) continue;
      out.push({
        assetId,
        durationSec: entry.durationSec,
        thumbnails,
        waveform: entry.waveform,
      });
    }
    return out;
  }

  /**
   * 应用派生数据快照（**只补空，不覆盖已有数据**）。
   *
   * 在 `registerTimeline` 之后调用：此时条目已按真实 URL 建好，但缩略图/波形还没生成，
   * 用快照立即补上，避免刷新后先看到一片空白再逐张出现。
   */
  applySnapshots(snapshots: Array<{
    assetId: string;
    durationSec?: number;
    thumbnails?: Record<string, string>;
    waveform?: number[];
  }>): number {
    let applied = 0;
    for (const snapshot of snapshots) {
      const entry = this.entries.get(snapshot.assetId);
      if (!entry) continue;
      let touched = false;
      if (entry.durationSec <= 0 && snapshot.durationSec && snapshot.durationSec > 0) {
        entry.durationSec = snapshot.durationSec;
        touched = true;
      }
      if (snapshot.thumbnails) {
        for (const [bucket, dataUrl] of Object.entries(snapshot.thumbnails)) {
          const key = Number(bucket);
          if (!Number.isFinite(key) || entry.thumbnails.has(key)) continue;
          entry.thumbnails.set(key, dataUrl);
          touched = true;
        }
      }
      if (!entry.waveform?.length && snapshot.waveform?.length) {
        entry.waveform = snapshot.waveform;
        touched = true;
      }
      if (touched) applied += 1;
    }
    if (applied > 0) {
      // 通知订阅者重绘（快照可能是首次填充，画布需要立刻反映）
      for (const assetId of this.entries.keys()) this.notify(assetId);
    }
    return applied;
  }

  /** Unregister an asset and release its resources (object URL, media elements, caches). */
  unregister(assetId: string): void {
    const e = this.entries.get(assetId);
    if (!e) return;
    if (e.videoEl) {
      if (e.rvfcId !== undefined) {
        const cancelRvfc = (e.videoEl as HTMLVideoElement & { cancelVideoFrameCallback?: (id: number) => void }).cancelVideoFrameCallback;
        if (typeof cancelRvfc === 'function') {
          try { cancelRvfc.call(e.videoEl, e.rvfcId); } catch { /* ignore */ }
        }
        e.rvfcId = undefined;
      }
      e.videoEl.pause();
      e.videoEl.removeAttribute('src');
      e.videoEl.load();
    }
    if (e.audioEl) {
      e.audioEl.pause();
      e.audioEl.removeAttribute('src');
      e.audioEl.load();
    }
    this.releaseThumbVideo(e); // V7
    e.thumbnails.clear();
    if (e.isObjectUrl) URL.revokeObjectURL(e.url);
    this.entries.delete(assetId);
    // WP-2.2：回收诊断计数与解码池缓存状态
    this.presentedFrames.delete(assetId);
    this.frozenIds.delete(assetId);
    this.activeKey = '';
    this.notify(assetId);
  }

  /** Release all registered assets (e.g. on project switch / editor unmount). */
  clear(): void {
    for (const id of [...this.entries.keys()]) this.unregister(id);
    // M-09：项目切换后关闭 AudioContext（分析器随 ctx 一起释放；WeakMap 源节点
    // 由 GC 回收），下次 attachAnalyser 时 ensureAudioCtx 会懒重建。
    // 只建不关会在反复切换项目时累积解码资源。
    if (this.audioCtx) {
      try { void this.audioCtx.close(); } catch { /* already closed */ }
      this.audioCtx = null;
      this.analyser = null;
      this.analyserL = null;
      this.analyserR = null;
      this.splitter = null;
      this.masterBus = null;
    }
    this.presentedFrames.clear();
    this.frozenIds.clear();
    this.activeKey = '';
  }

  /** Pause all playing media elements without releasing them. */
  pauseAll(): void {
    for (const e of this.entries.values()) {
      if (e.videoEl && !e.videoEl.paused) e.videoEl.pause();
      if (e.audioEl && !e.audioEl.paused) e.audioEl.pause();
    }
  }

  /**
   * V9: 预缓冲——把播放头临近片段的 preload 升到 auto（默认 metadata 只取
   * 元数据，跨片段边界时无缓冲导致占位闪白）。仅处理暂停中的元素（load()
   * 会重置播放位置），幂等可高频调用。
   */
  prebuffer(assetIds: string[]): void {
    for (const id of assetIds) {
      const e = this.entries.get(id);
      const el = e?.videoEl;
      if (!el || el.preload === 'auto') continue;
      if (!el.paused) continue;
      el.preload = 'auto';
      try { el.load(); } catch { /* detached src */ }
    }
  }

  hasRealMedia(assetId: string): boolean {
    const e = this.entries.get(assetId);
    return !!e && (e.kind !== 'image' ? !!e.videoEl || !!e.audioEl : true);
  }

  getDuration(assetId: string): number {
    return this.entries.get(assetId)?.durationSec ?? 0;
  }

  getMediaUrl(assetId: string): string | undefined {
    return this.entries.get(assetId)?.url;
  }

  /** Seek a video asset to a time and return the element (for canvas drawing). */
  seekVideo(assetId: string, timeSec: number): HTMLVideoElement | undefined {
    const e = this.entries.get(assetId);
    if (!e?.videoEl) return undefined;
    const v = e.videoEl;
    const target = Math.max(0, Math.min(timeSec, (e.durationSec || timeSec) - 0.01));
    if (Math.abs(v.currentTime - target) > 0.03) {
      try {
        // P1-33：seek 后立即 drawImage 画的是旧帧——监听 seeked 到新帧就绪后
        // 通知重绘（拖动/逐帧不再停留在上一画面）
        v.addEventListener('seeked', () => this.notify(assetId), { once: true });
        v.currentTime = target;
      } catch { /* not ready */ }
    }
    return v;
  }

  /**
   * P-01（审计 PRD §3 P1）：seek 并**等待新帧就绪**，供「导出当前帧」这类
   * 必须与监视器严格一致的一次性快照使用。
   *
   * 旧实现导出时同步 `drawClipToPreview` → 内部 seekVideo 后立刻 drawImage，
   * 而 seek 是异步的，画出来的是**上一帧**（PNG 与看到的画面不一致）。
   * 返回 false 表示超时/媒体缺失——调用方应提示而不是导出占位图。
   */
  async seekVideoAndWait(
    assetId: string, timeSec: number, timeoutMs = 1500,
  ): Promise<boolean> {
    const e = this.entries.get(assetId);
    if (!e?.videoEl) return false;
    const v = e.videoEl;
    const target = Math.max(0, Math.min(timeSec, (e.durationSec || timeSec) - 0.01));
    if (Math.abs(v.currentTime - target) <= 0.03 && v.readyState >= 2) return true;
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        v.removeEventListener('seeked', onSeeked);
        v.removeEventListener('error', onError);
        resolve(ok);
      };
      const onSeeked = () => finish(v.readyState >= 2);
      const onError = () => finish(false);
      v.addEventListener('seeked', onSeeked, { once: true });
      v.addEventListener('error', onError, { once: true });
      try {
        v.currentTime = target;
      } catch {
        finish(false);
        return;
      }
      setTimeout(() => finish(false), timeoutMs);
    });
  }

  /** 当前时间点需要先 seek 的所有视频片段（导出快照前批量等待）。 */
  async prepareFrameAt(
    clips: Array<{ asset_id?: string; start_sec: number; duration_sec: number; speed?: number; source_offset_sec?: number }>,
    timeSec: number,
  ): Promise<{ ready: boolean; missing: string[] }> {
    const missing: string[] = [];
    for (const c of clips) {
      const id = c.asset_id;
      if (!id) continue;
      const t = timeSec - c.start_sec;
      if (t < 0 || t >= c.duration_sec) continue;
      const speed = c.speed && c.speed > 0 ? c.speed : 1;
      const sourceT = t * speed + (c.source_offset_sec || 0);
      const ok = await this.seekVideoAndWait(id, sourceT);
      if (!ok) missing.push(id);
    }
    return { ready: missing.length === 0, missing };
  }

  /** Capture a thumbnail frame as a dataURL (cached per time bucket). */
  async captureThumbnail(assetId: string, timeSec = 0.1, width = 160): Promise<string | null> {
    const e = this.entries.get(assetId);
    if (!e) return null;

    if (e.kind === 'image') return e.url;

    const bucket = Math.round(timeSec * 2) / 2;
    const cached = e.thumbnails.get(bucket);
    if (cached) {
      // W16: 命中即标记最近使用
      this.touchThumb(e, bucket);
      return cached;
    }

    // V7 + WP-2.2：缩略图使用独立隐藏 video 元素 + 每素材串行队列（防止并发 seek 串帧），并监听 error 及时收尾
    if (e.kind === 'video' && e.url) {
      if (!this.ensureThumbVideo(e)) return null;
      const run = async (): Promise<string | null> => {
        const cur = this.entries.get(assetId);
        if (!cur || cur !== e) return null;
        const again = cur.thumbnails.get(bucket);
        if (again) {
          this.touchThumb(cur, bucket);
          return again;
        }
        const tv = this.ensureThumbVideo(cur);
        if (!tv) return null;
        return new Promise((resolve) => {
          let settled = false;
          const finish = (val: string | null) => {
            if (settled) return;
            settled = true;
            tv.removeEventListener('seeked', grab);
            tv.removeEventListener('loadeddata', onLoaded);
            tv.removeEventListener('error', onErr);
            resolve(val);
          };
          const onErr = () => {
            cur.thumbnails.delete(bucket);
            finish(null);
          };
          const grab = () => {
            try {
              const c = document.createElement('canvas');
              const scale = width / (tv.videoWidth || width);
              c.width = width;
              c.height = Math.round((tv.videoHeight || 90) * scale);
              const ctx = c.getContext('2d')!;
              ctx.drawImage(tv, 0, 0, c.width, c.height);
              const dataUrl = c.toDataURL('image/jpeg', 0.7);
              cur.thumbnails.set(bucket, dataUrl);
              this.touchThumb(cur, bucket);
              finish(dataUrl);
            } catch {
              cur.thumbnails.delete(bucket);
              finish(null);
            }
          };
          const target = Math.max(0, Math.min(bucket, (cur.durationSec || bucket) - 0.05));
          const onLoaded = () => {
            try {
              tv.addEventListener('seeked', grab, { once: true });
              tv.currentTime = target;
            } catch {
              onErr();
            }
          };
          tv.addEventListener('error', onErr, { once: true });
          if (tv.readyState >= 2) {
            onLoaded();
          } else {
            tv.addEventListener('loadeddata', onLoaded, { once: true });
          }
        });
      };
      const start = (): Promise<string | null> => run();
      const next = e.thumbQueue ? e.thumbQueue.then(start, start) : start();
      const queued = next.then(() => undefined, () => undefined).finally(() => {
        if (e.thumbQueue === queued) e.thumbQueue = undefined;
      });
      e.thumbQueue = queued;
      return next;
    }
    return null;
  }

  /** V7: 懒创建缩略图专用隐藏 video 元素（跟随 entry 生命周期）。 */
  private ensureThumbVideo(e: MediaEntry): HTMLVideoElement | null {
    if (e.thumbVideoEl) return e.thumbVideoEl;
    try {
      const tv = document.createElement('video');
      tv.src = e.url;
      tv.preload = 'auto';
      tv.muted = true;
      applyCrossOrigin(tv, e.url);
      tv.playsInline = true;
      e.thumbVideoEl = tv;
      return tv;
    } catch {
      return null;
    }
  }

  /** V7: 释放缩略图专用元素。 */
  private releaseThumbVideo(e: MediaEntry): void {
    if (!e.thumbVideoEl) return;
    e.thumbVideoEl.pause();
    e.thumbVideoEl.removeAttribute('src');
    e.thumbVideoEl.load();
    e.thumbVideoEl = undefined;
  }

  /**
   * W16: 标记缩略图最近使用并执行 LRU 淘汰。
   * 超过 MAX_THUMBNAILS_PER_ENTRY 时删除最久未用的 bucket，防止缓存无界增长。
   */
  private touchThumb(e: MediaEntry, bucket: number): void {
    e.thumbLru = e.thumbLru.filter((b) => b !== bucket);
    e.thumbLru.push(bucket);
    while (e.thumbLru.length > thumbCacheLimit) {
      const oldest = e.thumbLru.shift();
      if (oldest !== undefined) e.thumbnails.delete(oldest);
    }
  }

  /** V7b: 调整每素材缩略图 LRU 上限（缩小时间轴→更多可见→放宽上限）。 */
  setThumbCacheLimit(n: number): void {
    const v = Math.max(8, Math.min(192, Math.round(n)));
    if (v === thumbCacheLimit) return;
    thumbCacheLimit = v;
    // 上限收紧时立即对既有条目执行一次淘汰
    for (const e of this.entries.values()) {
      while (e.thumbLru.length > thumbCacheLimit) {
        const oldest = e.thumbLru.shift();
        if (oldest === undefined) break;
        e.thumbnails.delete(oldest);
      }
    }
  }

  /** Extract waveform peaks (0-1) via WebAudio decodeAudioData. Cached. */
  async getWaveform(assetId: string, buckets = 120): Promise<number[] | null> {
    const e = this.entries.get(assetId);
    if (!e) return null;
    if (e.waveform && e.waveform.length === buckets) return e.waveform;

    const srcEl = e.audioEl ?? e.videoEl;
    if (!srcEl) return null;

    try {
      if (!this.audioCtx) {
        this.audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      }
      // P0-10: 波形提取走裸 fetch——补 Authorization 头（动态导入避免 node 测试环境加载 DOM 依赖的 store）
      const { useSettingsStore } = await import('@/stores/settingsStore');
      const token = useSettingsStore.getState().authToken;
      const resp = await fetch(e.url, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      // P2-10: 非成功响应不再把错误页当音频解码；大文件（>80MB）跳过整文件
      // 解码（decodeAudioData 会占数倍内存）
      if (!resp.ok) return null;
      if ((resp.headers.get('content-length') && Number(resp.headers.get('content-length')) > 80 * 1024 * 1024)
          || e.durationSec > 3600) {
        return null;
      }
      const buf = await resp.arrayBuffer();
      const audioBuf = await this.audioCtx.decodeAudioData(buf);
      const data = audioBuf.getChannelData(0);
      const block = Math.floor(data.length / buckets) || 1;
      const peaks: number[] = [];
      for (let i = 0; i < buckets; i++) {
        let max = 0;
        const start = i * block;
        for (let j = start; j < start + block && j < data.length; j += 8) {
          const v = Math.abs(data[j]);
          if (v > max) max = v;
        }
        peaks.push(Math.min(1, max));
      }
      e.waveform = peaks;
      return peaks;
    } catch {
      return null;
    }
  }

  /** Synchronous read of cached waveform peaks (null if not yet decoded). */
  getCachedWaveform(assetId: string): number[] | null {
    return this.entries.get(assetId)?.waveform ?? null;
  }

  /** Synchronous read of a cached thumbnail at a time bucket (dataURL or null). */
  getCachedThumbnailAt(assetId: string, timeSec: number): string | null {
    const e = this.entries.get(assetId);
    if (!e) return null;
    if (e.kind === 'image') return e.url;
    const bucket = Math.round(timeSec * 2) / 2;
    return e.thumbnails.get(bucket) ?? null;
  }

  /** Fire-and-forget: ensure a thumbnail capture has been kicked off. */
  ensureThumbnail(assetId: string, timeSec: number): void {
    const e = this.entries.get(assetId);
    if (!e || e.kind !== 'video') return;
    const bucket = Math.round(timeSec * 2) / 2;
    if (e.thumbnails.has(bucket)) return;
    e.thumbnails.set(bucket, ''); // in-flight marker
    this.captureThumbnail(assetId, bucket).then((url) => {
      if (!url) e.thumbnails.delete(bucket);
      this.notify(assetId);
    });
  }

  /** Fire-and-forget: ensure waveform decoding has been kicked off. */
  ensureWaveform(assetId: string, buckets = 120): void {
    const e = this.entries.get(assetId);
    if (!e || e.waveform) return;
    if (e.kind === 'audio' || e.kind === 'video') {
      // mark as in-flight by storing an empty array to avoid duplicate kicks
      e.waveform = [];
      this.getWaveform(assetId, buckets).then((peaks) => {
        if (!peaks) e.waveform = undefined;
        this.notify(assetId);
      });
    }
  }

  // ── simple change notification ───────────────────────
  private listeners = new Set<(assetId: string) => void>();
  onChange(cb: (assetId: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private notify(assetId: string) {
    this.listeners.forEach((cb) => cb(assetId));
  }

  // ── audio level metering ─────────────────────────────
  private ensureAudioCtx(): AudioContext {
    if (!this.audioCtx) {
      this.audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    }
    return this.audioCtx;
  }

  /** Attach WebAudio GainNode (0-200%) + true stereo ChannelSplitterNode(2) analysers. */
  attachAnalyser(assetId: string): AnalyserNode | null {
    const e = this.entries.get(assetId);
    if (!e || (e.kind !== 'audio' && e.kind !== 'video')) return null;
    const el = e.audioEl ?? e.videoEl;
    if (!el) return null;
    let ctx: AudioContext;
    try {
      ctx = this.ensureAudioCtx();
    } catch {
      return null;
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    if (!this.masterBus) {
      this.masterBus = typeof ctx.createGain === 'function' ? ctx.createGain() : null;
    }
    if (!this.analyser) {
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.8;
      if (this.masterBus) {
        this.masterBus.connect(this.analyser);
        this.analyser.connect(ctx.destination);
        if (typeof ctx.createChannelSplitter === 'function') {
          try {
            this.splitter = ctx.createChannelSplitter(2);
            this.analyserL = ctx.createAnalyser();
            this.analyserR = ctx.createAnalyser();
            this.analyserL.fftSize = 256;
            this.analyserR.fftSize = 256;
            this.analyserL.smoothingTimeConstant = 0.8;
            this.analyserR.smoothingTimeConstant = 0.8;
            this.masterBus.connect(this.splitter);
            this.splitter.connect(this.analyserL, 0);
            this.splitter.connect(this.analyserR, 1);
          } catch { /* fallback to mono analyser */ }
        }
      } else {
        this.analyser.connect(ctx.destination);
      }
    }
    let src = this.sourceNodes.get(el);
    if (!src) {
      try {
        src = ctx.createMediaElementSource(el);
      } catch {
        return this.analyser;
      }
      this.sourceNodes.set(el, src);
      if (this.masterBus && typeof ctx.createGain === 'function') {
        const gain = ctx.createGain();
        this.gainNodes.set(el, gain);
        try {
          src.connect(gain);
          gain.connect(this.masterBus);
        } catch { /* already connected */ }
      } else {
        try { src.connect(this.analyser); } catch { /* already connected */ }
      }
    }
    return this.analyser;
  }

  /** WP-2.2：设置单素材 GainNode 增益（0–2.0 即 0–200%），返回是否已走 GainNode。 */
  setElementGain(assetId: string, gain: number): boolean {
    const e = this.entries.get(assetId);
    const el = e?.audioEl ?? e?.videoEl;
    if (!el) return false;
    const node = this.gainNodes.get(el);
    if (!node) return false;
    const clamped = Math.max(0, Math.min(2, Number.isFinite(gain) ? gain : 0));
    node.gain.value = clamped;
    return true;
  }

  /** WP-2.2：真实左右声道电平（ChannelSplitterNode(2) → L/R AnalyserNode）。 */
  getAudioLevels(): [number, number] {
    const peakOf = (node: AnalyserNode): number => {
      const data = new Uint8Array(node.frequencyBinCount);
      node.getByteTimeDomainData(data);
      let max = 0;
      for (let i = 0; i < data.length; i += 1) {
        const v = Math.abs(data[i] / 128 - 1);
        if (v > max) max = v;
      }
      return Math.min(1, max);
    };
    if (this.analyserL && this.analyserR) {
      return [peakOf(this.analyserL), peakOf(this.analyserR)];
    }
    if (!this.analyser) return [0, 0];
    const mono = peakOf(this.analyser);
    return [mono, mono];
  }
}

export const mediaManager = new MediaManager();


