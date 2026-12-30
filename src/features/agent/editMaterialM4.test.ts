import { describe, it, expect, vi, beforeEach } from 'vitest';
import { computeTimelineDiff, mergeTimeline } from './timelineDiff';
import type { Timeline } from '@/types/timeline';
import { editProposalApi, versionApi } from '@/services/api/project';
import { workspaceApi } from '@/services/api/workspace';
import { taskApi } from '@/services/api/task';

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock('@/services/api/client', () => ({
  getApiClient: () => ({
    get: mockGet,
    post: mockPost,
    put: vi.fn(),
    delete: vi.fn(),
  }),
}));

function makeTimeline(overrides?: Partial<Timeline>): Timeline {
  return {
    id: 'tl_1',
    width: 1920,
    height: 1080,
    fps: 30,
    duration_sec: 6,
    tracks: [
      {
        id: 't_v',
        name: '视频轨',
        kind: 'video',
        index: 0,
        locked: false,
        muted: false,
        clips: [
          {
            id: 'c1',
            kind: 'video',
            asset_id: 'old.mp4',
            track_id: 't_v',
            start_sec: 0,
            duration_sec: 3,
            source_offset_sec: 0,
            source_asset_id: 'asset_old',
            source_start_sec: 0,
            source_end_sec: 3,
            speed: 1,
            volume: 1,
            opacity: 1,
            keyframes: [],
            metadata: {
              locks: { lock_asset: true },
            },
          },
          {
            id: 'c2',
            kind: 'video',
            asset_id: 'free.mp4',
            track_id: 't_v',
            start_sec: 3,
            duration_sec: 3,
            source_offset_sec: 0,
            speed: 1,
            volume: 1,
            opacity: 1,
            keyframes: [],
            metadata: {},
          },
        ],
      },
      {
        id: 't_a',
        name: '音频轨',
        kind: 'audio',
        index: 1,
        locked: true,
        muted: false,
        clips: [
          {
            id: 'a1',
            kind: 'audio',
            asset_id: 'voice.wav',
            track_id: 't_a',
            start_sec: 0,
            duration_sec: 6,
            source_offset_sec: 0,
            speed: 1,
            volume: 1,
            opacity: 1,
            keyframes: [],
            metadata: {},
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('M4 timelineDiff lock protection & impact summary (REV-02 / REV-03)', () => {
  it('detects clip lock and track lock conflicts and refuses to overwrite locked items on merge', () => {
    const current = makeTimeline();
    const proposed = structuredClone(current);
    // 尝试改动锁定素材的 c1、改动未锁定的 c2、以及删除锁定音轨上的 a1
    proposed.tracks[0].clips[0].asset_id = 'hijacked.mp4';
    proposed.tracks[0].clips[1].asset_id = 'replaced.mp4';
    proposed.tracks[1].locked = false;
    proposed.tracks[1].clips = [];

    const diff = computeTimelineDiff(current, proposed);
    expect(diff.impact).toBeDefined();
    expect(diff.impact!.audioAffected).toBe(true);
    expect(diff.impact!.lockConflicts.some((c) => c.clipId === 'c1' && c.code === 'lock_asset')).toBe(true);
    expect(diff.impact!.lockConflicts.some((c) => c.clipId === 'a1' && c.code === 'track_locked')).toBe(true);

    const merged = mergeTimeline(current, diff, new Set(['c1', 'c2']), new Set(['a1']));
    // c1 保持原素材；c2 正常替换；锁定音轨不被解锁，a1 不被删除
    expect(merged.tracks[0].clips[0].asset_id).toBe('old.mp4');
    expect(merged.tracks[0].clips[1].asset_id).toBe('replaced.mp4');
    expect(merged.tracks[1].locked).toBe(true);
    expect(merged.tracks[1].clips.map((c) => c.id)).toEqual(['a1']);
  });
});

describe('M4 API clients (editProposalApi / versionApi.restoreById / workspaceApi.analysis / taskApi.getEditDecision)', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockPost.mockReset();
  });

  it('calls backend proposal, stable version restore, analysis, and decision endpoints', async () => {
    mockPost.mockResolvedValue({ data: { schema_version: 1, status: 'pending' } });
    mockGet.mockResolvedValue({ data: { schema_version: 1, items: [] } });

    await editProposalApi.create('proj_1', {
      base_revision: 2,
      target_clip_ids: ['c1'],
      replacement: { asset_id: 'a2' },
    });
    expect(mockPost).toHaveBeenCalledWith(
      '/api/project/proj_1/edit-proposals',
      expect.objectContaining({ base_revision: 2 }),
    );

    await editProposalApi.apply('proj_1', 'prop_1', {
      base_revision: 2,
      idempotency_key: 'idem_1',
    });
    expect(mockPost).toHaveBeenCalledWith(
      '/api/project/proj_1/edit-proposals/prop_1/apply',
      { base_revision: 2, idempotency_key: 'idem_1' },
    );

    await editProposalApi.undo('proj_1', 'prop_1', {
      current_revision: 3,
      idempotency_key: 'idem_u1',
    });
    expect(mockPost).toHaveBeenCalledWith(
      '/api/project/proj_1/edit-proposals/prop_1/undo',
      { current_revision: 3, idempotency_key: 'idem_u1' },
    );

    await versionApi.restoreById('proj_1', 'v_abc123');
    expect(mockPost).toHaveBeenCalledWith('/api/project/proj_1/versions/by-id/v_abc123/restore');

    await workspaceApi.analysis('proj_1', { offset: 0, limit: 20 });
    expect(mockGet).toHaveBeenCalledWith('/api/workspace/proj_1/analysis', {
      params: { offset: 0, limit: 20 },
    });

    await taskApi.getEditDecision('task_1', 'dec_1', { alt_cursor: 0, alt_limit: 2 });
    expect(mockGet).toHaveBeenCalledWith('/api/task/task_1/edit-decisions/dec_1', {
      params: { alt_cursor: 0, alt_limit: 2 },
    });
  });
});
