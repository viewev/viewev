import { describe, expect, it } from 'vitest';
import { validateScenarios } from '../../src/scenarios/schema.js';
import { ExitCode, ViewevError } from '../../src/shared/errors.js';

function scenario(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'button--primary',
    name: 'Button / Primary',
    target: { kind: 'url', url: 'http://localhost:6006/iframe.html?id=button--primary' },
    origin: { provider: 'storybook', ref: 'button--primary' },
    viewport: { width: 1280, height: 720 },
    ...overrides,
  };
}

describe('validateScenarios', () => {
  it('accepts well-formed scenarios', () => {
    const result = validateScenarios(
      [scenario(), scenario({ id: 'button--secondary', variant: { theme: 'g100' } })],
      'storybook',
    );
    expect(result.map((s) => s.id)).toEqual(['button--primary', 'button--secondary']);
  });

  it('rejects invalid scenario ids with a useful message', () => {
    expect(() => validateScenarios([scenario({ id: 'Button Primary' })], 'storybook')).toThrow(
      /Invalid scenario id/,
    );
  });

  it('rejects duplicate ids', () => {
    expect(() => validateScenarios([scenario(), scenario()], 'storybook')).toThrow(
      /duplicate scenario id "button--primary"/,
    );
  });

  it('rejects invalid viewports and unknown fields', () => {
    expect(() =>
      validateScenarios([scenario({ viewport: { width: 0, height: 720 } })], 'storybook'),
    ).toThrow(ViewevError);
    expect(() => validateScenarios([scenario({ surprise: true })], 'storybook')).toThrow(
      ViewevError,
    );
  });

  it('reports provider problems as execution errors', () => {
    try {
      validateScenarios('nope', 'storybook');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ViewevError);
      expect((error as ViewevError).exitCode).toBe(ExitCode.ExecutionError);
    }
  });
});
