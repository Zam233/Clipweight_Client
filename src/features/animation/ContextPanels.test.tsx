// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { formatAnimationLiveCall } from './AnimationContextPanel';
import { QAReportPanel } from './ContextPanels';
import type { AnimationContext } from './contextApi';

function makeCtx(lastQa: Record<string, unknown>): AnimationContext {
  return {
    session_id: 's1',
    task_id: 't1',
    version: 1,
    history_summary: '',
    blackboard: { shots: [{ index: 1, last_qa: lastQa }] },
    calls: [],
    artifacts: {},
  };
}

describe('animation visual review status display', () => {
  it('maps live tool-result events with degraded/failed visual review status', () => {
    const degraded = formatAnimationLiveCall({
      seq: 7,
      message: 'generate_mg',
      detail: {
        agent: 'animation',
        kind: 'tool',
        tool: 'generate_mg',
        status: 'degraded',
        visual_status: 'degraded',
        evidence_status: 'incomplete_background',
        degraded_reasons: ['vlm_unavailable'],
      },
    });
    expect(degraded.status).toBe('degraded');
    expect(degraded.output_summary).toContain('visual:degraded');
    expect(degraded.output_summary).toContain('evidence:incomplete_background');
    expect(degraded.error).toContain('visual_review_degraded');
    expect(degraded.error).toContain('vlm_unavailable');

    const failed = formatAnimationLiveCall({
      seq: 8,
      message: 'generate_mg',
      detail: {
        agent: 'animation',
        tool: 'generate_mg',
        status: 'failed',
        qa_errors: [{ message: 'bad layout' }],
        visual_review: { status: 'failed', degraded_reasons: ['contrast'] },
      },
    });
    expect(failed.status).toBe('failed');
    expect(failed.output_summary).toContain('visual:failed');
    expect(failed.error).toContain('bad layout');
    expect(failed.error).toContain('visual_review_failed');
  });

  it('renders degraded evidence and findings in QAReportPanel', () => {
    cleanup();
    render(<QAReportPanel ctx={makeCtx({
      ok: true,
      visual_status: 'degraded',
      evidence_status: 'incomplete_background',
      degraded_reasons: ['vlm_unavailable'],
      findings: [{ observation: '背景帧证据不完整' }],
      checked_frames: 2,
    })} />);
    expect(screen.getByText('visual_degraded')).toBeTruthy();
    expect(screen.getByText(/visual:degraded/)).toBeTruthy();
    expect(screen.getByText(/evidence:incomplete_background/)).toBeTruthy();
    expect(screen.getByText(/frames:2/)).toBeTruthy();
    expect(screen.getByText('vlm_unavailable')).toBeTruthy();
    expect(screen.getByText('背景帧证据不完整')).toBeTruthy();
  });

  it('never reports failed visual evidence as passed', () => {
    cleanup();
    render(<QAReportPanel ctx={makeCtx({
      ok: true,
      visual_status: 'failed',
      errors: ['geometric overlap'],
    })} />);
    expect(screen.getByText('qa_failed')).toBeTruthy();
    expect(screen.queryByText('passed')).toBeNull();
    expect(screen.getByText('geometric overlap')).toBeTruthy();
  });
});
