import { describe, expect, it } from 'vitest';
import { environmentKey } from '../../src/baselines/environment-key.js';

describe('environmentKey', () => {
  it.each([
    ['linux', 'linux-chromium'],
    ['darwin', 'darwin-chromium'],
    ['win32', 'win32-chromium'],
  ] as const)('separates baselines for %s', (platform, expected) => {
    const key = environmentKey({
      os: { platform, arch: 'x64', release: '1' },
      browser: { name: 'chromium', version: '1.0' },
    });
    expect(key).toBe(expected);
  });

  it('produces file-name-safe keys on every platform', () => {
    for (const platform of ['linux', 'darwin', 'win32'] as const) {
      const key = environmentKey({
        os: { platform, arch: 'arm64', release: '1' },
        browser: { name: 'chromium', version: '1.0' },
      });
      expect(key).toMatch(/^[a-z0-9-]+$/);
    }
  });
});
