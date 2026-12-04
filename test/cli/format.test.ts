import { describe, expect, it } from 'vitest';
import {
  formatBaselineResult,
  formatBaselineSummary,
  formatScenarioResult,
  formatTestSummary,
} from '../../src/cli/format.js';
import type { BaselineResult } from '../../src/core/baseline-run.js';
import { summarize } from '../../src/core/result.js';
import type { RunResult, ScenarioOutcome, ScenarioResult } from '../../src/core/result.js';
import type { ScenarioId } from '../../src/scenarios/model.js';
import { scenarioFor } from '../helpers/fakes.js';

const stats = { diffPixels: 0, totalPixels: 100, diffRatio: 0 };

function resultOf(id: string, outcome: ScenarioOutcome, clipped?: boolean): ScenarioResult {
  return { scenario: scenarioFor(id), outcome, durationMs: 1, ...(clipped ? { clipped } : {}) };
}

describe('formatScenarioResult', () => {
  it('hides passes unless verbose', () => {
    const pass = resultOf('a--one', { status: 'passed', stats });
    expect(formatScenarioResult(pass, false)).toBeUndefined();
    expect(formatScenarioResult(pass, true)).toBe('  pass  a--one');
  });

  it('shows the difference of a pixel regression', () => {
    const line = formatScenarioResult(
      resultOf('a--one', {
        status: 'regression',
        cause: 'pixels',
        stats: { diffPixels: 5, totalPixels: 1000, diffRatio: 0.005 },
        artifacts: {},
      }),
      false,
    );
    expect(line).toBe('  FAIL  a--one  0.50% (5 of 1000 px differ)');
  });

  it('shows both sizes for a dimension regression', () => {
    const line = formatScenarioResult(
      resultOf('a--one', {
        status: 'regression',
        cause: 'dimensions',
        expected: { width: 10, height: 10 },
        actual: { width: 10, height: 12 },
        artifacts: {},
      }),
      false,
    );
    expect(line).toBe('  FAIL  a--one  size changed 10x10 -> 10x12');
  });

  it('shows missing baselines and errors, and notes clipping', () => {
    expect(
      formatScenarioResult(
        resultOf('a--one', { status: 'missing-baseline', artifacts: {} }, true),
        false,
      ),
    ).toBe('  NEW   a--one  no baseline  (clipped by the viewport)');
    expect(
      formatScenarioResult(
        resultOf('a--one', { status: 'error', error: { phase: 'ready', message: 'timeout' } }),
        false,
      ),
    ).toBe('  ERR   a--one  [ready] timeout');
  });
});

describe('formatTestSummary', () => {
  const run: RunResult = {
    startedAt: '2026-12-05T10:00:00.000Z',
    durationMs: 1,
    scenarios: [
      resultOf('a--one', { status: 'passed', stats }),
      resultOf('b--two', { status: 'missing-baseline', artifacts: {} }),
      resultOf('c--three', {
        status: 'regression',
        cause: 'pixels',
        stats: { diffPixels: 1, totalPixels: 100, diffRatio: 0.01 },
        artifacts: {},
      }),
    ],
    obsolete: ['old--one' as ScenarioId],
    warnings: ['Chromium changed'],
  };

  it('summarizes counts, obsolete baselines, warnings and next steps', () => {
    const text = formatTestSummary(run, summarize(run), {
      failOnObsolete: true,
      resultsPath: '.viewev/report/results.json',
      reportPath: '.viewev/report/index.html',
      baselineDir: '.viewev/baselines/linux-chromium',
    });

    expect(text).toContain('3 scenarios: 1 passed, 1 regression, 1 missing baseline, 0 errors');
    expect(text).toContain('1 obsolete baseline with no matching scenario (fails the run)');
    expect(text).toContain('  old--one');
    expect(text).toContain('Warning: Chromium changed');
    expect(text).toContain('viewev baseline create');
    expect(text).toContain('viewev baseline update --filter <id>');
    expect(text).toContain('.viewev/report/results.json');
    expect(text).toContain('.viewev/report/index.html');
  });

  it('says obsolete baselines are only a warning when they do not fail the run', () => {
    const text = formatTestSummary(run, summarize(run), {
      failOnObsolete: false,
      resultsPath: 'r',
      reportPath: 'i',
      baselineDir: 'b',
    });
    expect(text).toContain('(warning only)');
  });
});

describe('baseline output', () => {
  const outcome = (action: BaselineResult['action'], message?: string): BaselineResult => ({
    scenario: scenarioFor('a--one'),
    action,
    ...(message !== undefined ? { message } : {}),
  });

  it('prints changes always and untouched baselines only when verbose', () => {
    expect(formatBaselineResult(outcome('created'), false)).toBe('  created    a--one');
    expect(formatBaselineResult(outcome('updated'), false)).toBe('  updated    a--one');
    expect(formatBaselineResult(outcome('error', 'boom'), false)).toBe('  ERR        a--one  boom');
    expect(formatBaselineResult(outcome('unchanged'), false)).toBeUndefined();
    expect(formatBaselineResult(outcome('kept'), false)).toBeUndefined();
    expect(formatBaselineResult(outcome('kept'), true)).toContain('already exists');
  });

  it('summarizes counts and reminds to review changes in Git', () => {
    const text = formatBaselineSummary([outcome('created'), outcome('unchanged')], 'dir');
    expect(text).toContain('Created 1, updated 0, unchanged 1, kept 0, errors 0.');
    expect(text).toContain('Review the changed images in Git');
  });

  it('does not mention Git when nothing changed', () => {
    expect(formatBaselineSummary([outcome('unchanged')], 'dir')).not.toContain('Git');
  });
});
