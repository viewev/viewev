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
  | { readonly status: 'missing-baseline'; readonly artifacts: ArtifactPaths }
  | { readonly status: 'error'; readonly error: ScenarioError };

export interface ScenarioResult {
  readonly scenario: VisualScenario;
  readonly outcome: ScenarioOutcome;
  readonly durationMs: number;
  /** True when the page was larger than the viewport, so the screenshot shows only part of it. */
  readonly clipped?: boolean;
}

export interface RunResult {
  readonly startedAt: string;
  readonly durationMs: number;
  readonly environment?: EnvironmentInfo;
  readonly scenarios: readonly ScenarioResult[];
  /** Baselines that exist on disk but no longer have a scenario. */
  readonly obsolete: readonly ScenarioId[];
  /** Problems that did not fail the run, for example baselines from another Chromium version. */
  readonly warnings?: readonly string[];
}

export interface RunSummary {
  readonly total: number;
  readonly passed: number;
  readonly regressions: number;
  readonly missingBaselines: number;
  readonly errors: number;
  readonly obsolete: number;
}

export interface ExitPolicy {
  readonly failOnObsolete: boolean;
}

export function summarize(result: RunResult): RunSummary {
  let passed = 0;
  let regressions = 0;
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
    missingBaselines,
    errors,
    obsolete: result.obsolete.length,
  };
}

/**
 * Execution errors win over visual failures: an incomplete run cannot be trusted to have
 * found every regression, so it is surfaced as the more serious condition.
 */
export function exitCodeFor(summary: RunSummary, policy: ExitPolicy): ExitCode {
  if (summary.errors > 0) return ExitCode.ExecutionError;

  const visualFailures =
    summary.regressions + summary.missingBaselines + (policy.failOnObsolete ? summary.obsolete : 0);
  if (visualFailures > 0) return ExitCode.VisualFailure;

  return ExitCode.Ok;
}
