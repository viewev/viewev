import { appendFile } from 'node:fs/promises';
import { renderGithubSummary } from '../ci/github-summary.js';
import type { RunResult, ScenarioResult } from '../core/result.js';
import { toResultsFile } from '../reporting/results-json.js';
import type { CliIO } from './context.js';
import { formatScenarioResult } from './format.js';

/** Runs with at least this many scenarios print a progress line every PROGRESS_STEP results. */
const PROGRESS_THRESHOLD = 100;
const PROGRESS_STEP = 100;

/** The options of `viewev test`, shared by its two modes. */
export interface TestOptions {
  filter?: string[];
  verbose?: boolean;
  baselineDir?: string;
  proposedDir?: string;
  changed?: boolean;
  base?: string;
  baseRef?: string;
  compareRef?: string;
  /** Only scenarios rendered in these themes (needs "themes" in the config). */
  theme?: string[];
}

/**
 * Prints each scenario's line as results arrive (failures always, passes with --verbose) and,
 * for large runs, a progress line every few scenarios.
 */
export function createResultPrinter(
  io: CliIO,
  total: number,
  verbose: boolean,
  referenceRef?: string,
): (result: ScenarioResult) => void {
  let done = 0;
  return (scenarioResult) => {
    const line = formatScenarioResult(scenarioResult, verbose, referenceRef);
    if (line !== undefined) io.stdout(`${line}\n`);
    done += 1;
    if (total >= PROGRESS_THRESHOLD && done % PROGRESS_STEP === 0) {
      io.stdout(`  ... ${done} of ${total} scenarios done\n`);
    }
  };
}

/**
 * GitHub Actions shows this file on the run page. CI-specific output lives here in the CLI,
 * never in the core engine.
 */
export async function appendGithubSummary(io: CliIO, result: RunResult): Promise<void> {
  const summaryFile = io.env?.['GITHUB_STEP_SUMMARY'];
  if (summaryFile !== undefined && summaryFile !== '') {
    await appendFile(summaryFile, renderGithubSummary(toResultsFile(result)));
  }
}
