/**
 * Timeline data types — matching backend clipwright/schema/timeline.py
 * This is the core data contract: Agent output, editor loading, and user
 * modifications all operate on the same data model.
 */

export type ClipKind =
  | 'video'
  | 'audio'
  | 'text'
  | 'image'
  | 'caption'
  | 'shape'
  | 'waveform'
  | 'animation';

export type TransitionType =
  | 'hard_cut'
  | 'fade'
  | 'dissolve'
  | 'glitch'
  | 'pixel_dissolve'
  | 'slide'
  | 'wipe';

export type ImageFit = 'cover' | 'contain' | 'free';

export type TextAlign = 'left' | 'center' | 'right';

/** Keyframe for per-clip property animation */
export interface Keyframe {
  /** Normalized time within clip (0-1) */
  time: number;
  /** Property values at this keyframe */
  properties: Record<string, number>;
  /** Easing function name */
  easing?: string;
  /**
   * 自定义贝塞尔缓动（CSS `cubic-bezier(x1,y1,x2,y2)` 的两个控制点），由曲线编辑器写入。
   * **存在时优先于 `easing` 名字**——拖出来的曲线不该被名字覆盖。
   * x 夹在 [0,1]（时间单调），y 不限（允许过冲）。
   */
  bezier?: { x1: number; y1: number; x2: number; y2: number };
}

/** A single clip on the timeline */
export interface MaskRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** M4：口播视频自主构图运镜关键帧（time_sec 相对 clip 起点，单位秒）。 */
export interface FramingKeyframe {
  time_sec: number;
  /** 缩放倍率（缺省 1 = identity） */
  scale?: number;
  /** 相对画面中心的归一化水平平移（缺省 0；-0.25 = 左移 25% 画幅宽） */
  translate_x?: number;
  /** 相对画面中心的归一化垂直平移（缺省 0） */
  translate_y?: number;
  /** 归一化源裁切框（x/y/w/h，0..1；缺省/空 = 整帧） */
  crop_rect?: MaskRect | null;
  /** 输出画幅像素的圆角半径（缺省 0） */
  border_radius?: number;
  /** 缓动名（linear / ease-in / ease-out / ease-in-out / cubic-bezier(...) 等） */
  easing?: string;
}

export interface Clip {
  id: string;
  kind: ClipKind;
  asset_id: string;
  track_id: string;

  // Time
  start_sec: number;
  duration_sec: number;
  source_offset_sec: number;
  /** M1/M4：原片素材与源区间溯源（老工程缺省 undefined 完全兼容） */
  source_asset_id?: string | null;
  source_start_sec?: number | null;
  source_end_sec?: number | null;

  // Speed / Volume
  speed: number;
  volume: number;
  opacity: number;
  blend_mode?: string | null;
  enabled?: boolean;
  eq_preset?: string | null;
  /** M6: 音频淡入时长（秒），仅 audio/waveform 使用 */
  audio_fade_in_sec?: number | null;
  /** M6: 音频淡出时长（秒），仅 audio/waveform 使用 */
  audio_fade_out_sec?: number | null;
  label_color?: string | null;
  notes?: string | null;

  // Video effects (video / image only)
  fx_brightness?: number | null;   // 0-2, default 1
  fx_contrast?: number | null;     // 0-2, default 1
  fx_saturation?: number | null;   // 0-2, default 1
  fx_blur?: number | null;         // 0-10 px, default 0
  fx_hue?: number | null;          // 0-360 deg, default 0

  // Layout (video / image only)
  image_fit?: ImageFit | null;
  image_rect?: { x: number; y: number; w: number; h: number } | null;

  // M4: 蒙版（video / image only，预览裁剪到形状内）
  // O-遮罩升级：新增 polygon / star / heart 形状与旋转/羽化/反相
  mask_type?: 'none' | 'rect' | 'ellipse' | 'polygon' | 'star' | 'heart' | null;
  /** 归一化蒙版矩形 {x, y, w, h}，各值 0-1；多边形/星形/心形用中心与半径 */
  mask_rect?: MaskRect | null;
  /** polygon 边数 / star 角数（3-12，默认 5） */
  mask_points?: number | null;
  /** 蒙版旋转（度，-180~180） */
  mask_rotation?: number | null;
  /** 边缘羽化宽度（像素，0-50）；预览多圈描边近似，导出用 geq 线性过渡 */
  mask_feather?: number | null;
  /** 反相：保留形状之外（形状内部透明） */
  mask_inverted?: boolean | null;

  /** M4: 自主构图运镜关键帧（顶层字段；缺省/空数组 = identity） */
  framing_keyframes?: FramingKeyframe[] | null;

  /** C3: 嵌套序列 — 片段内嵌子时间线，预览递归合成 */
  nested_timeline?: Timeline | null;

  // Text content (text / caption only)
  text?: string | null;
  font?: string | null;
  font_size?: number | null;
  font_color?: string | null;
  text_align?: TextAlign | null;

  // Caption style (text / caption only) — aligned with backend schema/timeline.py
  font_weight?: string | null;
  font_italic?: boolean | null;
  letter_spacing?: number | null;
  stroke_width?: number | null;
  stroke_color?: string | null;
  shadow_x?: number | null;
  shadow_y?: number | null;
  shadow_color?: string | null;
  shadow_blur?: number | null;
  glow_color?: string | null;
  glow_width?: number | null;

  // Transitions
  transition_in?: string | null;
  transition_out?: string | null;
  transition_duration_sec?: number | null;

  // Shape (shape only)
  shape?: string | null;
  fill?: string | null;

  // Waveform (waveform only)
  bar_count?: number | null;
  bar_width?: number | null;

  // Keyframe animation
  keyframes: Keyframe[];

  // Extension metadata
  metadata: Record<string, unknown>;

  /** M2: 编组 ID — 同组片段一起移动/删除 */
  group_id?: string | null;

  /** M1: 一等幕/场景归属（预览框选批注、单幕增量重录与幕矩阵映射） */
  scene_id?: string | null;
  shot_id?: string | null;
}

/** A timeline track */
export interface Track {
  id: string;
  name: string;
  kind: ClipKind;
  index: number;
  clips: Clip[];
  locked: boolean;
  muted: boolean;
  /** M7: 隐藏轨道（时间轴与预览均跳过渲染） */
  hidden?: boolean;
  /** P2-03: 轨道级元数据（后端 sfx 标记等） */
  metadata?: Record<string, unknown>;
}

/** Complete timeline — unified format for Agent output and editor */
export interface Timeline {
  id: string;
  width: number;
  height: number;
  fps: number;
  duration_sec: number;
  tracks: Track[];
  /** M8: 时间轴标记（持久化 + 命名） */
  markers?: TimelineMarker[];
  /** M1: 一等幕/场景区间列表 */
  scenes?: TimelineSceneSpan[];
  /** 全局字幕生产配置（总开关/样式/双语/关键词/逐字高亮） */
  subtitle_config?: SubtitleProductionConfig;
  /** 全局章节标签与章节卡配置 */
  chapter_config?: ChapterProductionConfig;
  /** 字幕与章节惰性生成及永久留存状态账本 */
  subtitle_feature_state?: SubtitleFeatureState;
  /** P2-03: 时间线级元数据（后端消费：loudnorm 响度开关 / soft_subtitle 等） */
  metadata?: Record<string, unknown>;
}

export type BilingualLang = 'off' | 'en' | 'ja' | 'ko' | 'es';
export type SubtitlePosition = 'bottom' | 'high' | 'top';
export type ChapterTagPosition = 'top_left' | 'top_right';
export type FeatureGenStatus = 'not_generated' | 'generating' | 'ready' | 'error';

export interface CaptionWordTiming {
  word: string;
  start_sec: number;
  end_sec: number;
}

export interface CaptionKeywordSpan {
  text: string;
  start: number;
  end: number;
}

export interface SubtitleProductionConfig {
  enabled: boolean;
  font_family: string;
  font_weight: number;
  font_size: number;
  max_chars_per_line: number;
  font_color: string;
  stroke_color: string;
  stroke_width: number;
  position: SubtitlePosition;
  offset_y_px: number;
  bilingual_lang: BilingualLang;
  bilingual_font_scale: number;
  keyword_highlight: boolean;
  keyword_color: string;
  keyword_scale: number;
  word_highlight: boolean;
  word_highlight_color: string;
  word_dim_opacity: number;
}

export interface ChapterItem {
  id: string;
  scene_id?: string;
  index: number;
  title: string;
  start_sec: number;
  end_sec: number;
  card_duration_sec?: number;
}

export interface ChapterProductionConfig {
  chapter_tag_enabled: boolean;
  chapter_card_enabled: boolean;
  chapter_tag_position: ChapterTagPosition;
  chapters: ChapterItem[];
}

export interface SubtitleFeatureRecord {
  status: FeatureGenStatus;
  generated_at?: string;
  count?: number;
  source?: string;
  error?: string;
}

export interface SubtitleFeatureState {
  subtitles?: SubtitleFeatureRecord;
  bilingual?: Record<string, SubtitleFeatureRecord>;
  keyword_highlight?: SubtitleFeatureRecord;
  word_highlight?: SubtitleFeatureRecord;
  chapters?: SubtitleFeatureRecord;
}

export const DEFAULT_SUBTITLE_CONFIG: SubtitleProductionConfig = {
  enabled: true,
  font_family: 'Noto Sans SC',
  font_weight: 700,
  font_size: 60,
  max_chars_per_line: 18,
  font_color: '#FFFFFF',
  stroke_color: 'rgba(14, 20, 16, 0.9)',
  stroke_width: 2.0,
  position: 'bottom',
  offset_y_px: 0,
  bilingual_lang: 'off',
  bilingual_font_scale: 0.72,
  keyword_highlight: false,
  keyword_color: '#FACC15',
  keyword_scale: 1.15,
  word_highlight: false,
  word_highlight_color: '#4ADE80',
  word_dim_opacity: 0.55,
};

export const DEFAULT_CHAPTER_CONFIG: ChapterProductionConfig = {
  chapter_tag_enabled: false,
  chapter_card_enabled: true,
  chapter_tag_position: 'top_left',
  chapters: [],
};

/** M8: 时间轴标记 */
export interface TimelineMarker {
  time: number;
  name?: string;
}

/** M1: 时间轴幕/场景分区 */
export interface TimelineSceneSpan {
  scene_id: string;
  act_index: number;
  title: string;
  chapter_id?: string;
  start_sec: number;
  end_sec: number;
  shot_count?: number;
  status?: string;
  render_hash?: string;
  segment_path?: string;
}

/** Create an empty timeline with defaults (P2-02: 可传入设置项，不再只硬编 1080p30) */
export function createEmptyTimeline(
  id = '',
  opts?: { width?: number; height?: number; fps?: number },
): Timeline {
  return {
    id,
    width: opts?.width ?? 1920,
    height: opts?.height ?? 1080,
    fps: opts?.fps ?? 30,
    duration_sec: 0,
    tracks: [],
    markers: [],
  };
}

/** Create a default clip */
export function createDefaultClip(
  overrides: Partial<Clip> & { id: string; kind: ClipKind; track_id: string },
): Clip {
  return {
    asset_id: '',
    start_sec: 0,
    duration_sec: 5,
    source_offset_sec: 0,
    speed: 1,
    volume: 1,
    opacity: 1,
    enabled: true,
    blend_mode: null,
    label_color: null,
    notes: null,
    eq_preset: null,
    audio_fade_in_sec: null,
    audio_fade_out_sec: null,
    fx_brightness: null,
    fx_contrast: null,
    fx_saturation: null,
    fx_blur: null,
    fx_hue: null,
    image_fit: null,
    image_rect: null,
    mask_type: null,
    mask_rect: null,
    mask_points: null,
    mask_rotation: null,
    mask_feather: null,
    mask_inverted: null,
    nested_timeline: null,
    text: null,
    font: null,
    font_size: null,
    font_color: null,
    text_align: null,
    font_weight: null,
    font_italic: null,
    letter_spacing: null,
    stroke_width: null,
    stroke_color: null,
    shadow_x: null,
    shadow_y: null,
    shadow_color: null,
    shadow_blur: null,
    glow_color: null,
    glow_width: null,
    transition_in: null,
    transition_out: null,
    transition_duration_sec: null,
    shape: null,
    fill: null,
    bar_count: null,
    bar_width: null,
    keyframes: [],
    metadata: {},
    group_id: null,
    ...overrides,
  };
}

/** Track color mapping by kind */
export const TRACK_COLORS: Record<ClipKind, string> = {
  video: '#4F8CFF',
  audio: '#34D399',
  text: '#FBBF24',
  image: '#A855F7',
  caption: '#F59E0B',
  shape: '#8B5CF6',
  waveform: '#34D399',
  animation: '#FF6B6B',
};

/**
 * Compute total duration from tracks.
 *
 * This is the TIMELINE length (max end across all clips) and is intentionally
 * NOT clamped. The backend ASS renderer clamps each caption Dialogue end to the
 * actual output duration (Dialogue End = min(start + dur, actual duration)), so
 * a rendered caption tail can never exceed the timeline length. Keep this
 * function as-is: the timeline duration and the ASS-clamped caption end stay
 * consistent by construction.
 */
export function computeTotalDuration(tracks: Track[]): number {
  let maxEnd = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      const end = clip.start_sec + clip.duration_sec;
      if (end > maxEnd) maxEnd = end;
    }
  }
  return maxEnd;
}

/** M4 / REV-02：片段级三类独立锁 */
export interface ClipLocks {
  lock_asset?: boolean;
  lock_source_window?: boolean;
  lock_timeline_slot?: boolean;
}

/** M4 / REV-01：剪辑决定备选素材条目 */
export interface CandidateAlternative {
  asset_id: string;
  window_id?: string;
  shot_ref?: string;
  title?: string;
  rank?: number;
  final_score?: number | null;
  verification?: 'verified' | 'unverified' | 'unavailable' | 'rejected' | string;
  source_in_sec?: number | null;
  source_out_sec?: number | null;
  rights?: Record<string, unknown>;
}

/** M4 / REV-01：剪辑决定溯源详情（对应 GET /api/task/{id}/edit-decisions/{decision_id}） */
export interface CutDecisionInspection {
  schema_version: number;
  task_id: string;
  decision_id: string;
  need_id: string;
  scene_ids: string[];
  phrase_ids: string[];
  planned_ref: string;
  actual_window_id: string;
  asset_id: string;
  media_mode: 'direct_source' | 'pretrimmed' | string;
  source_range_sec: [number, number];
  timeline_range_sec: [number, number];
  rank: number;
  reason: string;
  override_reason: string;
  locks: ClipLocks;
  alternatives: CandidateAlternative[];
  alternatives_total: number;
  next_cursor: number | null;
}

/** M4 / REV-02：局部修改提案冲突项 */
export interface EditProposalConflict {
  code: string;
  clip_id?: string;
  track_id?: string;
  message: string;
}

/** M4 / REV-02：局部修改提案差异摘要 */
export interface EditProposalDiff {
  touched_clips: Array<{
    clip_id: string;
    track_id: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  }>;
  affected_tracks: string[];
  adjacent_transitions: Array<{ clip_id: string; edge: string; transition: string }>;
  audio_affected: boolean;
  captions_affected: boolean;
  animations_affected: boolean;
  duration_delta_sec: number;
}

/** M4 / REV-02 & REV-03：局部剪辑提案记录 */
export interface EditProposal {
  schema_version: number;
  proposal_id: string;
  project_id: string;
  task_id: string;
  run_id: string;
  base_revision: number;
  board_revision: number;
  policy_digest: string;
  dependency_digest: string;
  touched_ids: string[];
  diff: EditProposalDiff;
  conflicts: EditProposalConflict[];
  status: 'pending' | 'applied' | 'cancelled' | 'stale' | 'undone';
  applied_revision: number | null;
  pre_apply_version_id: string;
}

export interface EditProposalApplyReceipt {
  schema_version: number;
  proposal_id: string;
  project_id: string;
  status: 'applied';
  applied_revision: number;
  pre_apply_version_id: string;
  idempotency_key: string;
  diff: EditProposalDiff;
}

export interface EditProposalUndoReceipt {
  schema_version: number;
  proposal_id: string;
  project_id: string;
  status: 'undone';
  restored_version_id: string;
  revision: number;
  idempotency_key: string;
}
