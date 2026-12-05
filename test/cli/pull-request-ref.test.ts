import { describe, expect, it } from 'vitest';
import { pullRequestTargetRef } from '../../src/cli/baseline-ref.js';

describe('pullRequestTargetRef', () => {
  it('returns the target branch of a pull request', () => {
    expect(pullRequestTargetRef({ GITHUB_BASE_REF: 'main' })).toBe('main');
    expect(pullRequestTargetRef({ GITHUB_BASE_REF: ' release/1.x ' })).toBe('release/1.x');
  });

  it('treats the empty value GitHub sets for push events as "not a pull request"', () => {
    expect(pullRequestTargetRef({ GITHUB_BASE_REF: '' })).toBeUndefined();
    expect(pullRequestTargetRef({ GITHUB_BASE_REF: '   ' })).toBeUndefined();
  });

  it('returns nothing outside GitHub Actions', () => {
    expect(pullRequestTargetRef({})).toBeUndefined();
    expect(pullRequestTargetRef(undefined)).toBeUndefined();
  });
});
