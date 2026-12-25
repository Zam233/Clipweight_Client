// @vitest-environment jsdom
/**
 * Admin Providers & Schema-Driven Integration E2E Suite
 *
 * Covers:
 *  - M0 / Invariants #13 & #24: Schema-driven ProvidersPage & ProviderSchemaFields
 *    (select, bool, int/float, string, secret **** mask preservation & replacement,
 *     unknown widget f-plugin-unsupported-*, unknown-capability-keys),
 *    asText resilience on dirty object payloads, and static source audit for zero
 *    hardcoded 'cv_local' / 'vlm_vision' vendor branches
 *  - M4 Feature #26 (progressively gated): subject_detector / subject_detector_provider
 *    tab/selection & synthetic detector rendering purely from available.provider_meta and schemas
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    list: vi.fn(),
    available: vi.fn(),
    schemas: vi.fn(),
    capabilities: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    setRole: vi.fn(),
    setModels: vi.fn(),
    upsertModel: vi.fn(),
    deleteModel: vi.fn(),
    fetchModels: vi.fn(),
    testSource: vi.fn(),
  },
}));

vi.mock('@/services/api', () => ({
  healthApi: { check: vi.fn(async () => ({ status: 'ok' })) },
}));

vi.mock('@/services/api/providers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/api/providers')>();
  return {
    ...actual,
    providersApi: {
      list: mocks.list,
      available: mocks.available,
      schemas: mocks.schemas,
      capabilities: mocks.capabilities,
      create: mocks.create,
      update: mocks.update,
      remove: mocks.remove,
      setRole: mocks.setRole,
      setModels: mocks.setModels,
      upsertModel: mocks.upsertModel,
      deleteModel: mocks.deleteModel,
      fetchModels: mocks.fetchModels,
      testSource: mocks.testSource,
    },
  };
});

vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: '/settings/providers' }),
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => (
    <a href={to ?? '#'}>{children}</a>
  ),
}));

import { ProvidersPage } from './ProvidersPage';
import { ProviderSchemaFields } from '@/features/providers/ProviderSchemaFields';
import { KIND_PROVIDER_KEY, type ProviderDeclaredSchema } from '@/services/api/providers';

function requireMilestoneFeature(
  ctx: { skip: () => void; task?: { meta?: object } },
  milestone: string,
  ready: boolean,
  reason: string,
): void {
  if (!ready && process.env.CLIPWRIGHT_E2E_REQUIRE_ALL_MILESTONES !== '1') {
    if (ctx.task?.meta) {
      (ctx.task.meta as Record<string, unknown>).skipReason = `[${milestone}] pending: ${reason}`;
    }
    ctx.skip();
  }
}

function walkTsSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist' || entry === '.agents') continue;
      out.push(...walkTsSourceFiles(full));
    } else if (
      /\.(ts|tsx)$/.test(entry)
      && !/\.test\.(ts|tsx)$/.test(entry)
      && !/\.spec\.(ts|tsx)$/.test(entry)
    ) {
      out.push(full);
    }
  }
  return out;
}

const BASE_AVAILABLE = {
  llm_provider: ['openai', 'plugin-llm'],
  tts_provider: ['plugin-tts'],
  embedding_provider: ['openai'],
  rerank_provider: ['http'],
  image_provider: ['plugin-image'],
  role_kinds: {
    main: 'llm',
    flash: 'llm',
    vision: 'llm',
    embed: 'embedding',
    rerank: 'rerank',
    tts: 'tts',
    image: 'image',
  },
  tts_aliases: {},
  provider_meta: {
    llm_provider: {
      openai: { name: 'OpenAI Compatible' },
      'plugin-llm': { name: 'Plugin Custom LLM', local: true, env_key: 'CUSTOM_LLM_KEY' },
    },
    tts_provider: {
      'plugin-tts': { name: 'Plugin Synth Voice', local: false },
    },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.list.mockResolvedValue({ sources: [], roles: {} });
  mocks.available.mockResolvedValue(BASE_AVAILABLE);
  mocks.schemas.mockResolvedValue({});
  mocks.capabilities.mockResolvedValue(null);
  mocks.create.mockResolvedValue({ id: 'src_created', name: 'Created' });
  mocks.update.mockResolvedValue({ id: 'src_updated', name: 'Updated' });
});

afterEach(() => {
  cleanup();
});

describe('M0 / Invariant #24: Schema-driven ProvidersPage & ProviderSchemaFields', () => {
  it('renders select, bool, int, float, string, secret (**** mask preservation & replacement), unknown widget, and unknown capability keys', async () => {
    const schema: ProviderDeclaredSchema = {
      id: 'plugin-llm',
      plugin_id: 'custom_llm_pack',
      config_schema: {
        mode: {
          type: 'select',
          label: 'Inference Mode',
          default: 'fast',
          options: [
            { value: 'fast', label: 'Fast Mode' },
            { value: 'accurate', label: 'Accurate Mode' },
          ],
        },
        stream_chunks: { type: 'bool', label: 'Stream Chunks', default: true },
        max_retries: { type: 'int', label: 'Max Retries', default: 3 },
        temperature_bias: { type: 'float', label: 'Temp Bias', default: 0.25 },
        endpoint_tag: { type: 'string', label: 'Endpoint Tag', required: true },
        api_secret: { type: 'secret', label: 'Plugin Secret', secret: true },
        custom_matrix: { type: 'custom_matrix', label: 'Matrix Widget' },
      },
      capabilities: {},
      unknown_capability_keys: ['experimental_foo', 'beta_bar'],
    };

    mocks.list.mockResolvedValue({
      sources: [
        {
          id: 'src_plugin_1',
          name: 'Plugin LLM Source',
          kind: 'llm',
          provider: 'plugin-llm',
          plugin_id: 'custom_llm_pack',
          config: {
            mode: 'fast',
            stream_chunks: 'true',
            max_retries: '3',
            temperature_bias: '0.25',
            endpoint_tag: 'prod-a',
            api_secret: 'sk-****9999',
          },
          models: [{ id: 'm1', name: 'm1', enabled: true }],
        },
      ],
      roles: {},
    });
    mocks.schemas.mockResolvedValue({ llm_provider: [schema] });
    mocks.update.mockResolvedValue({
      id: 'src_plugin_1',
      name: 'Plugin LLM Source',
      kind: 'llm',
      provider: 'plugin-llm',
      config: {
        mode: 'accurate',
        stream_chunks: 'false',
        max_retries: '5',
        temperature_bias: '0.5',
        endpoint_tag: 'prod-b',
        api_secret: 'sk-****9999',
      },
    });

    render(<ProvidersPage />);
    await screen.findByTestId('source-src_plugin_1');
    expect(await screen.findByTestId('plugin-config-fields')).toBeTruthy();

    // Unknown widget & unknown capability keys are surfaced visibly
    expect(screen.getByTestId('f-plugin-unsupported-custom_matrix')).toBeTruthy();
    const unknownCaps = screen.getByTestId('unknown-capability-keys');
    expect(unknownCaps.textContent).toContain('experimental_foo');
    expect(unknownCaps.textContent).toContain('beta_bar');

    // Secret **** mask is rendered read-only initially and preserved on save
    const secretInput = screen.getByTestId('f-plugin-api_secret') as HTMLInputElement;
    expect(secretInput.readOnly).toBe(true);
    expect(secretInput.value).toBe('sk-****9999');

    // Mutate select, bool, int, float, string fields
    fireEvent.change(screen.getByTestId('f-plugin-mode'), { target: { value: 'accurate' } });
    fireEvent.click(screen.getByTestId('f-plugin-stream_chunks'));
    fireEvent.change(screen.getByTestId('f-plugin-max_retries'), { target: { value: '5' } });
    fireEvent.change(screen.getByTestId('f-plugin-temperature_bias'), { target: { value: '0.5' } });
    fireEvent.change(screen.getByTestId('f-plugin-endpoint_tag'), { target: { value: 'prod-b' } });

    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    expect(mocks.update.mock.calls[0][1].config).toMatchObject({
      mode: 'accurate',
      stream_chunks: 'false',
      max_retries: '5',
      temperature_bias: '0.5',
      endpoint_tag: 'prod-b',
      api_secret: 'sk-****9999',
    });

    // Replace masked secret explicitly and confirm
    fireEvent.click(screen.getByRole('button', { name: /替换|更换|Replace/i }));
    const newSecretInput = screen.getByTestId('f-plugin-api_secret') as HTMLInputElement;
    expect(newSecretInput.readOnly).toBe(false);
    fireEvent.change(newSecretInput, { target: { value: 'sk-brand-new-secret' } });
    fireEvent.click(screen.getByRole('button', { name: /^确认$|^确定$|^Confirm$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(2));
    expect(mocks.update.mock.calls[1][1].config.api_secret).toBe('sk-brand-new-secret');
  });

  it('surfaces unknown_capability_keys even when config_schema is empty and blocks missing required schema fields', async () => {
    const emptyConfigSchema: ProviderDeclaredSchema = {
      id: 'plugin-llm',
      plugin_id: 'cap_only_plugin',
      config_schema: {},
      capabilities: {},
      unknown_capability_keys: ['future_cap_xyz'],
    };

    render(
      <ProviderSchemaFields
        declared={emptyConfigSchema}
        config={{}}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId('unknown-capability-keys').textContent).toContain('future_cap_xyz');
    cleanup();

    // Missing required field blocks create
    mocks.schemas.mockResolvedValue({
      llm_provider: [
        {
          id: 'openai',
          plugin_id: 'req_plugin',
          config_schema: {
            workspace_token: { type: 'string', label: 'Workspace Token', required: true },
          },
          capabilities: {},
          unknown_capability_keys: [],
        },
      ],
    });
    render(<ProvidersPage />);
    await screen.findByTestId('f-plugin-workspace_token');
    fireEvent.change(screen.getByTestId('f-name'), { target: { value: 'My Source' } });
    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe('M0 / Invariant #13: asText resilience on dirty provider payloads & static zero-vendor-hardcoding audit', () => {
  it('renders ProvidersPage & ProviderSchemaFields without crashing when spec.label, opt.label, plugin_id, src.name, provider_meta.name, and caps.error arrive as objects', async () => {
    const dirtySchema: ProviderDeclaredSchema = {
      id: 'plugin-llm',
      plugin_id: { name: 'DirtyPluginIdObj' } as unknown as string,
      config_schema: {
        tier: {
          type: 'select',
          label: { name: 'DirtyFieldLabelObj' } as unknown as string,
          options: [{ value: 'pro', label: { name: 'DirtyOptionLabelObj' } as unknown as string }],
        },
      },
      capabilities: {},
      unknown_capability_keys: [{ name: 'DirtyUnknownCapObj' } as unknown as string],
    };

    mocks.list.mockResolvedValue({
      sources: [
        {
          id: 'src_dirty_prov',
          name: { name: 'DirtySourceNameObj' },
          kind: 'llm',
          provider: 'plugin-llm',
          plugin_id: { name: 'DirtySrcPluginObj' },
          config: { tier: 'pro' },
          models: [],
        },
      ],
      roles: {},
    });
    mocks.available.mockResolvedValue({
      ...BASE_AVAILABLE,
      provider_meta: {
        llm_provider: {
          'plugin-llm': {
            name: { name: 'DirtyMetaNameObj' },
            local: true,
            env_key: { name: 'DirtyEnvKeyObj' },
          },
        },
      },
    });
    mocks.schemas.mockResolvedValue({ llm_provider: [dirtySchema] });
    mocks.capabilities.mockResolvedValue({
      provider: 'plugin-llm',
      kind: 'llm',
      plugin_id: { name: 'DirtyCapsPluginObj' },
      model: '',
      capabilities: null,
      error: { name: 'DirtyCapsErrorObj' },
    });

    const { container } = render(<ProvidersPage />);
    await screen.findByTestId('source-src_dirty_prov');
    await screen.findByTestId('f-capabilities');

    expect(container.textContent).toContain('DirtySourceNameObj');
    expect(container.textContent).toContain('DirtySrcPluginObj');
    expect(container.textContent).toContain('DirtyPluginIdObj');
    expect(container.textContent).toContain('DirtyFieldLabelObj');
    expect(container.textContent).toContain('DirtyOptionLabelObj');
    expect(container.textContent).toContain('DirtyUnknownCapObj');
    expect(container.textContent).toContain('DirtyCapsErrorObj');
    expect(container.textContent).toContain('DirtyCapsPluginObj');
    expect(container.textContent).toContain('DirtyEnvKeyObj');
  });

  it('static source audit: zero hardcoded cv_local or vlm_vision vendor branches in src/**/*.ts(x)', () => {
    const srcRoot = resolve(__dirname, '..', '..');
    const files = walkTsSourceFiles(srcRoot);
    expect(files.length).toBeGreaterThan(20);

    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, 'utf-8');
      if (/['"]cv_local['"]|['"]vlm_vision['"]/.test(content)) {
        violations.push(file);
      }
    }
    expect(violations).toEqual([]);
  });
});

describe('M4 Feature #26 (progressively gated): subject_detector schema-driven tab & synthetic provider rendering', () => {
  it('renders synthetic subject_detector provider purely from available.provider_meta and schemas without vendor hardcoding', async (ctx) => {
    const synthAvailable = {
      ...BASE_AVAILABLE,
      subject_detector_provider: ['synth_detector_alpha', 'synth_detector_beta'],
      role_kinds: {
        ...BASE_AVAILABLE.role_kinds,
        subject_detector: 'subject_detector',
      },
      provider_meta: {
        ...BASE_AVAILABLE.provider_meta,
        subject_detector_provider: {
          synth_detector_alpha: {
            name: 'Synthetic Alpha Detector',
            local: true,
          },
          synth_detector_beta: {
            name: 'Synthetic Beta VLM Detector',
            local: false,
            env_key: 'SYNTH_DETECTOR_KEY',
          },
        },
      },
    };
    const synthSchemas = {
      subject_detector_provider: [
        {
          id: 'synth_detector_alpha',
          plugin_id: 'synth_detector_plugin',
          config_schema: {
            min_confidence: { type: 'float', label: 'Min Confidence', default: 0.65, required: true },
            detector_token: { type: 'secret', label: 'Detector Token', secret: true },
          },
          capabilities: {},
          unknown_capability_keys: [],
        },
      ],
    };

    mocks.available.mockResolvedValue(synthAvailable);
    mocks.schemas.mockResolvedValue(synthSchemas);
    mocks.create.mockResolvedValue({
      id: 'src_synth_det',
      name: 'Synth Detector Source',
      kind: 'subject_detector',
      provider: 'synth_detector_alpha',
      config: { min_confidence: '0.8', detector_token: 'tok-****' },
    });

    render(<ProvidersPage />);
    await screen.findByTestId('f-provider');

    const subjectTab = screen.queryByRole('button', { name: /主体检测|Subject\s*Detector|subject_detector/i });
    const hasKindKey = Object.prototype.hasOwnProperty.call(KIND_PROVIDER_KEY, 'subject_detector');
    requireMilestoneFeature(
      ctx,
      'M4',
      Boolean(subjectTab) && hasKindKey,
      'subject_detector tab/kind not yet wired in ProvidersPage / providers.ts',
    );

    expect(subjectTab).toBeTruthy();
    fireEvent.click(subjectTab as HTMLButtonElement);

    const providerSelect = (await screen.findByTestId('f-provider')) as HTMLSelectElement;
    const optionValues = Array.from(providerSelect.options).map((o) => o.value);
    const optionLabels = Array.from(providerSelect.options).map((o) => o.textContent ?? '');
    expect(optionValues).toEqual(['synth_detector_alpha', 'synth_detector_beta']);
    expect(optionLabels).toContain('Synthetic Alpha Detector');
    expect(optionLabels).toContain('Synthetic Beta VLM Detector');

    fireEvent.change(screen.getByTestId('f-name'), { target: { value: 'Synth Detector Source' } });
    fireEvent.change(await screen.findByTestId('f-plugin-min_confidence'), { target: { value: '0.8' } });
    fireEvent.click(screen.getByRole('button', { name: /^保存$/ }));

    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      name: 'Synth Detector Source',
      kind: 'subject_detector',
      provider: 'synth_detector_alpha',
      config: expect.objectContaining({ min_confidence: '0.8' }),
    });
  });
});
