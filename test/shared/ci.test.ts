import { describe, expect, it } from 'vitest';
import { isCi } from '../../src/shared/ci.js';

describe('isCi', () => {
  it('recognises CI systems that set CI or GITHUB_ACTIONS', () => {
    expect(isCi({ CI: 'true' })).toBe(true);
    expect(isCi({ CI: '1' })).toBe(true);
    expect(isCi({ GITHUB_ACTIONS: 'true' })).toBe(true);
  });

  it('treats an empty, false or zero CI value as not CI', () => {
    expect(isCi({ CI: '' })).toBe(false);
    expect(isCi({ CI: 'false' })).toBe(false);
    expect(isCi({ CI: 'FALSE' })).toBe(false);
    expect(isCi({ CI: '0' })).toBe(false);
  });

  it('is false without an environment', () => {
    expect(isCi(undefined)).toBe(false);
    expect(isCi({})).toBe(false);
  });
});
