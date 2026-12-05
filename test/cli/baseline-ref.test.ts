import { describe, expect, it } from 'vitest';
import { baselineRefFor } from '../../src/cli/baseline-ref.js';

describe('baselineRefFor', () => {
  it('prefers an explicit CLI ref', () => {
    expect(
      baselineRefFor({
        option: 'refs/pull-base',
        githubBaseRef: 'main',
        configured: 'origin/develop',
      }),
    ).toBe('refs/pull-base');
  });

  it('uses the GitHub pull request target before the project default', () => {
    expect(baselineRefFor({ githubBaseRef: ' release/2.x ', configured: 'origin/main' })).toBe(
      'origin/release/2.x',
    );
  });

  it('uses the configured ref outside GitHub pull request jobs', () => {
    expect(baselineRefFor({ configured: 'origin/main' })).toBe('origin/main');
  });

  it('returns undefined when no source is configured', () => {
    expect(baselineRefFor({ githubBaseRef: '  ' })).toBeUndefined();
  });
});
