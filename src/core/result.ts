import type { DiffStats } from '../comparison/types.js';
import type { ScenarioId, VisualScenario } from '../scenarios/model.js';
import { ExitCode } from '../shared/errors.js';
import type { EnvironmentInfo } from '../shared/environment.js';
import type { Size } from '../shared/size.js';

/** Paths are relative to the report directory so a report can be moved as a unit. */
export interface ArtifactPaths {
  readonly expected?: string;
  readonly actual?: string;
  readonly diff?: string;
}

export interface ScenarioError {
  readonly phase:
    'discover' | 'navigate' | 'ready' | 'stabilize' | 'screenshot' | 'compare' | 'baseline';
  readonly message: string;
}

export type ScenarioOutcome =
  | { readonly status: 'passed'; readonly stats: DiffStats }
  | {
      readonly status: 'regression';
      readonly cause: 'pixels';
      readonly stats: DiffStats;
      readonly artifacts: ArtifactPaths;
    }
  | {
      readonly status: 'regression';
      readonly cause: 'dimensions';
      readonly expected: Size;
      readonly actual: Size;
      readonly artifacts: ArtifactPaths;
    }
  /*
   * "changed" scenarios differ from the approved baselines, but match the baselines the change
   * itself proposes. They are the visual changes a pull request asks reviewers to approve.
   */
  | {
      readonly status: 'changed';
      readonly change: 'added';
      readonly artifacts: ArtifactPaths;
    }
  | {
      readonly status: 'changed';
      readonly change: 'modified';
      readonly cause: 'pixels';
      readonly stats: DiffStats;
      readonly artifacts: ArtifactPaths;
    }
  | {
      readonly status: 'changed';
      readonly change: 'modified';
      readonly cause: 'dimensions';
      readonly expected: Size;
      readonly actual: Size;
      readonly artifacts: ArtifactPaths;
    }
  | { readonly status: 'missing-baseline'; readonly artifacts: ArtifactPaths }
  | { readonly status: 'error'; readonly error: ScenarioError };

export interface ScenarioResult {
  readonly scenario: VisualScenario;
  readonly outcome: ScenarioOutcome;
  readonly durationMs: number;
  /** True when the page was larger than the viewport, so the screenshot shows only part of it. */
  readonly clipped?: boolean;
}

/** Commit whose application UI was captured as the comparison reference for this run. */
export interface ReferenceInfo {
  readonly ref: string;
  readonly commit: string;
}

/** How the scenarios of a run were chosen, when impact analysis took part. */
export interface SelectionInfo {
  /** "all": every scenario runs (possibly as a fallback). "impact": only affected ones run. */
  readonly mode: 'all' | 'impact';
  /** Scenarios that passed the filters, before impact analysis. */
  readonly total: number;
  readonly selected: number;
  readonly baseRef?: string;
  readonly changedFileCount?: number;
  /** Why every scenario runs, when it is a fallback or a decision of the analysis. */
  readonly reason?: string;
  /** For each selected scenario, why it was selected. */
  readonly reasons?: Readonly<Record<string, readonly string[]>>;
}

export interface RunResult {
  readonly startedAt: string;
  readonly durationMs: number;
  readonly environment?: EnvironmentInfo;
  readonly reference?: ReferenceInfo;
  readonly scenarios: readonly ScenarioResult[];
  /** Baselines that exist on disk but no longer have a scenario. */
  readonly obsolete: readonly ScenarioId[];
  /** Obsolete baselines that the change itself removes, so they do not fail the run. */
  readonly removed?: readonly ScenarioId[];
  /** Problems that did not fail the run, for example baselines from another Chromium version. */
  readonly warnings?: readonly string[];
  /** Present when the scenarios were chosen by impact analysis ("viewev test --changed"). */
  readonly selection?: SelectionInfo;
  /** Which kinds of difference fail the run. Absent in results written by older versions. */
  readonly policy?: RunPolicy;
}

export interface RunSummary {
  readonly total: number;
  readonly passed: number;
  readonly regressions: number;
  /** Visual changes that the change proposes baselines for. They do not fail the run. */
  readonly changed: number;
  readonly missingBaselines: number;
  readonly errors: number;
  readonly obsolete: number;
  readonly removed: number;
}

export interface ExitPolicy {
  readonly failOnObsolete: boolean;
  /**
   * Whether scenarios without a baseline (or, in a branch comparison, without a matching scenario
   * on the target branch) fail the run. Defaults to true.
   */
  readonly failOnMissing?: boolean;
}

/** The exit policy a run actually used, recorded so reports and summaries can explain it. */
export type RunPolicy = Required<ExitPolicy>;

export function summarize(result: RunResult): RunSummary {
  let passed = 0;
  let regressions = 0;
  let changed = 0;
  let missingBaselines = 0;
  let errors = 0;

  for (const { outcome } of result.scenarios) {
    switch (outcome.status) {
      case 'passed':
        passed += 1;
        break;
      case 'regression':
        regressions += 1;
        break;
      case 'changed':
        changed += 1;
        break;
      case 'missing-baseline':
        missingBaselines += 1;
        break;
      case 'error':
        errors += 1;
        break;
    }
  }

  return {
    total: result.scenarios.length,
    passed,
    regressions,
    changed,
    missingBaselines,
    errors,
    obsolete: result.obsolete.length,
    removed: result.removed?.length ?? 0,
  };
}

/**
 * Execution errors win over visual failures: an incomplete run cannot be trusted to have
 * found every regression, so it is surfaced as the more serious condition.
 *
 * "changed" scenarios never fail the run. They are approved by reviewing and merging the
 * baseline changes in the pull request, not by this process.
 */
export function exitCodeFor(summary: RunSummary, policy: ExitPolicy): ExitCode {
  if (summary.errors > 0) return ExitCode.ExecutionError;

  const visualFailures =
    summary.regressions +
    ((policy.failOnMissing ?? true) ? summary.missingBaselines : 0) +
    (policy.failOnObsolete ? summary.obsolete : 0);
  if (visualFailures > 0) return ExitCode.VisualFailure;

  return ExitCode.Ok;
}
