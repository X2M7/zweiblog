import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchInit, initializationHeaders } from './initialization';

describe('installation wizard', () => {
  const key = 'abcd'.repeat(16);
  const body = { user: { username: 'owner' }, siteInfo: { siteName: 'test' } };
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the credential only in the setup header and accepts a successful response', async () => {
    const send = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 201, json: async () => ({ statusCode: 200 }) });
    vi.stubGlobal('fetch', send);
    await fetchInit(body, key);
    expect(send).toHaveBeenCalledWith(
      '/api/admin/init',
      expect.objectContaining({
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
      }),
    );
  });

  it('keeps the wizard open for invalid, expired and failed submissions', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ status: 403 })
      .mockResolvedValueOnce({ status: 500 });
    vi.stubGlobal('fetch', send);
    expect(initializationHeaders('')).toBeUndefined();
    await expect(fetchInit(body, '')).rejects.toThrow('init.key');
    expect(send).not.toHaveBeenCalled();
    await expect(fetchInit(body, key)).rejects.toThrow('init.key');
    await expect(fetchInit(body, key)).rejects.toThrow('初始化失败');
  });
});
