import { beforeEach, describe, expect, it } from 'vitest';
import { useVisualCommentStore } from './visualCommentStore';
import { useHistoryStore } from './historyStore';
import type { VisualCommentDraft } from '@/types/visualComment';

function makeDraft(id: string, overrides: Partial<VisualCommentDraft> = {}): VisualCommentDraft {
  return {
    comment_id: id,
    project_id: 'proj_1',
    session_id: 'sess_1',
    time_sec: 12.5,
    timecode: '00:12.50',
    scene_id: 'A02',
    target_clip_ids: ['clip_1'],
    target_asset_ids: ['asset_1'],
    bbox: { x: 0.1, y: 0.2, w: 0.3, h: 0.2 },
    canvas_size: { width: 1920, height: 1080 },
    comment: '把这段文字居中',
    annotated_frame_path: '',
    crop_frame_path: '',
    attached_material_paths: [],
    status: 'draft',
    resolution_note: '',
    ...overrides,
  };
}

describe('visualCommentStore (M1-FE-1)', () => {
  beforeEach(() => {
    useVisualCommentStore.getState().resetForProject('proj_1');
    useHistoryStore.getState().clear();
  });

  it('adds, updates, removes drafts without polluting historyStore', () => {
    const store = useVisualCommentStore.getState();
    store.addDraft(makeDraft('vc_1'));
    store.addDraft(makeDraft('vc_2', { scene_id: 'A05' }));
    expect(useVisualCommentStore.getState().drafts).toHaveLength(2);
    expect(useHistoryStore.getState().canUndo()).toBe(false);

    store.updateDraft('vc_1', { comment: '更新后的批注' });
    expect(useVisualCommentStore.getState().drafts[0].comment).toBe('更新后的批注');

    store.removeDraft('vc_2');
    expect(useVisualCommentStore.getState().drafts.map((d) => d.comment_id)).toEqual(['vc_1']);
  });

  it('merges submitted comments and updates server resolution status', () => {
    const store = useVisualCommentStore.getState();
    store.addDraft(makeDraft('vc_10'));
    store.mergeSubmittedComments([
      { ...makeDraft('vc_10'), status: 'resolving' },
    ]);
    expect(useVisualCommentStore.getState().drafts).toHaveLength(0);
    expect(useVisualCommentStore.getState().comments[0].status).toBe('resolving');

    store.applyServerStatus('vc_10', 'resolved', '已按批注修改完成');
    const c = useVisualCommentStore.getState().comments[0];
    expect(c.status).toBe('resolved');
    expect(c.resolution_note).toBe('已按批注修改完成');
  });

  it('atomically clears drafts and mode when switching projects', () => {
    const store = useVisualCommentStore.getState();
    store.setMode('comment');
    store.addDraft(makeDraft('vc_a'));
    store.bindContext('proj_2', 'sess_2');
    const next = useVisualCommentStore.getState();
    expect(next.projectId).toBe('proj_2');
    expect(next.mode).toBe('select');
    expect(next.drafts).toHaveLength(0);
    expect(next.comments).toHaveLength(0);
  });
});
