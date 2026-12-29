// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { TimingSection } from './TimingSection';
import { useProjectStore } from '@/stores/projectStore';
import { useTaskStore } from '@/stores/taskStore';
import { useTimelineStore } from '@/stores/timelineStore';
import type { Clip } from '@/types/timeline';

const mockCreate = vi.fn();
const mockApply = vi.fn();
const mockCancel = vi.fn();
const mockUndo = vi.fn();
const mockLoad = vi.fn();
const mockGetDecision = vi.fn();

vi.mock('@/services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/api')>();
  return {
    ...actual,
    editProposalApi: {
      create: (...a: unknown[]) => mockCreate(...a),
      apply: (...a: unknown[]) => mockApply(...a),
      cancel: (...a: unknown[]) => mockCancel(...a),
      undo: (...a: unknown[]) => mockUndo(...a),
    },
    projectApi: {
      ...actual.projectApi,
      load: (...a: unknown[]) => mockLoad(...a),
    },
    taskApi: {
      ...actual.taskApi,
      getEditDecision: (...a: unknown[]) => mockGetDecision(...a),
    },
  };
});

function sampleClip(withProvenance = true): Clip {
  return {
    id: 'c_1',
    kind: 'video',
    asset_id: 'raw.mp4',
    track_id: 't_1',
    start_sec: 1.0,
    duration_sec: 3.0,
    source_offset_sec: 42.5,
    source_asset_id: withProvenance ? 'asset_raw' : null,
    source_start_sec: withProvenance ? 42.5 : null,
    source_end_sec: withProvenance ? 45.5 : null,
    speed: 1,
    volume: 1,
    opacity: 1,
    keyframes: [],
    metadata: withProvenance
      ? {
          decision_id: 'dec_1',
          actual_window_id: 'win_tail',
          actual_shot_ref: 'asset:abcdef123456#s1',
          verification: 'verified',
          media_mode: 'direct_source',
          local_path: '/ws/materials/video/raw.mp4',
          alternatives: [
            {
              asset_id: 'alt_2',
              window_id: 'win_alt_2',
              title: '备选镜头2',
              source_in_sec: 10,
              source_out_sec: 14,
              verification: 'verified',
            },
          ],
        }
      : {},
  };
}

describe('TimingSection provenance, context preview & inline proposal lifecycle (REV-01..03)', () => {
  afterEach(() => cleanup());
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    useProjectStore.getState().resetProject();
    useProjectStore.getState().setProjectId('proj_ui');
    useProjectStore.getState().setProjectRevision(4);
    useTaskStore.setState({ activeTaskId: 'task_ui' });
    useTimelineStore.getState().setTimeline({
      id: 'tl_ui',
      width: 1920,
      height: 1080,
      fps: 30,
      duration_sec: 6,
      tracks: [
        {
          id: 't_1',
          name: '视频轨',
          kind: 'video',
          index: 0,
          locked: false,
          muted: false,
          clips: [sampleClip(true)],
        },
      ],
    });
  });

  it('shows contextual preview, creates proposal, applies, and undoes cleanly', async () => {
    mockCreate.mockResolvedValue({
      schema_version: 1,
      proposal_id: 'prop_9',
      project_id: 'proj_ui',
      task_id: 'task_ui',
      run_id: '',
      base_revision: 4,
      board_revision: 0,
      policy_digest: '',
      dependency_digest: 'd1',
      touched_ids: ['c_1'],
      conflicts: [],
      status: 'pending',
      applied_revision: null,
      pre_apply_version_id: '',
      diff: {
        touched_clips: [],
        affected_tracks: ['t_1'],
        adjacent_transitions: [],
        audio_affected: false,
        captions_affected: false,
        animations_affected: false,
        duration_delta_sec: 0,
      },
    });
    mockApply.mockResolvedValue({
      schema_version: 1,
      proposal_id: 'prop_9',
      project_id: 'proj_ui',
      status: 'applied',
      applied_revision: 5,
      pre_apply_version_id: 'v_prev',
      idempotency_key: 'apply_prop_9',
      diff: {
        touched_clips: [],
        affected_tracks: ['t_1'],
        adjacent_transitions: [],
        audio_affected: false,
        captions_affected: false,
        animations_affected: false,
        duration_delta_sec: 0,
      },
    });
    mockUndo.mockResolvedValue({
      schema_version: 1,
      proposal_id: 'prop_9',
      project_id: 'proj_ui',
      status: 'undone',
      restored_version_id: 'v_prev',
      revision: 6,
      idempotency_key: 'undo_prop_9',
    });
    mockLoad.mockResolvedValue({ id: 'proj_ui', revision: 5, timeline: useTimelineStore.getState().timeline });

    render(
      <TimingSection
        clip={sampleClip(true)}
        pushHistory={vi.fn()}
        set={vi.fn()}
        reportLearn={vi.fn()}
      />,
    );

    // 展开“采用依据与备选”折叠区
    fireEvent.click(screen.getByText('采用依据与备选'));

    // 带前后文试看原片（不写时间线）
    fireEvent.click(screen.getByTestId('clip-context-preview-btn'));
    expect(screen.getByTestId('clip-context-preview-box').textContent).toContain('40.5s – 47.5s');

    // 点击备选“替换” → 展示提案卡片 → 应用 → 撤销
    fireEvent.click(screen.getByTestId('propose-alt-0'));
    await waitFor(() => expect(screen.getByTestId('inline-proposal-card')).toBeTruthy());
    expect(mockCreate).toHaveBeenCalledWith(
      'proj_ui',
      expect.objectContaining({ base_revision: 4, target_clip_ids: ['c_1'] }),
    );

    fireEvent.click(screen.getByTestId('inline-proposal-apply'));
    await waitFor(() => expect(screen.getByTestId('inline-proposal-undo')).toBeTruthy());
    expect(useProjectStore.getState().projectRevision).toBe(5);

    fireEvent.click(screen.getByTestId('inline-proposal-undo'));
    await waitFor(() => expect(mockUndo).toHaveBeenCalledTimes(1));
    expect(useProjectStore.getState().projectRevision).toBe(6);
  });

  it('shows 无历史依据 for legacy clips without provenance', () => {
    render(
      <TimingSection
        clip={sampleClip(false)}
        pushHistory={vi.fn()}
        set={vi.fn()}
        reportLearn={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText('采用依据与备选'));
    expect(screen.getByText('无历史依据')).toBeTruthy();
  });
});
