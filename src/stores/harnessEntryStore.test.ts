import { describe, expect, it, beforeEach } from 'vitest';
import { useHarnessEntryStore } from './harnessEntryStore';

describe('harnessEntryStore', () => {
  beforeEach(() => useHarnessEntryStore.getState().resetHarnessEntry());

  it('stores intake text, assets and config selections', () => {
    const st = useHarnessEntryStore.getState();
    st.setIntakeText('剪掉停顿和口误');
    st.addAsset({
      id: 'a', assetId: '', relPath: '', fileName: 'talk.mp4', kind: 'video',
      size: 10, status: 'uploading',
    });
    st.updateAsset('a', { assetId: 'sha1', status: 'ready' });
    st.setSelectedMaterials(['sha1']);
    st.setVideoType('vlog_daily');
    expect(useHarnessEntryStore.getState().intakeText).toBe('剪掉停顿和口误');
    expect(useHarnessEntryStore.getState().assets[0].status).toBe('ready');
    expect(useHarnessEntryStore.getState().selectedMaterialIds).toEqual(['sha1']);
    expect(useHarnessEntryStore.getState().videoTypeId).toBe('vlog_daily');
  });

  it('removes asset and resets all state', () => {
    const st = useHarnessEntryStore.getState();
    st.addAsset({ id: 'a', assetId: '', relPath: '', fileName: 'talk.mp4', kind: 'video', size: 1, status: 'ready' });
    st.removeAsset('a');
    expect(useHarnessEntryStore.getState().assets).toEqual([]);
    st.setIntakeText('x');
    st.setDraftProject('p1', '/ws');
    expect(useHarnessEntryStore.getState().workspaceReady).toBe(true);
    st.resetHarnessEntry();
    expect(useHarnessEntryStore.getState().intakeText).toBe('');
    expect(useHarnessEntryStore.getState().workspaceReady).toBe(false);
  });
});
