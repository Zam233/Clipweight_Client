/**
 * TransformOverlay — 预览画布变换手柄与吸附参考线绘制（WP-2.1 从 PreviewPanel.tsx 拆出）。
 */
import type { Clip, Timeline } from '@/types/timeline';
import type { FrameRect } from '../frameGeometry';
import { transformHandleLayout, type SnapGuide } from '../transformHandles';
import { interpolatedTransformAt } from '../engine/compositor';

/**
 * 绘制变换手柄与吸附参考线（仅在选中 video/image 片段且未播放时显示）。
 */
export function drawTransformOverlay(
  ctx: CanvasRenderingContext2D,
  timeline: Timeline,
  t: number,
  frame: FrameRect,
  selectedClipIds: string[],
  guides: SnapGuide[],
  isPlaying = false,
): void {
  if (isPlaying) return;
  const id = selectedClipIds[0];
  if (!id) return;
  let target: Clip | null = null;
  for (const track of timeline.tracks) {
    if (track.hidden) continue;
    for (const clip of track.clips) {
      if (clip.id !== id) continue;
      if (clip.kind !== 'video' && clip.kind !== 'image') return;
      if (t < clip.start_sec || t >= clip.start_sec + clip.duration_sec) return;
      target = clip;
    }
  }
  if (!target) return;

  const layout = transformHandleLayout(frame, interpolatedTransformAt(target, t));

  // 吸附参考线（先画，手柄压在上面）
  if (guides.length > 0) {
    ctx.save();
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    for (const guide of guides) {
      ctx.beginPath();
      if (guide.axis === 'v') {
        ctx.moveTo(guide.at + 0.5, frame.fy);
        ctx.lineTo(guide.at + 0.5, frame.fy + frame.fh);
      } else {
        ctx.moveTo(frame.fx, guide.at + 0.5);
        ctx.lineTo(frame.fx + frame.fw, guide.at + 0.5);
      }
      ctx.stroke();
      ctx.fillStyle = '#34D399';
      ctx.font = "500 11px 'Inter','Noto Sans SC',sans-serif";
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      if (guide.axis === 'v') ctx.fillText(guide.label, guide.at + 4, frame.fy + frame.fh - 4);
      else ctx.fillText(guide.label, frame.fx + 4, guide.at - 3);
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 元素轮廓（旋转后的四边形）
  ctx.save();
  ctx.strokeStyle = '#4F8CFF';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  layout.corners.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();

  // 旋转手柄连线
  const rotateHandle = layout.handles.find((h) => h.anchor === 'rotate');
  const topMid = [
    (layout.corners[0][0] + layout.corners[1][0]) / 2,
    (layout.corners[0][1] + layout.corners[1][1]) / 2,
  ];
  if (rotateHandle) {
    ctx.beginPath();
    ctx.moveTo(topMid[0], topMid[1]);
    ctx.lineTo(rotateHandle.x, rotateHandle.y);
    ctx.stroke();
  }

  // 手柄
  for (const handle of layout.handles) {
    ctx.beginPath();
    if (handle.anchor === 'rotate') {
      ctx.fillStyle = '#34D399';
      ctx.arc(handle.x, handle.y, 5, 0, Math.PI * 2);
    } else {
      ctx.fillStyle = '#4F8CFF';
      ctx.rect(handle.x - 5, handle.y - 5, 10, 10);
    }
    ctx.fill();
    ctx.strokeStyle = '#0E101A';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}
