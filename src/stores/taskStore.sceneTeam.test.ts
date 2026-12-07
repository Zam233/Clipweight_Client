import { describe, it, expect, beforeEach } from 'vitest';
import { useTaskStore } from './taskStore';
import { useVisualCommentStore } from './visualCommentStore';

describe('taskStore M1/M2 SSE folding (sceneTeam & visual_comment_status)', () => {
  beforeEach(() => {
    useTaskStore.getState().reset();
    useVisualCommentStore.getState().resetForProject('p_test');
  });

  it('folds scene_team_init, scene_status_update, subagent_state_change and visual_comment_status in O(1)', () => {
    useTaskStore.setState({ activeTaskId: 'task_team_1' });
    useVisualCommentStore.getState().mergeSubmittedComments([
      {
        comment_id: 'vc_1',
        project_id: 'p_test',
        session_id: 's_1',
        time_sec: 10,
        timecode: '00:10.00',
        scene_id: 'A02',
        target_clip_ids: [],
        target_asset_ids: [],
        bbox: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 },
        canvas_size: { width: 1920, height: 1080 },
        comment: 'fix text',
        annotated_frame_path: '',
        crop_frame_path: '',
        attached_material_paths: [],
        status: 'resolving',
        resolution_note: '',
      },
    ]);

    const apply = useTaskStore.getState().applyEvent;
    apply({
      seq: 1,
      type: 'scene_team_init',
      ts: '2026-12-07T00:00:00Z',
      message: 'init',
      detail: {
        scenes: [
          { scene_id: 'A01', title: '开场', status: 'pending' },
          { scene_id: 'A02', title: '高潮', status: 'running', subagent_id: 'sa_a02' },
        ],
      },
    }, 'task_team_1');

    apply({
      seq: 2,
      type: 'scene_status_update',
      ts: '2026-12-07T00:00:01Z',
      message: 'done',
      detail: { scene_id: 'A02', status: 'done', subagent_id: 'sa_a02' },
    }, 'task_team_1');

    apply({
      seq: 3,
      type: 'subagent_state_change',
      ts: '2026-12-07T00:00:02Z',
      message: 'idle',
      detail: { subagent_id: 'sa_a02', state: 'idle' },
    }, 'task_team_1');

    apply({
      seq: 4,
      type: 'visual_comment_status',
      ts: '2026-12-07T00:00:03Z',
      message: 'resolved',
      detail: { comment_id: 'vc_1', status: 'resolved', resolution_note: '已修复 A02 文本' },
    }, 'task_team_1');

    const st = useTaskStore.getState();
    expect(st.sceneStatusById['A01'].status).toBe('pending');
    expect(st.sceneStatusById['A02'].status).toBe('done');
    expect(st.subagentsById['sa_a02'].state).toBe('idle');

    const vc = useVisualCommentStore.getState().comments.find((c) => c.comment_id === 'vc_1');
    expect(vc?.status).toBe('resolved');
    expect(vc?.resolution_note).toBe('已修复 A02 文本');
  });
});
