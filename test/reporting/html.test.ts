import { Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { escapeHtml, renderReportHtml } from '../../src/reporting/html.js';
import { toResultsFile } from '../../src/reporting/results-json.js';
import type { RunResult, ScenarioResult } from '../../src/core/result.js';
import type { ScenarioId } from '../../src/scenarios/model.js';
import { scenarioFor, testEnvironment } from '../helpers/fakes.js';

const stats = { diffPixels: 0, totalPixels: 100, diffRatio: 0 };

const scenarios: ScenarioResult[] = [
  {
    scenario: scenarioFor('a--passed'),
    outcome: { status: 'passed', stats },
    durationMs: 5,
  },
  {
    scenario: scenarioFor('b--changed', { variant: { theme: 'g100' } }),
    outcome: {
      status: 'regression',
      cause: 'pixels',
      stats: { diffPixels: 12, totalPixels: 1000, diffRatio: 0.012 },
      artifacts: {
        expected: 'artifacts/b--changed.expected.png',
        actual: 'artifacts/b--changed.actual.png',
        diff: 'artifacts/b--changed.diff.png',
      },
    },
    durationMs: 9,
    clipped: true,
  },
  {
    scenario: scenarioFor('c--resized'),
    outcome: {
      status: 'regression',
      cause: 'dimensions',
      expected: { width: 10, height: 10 },
      actual: { width: 10, height: 14 },
      artifacts: {
        expected: 'artifacts/c--resized.expected.png',
        actual: 'artifacts/c--resized.actual.png',
      },
    },
    durationMs: 9,
  },
  {
    scenario: scenarioFor('d--new'),
    outcome: { status: 'missing-baseline', artifacts: { actual: 'artifacts/d--new.actual.png' } },
    durationMs: 7,
  },
  {
    scenario: scenarioFor('e--broken'),
    outcome: { status: 'error', error: { phase: 'ready', message: 'Timeout 5000ms exceeded.' } },
    durationMs: 5000,
  },
];

const run: RunResult = {
  startedAt: '2026-12-05T10:00:00.000Z',
  durationMs: 4321,
  environment: testEnvironment(),
  scenarios,
  obsolete: ['old--one' as ScenarioId],
  warnings: ['Baselines were captured in a different environment.'],
};

const html = renderReportHtml(toResultsFile(run));

describe('escapeHtml', () => {
  it('escapes the characters that can break out of markup or attributes', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });
});

describe('renderReportHtml', () => {
  it('is a complete HTML document', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>Viewev visual review</title>');
    expect(html.trim().endsWith('</html>')).toBe(true);
  });

  it('is self-contained: no external stylesheets, scripts or images', () => {
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/(src|href)="https?:/i);
  });

  it('includes valid JavaScript for scenario navigation and comparison controls', () => {
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];

    expect(script).toBeDefined();
    expect(() => new Script(script ?? '')).not.toThrow();
  });

  it('shows the counts per status as filters', () => {
    expect(html).toContain('All 5');
    expect(html).toContain('Regression 2');
    expect(html).toContain('No baseline 1');
    expect(html).toContain('Error 1');
    expect(html).toContain('Passed 1');
  });

  it('shows large side-by-side expected and actual images with a difference view', () => {
    expect(html).toContain('src="artifacts/b--changed.expected.png"');
    expect(html).toContain('src="artifacts/b--changed.actual.png"');
    expect(html).toContain('src="artifacts/b--changed.diff.png"');
    expect(html).toContain('Side by side');
    expect(html).toContain('Difference');
    expect(html).toContain('1.20% different · 12 pixels');
    expect(html).toContain('class="compare-pair"');
  });

  it('highlights only the differing pixels on both side-by-side screenshots', () => {
    const section = html.slice(html.indexOf('data-scenario="b--changed"'));
    const pair = section.slice(
      section.indexOf('class="compare-pair"'),
      section.indexOf('class="difference-view"'),
    );

    expect(
      pair.match(/class="diff-highlight" src="artifacts\/b--changed\.diff\.png"/g),
    ).toHaveLength(2);
    expect(html).toContain('data-highlight="on"');
    expect(html).toContain('data-highlight-toggle');
    expect(html).toContain('<filter id="viewev-highlight"');
    expect(html).toMatch(/\.diff-highlight\{[^}]*filter:url\(#viewev-highlight\)/);
  });

  it('does not highlight scenarios without a difference image', () => {
    expect(html.match(/class="diff-highlight"/g)).toHaveLength(2);
    expect(html.match(/class="highlight-toggle"/g)).toHaveLength(1);
  });

  it('does not offer a blink view', () => {
    expect(html.replace(/BlinkMacSystemFont/g, '')).not.toMatch(/blink/i);
  });

  it('offers zoom, pan and opacity controls in the difference view', () => {
    expect(html).toContain('class="difference-view"');
    expect(html).toContain('data-zoom="in"');
    expect(html).toContain('data-zoom="out"');
    expect(html).toContain('data-zoom="fit"');
    expect(html).toContain('data-zoom="actual"');
    expect(html).toContain('class="zoom-slider"');
    expect(html).toContain('class="opacity-slider"');
    expect(html).toContain('data-under-value="expected"');
    expect(html).toContain('class="diff-overlay"');
  });

  it('only renders the difference viewer for scenarios that have a difference image', () => {
    expect(html.match(/class="difference-view"/g)).toHaveLength(1);
    expect(html.match(/data-view="difference"/g)).toHaveLength(1);
  });

  it('shows what changed for a dimension regression, without a difference image', () => {
    expect(html).toContain('Size changed from 10 × 10 to 10 × 14');
    expect(html).toContain('src="artifacts/c--resized.expected.png"');
    expect(html).not.toContain('c--resized.diff.png');
  });

  it('shows only the actual screenshot for a missing baseline', () => {
    expect(html).toContain('src="artifacts/d--new.actual.png"');
    expect(html).not.toContain('d--new.expected.png');
  });

  it('shows the error phase and message', () => {
    expect(html).toContain('[ready] Timeout 5000ms exceeded.');
  });

  it('shows metadata, clipping notes and variants', () => {
    expect(html).toContain('theme=g100');
    expect(html).toContain('exceeds the viewport');
    expect(html).toContain('4 × 4');
  });

  it('lists warnings, obsolete baselines and the environment', () => {
    expect(html).toContain('Baselines were captured in a different environment.');
    expect(html).toContain('Obsolete baselines (1)');
    expect(html).toContain('old--one');
    expect(html).toContain('Chromium 130.0.0.0 on linux/x64');
  });

  it('lists problems before passes', () => {
    expect(html.indexOf('e--broken')).toBeLessThan(html.indexOf('b--changed'));
    expect(html.indexOf('d--new')).toBeLessThan(html.indexOf('a--passed'));
  });

  it('escapes names that come from the scenario source', () => {
    const hostile = {
      ...run,
      scenarios: [
        {
          scenario: scenarioFor('x--y', { name: '<script>alert("pwned")</script>' }),
          outcome: {
            status: 'error' as const,
            error: { phase: 'ready' as const, message: '<img src=x onerror=alert(1)>' },
          },
          durationMs: 1,
        },
      ],
      obsolete: [],
      warnings: ['<b>bold</b>'],
    };

    const output = renderReportHtml(toResultsFile(hostile));

    expect(output).not.toContain('<script>alert');
    expect(output).not.toContain('<img src=x');
    expect(output).not.toContain('<b>bold</b>');
    expect(output).toContain('&lt;script&gt;alert(&quot;pwned&quot;)&lt;/script&gt;');
  });

  it('renders an empty run', () => {
    const output = renderReportHtml(
      toResultsFile({
        startedAt: '2026-12-05T10:00:00.000Z',
        durationMs: 1,
        scenarios: [],
        obsolete: [],
      }),
    );
    expect(output).toContain('All 0');
    expect(output).toContain('No scenarios were run');
  });

  it('does not use an unsafe report image path as an HTML URL', () => {
    const unsafe: RunResult = {
      ...run,
      scenarios: [
        {
          scenario: scenarioFor('x--y'),
          outcome: {
            status: 'regression',
            cause: 'pixels',
            stats: { diffPixels: 1, totalPixels: 10, diffRatio: 0.1 },
            artifacts: {
              expected: 'javascript:alert(1)',
              actual: 'artifacts/x--y.actual.png',
            },
          },
          durationMs: 1,
        },
      ],
      obsolete: [],
      warnings: [],
    };
    const output = renderReportHtml(toResultsFile(unsafe));

    expect(output).not.toContain('href="javascript:');
    expect(output).not.toContain('src="javascript:');
  });
});
