import type { ScenarioOutcome } from '../core/result.js';
import type { ResultsFile } from '../reporting/results-json.js';

/** Longest list printed per section; the report has the rest. */
const LIST_LIMIT = 40;

/** Keeps free text from breaking the markdown structure of a job summary. */
export function escapeMarkdown(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/[\\`*_{}[\]<>|]/g, (char) => `\\${char}`);
}

function percent(ratio: number): string {
  const value = ratio * 100;
  return value > 0 && value < 0.01 ? '<0.01%' : `${value.toFixed(2)}%`;
}

function describe(outcome: ScenarioOutcome, hasReference: boolean): string {
  switch (outcome.status) {
    case 'passed':
      return 'passed';
    case 'regression':
      return outcome.cause === 'dimensions'
        ? `size changed ${outcome.expected.width}x${outcome.expected.height} \u2192 ${outcome.actual.width}x${outcome.actual.height}`
        : `${percent(outcome.stats.diffRatio)} different`;
    case 'changed':
      if (outcome.change === 'added') return 'new baseline';
      return outcome.cause === 'dimensions'
        ? `size ${outcome.expected.width}x${outcome.expected.height} \u2192 ${outcome.actual.width}x${outcome.actual.height}`
        : `${percent(outcome.stats.diffRatio)} different from the approved baseline`;
    case 'missing-baseline':
      return hasReference ? 'no matching scenario on the target branch' : 'no approved baseline';
    case 'error':
      return `[${outcome.error.phase}] ${escapeMarkdown(outcome.error.message)}`;
  }
}

function section(title: string, items: readonly string[]): string[] {
  if (items.length === 0) return [];
  const shown = items.slice(0, LIST_LIMIT).map((item) => `- ${item}`);
  const rest = items.length - shown.length;
  return [
    '',
    `### ${title} (${items.length})`,
    '',
    ...shown,
    ...(rest > 0 ? [`- \u2026and ${rest} more, see the report`] : []),
  ];
}

function selectionLines(file: ResultsFile): string[] {
  const { selection } = file;
  if (selection === undefined) return [];
  if (selection.mode === 'all') {
    return ['', `> Impact analysis: every scenario ran. ${escapeMarkdown(selection.reason ?? '')}`];
  }
  return [
    '',
    `> **Selective run:** ${selection.selected} of ${selection.total} scenarios were selected for ` +
      `the changes since \`${selection.baseRef ?? 'the base'}\`. Scenarios that were not selected ` +
      'were not tested, so this is not full visual coverage.',
  ];
}

export interface GithubSummaryOptions {
  readonly reportUrl?: string;
}

/** Validates that a hosted report URL uses http or https so markdown links stay safe. */
export function parseReportUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.toString().replace(/\(/g, '%28').replace(/\)/g, '%29');
  } catch {
    return undefined;
  }
}

/** Markdown for the GitHub Actions job summary or PR comment. Pure; the CLI decides where it is written. */
export function renderGithubSummary(file: ResultsFile, options?: GithubSummaryOptions): string {
  const { summary } = file;
  const reportUrl =
    options?.reportUrl !== undefined ? parseReportUrl(options.reportUrl) : undefined;
  // Absent in results written by older versions, where every kind of difference failed the run.
  const failOnMissing = file.policy?.failOnMissing ?? true;
  const failOnObsolete = file.policy?.failOnObsolete ?? true;
  const failed =
    summary.errors > 0 ||
    summary.regressions > 0 ||
    (failOnMissing && summary.missingBaselines > 0) ||
    (failOnObsolete && summary.obsolete > 0);

  const headline = failed
    ? '\u274c **Visual tests failed**'
    : summary.changed > 0 ||
        summary.removed > 0 ||
        summary.missingBaselines > 0 ||
        summary.obsolete > 0
      ? '\ud83d\udd35 **Visual changes need review**'
      : '\u2705 **No visual changes**';

  const reportLinkLines =
    reportUrl === undefined ? [] : ['', `**[Open visual report](${reportUrl})**`];
  const footerLine =
    reportUrl === undefined
      ? 'Open the report artifact for expected, actual and difference images.'
      : `[Open the visual report](${reportUrl}) for expected, actual and difference images.`;

  const byStatus = (status: ScenarioOutcome['status']): string[] =>
    file.scenarios
      .filter((scenario) => scenario.outcome.status === status)
      .map(
        (scenario) =>
          `\`${scenario.id}\` \u2014 ${describe(scenario.outcome, file.reference !== undefined)}`,
      );

  const referenceLines =
    file.reference === undefined
      ? []
      : [
          '',
          `> Reference UI captured from \`${escapeMarkdown(file.reference.ref)}\` at \`${file.reference.commit.slice(0, 12)}\`.`,
        ];

  const lines = [
    '## Viewev visual tests',
    '',
    headline,
    ...reportLinkLines,
    ...referenceLines,
    '',
    file.reference !== undefined
      ? '| Passed | Regressions | New scenarios | Errors | Removed from current UI |'
      : '| Passed | Regressions | Changed by this PR | No baseline | Errors | Obsolete |',
    file.reference !== undefined
      ? '| ---: | ---: | ---: | ---: | ---: |'
      : '| ---: | ---: | ---: | ---: | ---: | ---: |',
    file.reference !== undefined
      ? `| ${summary.passed} | ${summary.regressions} | ${summary.missingBaselines} | ${summary.errors} | ${summary.obsolete} |`
      : `| ${summary.passed} | ${summary.regressions} | ${summary.changed} | ${summary.missingBaselines} | ${summary.errors} | ${summary.obsolete} |`,
    ...selectionLines(file),
    ...section('Errors', byStatus('error')),
    ...section('Regressions', byStatus('regression')),
    ...section('Changed by this PR (needs review of the baseline images)', byStatus('changed')),
    ...section(
      file.reference !== undefined
        ? 'New scenarios (no matching story on target branch)'
        : 'Missing baselines',
      byStatus('missing-baseline'),
    ),
    ...section(
      file.reference !== undefined ? 'Scenarios removed from current UI' : 'Obsolete baselines',
      file.obsolete.map((id) => `\`${id}\``),
    ),
    ...section(
      'Baselines removed by this PR',
      (file.removed ?? []).map((id) => `\`${id}\``),
    ),
    ...section(
      'Warnings',
      file.warnings.map((warning) => escapeMarkdown(warning)),
    ),
    '',
    footerLine,
    '',
  ];
  return lines.join('\n');
}
