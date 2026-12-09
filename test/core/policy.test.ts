import { describe, expect, it } from 'vitest';
import { runPolicyFor } from '../../src/core/policy.js';
import { testConfig } from '../helpers/fakes.js';

type Options = Record<string, unknown>;

function configWith(reference: Options = {}, baselines: Options = {}) {
  return testConfig({
    provider: { type: 'storybook', staticDir: 'storybook-static' },
    reference: { build: [{ command: 'node', args: ['-v'] }], ...reference },
    baselines,
  });
}

describe('runPolicyFor', () => {
  it('fails on everything by default in a branch comparison', () => {
    expect(runPolicyFor(configWith(), true)).toEqual({
      failOnMissing: true,
      failOnObsolete: true,
    });
  });

  it('lets new stories be reported without failing', () => {
    expect(runPolicyFor(configWith({ failOnNew: false }), true)).toEqual({
      failOnMissing: false,
      failOnObsolete: true,
    });
  });

  it('lets removed stories be reported without failing', () => {
    expect(runPolicyFor(configWith({ failOnRemoved: false }), true)).toEqual({
      failOnMissing: true,
      failOnObsolete: false,
    });
  });

  it('makes removed stories follow baselines.failOnObsolete unless set explicitly', () => {
    const lenient = { failOnObsolete: false };
    const inherited = runPolicyFor(configWith({}, lenient), true);
    const explicit = runPolicyFor(configWith({ failOnRemoved: true }, lenient), true);

    expect(inherited.failOnObsolete).toBe(false);
    expect(explicit.failOnObsolete).toBe(true);
  });

  it('keeps image-baseline mode strict about missing baselines and ignores reference options', () => {
    const config = configWith({ failOnNew: false, failOnRemoved: false });
    expect(runPolicyFor(config, false)).toEqual({ failOnMissing: true, failOnObsolete: true });

    const lenient = testConfig({ baselines: { failOnObsolete: false } });
    expect(runPolicyFor(lenient, false).failOnObsolete).toBe(false);
  });
});
