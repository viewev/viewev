import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { summarize } from '../core/result.js';
import type {
  ReferenceInfo,
  RunResult,
  RunSummary,
  ScenarioOutcome,
  SelectionInfo,
} from '../core/result.js';
import type { EnvironmentInfo } from '../shared/environment.js';
import type { Size } from '../shared/size.js';

export const RESULTS_FILE_NAME = 'results.json';

export interface ResultsFile {
  readonly schemaVersion: 1;
  readonly startedAt: string;
  readonly durationMs: number;
  readonly environment?: EnvironmentInfo;
  readonly reference?: ReferenceInfo;
  readonly summary: RunSummary;
  readonly warnings: readonly string[];
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly group?: readonly string[];
    readonly origin: { readonly provider: string; readonly ref: string };
    readonly viewport: Size;
    readonly variant?: Readonly<Record<string, string>>;
    readonly tags?: readonly string[];
    readonly durationMs: number;
    readonly clipped?: boolean;
    readonly outcome: ScenarioOutcome;
  }>;
  readonly obsolete: readonly string[];
  /** Baselines that the change under test removes together with their scenario. */
  readonly removed: readonly string[];
  /** Present when impact analysis chose the scenarios. */
  readonly selection?: SelectionInfo;
}

/** The machine-readable result of a run; the HTML report is rendered from it. */
export function toResultsFile(result: RunResult): ResultsFile {
  return {
    schemaVersion: 1,
    startedAt: result.startedAt,
    durationMs: result.durationMs,
    ...(result.environment !== undefined ? { environment: result.environment } : {}),
    ...(result.reference !== undefined ? { reference: result.reference } : {}),
    summary: summarize(result),
    warnings: result.warnings ?? [],
    scenarios: result.scenarios.map(({ scenario, outcome, durationMs, clipped }) => ({
      id: scenario.id,
      name: scenario.name,
      ...(scenario.group !== undefined ? { group: scenario.group } : {}),
      origin: scenario.origin,
      viewport: scenario.viewport,
      ...(scenario.variant !== undefined ? { variant: scenario.variant } : {}),
      ...(scenario.tags !== undefined ? { tags: scenario.tags } : {}),
      durationMs,
      ...(clipped === true ? { clipped } : {}),
      outcome,
    })),
    obsolete: result.obsolete,
    removed: result.removed ?? [],
    ...(result.selection !== undefined ? { selection: result.selection } : {}),
  };
}

export async function writeResultsFile(reportDir: string, result: RunResult): Promise<string> {
  await mkdir(reportDir, { recursive: true });
  const file = path.join(reportDir, RESULTS_FILE_NAME);
  await writeFile(file, `${JSON.stringify(toResultsFile(result), null, 2)}\n`);
  return file;
}
