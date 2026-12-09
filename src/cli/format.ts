import type { BaselineResult } from '../core/baseline-run.js';
import type { RunResult, RunSummary, ScenarioResult, SelectionInfo } from '../core/result.js';
import type { EnvironmentInfo } from '../shared/environment.js';

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function formatEnvironment(environment: EnvironmentInfo): string {
  const { browser, automation, os } = environment;
  return `Chromium ${browser.version} on ${os.platform}/${os.arch} (${automation.name} ${automation.version})`;
}

/** One line per scenario result. Returns undefined for passes unless `verbose` is set. */
export function formatScenarioResult(
  result: ScenarioResult,
  verbose: boolean,
  reference?: string,
): string | undefined {
  const { id } = result.scenario;
  const note = result.clipped === true ? '  (clipped by the viewport)' : '';
  const { outcome } = result;

  switch (outcome.status) {
    case 'passed':
      return verbose ? `  pass  ${id}${note}` : undefined;
    case 'regression':
      if (outcome.cause === 'dimensions') {
        const { expected, actual } = outcome;
        return `  FAIL  ${id}  size changed ${expected.width}x${expected.height} -> ${actual.width}x${actual.height}${note}`;
      }
      return `  FAIL  ${id}  ${(outcome.stats.diffRatio * 100).toFixed(2)}% (${outcome.stats.diffPixels} of ${outcome.stats.totalPixels} px differ)${note}`;
    case 'changed':
      return `  CHG   ${id}  ${outcome.change === 'added' ? 'new baseline' : 'baseline update'} proposed by this change${note}`;
    case 'missing-baseline':
      return reference === undefined
        ? `  NEW   ${id}  no baseline${note}`
        : `  NEW   ${id}  no matching scenario on ${reference}${note}`;
    case 'error':
      return `  ERR   ${id}  [${outcome.error.phase}] ${outcome.error.message}`;
  }
}

export interface SummaryOptions {
  readonly failOnObsolete: boolean;
  /** Whether scenarios without a baseline (or new stories) fail the run. Defaults to true. */
  readonly failOnMissing?: boolean;
  readonly resultsPath: string;
  readonly reportPath: string;
  readonly baselineDir: string;
}

export function formatTestSummary(
  result: RunResult,
  summary: RunSummary,
  options: SummaryOptions,
): string {
  const lines: string[] = [''];
  lines.push(
    `${plural(summary.total, 'scenario')}: ${summary.passed} passed, ` +
      `${plural(summary.regressions, 'regression')}, ` +
      (summary.changed > 0 ? `${summary.changed} changed by this change, ` : '') +
      (result.reference !== undefined
        ? `${plural(summary.missingBaselines, 'new scenario')} absent from reference, `
        : `${summary.missingBaselines} missing ${summary.missingBaselines === 1 ? 'baseline' : 'baselines'}, `) +
      `${plural(summary.errors, 'error')}`,
  );

  if (summary.changed > 0) {
    lines.push(
      '',
      `${summary.changed} visual ${summary.changed === 1 ? 'change is' : 'changes are'} proposed by this change`,
      'and do not fail the run. Review the baseline images in the pull request to approve them.',
    );
  }

  if ((result.removed ?? []).length > 0) {
    lines.push(
      '',
      `${plural((result.removed ?? []).length, 'baseline')} removed by this change:`,
      ...(result.removed ?? []).map((id) => `  ${id}`),
    );
  }

  if (result.obsolete.length > 0) {
    const verdict = options.failOnObsolete ? 'fails the run' : 'warning only';
    lines.push(
      '',
      result.reference !== undefined
        ? `${plural(result.obsolete.length, 'scenario')} removed since ${result.reference.ref} (${verdict}):`
        : `${plural(result.obsolete.length, 'obsolete baseline')} with no matching scenario (${verdict}):`,
      ...result.obsolete.map((id) => `  ${id}`),
      ...(result.reference === undefined
        ? ['Remove them with "viewev baseline prune --yes".']
        : []),
    );
  }

  if (result.selection !== undefined) {
    lines.push('', ...formatSelectionNote(result.selection));
  }

  for (const warning of result.warnings ?? []) lines.push('', `Warning: ${warning}`);

  if (summary.missingBaselines > 0) {
    const verdict = options.failOnMissing === false ? ' They do not fail the run.' : '';
    lines.push(
      '',
      result.reference !== undefined
        ? `These scenarios have no matching story in the target branch; review their screenshots in the report.${verdict}`
        : 'Create missing baselines with "viewev baseline create".',
    );
  }
  if (summary.regressions > 0) {
    if (result.reference !== undefined) {
      lines.push(
        '',
        `Review the visual differences from the freshly captured ${result.reference.ref} UI in the report.`,
      );
    } else {
      lines.push(
        '',
        'If the changes are intended, approve them with "viewev baseline update --filter <id>"',
        'and review the changed images in Git before committing.',
      );
    }
  }
  lines.push('');
  if (result.reference !== undefined) {
    lines.push(`Reference: ${result.reference.ref} (${result.reference.commit.slice(0, 12)})`);
  } else {
    lines.push(`Baselines: ${options.baselineDir}`);
  }
  lines.push(`Report:    ${options.reportPath}`, `Results:   ${options.resultsPath}`, '');
  return lines.join('\n');
}

/** Explains how the scenarios were chosen when impact analysis (--changed) took part. */
export function formatSelectionNote(selection: SelectionInfo): string[] {
  if (selection.mode === 'all') {
    return [
      `Impact analysis: every scenario runs (${selection.total}). ${selection.reason ?? ''}`.trim(),
    ];
  }
  const since =
    selection.baseRef !== undefined
      ? ` since the merge base with ${selection.baseRef} (${selection.changedFileCount ?? 0} changed files)`
      : '';
  return [
    `Impact analysis: ${selection.selected} of ${selection.total} scenarios selected${since}.`,
    'Scenarios that were not selected were not tested, so this run is not full visual coverage.',
  ];
}

export function formatBaselineResult(result: BaselineResult, verbose: boolean): string | undefined {
  const { id } = result.scenario;
  const note = result.clipped === true ? '  (clipped by the viewport)' : '';
  const extra = result.message !== undefined ? `  ${result.message}` : '';

  switch (result.action) {
    case 'created':
      return `  created    ${id}${note}${extra}`;
    case 'updated':
      return `  updated    ${id}${note}${extra}`;
    case 'error':
      return `  ERR        ${id}  ${result.message ?? ''}`;
    case 'unchanged':
      return verbose ? `  unchanged  ${id}` : undefined;
    case 'kept':
      return verbose ? `  kept       ${id}  baseline already exists` : undefined;
  }
}

export function formatBaselineSummary(
  results: readonly BaselineResult[],
  baselineDir: string,
): string {
  const count = (action: BaselineResult['action']): number =>
    results.filter((result) => result.action === action).length;
  const lines = [
    '',
    `Created ${count('created')}, updated ${count('updated')}, unchanged ${count('unchanged')}, ` +
      `kept ${count('kept')}, errors ${count('error')}.`,
  ];
  if (count('created') + count('updated') > 0) {
    lines.push(
      `Baselines are in ${baselineDir}. Review the changed images in Git before committing them.`,
    );
  }
  lines.push('');
  return lines.join('\n');
}
