/**
 * projectSubtitles API — 项目级字幕与章节生产接口（S3-FE-1）。
 */
import { getApiClient } from './client';
import type {
  ChapterProductionConfig,
  Clip,
  SubtitleFeatureState,
  SubtitleProductionConfig,
} from '@/types/timeline';

export interface ProjectSubtitleConfigResponse {
  project_id: string;
  subtitle_config: SubtitleProductionConfig;
  chapter_config: ChapterProductionConfig;
  feature_state: SubtitleFeatureState;
  ensured_actions?: Array<{
    feature: string;
    lang?: string;
    status: string;
    updated_count: number;
    llm_called: boolean;
  }>;
  clips?: Clip[];
}

export interface EnsureFeatureResponse {
  project_id: string;
  feature: string;
  lang?: string;
  status: 'cached' | 'generated' | 'incremental_updated' | 'skipped';
  updated_count: number;
  total_count: number;
  source?: string;
  llm_called: boolean;
  feature_state: SubtitleFeatureState;
  chapter_config?: ChapterProductionConfig;
  clips?: Clip[];
}

export interface ProofreadDiffPiece {
  type: 'equal' | 'delete' | 'insert';
  text: string;
}

export interface ProofreadCorrection {
  index: number;
  clip_id?: string;
  before: string;
  after: string;
  similarity: number;
  diffs?: ProofreadDiffPiece[];
}

export interface SubtitleBatchMatch {
  clip_id: string;
  field: string;
  before: string;
  after: string;
  count: number;
}

export const projectSubtitlesApi = {
  getConfig: async (projectId: string): Promise<ProjectSubtitleConfigResponse> => {
    const { data } = await getApiClient().get<ProjectSubtitleConfigResponse>(
      `/api/project/${encodeURIComponent(projectId)}/subtitles/config`,
    );
    return data;
  },

  patchConfig: async (
    projectId: string,
    body: {
      subtitle_config?: Partial<SubtitleProductionConfig>;
      chapter_config?: Partial<ChapterProductionConfig>;
      auto_ensure?: boolean;
      force_regenerate?: boolean;
    },
  ): Promise<ProjectSubtitleConfigResponse> => {
    const { data } = await getApiClient().patch<ProjectSubtitleConfigResponse>(
      `/api/project/${encodeURIComponent(projectId)}/subtitles/config`,
      body,
    );
    return data;
  },

  ensureFeature: async (
    projectId: string,
    body: {
      feature: 'subtitles' | 'bilingual' | 'keyword_highlight' | 'word_highlight' | 'chapters';
      lang?: string;
      force?: boolean;
      script_text?: string;
      audio_path?: string;
    },
  ): Promise<EnsureFeatureResponse> => {
    const { data } = await getApiClient().post<EnsureFeatureResponse>(
      `/api/project/${encodeURIComponent(projectId)}/subtitles/ensure-feature`,
      body,
    );
    return data;
  },

  batch: async (
    projectId: string,
    body: {
      scope?: { clip_ids?: string[]; scene_ids?: string[]; start_sec?: number; end_sec?: number };
      find_replace?: {
        find: string;
        replace: string;
        regex?: boolean;
        case_sensitive?: boolean;
        include_bilingual?: boolean;
      };
      style_patch?: Record<string, unknown>;
      shift_ms?: number;
      merge_ids?: string[];
      edits?: Array<Record<string, unknown>>;
      dry_run?: boolean;
    },
  ): Promise<{
    project_id: string;
    dry_run: boolean;
    hit_count: number;
    updated_count: number;
    updated_ids: string[];
    matches: SubtitleBatchMatch[];
    clips: Clip[];
  }> => {
    const { data } = await getApiClient().post(
      `/api/project/${encodeURIComponent(projectId)}/subtitles/batch`,
      body,
    );
    return data;
  },

  proofread: async (
    projectId: string,
    body: { reference_script?: string; apply?: boolean },
  ): Promise<{
    project_id: string;
    corrections: ProofreadCorrection[];
    applied_count: number;
    clips: Clip[];
  }> => {
    const { data } = await getApiClient().post(
      `/api/project/${encodeURIComponent(projectId)}/subtitles/proofread`,
      body,
    );
    return data;
  },

  resegment: async (
    projectId: string,
    body: { max_chars_per_line?: number; split_mode?: 'punctuation' | 'sentence'; apply?: boolean },
  ): Promise<{
    project_id: string;
    before_count: number;
    after_count: number;
    segments: Array<{ index: number; start_sec: number; end_sec: number; text: string }>;
    clips: Clip[];
  }> => {
    const { data } = await getApiClient().post(
      `/api/project/${encodeURIComponent(projectId)}/subtitles/resegment`,
      body,
    );
    return data;
  },

  realign: async (
    projectId: string,
    body?: { max_scene_drift_sec?: number },
  ): Promise<{
    project_id: string;
    aligned_count: number;
    max_drift_sec: number;
    drift_within_limit: boolean;
    clips: Clip[];
  }> => {
    const { data } = await getApiClient().post(
      `/api/project/${encodeURIComponent(projectId)}/subtitles/realign`,
      body ?? {},
    );
    return data;
  },

  importSubtitles: async (
    projectId: string,
    body: { content: string; format?: string; mode?: 'replace' | 'append' },
  ): Promise<{
    project_id: string;
    imported_count: number;
    total_count: number;
    clips: Clip[];
  }> => {
    const { data } = await getApiClient().post(
      `/api/project/${encodeURIComponent(projectId)}/subtitles/import`,
      body,
    );
    return data;
  },

  exportSubtitles: async (
    projectId: string,
    body: { format?: 'srt' | 'vtt' | 'ass' | 'json'; include_bilingual?: boolean; styled?: boolean },
  ): Promise<{
    project_id: string;
    format: string;
    count: number;
    content: string;
    filename: string;
  }> => {
    const { data } = await getApiClient().post(
      `/api/project/${encodeURIComponent(projectId)}/subtitles/export`,
      body,
    );
    return data;
  },

  patchPlanSubtitleChapter: async (
    sessionId: string,
    body: {
      subtitle_config?: Partial<SubtitleProductionConfig>;
      chapter_config?: Partial<ChapterProductionConfig>;
    },
  ): Promise<{
    session_id: string;
    subtitle_config?: SubtitleProductionConfig;
    chapter_config?: ChapterProductionConfig;
    production_plan?: Record<string, unknown>;
  }> => {
    const { data } = await getApiClient().patch(
      `/api/requirements/${encodeURIComponent(sessionId)}/plan/subtitle-chapter`,
      body,
    );
    return data;
  },
};
