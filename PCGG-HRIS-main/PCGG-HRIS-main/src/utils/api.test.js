/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api.js';

describe('api', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('handles non-JSON error responses gracefully', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<html>Server error</html>', {
          status: 500,
          headers: { 'Content-Type': 'text/html' },
        })
      )
    );

    await expect(api('/test')).rejects.toThrow(/Server error|Request failed|API error/);
  });
});
