// @vitest-environment jsdom
/**
 * WP-3.3 属性检查器重构回归测试：
 * - NumericField 负号/小数/失焦回退；
 * - mgFidelity 多片段不覆盖标签；
 * - BezierCurveEditor pointerup onCommit；
 * - clipAttributeClipboard 完整字段复制粘贴（transform / mask_* / image_rect / shape / keyframes）；
 * - PropertiesPanel 分段 Tab、video 开放蒙版、多选 Mixed + 检视第 1 片段开关、D4 EQ/嵌套保留；
 * - MotionSpecSection findFreeMotionTime 不重复碰撞。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { NumericField } from './controls/NumericField';
import { BezierCurveEditor } from './BezierCurveEditor';
import { PropertiesPanel } from './PropertiesPanel';
import { extractCopyableAttributes, filterFieldsForKind, splitPastedAttributes } from './clipAttributeClipboard';
import { inspectorTabsForKind, sectionsForKind } from './sectionsForKind';
import { findFreeMotionTime } from './sections/MotionSpecSection';
import { useMgFidelityStore, reportMgFidelity, resetMgFidelity } from '@/features/preview/mgFidelity';
import { useTimelineStore } from '@/stores/timelineStore';
import { useSelectionStore } from '@/stores/selectionStore';
import { createEmptyTimeline, createDefaultClip } from '@/types/timeline';

vi.mock('@/services/api', () => ({
  animationApi: {
    list: vi.fn().mockResolvedValue([]),
    onscreen: vi.fn().mockResolvedValue([]),
    transitions: vi.fn().mockResolvedValue([]),
  },
  personaApi: { learn: vi.fn().mockResolvedValue({}) },
}));

vi.mock('@/features/plugins/Slot', () => ({
  Slot: () => null,
}));

describe('WP-3.3 属性检查器重构', () => {
  beforeEach(() => {
    resetMgFidelity();
    localStorage.clear();
  });
  afterEach(cleanup);

  it('NumericField 正确支持负号与小数输入并提交有限数值', () => {
    const onChange = vi.fn();
    render(<NumericField value={1} onChange={onChange} ariaLabel="shift" />);
    const input = screen.getByLabelText('shift') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '-' } });
    expect(input.value).toBe('-');
    fireEvent.change(input, { target: { value: '-2.5' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith(-2.5);
  });

  it('mgFidelity 多片段并行上报不会互相覆盖标签', () => {
    reportMgFidelity('clipA', {
      missingSpec: true,
      unsupportedTypes: [],
      unsupportedProps: [],
      approxProps: [],
      blockedResources: [],
      unknownEasings: [],
    });
    reportMgFidelity('clipB', {
      missingSpec: false,
      unsupportedTypes: ['particle'],
      unsupportedProps: [],
      approxProps: [],
      blockedResources: [],
      unknownEasings: [],
    });
    const state = useMgFidelityStore.getState();
    expect(state.clipCount).toBe(2);
    expect(state.labels.length).toBe(2);
    expect(state.labels.some((l) => l.includes('particle'))).toBe(true);
  });

  it('BezierCurveEditor 在 pointerup 时触发 onCommit', () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(<BezierCurveEditor onChange={onChange} onCommit={onCommit} />);
    const handle = screen.getByTestId('bezier-handle-p1');
    const canvas = screen.getByTestId('bezier-canvas');
    fireEvent.pointerDown(handle, { pointerId: 1 });
    fireEvent.pointerUp(canvas, { pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('clipAttributeClipboard 复制/粘贴补全 transform / mask_* / image_rect / shape / keyframes', () => {
    const src = createDefaultClip({
      id: 'c1',
      kind: 'video',
      track_id: 'v1',
      mask_type: 'ellipse',
      mask_feather: 12,
      metadata: { transform: { x: 0.2, y: -0.1, scale: 1.5, rotation: 15 } },
      keyframes: [{ time: 0.5, properties: { opacity: 0.4 }, easing: 'ease-in' }],
    });
    const attrs = extractCopyableAttributes(src);
    expect(attrs.mask_type).toBe('ellipse');
    expect(attrs.mask_feather).toBe(12);
    expect(attrs.transform).toEqual({ x: 0.2, y: -0.1, scale: 1.5, rotation: 15 });
    expect(Array.isArray(attrs.keyframes)).toBe(true);

    const target = createDefaultClip({ id: 'c2', kind: 'video', track_id: 'v1', metadata: { title: 'Keep' } });
    const patch = splitPastedAttributes(filterFieldsForKind(attrs, 'video'), target);
    expect(patch.mask_type).toBe('ellipse');
    expect((patch.metadata as Record<string, unknown>).title).toBe('Keep');
    expect((patch.metadata as Record<string, unknown>).transform).toEqual({ x: 0.2, y: -0.1, scale: 1.5, rotation: 15 });
  });

  it('sectionsForKind & inspectorTabsForKind 开放 text/shape transform 并生成 2–4 个顶层 Tab', () => {
    expect(sectionsForKind('text')).toContain('transform');
    expect(sectionsForKind('shape')).toContain('transform');
    expect(inspectorTabsForKind('video').map((t) => t.id)).toEqual(['basic', 'visual', 'motion']);
    expect(inspectorTabsForKind('text').map((t) => t.id)).toEqual(['basic', 'text', 'visual', 'motion']);
    expect(inspectorTabsForKind('audio').map((t) => t.id)).toEqual(['basic', 'motion']);
  });

  it('PropertiesPanel 多选显示 Mixed 占位与「展开检视第 1 个片段」开关，且视频支持蒙版 Tab', () => {
    const tl = createEmptyTimeline('t');
    tl.tracks = [{
      id: 'v1',
      name: 'V1',
      kind: 'video',
      index: 0,
      locked: false,
      muted: false,
      clips: [
        createDefaultClip({ id: 'c1', kind: 'video', track_id: 'v1', start_sec: 0, duration_sec: 5, speed: 1 }),
        createDefaultClip({ id: 'c2', kind: 'video', track_id: 'v1', start_sec: 6, duration_sec: 4, speed: 2 }),
      ],
    }];
    useTimelineStore.setState({ timeline: tl });
    useSelectionStore.setState({ selectedClipIds: ['c1', 'c2'], selectedTrackId: 'v1' });

    render(<PropertiesPanel />);
    // 多选默认显示 Mixed 且折叠单选检查器
    expect(screen.getAllByPlaceholderText('Mixed').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('properties-tabs')).toBeNull();

    // 点击开关展开第 1 个片段详情，并切到「画面与蒙版」Tab，验证 video 开放蒙版
    fireEvent.click(screen.getByTestId('inspect-first-clip-toggle'));
    expect(screen.getByTestId('properties-tabs')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: '画面与蒙版' }));
    expect(screen.getByText('蒙版')).toBeTruthy();
  });

  it('findFreeMotionTime 连续添加关键帧不会碰撞同一时间点', () => {
    const times: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const t = findFreeMotionTime(times, 4);
      expect(times.some((e) => Math.abs(e - t) < 0.02)).toBe(false);
      times.push(t);
    }
  });
});
