/**
 * 预览画布框选批注（Visual Region Comment）前端数据契约（M1-FE-1）。
 * 与后端 `clipwright/schema/visual_comment.py` 严格对齐。
 */

export type VisualCommentStatus =
  | 'draft'
  | 'submitted'
  | 'resolving'
  | 'resolved'
  | 'needs_user_input';

export interface NormalizedBBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CanvasSize {
  width: number;
  height: number;
}

export interface VisualComment {
  comment_id: string;
  project_id: string;
  session_id: string;
  time_sec: number;
  timecode: string;
  scene_id: string;
  target_clip_ids: string[];
  target_asset_ids: string[];
  bbox: NormalizedBBox;
  canvas_size: CanvasSize;
  comment: string;
  annotated_frame_path: string;
  crop_frame_path: string;
  attached_material_paths: string[];
  status: VisualCommentStatus;
  resolution_note: string;
  created_at?: number;
  updated_at?: number;
}

/** 前端本地待发送草稿（携带尚未上传落盘的 Blob 与缩略图预览） */
export interface VisualCommentDraft extends VisualComment {
  status: 'draft';
  annotatedBlob?: Blob | null;
  cropBlob?: Blob | null;
  cropPreviewUrl?: string;
  attachedFiles?: File[];
}
