/**
 * 预览画布框选批注坐标换算、片段命中与双帧图捕获（M1-FE-2）。
 *
 * 所有 BBox 均以 `computePreviewFrameRect` 返回的视频有效渲染矩形 `frameRect` 为基准归一化，
 * 扣除黑边（letterbox/pillarbox）并适配 `zoomLevel`，保证窗口缩放后框选位置零漂移。
 */

import type { Clip, Timeline } from '@/types/timeline';
import type { NormalizedBBox } from '@/types/visualComment';

export interface FrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point2D {
  x: number;
  y: number;
}

const MIN_BBOX_SPAN = 0.02;
const DEFAULT_CLICK_BOX = 0.14;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/** 将相对预览容器左上角的起止点转换为相对视频有效内容区 `frameRect` 的归一化 BBox。 */
export function clientPointToNormalizedBBox(
  start: Point2D,
  end: Point2D,
  frame: FrameRect,
): NormalizedBBox | null {
  if (frame.w <= 1 || frame.h <= 1) return null;
  const x1 = clamp01((start.x - frame.x) / frame.w);
  const y1 = clamp01((start.y - frame.y) / frame.h);
  const x2 = clamp01((end.x - frame.x) / frame.w);
  const y2 = clamp01((end.y - frame.y) / frame.h);

  let x = Math.min(x1, x2);
  let y = Math.min(y1, y2);
  let w = Math.abs(x2 - x1);
  let h = Math.abs(y2 - y1);

  // 单点轻点（几乎无拖拽）：自动围绕点击点生成默认聚焦框
  if (w < MIN_BBOX_SPAN && h < MIN_BBOX_SPAN) {
    w = DEFAULT_CLICK_BOX;
    h = DEFAULT_CLICK_BOX;
    x = clamp01(x1 - w / 2);
    y = clamp01(y1 - h / 2);
  } else {
    w = Math.max(MIN_BBOX_SPAN, w);
    h = Math.max(MIN_BBOX_SPAN, h);
  }

  if (x + w > 1) x = Math.max(0, 1 - w);
  if (y + h > 1) y = Math.max(0, 1 - h);

  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    w: Number(Math.min(1 - x, w).toFixed(4)),
    h: Number(Math.min(1 - y, h).toFixed(4)),
  };
}

/** 归一化 BBox 反算为预览容器内像素矩形（用于回显框选与锚定气泡）。 */
export function normalizedBBoxToFrameRect(bbox: NormalizedBBox, frame: FrameRect): FrameRect {
  return {
    x: frame.x + bbox.x * frame.w,
    y: frame.y + bbox.y * frame.h,
    w: bbox.w * frame.w,
    h: bbox.h * frame.h,
  };
}

/** 格式化可读时间码 `MM:SS.cc`（超 1 小时自动带 `HH:`）。 */
export function formatCommentTimecode(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const rem = safe % 60;
  const secStr = rem.toFixed(2).padStart(5, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${secStr}`;
  }
  return `${String(mins).padStart(2, '0')}:${secStr}`;
}

export interface BBoxHitResult {
  clips: Clip[];
  sceneId: string;
}

function rectsIntersect(a: NormalizedBBox, b: NormalizedBBox): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function approxClipBBox(clip: Clip): NormalizedBBox {
  if (clip.image_rect && typeof clip.image_rect === 'object') {
    const r = clip.image_rect as { x?: number; y?: number; w?: number; h?: number };
    if (typeof r.w === 'number' && typeof r.h === 'number' && r.w > 0 && r.h > 0) {
      return {
        x: clamp01(r.x ?? 0),
        y: clamp01(r.y ?? 0),
        w: clamp01(r.w),
        h: clamp01(r.h),
      };
    }
  }
  if (clip.kind === 'caption') {
    return { x: 0.05, y: 0.72, w: 0.9, h: 0.24 };
  }
  return { x: 0, y: 0, w: 1, h: 1 };
}

/** 根据时间点 + 归一化 BBox 计算命中的可见片段（按轨道视觉顶层优先）与所属幕 `scene_id`。 */
export function hitTestClipsInBBox(
  timeline: Timeline,
  timeSec: number,
  bbox: NormalizedBBox,
  preferredClipIds: string[] = [],
): BBoxHitResult {
  const activeVisual: Clip[] = [];
  const sortedTracks = [...timeline.tracks].sort((a, b) => b.index - a.index);
  for (const track of sortedTracks) {
    if (track.hidden) continue;
    if (track.kind === 'audio' || track.kind === 'waveform') continue;
    for (const clip of track.clips) {
      if (clip.enabled === false) continue;
      if (timeSec < clip.start_sec - 0.02 || timeSec > clip.start_sec + clip.duration_sec + 0.02) {
        continue;
      }
      if (rectsIntersect(bbox, approxClipBBox(clip))) {
        activeVisual.push(clip);
      }
    }
  }

  // 将用户当前已选中的片段置顶，方便直接锁定目标素材
  const prefSet = new Set(preferredClipIds);
  activeVisual.sort((a, b) => Number(prefSet.has(b.id)) - Number(prefSet.has(a.id)));

  let sceneId = activeVisual.find((c) => c.scene_id)?.scene_id || '';
  if (!sceneId && Array.isArray(timeline.scenes)) {
    const span = timeline.scenes.find((s) => timeSec >= s.start_sec && timeSec <= s.end_sec);
    if (span) sceneId = span.scene_id;
  }

  return { clips: activeVisual, sceneId };
}

export interface CapturedCommentFrames {
  annotatedBlob: Blob | null;
  cropBlob: Blob | null;
  cropPreviewUrl: string;
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality = 0.88): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * 从当前预览画布离屏生成双帧图：
 * 1) `annotatedBlob`：整帧合成画面（长边 ≤1280px）+ 高亮红框与编号徽章；
 * 2) `cropBlob`：按 `bbox` 外扩 10% padding 裁剪的高清局部图。
 */
export async function captureCommentFrames(
  sourceCanvas: HTMLCanvasElement | null,
  frame: FrameRect,
  bbox: NormalizedBBox,
  badgeIndex: number,
): Promise<CapturedCommentFrames> {
  if (!sourceCanvas || frame.w <= 1 || frame.h <= 1) {
    return { annotatedBlob: null, cropBlob: null, cropPreviewUrl: '' };
  }
  const rect = sourceCanvas.getBoundingClientRect();
  if (rect.width <= 1 || rect.height <= 1) {
    return { annotatedBlob: null, cropBlob: null, cropPreviewUrl: '' };
  }
  const scaleX = sourceCanvas.width / rect.width;
  const scaleY = sourceCanvas.height / rect.height;

  const srcX = Math.max(0, Math.round(frame.x * scaleX));
  const srcY = Math.max(0, Math.round(frame.y * scaleY));
  const srcW = Math.max(1, Math.min(sourceCanvas.width - srcX, Math.round(frame.w * scaleX)));
  const srcH = Math.max(1, Math.min(sourceCanvas.height - srcY, Math.round(frame.h * scaleY)));

  try {
    // 1. 整帧标注图（长边 ≤ 1280）
    const maxEdge = 1280;
    const ratio = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const fullW = Math.max(1, Math.round(srcW * ratio));
    const fullH = Math.max(1, Math.round(srcH * ratio));
    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = fullW;
    fullCanvas.height = fullH;
    const fctx = fullCanvas.getContext('2d');
    if (fctx) {
      fctx.drawImage(sourceCanvas, srcX, srcY, srcW, srcH, 0, 0, fullW, fullH);
      const bx = bbox.x * fullW;
      const by = bbox.y * fullH;
      const bw = bbox.w * fullW;
      const bh = bbox.h * fullH;
      fctx.strokeStyle = '#EF4444';
      fctx.lineWidth = Math.max(2, Math.round(fullW / 360));
      fctx.strokeRect(bx, by, bw, bh);
      // 编号角标
      const badgeSize = Math.max(20, Math.round(fullW / 44));
      fctx.fillStyle = '#EF4444';
      fctx.fillRect(bx, Math.max(0, by - badgeSize), badgeSize + 6, badgeSize);
      fctx.fillStyle = '#FFFFFF';
      fctx.font = `bold ${Math.round(badgeSize * 0.65)}px sans-serif`;
      fctx.textAlign = 'center';
      fctx.textBaseline = 'middle';
      fctx.fillText(`#${badgeIndex}`, bx + (badgeSize + 6) / 2, Math.max(0, by - badgeSize) + badgeSize / 2);
    }

    // 2. 外扩 10% padding 裁剪图
    const padX = bbox.w * 0.1;
    const padY = bbox.h * 0.1;
    const cx0 = clamp01(bbox.x - padX);
    const cy0 = clamp01(bbox.y - padY);
    const cx1 = clamp01(bbox.x + bbox.w + padX);
    const cy1 = clamp01(bbox.y + bbox.h + padY);
    const cropSrcX = srcX + Math.round(cx0 * srcW);
    const cropSrcY = srcY + Math.round(cy0 * srcH);
    const cropSrcW = Math.max(1, Math.round((cx1 - cx0) * srcW));
    const cropSrcH = Math.max(1, Math.round((cy1 - cy0) * srcH));

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cropSrcW;
    cropCanvas.height = cropSrcH;
    const cctx = cropCanvas.getContext('2d');
    if (cctx) {
      cctx.drawImage(sourceCanvas, cropSrcX, cropSrcY, cropSrcW, cropSrcH, 0, 0, cropSrcW, cropSrcH);
    }

    const [annotatedBlob, cropBlob] = await Promise.all([
      canvasToBlob(fullCanvas, 'image/jpeg', 0.88),
      canvasToBlob(cropCanvas, 'image/jpeg', 0.9),
    ]);

    let cropPreviewUrl = '';
    try {
      cropPreviewUrl = cropCanvas.toDataURL('image/jpeg', 0.72);
    } catch {
      cropPreviewUrl = '';
    }

    return { annotatedBlob, cropBlob, cropPreviewUrl };
  } catch {
    // 跨域 tainted canvas 等异常时降级为无图（保留坐标与时间码上下文，不阻断批注）
    return { annotatedBlob: null, cropBlob: null, cropPreviewUrl: '' };
  }
}
