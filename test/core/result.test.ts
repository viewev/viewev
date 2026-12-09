import { describe, expect, it } from 'vitest';
import { exitCodeFor, summarize } from '../../src/core/result.js';
import type { RunResult, ScenarioOutcome, ScenarioResult } from '../../src/core/result.js';
import type { ScenarioId, VisualScenario } from '../../src/scenarios/model.js';
import { ExitCode } from '../../src/shared/errors.js';

const stats = { diffPixels: 0, totalPixels: 100, diffRatio: 0 };

function result(id: string, outcome: ScenarioOutcome): ScenarioResult {
  const scenario: VisualScenario = {
    id: id as ScenarioId,
    name: id,
    target: { kind: 'url', url: `http://localhost/${id}` },
    origin: { provider: 'test', ref: id },
    viewport: { width: 100, height: 100 },
  };
  return { scenario, outcome, durationMs: 1 };
}

function run(scenarios: ScenarioResult[], obsolete: string[] = []): RunResult {
  return {
    startedAt: '2026-01-01T00:00:00.000Z',
    durationMs: 1,
    scenarios,
    obsolete: obsolete as ScenarioId[],
  };
}

const passed = (id: string) => result(id, { status: 'passed', stats });
const regression = (id: string) =>
  result(id, {
    status: 'regression',
    cause: 'pixels',
    stats: { diffPixels: 5, totalPixels: 100, diffRatio: 0.05 },
    artifacts: {},
  });
const dimensionRegression = (id: string) =>
  result(id, {
    status: 'regression',
    cause: 'dimensions',
    expected: { width: 10, height: 10 },
    actual: { width: 10, height: 12 },
    artifacts: {},
  });
const missing = (id: string) => result(id, { status: 'missing-baseline', artifacts: {} });
const errored = (id: string) =>
  result(id, { status: 'error', error: { phase: 'navigate', message: 'timeout' } });

const strict = { failOnObsolete: true };
const lenient = { failOnObsolete: false };

describe('summarize', () => {
  it('counts every status separately', () => {
    const summary = summarize(
      run(
        [
          passed('a'),
          passed('b'),
          regression('c'),
          dimensionRegression('d'),
          missing('e'),
          errored('f'),
        ],
        ['old'],
      ),
    );
    expect(summary).toEqual({
      total: 6,
      passed: 2,
      regressions: 2,
      changed: 0,
      missingBaselines: 1,
      errors: 1,
      obsolete: 1,
      removed: 0,
    });
  });
});

describe('exitCodeFor', () => {
  it('is 0 when everything passes', () => {
    expect(exitCodeFor(summarize(run([passed('a')])), strict)).toBe(ExitCode.Ok);
  });

  it('is 0 for an empty run', () => {
    expect(exitCodeFor(summarize(run([])), strict)).toBe(ExitCode.Ok);
  });

  it('is 1 for regressions, including dimension changes', () => {
    expect(exitCodeFor(summarize(run([regression('a')])), strict)).toBe(ExitCode.VisualFailure);
    expect(exitCodeFor(summarize(run([dimensionRegression('a')])), strict)).toBe(
      ExitCode.VisualFailure,
    );
  });

  it('is 1 for a missing baseline', () => {
    expect(exitCodeFor(summarize(run([missing('a')])), strict)).toBe(ExitCode.VisualFailure);
  });

  it('treats scenarios without a baseline as failures unless failOnMissing is false', () => {
    const summary = summarize(run([passed('a'), missing('b')]));
    expect(exitCodeFor(summary, { ...strict, failOnMissing: true })).toBe(ExitCode.VisualFailure);
    expect(exitCodeFor(summary, { ...strict, failOnMissing: false })).toBe(ExitCode.Ok);
  });

  it('still fails on regressions and errors when failOnMissing is false', () => {
    const policy = { failOnObsolete: false, failOnMissing: false };
    expect(exitCodeFor(summarize(run([regression('a'), missing('b')])), policy)).toBe(
      ExitCode.VisualFailure,
    );
    expect(exitCodeFor(summarize(run([errored('a'), missing('b')])), policy)).toBe(
      ExitCode.ExecutionError,
    );
  });

  it('treats obsolete baselines as failures only when configured', () => {
    const summary = summarize(run([passed('a')], ['gone']));
    expect(exitCodeFor(summary, strict)).toBe(ExitCode.VisualFailure);
    expect(exitCodeFor(summary, lenient)).toBe(ExitCode.Ok);
  });

  it('is 2 when any scenario errored, even alongside regressions', () => {
    expect(exitCodeFor(summarize(run([errored('a')])), strict)).toBe(ExitCode.ExecutionError);
    expect(exitCodeFor(summarize(run([regression('a'), errored('b')])), strict)).toBe(
      ExitCode.ExecutionError,
    );
  });
});
