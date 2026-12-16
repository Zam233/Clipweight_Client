import { describe, expect, it, beforeEach } from 'vitest';
import { useHarnessEntryStore } from './harnessEntryStore';

describe('harnessEntryStore (pure local staging)', () => {
  beforeEach(() => useHarnessEntryStore.getState().resetHarnessEntry());

  it('stores intake text, staged files, ttsMode, and config selections locally', () => {
    const st = useHarnessEntryStore.getState();
    st.setIntakeText('剪掉停顿和口误');
    const file = new File(['abc'], 'talk.mp4', { type: 'video/mp4', lastModified: 1 });
    st.addStagedFiles([
      { id: 'a', file, fileName: 'talk.mp4', kind: 'video', size: 3, mimeType: 'video/mp4' },
    ]);
    // 重复 id 自动去重
    st.addStagedFiles([
      { id: 'a', file, fileName: 'talk.mp4', kind: 'video', size: 3, mimeType: 'video/mp4' },
    ]);
    st.setSelectedMaterials(['lib_tech']);
    st.setVideoType('vlog_daily');
    st.setTtsMode('force_tts');

    const next = useHarnessEntryStore.getState();
    expect(next.intakeText).toBe('剪掉停顿和口误');
    expect(next.stagedFiles).toHaveLength(1);
    expect(next.stagedFiles[0].fileName).toBe('talk.mp4');
    expect(next.selectedMaterialIds).toEqual(['lib_tech']);
    expect(next.videoTypeId).toBe('vlog_daily');
    expect(next.ttsMode).toBe('force_tts');
  });

  it('removes staged file and resets all draft state cleanly', () => {
    const st = useHarnessEntryStore.getState();
    const file = new File(['abc'], 'talk.mp4', { type: 'video/mp4', lastModified: 1 });
    const dub = new File(['dub'], 'dub.wav', { type: 'audio/wav', lastModified: 2 });
    st.addStagedFiles([
      { id: 'a', file, fileName: 'talk.mp4', kind: 'video', size: 3, mimeType: 'video/mp4' },
    ]);
    st.setStagedDubFile(dub);
    st.removeStagedFile('a');
    expect(useHarnessEntryStore.getState().stagedFiles).toEqual([]);
    expect(useHarnessEntryStore.getState().stagedDubFile).toBe(dub);

    st.setIntakeText('x');
    st.setTtsMode('force_tts');
    st.resetHarnessEntry();

    const reset = useHarnessEntryStore.getState();
    expect(reset.intakeText).toBe('');
    expect(reset.stagedFiles).toEqual([]);
    expect(reset.stagedDubFile).toBeNull();
    expect(reset.ttsMode).toBe('auto');
  });
});
