/**
 * 调度中枢 fixture —— 前端 F0 起的 mock 数据源。
 *
 * 用途：组件/单测在没有后端时可先跑通渲染；同时作为**契约样例**，
 * 后端字段改名时先在这里对不上，能第一时间发现。
 */

import type {
  Attribution,
  DiagnosisReport,
  ExecRecord,
  LedgerEntry,
  SubagentNode,
} from '@/types/supervisor';
import { t as i18nT } from '@/i18n';

export const sampleLedgerEntries: LedgerEntry[] = [
  {
    id: 'le_structure1',
    stage: 'structure',
    attempt: 1,
    decision: 'pass',
    degradations: [],
    warnings: [],
    model: 'anthropic/claude-sonnet-4-6',
    usage: { input_tokens: 1820, output_tokens: 640 },
    duration_ms: 8420,
    ts: '2026-10-17T10:00:00Z',
  },
  {
    id: 'le_material1',
    stage: 'material',
    attempt: 1,
    decision: 'pass',
    degradations: [
      {
        kind: 'material_placeholder',
        get detail() { return i18nT('feat_supervisor.k_2f7428cd'); },
        scope: 'scene:3',
        get impact() { return i18nT('feat_supervisor.k_e4ec4d7e'); },
      },
    ],
    warnings: ['素材源返回空'],
    model: 'anthropic/claude-haiku-x',
    duration_ms: 3120,
    ts: '2026-10-17T10:00:09Z',
  },
  {
    id: 'le_edit1',
    stage: 'edit',
    attempt: 1,
    decision: 'fail',
    failure: {
      category: 'input_insufficient',
      get blocking_point() { return i18nT('feat_supervisor.k_44067fcc'); },
      retryable: 'needs_upstream',
      needs: [{ from_stage: 'structure', field: 'material_refs', get why() { return i18nT('feat_supervisor.k_ff60035c'); } }],
    },
    degradations: [],
    warnings: [],
    duration_ms: 2200,
    ts: '2026-10-17T10:00:13Z',
  },
  {
    id: 'le_edit2',
    stage: 'edit',
    attempt: 2,
    decision: 'pass',
    degradations: [],
    warnings: [],
    duration_ms: 2400,
    ts: '2026-10-17T10:00:16Z',
  },
];

export const sampleAttribution: Attribution = {
  primary_stage: 'material',
  upstream_chain: [],
  evidence_refs: ['le_material1'],
  confidence: 'high',
  unrepairable: true,
  get reason() { return i18nT('feat_supervisor.k_777da918'); },
  source: 'rule',
};

export const sampleDiagnosis: DiagnosisReport = {
  get conclusion() { return i18nT('feat_supervisor.k_f1e3a3b3'); },
  problems: [
    {
      severity: 'error',
      get title() { return i18nT('feat_supervisor.k_44067fcc'); },
      location: '',
      stage: 'edit',
      category: 'input_insufficient',
    },
    {
      severity: 'warning',
      get title() { return i18nT('feat_supervisor.k_2f7428cd'); },
      location: 'scene:3',
      stage: 'material',
      category: 'material_placeholder',
    },
  ],
  evidence: [{ get text() { return i18nT('feat_supervisor.k_5ce13f9c'); }, ref: 'le_material1' }],
  attempted: [{ get action() { return i18nT('feat_supervisor.k_8123988a'); }, get outcome() { return i18nT('feat_sessionTimeline.k_51991a5d'); } }],
  suggestions: [
    { id: 's_accept_degraded', get label() { return i18nT('feat_supervisor.k_9b61a279'); }, action: 'accept_degraded' },
    { id: 's_retry_with_model', get label() { return i18nT('feat_supervisor.k_9ab07696'); }, action: 'retry_with_model' },
    { id: 's_manual', get label() { return i18nT('feat_supervisor.k_bf2a9228'); }, action: 'manual' },
  ],
  cost: { tokens: 2460, spent_usd: null, budget_usd: null, subagent_tokens: 0 },
  mode: 'shadow',
  pipeline_id: 'pl_demo',
};

export const sampleSubagents: SubagentNode[] = [
  {
    id: 'sa_1',
    parent_id: null,
    get role() { return i18nT('feat_supervisor.k_21c064d7'); },
    kind: 'ephemeral',
    status: 'running',
    model: { provider: 'anthropic', model: 'claude-haiku-x' },
    duration_ms: 1800,
    cost_usd: 0.002,
    get last_output() { return i18nT('feat_supervisor.k_c77e62fc'); },
    cancellable: true,
  },
];

export const sampleExecRecords: ExecRecord[] = [
  {
    id: 'ex_1',
    ts: '2026-10-17T10:01:00Z',
    kind: 'shell',
    command: 'ffprobe -v error -show_streams workspace/out.mp4',
    cwd: 'workspace/pl_demo',
    riskLevel: 'low',
    riskReasons: ['只读探测，不修改任何文件'],
    autoMode: false,
    exitCode: 0,
    durationMs: 320,
    outputTail: 'codec_name=h264 …',
  },
  {
    id: 'ex_2',
    ts: '2026-10-17T10:01:30Z',
    command: 'rm -rf workspace/pl_demo/tmp',
    cwd: 'workspace/pl_demo',
    kind: 'shell',
    riskLevel: 'med',
    riskReasons: ['删除既有目录，但限定在管线 workspace 内'],
    get dangerExplanation() { return i18nT('feat_supervisor.k_d5d96efc'); },
    autoMode: false,
    exitCode: null,
    durationMs: 0,
    rejected: { get reason() { return i18nT('feat_supervisor.k_594610cd'); } },
  },
];
