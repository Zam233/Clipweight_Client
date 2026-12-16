/** Harness 化创作入口前端类型（#13）；展示字段一律经 asText/textList 渲染。 */

export interface MediaProbe {
  duration_sec?: number;
  width?: number;
  height?: number;
  fps?: number;
  has_video?: boolean;
  has_audio?: boolean;
  video_codec?: string;
  audio_codec?: string;
  sample_rate?: number;
  channels?: number;
  bit_rate?: number;
}

export interface VisionSummary {
  status?: string;
  summary?: string;
  tags?: string[];
  ocr_text?: string;
  provider?: string;
}

export interface WordTiming {
  word?: string;
  start_sec?: number;
  end_sec?: number;
}

export interface TranscriptSegment {
  start_sec?: number;
  end_sec?: number;
  text?: string;
  words?: WordTiming[];
}

export interface SilenceSpan {
  start_sec?: number;
  end_sec?: number;
  where?: string;
}

export interface AudioRecognition {
  has_speech?: boolean | null;
  language?: string;
  transcript?: string;
  segments?: TranscriptSegment[];
  silences?: SilenceSpan[];
  duration_sec?: number;
}

export interface VideoRecognition {
  scene_cuts_sec?: number[];
  keyframe_paths?: string[];
}

export interface MusicRecognition {
  bpm?: number | null;
  mood?: string;
  climax_spans?: Array<Record<string, unknown>>;
}

export interface AssetRecognition {
  asset_id?: string;
  project_id?: string;
  rel_path?: string;
  media_kind?: string;
  role?: string;
  status?: string;
  error?: string;
  probe?: MediaProbe | null;
  vision?: VisionSummary | null;
  audio?: AudioRecognition | null;
  video?: VideoRecognition | null;
  music?: MusicRecognition | null;
  sources?: Record<string, string>;
  recognition_version?: number;
  created_at?: string;
  updated_at?: string;
}

export interface RecognitionSummary {
  status: string;
  error?: string;
  summary: {
    duration_sec?: number;
    width?: number;
    height?: number;
    vision_summary?: string;
    vision_tags?: string[];
    has_speech?: boolean | null;
    transcript_preview?: string;
    silence_count?: number;
    scene_cut_count?: number;
  };
}

export type TtsPreferenceMode = 'auto' | 'force_tts' | 'uploaded_dub';

export interface TtsPreference {
  mode: TtsPreferenceMode;
  voice_id?: string | null;
  auto_dub?: boolean;
  audio_path?: string;
}

export interface AudioStrategyDecision {
  mode: 'use_original_speech' | 'generate_tts' | 'use_uploaded_dub' | 'bgm_or_silent_only' | string;
  skip_tts: boolean;
  voice_id?: string | null;
  audio_path?: string;
  speech_asset_ids?: string[];
  reason?: string;
  decided_by?: string;
  updated_at?: string;
}

/** /create 创作台纯本地暂存文件（点击「发送」前零后端请求） */
export interface StagedHarnessFile {
  id: string;
  file: File;
  fileName: string;
  kind: 'video' | 'audio' | 'image' | 'other';
  size: number;
  mimeType: string;
  /** 仅前端使用的本地 ObjectURL 预览（图片/视频）；移除或重置时自动 revoke */
  previewUrl?: string;
}

/** 入口上传的素材条目（前端状态） */
export interface HarnessAsset {
  id: string;
  /** 后端 asset_id（sha256/rel_path）；上传完成前为空 */
  assetId: string;
  relPath: string;
  fileName: string;
  kind: string;
  size: number;
  status: string;
  error?: string;
  /** 仅前端使用的本地 ObjectURL 预览（图片/视频首帧）；移除或重置时自动 revoke */
  previewUrl?: string;
  recognition?: AssetRecognition | null;
}

export interface SpeechEditItem {
  id: string;
  action: 'keep' | 'cut' | string;
  src_start_sec: number;
  src_end_sec: number;
  order?: number;
  reason_code?: string;
  reason?: string;
  text?: string;
  source?: string;
}

export interface SpeechEditOverlay {
  type?: string;
  after_item_id?: string;
  asset_id?: string;
  duration_sec?: number;
  metadata?: Record<string, unknown>;
}

export interface SpeechEditPlan {
  plan_id: string;
  version: number;
  source_asset_id?: string;
  source_path?: string;
  source_duration_sec?: number;
  fps?: number;
  items: SpeechEditItem[];
  overlays?: SpeechEditOverlay[];
  estimated_duration_sec?: number;
  status?: string;
  decided_by?: Record<string, unknown>;
  provenance?: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
}
