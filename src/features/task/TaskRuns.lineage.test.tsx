import { describe, expect, it } from 'vitest';
import { buildRunLineageTree } from './TaskRuns';
import type { TaskRunSummary } from '@/types/task';

function mkRun(overrides: Partial<TaskRunSummary>): TaskRunSummary {
  return {
    run_id: 'r1',
    kind: 'stage',
    stage: 'edit',
    role: 'edit',
    status: 'ok',
    attempt: 1,
    duration_ms: 1200,
    cost_usd: 0.05,
    degradations: 0,
    tool_calls: 3,
    tool_calls_path: '',
    report_path: '',
    summary: '',
    replayed: false,
    ...overrides,
  };
}

describe('buildRunLineageTree (R1-FE-1)', () => {
  it('indents child runs under parent_run_id while preserving all nodes', () => {
    const runs: TaskRunSummary[] = [
      mkRun({ run_id: 'root', stage: 'structure' }),
      mkRun({ run_id: 'child_a', kind: 'scene', scene_id: 'A01', parent_run_id: 'root', team_id: 'team_1' }),
      mkRun({ run_id: 'grand_a', kind: 'research', parent_run_id: 'child_a' }),
      mkRun({ run_id: 'child_b', kind: 'scene', scene_id: 'A02', parent_run_id: 'root', team_id: 'team_1' }),
    ];
    const tree = buildRunLineageTree(runs);
    expect(tree.map((n) => [n.run.run_id, n.depth])).toEqual([
      ['root', 0],
      ['child_a', 1],
      ['grand_a', 2],
      ['child_b', 1],
    ]);
  });

  it('is cycle-safe and preserves legacy runs without parent_run_id', () => {
    const runs: TaskRunSummary[] = [
      mkRun({ run_id: 'a', parent_run_id: 'b' }),
      mkRun({ run_id: 'b', parent_run_id: 'a' }),
      mkRun({ run_id: 'c' }),
    ];
    const tree = buildRunLineageTree(runs);
    expect(tree.map((n) => n.run.run_id).sort()).toEqual(['a', 'b', 'c']);
  });
});
