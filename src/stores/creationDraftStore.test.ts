// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { useCreationDraftStore, DEFAULT_CATEGORY_PLUGIN_ID } from './creationDraftStore';

describe('useCreationDraftStore 跨页创作草稿保持', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    useCreationDraftStore.getState().resetDraft();
  });

  it('写入选题、文案、风格与高级选项后持久化至 sessionStorage 且 hasDraft 为 true', () => {
    const st = useCreationDraftStore.getState();
    expect(st.hasDraft()).toBe(false);

    st.setTopic('深入解析芯片散热');
    st.setScript('今天我们拆解三台旗舰手机的散热结构。');
    st.setPersonaId('persona_1');
    st.setPluginId('digital_review');
    st.setDryRun(true);

    expect(useCreationDraftStore.getState().hasDraft()).toBe(true);
    const saved = JSON.parse(sessionStorage.getItem('cw_creation_draft_v1') || '{}');
    expect(saved.topic).toBe('深入解析芯片散热');
    expect(saved.pluginId).toBe('digital_review');
    expect(saved.dryRun).toBe(true);
  });

  it('resetDraft 清空全部草稿并移除 sessionStorage', () => {
    const st = useCreationDraftStore.getState();
    st.setTopic('测试选题');
    st.setAudio({ path: '/tmp/a.mp3', name: 'a.mp3', duration: 12 });
    expect(useCreationDraftStore.getState().hasDraft()).toBe(true);

    useCreationDraftStore.getState().resetDraft();
    const after = useCreationDraftStore.getState();
    expect(after.topic).toBe('');
    expect(after.pluginId).toBe(DEFAULT_CATEGORY_PLUGIN_ID);
    expect(after.audio).toBeNull();
    expect(after.hasDraft()).toBe(false);
    expect(sessionStorage.getItem('cw_creation_draft_v1')).toBeNull();
  });
});
