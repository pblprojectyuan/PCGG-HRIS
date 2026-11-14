/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, PDS_COMPLIANCE_CHANGED } from './api.js';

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

  it('refreshes compliance reminders after successful record mutations, not failed uploads', async () => {
    const changed = vi.fn();
    window.addEventListener(PDS_COMPLIANCE_CHANGED, changed);
    try {
      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
        .mockResolvedValueOnce(new Response('{"error":"Upload failed"}', { status: 400, headers: { 'Content-Type': 'application/json' } })));
      await api('/employees/SELF', { method: 'PUT', body: { pds: {} } });
      expect(changed).toHaveBeenCalledTimes(1);
      await expect(api('/documents/upload', { method: 'POST', body: new FormData() })).rejects.toThrow('Upload failed');
      expect(changed).toHaveBeenCalledTimes(1);
    } finally { window.removeEventListener(PDS_COMPLIANCE_CHANGED, changed); }
  });
});
