import { describe, expect, it } from 'vitest';
import {
  escapeMarkdown,
  parseReportUrl,
  renderGithubSummary,
} from '../../src/ci/github-summary.js';
import { formatScenarioResult, formatTestSummary } from '../../src/cli/format.js';
import { summarize } from '../../src/core/result.js';
import type { RunResult, ScenarioOutcome, ScenarioResult } from '../../src/core/result.js';
import { renderReportHtml } from '../../src/reporting/html.js';
import { toResultsFile } from '../../src/reporting/results-json.js';
import type { ScenarioId } from '../../src/scenarios/model.js';
import { scenarioFor } from '../helpers/fakes.js';

const stats = { diffPixels: 0, totalPixels: 100, diffRatio: 0 };
const artifacts = {
  expected: 'artifacts/x.expected.png',
  actual: 'artifacts/x.actual.png',
  diff: 'artifacts/x.diff.png',
};

function result(id: string, outcome: ScenarioOutcome): ScenarioResult {
  return { scenario: scenarioFor(id), outcome, durationMs: 1 };
}

const changedRun: RunResult = {
  startedAt: '2026-12-05T10:00:00.000Z',
  durationMs: 1,
  scenarios: [
    result('a--passed', { status: 'passed', stats }),
    result('b--changed', {
      status: 'changed',
      change: 'modified',
      cause: 'pixels',
      stats: { diffPixels: 20, totalPixels: 1000, diffRatio: 0.02 },
      artifacts,
    }),
    result('c--added', { status: 'changed', change: 'added', artifacts: { actual: 'a.png' } }),
  ],
  obsolete: [],
  removed: ['gone--one' as ScenarioId],
};

describe('changed scenarios in the console output', () => {
  it('prints a line per changed scenario', () => {
    expect(formatScenarioResult(changedRun.scenarios[1] as ScenarioResult, false)).toBe(
      '  CHG   b--changed  baseline update proposed by this change',
    );
    expect(formatScenarioResult(changedRun.scenarios[2] as ScenarioResult, false)).toBe(
      '  CHG   c--added  new baseline proposed by this change',
    );
  });

  it('explains in the summary that they do not fail the run', () => {
    const text = formatTestSummary(changedRun, summarize(changedRun), {
      failOnObsolete: true,
      resultsPath: 'r',
      reportPath: 'i',
      baselineDir: 'b',
    });

    expect(text).toContain(
      '3 scenarios: 1 passed, 0 regressions, 2 changed by this change, 0 missing baselines, 0 errors',
    );
    expect(text).toContain('2 visual changes are proposed by this change');
    expect(text).toContain('do not fail the run');
    expect(text).toContain('1 baseline removed by this change:');
    expect(text).toContain('  gone--one');
  });
});

describe('changed scenarios in the HTML report', () => {
  const html = renderReportHtml(toResultsFile(changedRun));

  it('shows them as their own status, with approved and new images', () => {
    expect(html).toContain('Changed in this PR 2');
    expect(html).toContain('data-status="changed"');
    expect(html).toContain('Baseline update proposed');
    expect(html).toContain('src="artifacts/x.expected.png"');
    expect(html).toContain('new baseline proposed by this change');
  });

  it('lists baselines the change removes', () => {
    expect(html).toContain('Baselines removed by this change (1)');
    expect(html).toContain('gone--one');
  });

  it('renders results files from before "removed" existed', () => {
    const legacy: Partial<ReturnType<typeof toResultsFile>> = { ...toResultsFile(changedRun) };
    Reflect.deleteProperty(legacy, 'removed');
    expect(() => renderReportHtml(legacy as ReturnType<typeof toResultsFile>)).not.toThrow();
  });
});

describe('GitHub job summary', () => {
  it('says there are no visual changes for a clean run', () => {
    const text = renderGithubSummary(
      toResultsFile({
        ...changedRun,
        scenarios: [changedRun.scenarios[0] as ScenarioResult],
        removed: [],
      }),
    );
    expect(text).toContain('No visual changes');
    expect(text).toContain('| 1 | 0 | 0 | 0 | 0 | 0 |');
  });

  it('asks for review when the change proposes visual changes', () => {
    const text = renderGithubSummary(toResultsFile(changedRun));

    expect(text).toContain('Visual changes need review');
    expect(text).toContain('### Changed by this PR (needs review of the baseline images) (2)');
    expect(text).toContain('- `b--changed` \u2014 2.00% different from the approved baseline');
    expect(text).toContain('- `c--added` \u2014 new baseline');
    expect(text).toContain('### Baselines removed by this PR (1)');
  });

  it('reports failures prominently and lists them', () => {
    const failing: RunResult = {
      ...changedRun,
      scenarios: [
        result('r--bad', {
          status: 'regression',
          cause: 'pixels',
          stats: { diffPixels: 5, totalPixels: 100, diffRatio: 0.05 },
          artifacts,
        }),
        result('e--broken', {
          status: 'error',
          error: { phase: 'ready', message: 'Timeout `5s` | slow' },
        }),
      ],
    };

    const text = renderGithubSummary(toResultsFile(failing));

    expect(text).toContain('Visual tests failed');
    expect(text).toContain('### Regressions (1)');
    expect(text).toContain('`r--bad` \u2014 5.00% different');
    expect(text).toContain('[ready] Timeout \\`5s\\` \\| slow');
  });

  describe('run policy', () => {
    const newStory: RunResult = {
      ...changedRun,
      removed: [],
      scenarios: [result('n--new', { status: 'missing-baseline', artifacts: {} })],
      obsolete: ['old--gone' as ScenarioId],
    };

    it('reports new and removed stories as failures when the policy says they fail', () => {
      const text = renderGithubSummary(
        toResultsFile({ ...newStory, policy: { failOnMissing: true, failOnObsolete: true } }),
      );
      expect(text).toContain('Visual tests failed');
    });

    it('does not call a run failed when only non-failing differences remain', () => {
      const text = renderGithubSummary(
        toResultsFile({ ...newStory, policy: { failOnMissing: false, failOnObsolete: false } }),
      );
      expect(text).not.toContain('Visual tests failed');
      expect(text).toContain('Visual changes need review');
      expect(text).toContain('`n--new`');
    });

    it('still fails on a regression whatever the policy says', () => {
      const text = renderGithubSummary(
        toResultsFile({
          ...newStory,
          scenarios: [
            result('r--bad', {
              status: 'regression',
              cause: 'pixels',
              stats: { diffPixels: 5, totalPixels: 100, diffRatio: 0.05 },
              artifacts,
            }),
          ],
          policy: { failOnMissing: false, failOnObsolete: false },
        }),
      );
      expect(text).toContain('Visual tests failed');
    });

    it('treats results without a recorded policy as failing, as older versions did', () => {
      expect(renderGithubSummary(toResultsFile(newStory))).toContain('Visual tests failed');
    });
  });

  it('truncates long lists', () => {
    const many: RunResult = {
      ...changedRun,
      removed: [],
      scenarios: Array.from({ length: 45 }, (_, i) =>
        result(`s--${i}`, { status: 'missing-baseline', artifacts: {} }),
      ),
    };

    const text = renderGithubSummary(toResultsFile(many));

    expect(text).toContain('### Missing baselines (45)');
    expect(text).toContain('and 5 more, see the report');
    expect(text).not.toContain('`s--44`');
  });

  it('escapes characters that would break markdown', () => {
    expect(escapeMarkdown('a|b`c\nd')).toBe('a\\|b\\`c d');
  });

  it('links to the hosted report URL when provided', () => {
    const text = renderGithubSummary(toResultsFile(changedRun), {
      reportUrl: 'https://example.github.io/repo/pr/18/',
    });

    expect(text).toContain('**[Open visual report](https://example.github.io/repo/pr/18/)**');
    expect(text).toContain(
      '[Open the visual report](https://example.github.io/repo/pr/18/) for expected, actual and difference images.',
    );
    expect(text).not.toContain('Open the report artifact');
  });

  it('ignores unsafe report URLs and encodes parentheses', () => {
    expect(parseReportUrl('javascript:alert(1)')).toBeUndefined();
    expect(parseReportUrl('https://example.com/pr/(18)/')).toBe('https://example.com/pr/%2818%29/');

    const text = renderGithubSummary(toResultsFile(changedRun), {
      reportUrl: 'javascript:alert(1)',
    });
    expect(text).not.toContain('javascript:');
    expect(text).toContain('Open the report artifact');
  });
});
