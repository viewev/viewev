import { describe, expect, it } from 'vitest';
import { renderReportHtml } from '../../src/reporting/html.js';
import type { ResultsFile } from '../../src/reporting/results-json.js';

type Entry = ResultsFile['scenarios'][number];

const stats = { diffPixels: 0, totalPixels: 100, diffRatio: 0 };

function entry(
  story: string,
  theme: string | undefined,
  outcome: Entry['outcome'],
  variantName: string | undefined = theme,
): Entry {
  return {
    id: theme === undefined ? story : `${story}@${variantName}`,
    name: theme === undefined ? story : `${story} [${variantName}]`,
    origin: { provider: 'storybook', ref: story },
    viewport: { width: 1280, height: 720 },
    ...(theme !== undefined ? { variant: { name: variantName ?? theme, theme } } : {}),
    durationMs: 10,
    outcome,
  };
}

const passed: Entry['outcome'] = { status: 'passed', stats };
const regression: Entry['outcome'] = {
  status: 'regression',
  cause: 'pixels',
  stats: { diffPixels: 5, totalPixels: 100, diffRatio: 0.05 },
  artifacts: {
    expected: 'artifacts/expected/g100.png',
    actual: 'artifacts/actual/g100.png',
    diff: 'artifacts/diff/g100.png',
  },
};
const failed: Entry['outcome'] = {
  status: 'error',
  error: { phase: 'ready', message: 'Variant not applied: "html[data-theme=g10]" did not match' },
};

function file(scenarios: Entry[]): ResultsFile {
  const count = (status: string) =>
    scenarios.filter((scenario) => scenario.outcome.status === status).length;
  return {
    schemaVersion: 1,
    startedAt: '2026-12-11T00:00:00.000Z',
    durationMs: 100,
    summary: {
      total: scenarios.length,
      passed: count('passed'),
      regressions: count('regression'),
      changed: count('changed'),
      missingBaselines: count('missing-baseline'),
      errors: count('error'),
      obsolete: 0,
      removed: 0,
    },
    warnings: [],
    scenarios,
    obsolete: [],
    removed: [],
  };
}

const themed = file([
  entry('button--primary', 'white', passed),
  entry('button--primary', 'g10', failed),
  entry('button--primary', 'g100', regression),
  entry('tile--default', 'white', passed),
  entry('tile--default', 'g100', passed),
]);

describe('report with themes', () => {
  const html = renderReportHtml(themed);

  it('adds a theme filter with one button per theme, in run order', () => {
    expect(html).toContain('data-theme-filter="all"');
    const order = ['white', 'g10', 'g100'].map((theme) =>
      html.indexOf(`data-theme-filter="${theme}"`),
    );
    expect(order.every((index) => index > 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('tags every scenario link with its theme', () => {
    expect(html).toContain('data-scenario-theme="g100"');
    expect(html.match(/data-scenario-theme="/g)).toHaveLength(5);
  });

  it('summarises results per theme', () => {
    expect(html).toContain('aria-label="Results by theme"');
    expect(html).toContain('<td class="n bad">1</td>');
  });

  it('shows a theme chip and a switcher between the themes of a story', () => {
    expect(html).toContain('class="theme-chip"');
    expect(html).toContain('class="theme-switcher"');
    for (const id of ['button--primary@white', 'button--primary@g10', 'button--primary@g100']) {
      expect(html).toContain(`class="theme-tab" data-goto="${id}"`);
    }
  });

  it('offers a comparison of all themes with the screenshots that exist', () => {
    expect(html).toContain('<button type="button" class="ghost" data-theme-grid-toggle');
    expect(html).toContain('class="tile-image" src="artifacts/actual/g100.png"');
    expect(html).toContain('Looks the same');
    expect(html).toContain('Variant not applied');
  });

  it('keeps the themes of a story with another variant apart', () => {
    const combined = renderReportHtml(
      file([
        entry('a--one', 'white', passed, 'white@sm'),
        entry('a--one', 'g100', passed, 'g100@sm'),
        entry('a--one', 'white', passed, 'white@lg'),
        entry('a--one', 'g100', regression, 'g100@lg'),
      ]),
    );
    const switchers = combined.match(/class="theme-switcher"/g) ?? [];
    expect(switchers).toHaveLength(4);
    // The small viewport's tabs never link to the large viewport's scenarios.
    const start = combined.indexOf('data-scenario="a--one@white@sm"');
    const smallView = combined.slice(start, combined.indexOf('</article>', start));
    expect(smallView).toContain('data-goto="a--one@g100@sm"');
    expect(smallView).not.toContain('data-goto="a--one@g100@lg"');
  });
});

describe('report without themes', () => {
  const html = renderReportHtml(
    file([
      entry('plain--default', undefined, passed),
      entry('other--default', undefined, regression),
    ]),
  );

  it('has no theme controls', () => {
    expect(html).not.toContain('data-theme-filter="');
    expect(html).not.toContain('class="theme-switcher"');
    expect(html).not.toContain('aria-label="Results by theme"');
    expect(html).not.toContain('class="theme-chip"');
  });
});
