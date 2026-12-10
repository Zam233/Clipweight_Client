// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import {
  resetSubtitleCapabilitiesCache,
  useSubtitleCapabilities,
} from './useSubtitleCapabilities';
import { invalidatePluginSlots } from './usePluginSlots';

const mockGet = vi.fn();

vi.mock('@/services/api/client', () => ({
  getApiClient: () => ({ get: mockGet }),
}));

function Probe() {
  const { loaded, has } = useSubtitleCapabilities();
  return (
    <div>
      <span data-testid="loaded">{String(loaded)}</span>
      <span data-testid="has-import">{String(has('subtitle_import'))}</span>
      <span data-testid="has-style">{String(has('subtitle_style'))}</span>
    </div>
  );
}

beforeEach(() => {
  resetSubtitleCapabilitiesCache();
  mockGet.mockReset();
});

afterEach(cleanup);

describe('useSubtitleCapabilities (R3-FE-1)', () => {
  it('fetches capabilities and refreshes on invalidatePluginSlots broadcast', async () => {
    mockGet.mockResolvedValueOnce({
      data: {
        semantic_capabilities: ['subtitle_import', 'subtitle_export', 'subtitle_style'],
        tools: [],
      },
    });
    render(<Probe />);

    await waitFor(() => expect(screen.getByTestId('loaded').textContent).toBe('true'));
    expect(screen.getByTestId('has-import').textContent).toBe('true');
    expect(screen.getByTestId('has-style').textContent).toBe('true');

    // Simulate disabling subtitle_builtin plugin
    mockGet.mockResolvedValueOnce({
      data: {
        semantic_capabilities: [],
        tools: [],
      },
    });
    invalidatePluginSlots();

    await waitFor(() => expect(screen.getByTestId('has-import').textContent).toBe('false'));
    expect(screen.getByTestId('has-style').textContent).toBe('false');
  });
});
