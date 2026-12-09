import { environmentDifferences } from '../baselines/environment-check.js';
import type { BaselineReader } from '../baselines/types.js';
import type { CaptureSession } from '../browser/types.js';
import type { ComparisonOptions, ImageComparator } from '../comparison/types.js';
import type { ViewevConfig } from '../config/schema.js';
import type { ScenarioId, VisualScenario } from '../scenarios/model.js';
import type { ArtifactWriter } from './artifacts.js';
import { captureRequestFor } from './capture-settings.js';
import { captureWithRetry } from './capture-retry.js';
import { mapWithConcurrency } from './pool.js';
import type {
  RunResult,
  ScenarioError,
  ScenarioOutcome,
  ScenarioResult,
  ReferenceInfo,
  RunPolicy,
  SelectionInfo,
} from './result.js';

export interface TestRunDeps {
  readonly session: CaptureSession;
  /** The approved baselines. The only thing a scenario is judged against. */
  readonly store: BaselineReader;
  readonly compare: ImageComparator;
  readonly artifacts: ArtifactWriter;
  /**
   * Baselines proposed by the change under test (a pull request). A difference from the
   * approved baselines that matches a proposed baseline is reported as "changed" instead of
   * a regression, so reviewers see exactly which visual changes the change makes. The
   * proposal is never trusted on its own: it only counts if the screenshot matches it.
   */
  readonly proposed?: BaselineReader;
}

export interface TestRunOptions {
  readonly config: ViewevConfig;
  /** The scenarios to run, after filtering. */
  readonly scenarios: readonly VisualScenario[];
  /** Every discovered scenario, before filtering; baselines without one are obsolete. */
  readonly discoveredIds: readonly ScenarioId[];
  /** How the scenarios were chosen, recorded in the result when impact analysis took part. */
  readonly selection?: SelectionInfo;
  /** Set when the baselines were captured from a target branch for this run only. */
  readonly reference?: ReferenceInfo;
  /** Recorded in the result so reports can say which differences fail the run. */
  readonly policy?: RunPolicy;
  /**
   * Scenarios whose reference screenshot could not be captured from the target branch, with the
   * reason. They have nothing to be compared with, so each is reported as an error of its own
   * instead of the whole run stopping.
   */
  readonly referenceErrors?: ReadonlyMap<string, string>;
  readonly onResult?: (result: ScenarioResult) => void;
}

/** Scenario-level options override the global comparison settings. */
export function comparisonOptionsFor(
  scenario: VisualScenario,
  config: ViewevConfig,
): ComparisonOptions {
  const global = config.comparison;
  const own = scenario.comparison;
  const maxDiffRatio = own?.maxDiffRatio ?? global.maxDiffRatio;
  return {
    colorThreshold: own?.colorThreshold ?? global.colorThreshold,
    maxDiffPixels: own?.maxDiffPixels ?? global.maxDiffPixels,
    ...(maxDiffRatio !== undefined ? { maxDiffRatio } : {}),
  };
}

function errorOutcome(phase: ScenarioError['phase'], error: unknown): ScenarioOutcome {
  const message = error instanceof Error ? error.message : String(error);
  return { status: 'error', error: { phase, message } };
}

interface Evaluation {
  readonly outcome: ScenarioOutcome;
  readonly clipped?: boolean;
}

async function evaluateScenario(
  deps: TestRunDeps,
  config: ViewevConfig,
  scenario: VisualScenario,
  warnings: Set<string>,
): Promise<Evaluation> {
  const captured = await captureWithRetry(
    deps.session,
    captureRequestFor(scenario, config),
    config.capture.retries,
  );
  if (!captured.ok) {
    return {
      outcome: {
        status: 'error',
        error: { phase: captured.error.phase, message: captured.error.message },
      },
    };
  }

  const clipped = captured.clipped;
  const options = comparisonOptionsFor(scenario, config);
  let phase: ScenarioError['phase'] = 'baseline';
  try {
    const approved = await deps.store.read(scenario.id);
    // Only looked at when the screenshot differs from what is approved.
    const proposalMatches = async (): Promise<boolean> => {
      const proposed = await deps.proposed?.read(scenario.id);
      return (
        proposed !== undefined && deps.compare(proposed.png, captured.png, options).kind === 'match'
      );
    };

    if (approved === undefined) {
      const matches = await proposalMatches();
      const actual = await deps.artifacts.write(scenario.id, 'actual', captured.png);
      return {
        outcome: matches
          ? { status: 'changed', change: 'added', artifacts: { actual } }
          : { status: 'missing-baseline', artifacts: { actual } },
        clipped,
      };
    }

    const differences = environmentDifferences(
      approved.metadata.environment,
      deps.session.environment,
    );
    if (differences.length > 0) {
      const message = `Baselines were captured in a different environment: ${differences.join('; ')}.`;
      if (config.baselines.strictEnvironment) {
        return { outcome: { status: 'error', error: { phase: 'baseline', message } }, clipped };
      }
      warnings.add(message);
    }

    phase = 'compare';
    const result = deps.compare(approved.png, captured.png, options);
    if (result.kind === 'match') {
      return { outcome: { status: 'passed', stats: result.stats }, clipped };
    }

    const expected = await deps.artifacts.write(scenario.id, 'expected', approved.png);
    const actual = await deps.artifacts.write(scenario.id, 'actual', captured.png);
    const status = (await proposalMatches()) ? 'changed' : 'regression';

    if (result.cause === 'dimensions') {
      const artifacts = { expected, actual };
      return {
        outcome:
          status === 'changed'
            ? {
                status,
                change: 'modified',
                cause: 'dimensions',
                expected: result.expected,
                actual: result.actual,
                artifacts,
              }
            : {
                status,
                cause: 'dimensions',
                expected: result.expected,
                actual: result.actual,
                artifacts,
              },
        clipped,
      };
    }

    const diff = await deps.artifacts.write(scenario.id, 'diff', result.diffPng);
    const artifacts = { expected, actual, diff };
    return {
      outcome:
        status === 'changed'
          ? { status, change: 'modified', cause: 'pixels', stats: result.stats, artifacts }
          : { status, cause: 'pixels', stats: result.stats, artifacts },
      clipped,
    };
  } catch (error) {
    return { outcome: errorOutcome(phase, error), clipped };
  }
}

/**
 * Captures every scenario and compares it with its approved baseline. It never writes or
 * changes a baseline: approving a visual change is always a separate, explicit step.
 */
export async function runTest(deps: TestRunDeps, options: TestRunOptions): Promise<RunResult> {
  const startedAt = new Date();
  const warnings = new Set<string>();

  const scenarios = await mapWithConcurrency(
    options.scenarios,
    options.config.concurrency,
    async (scenario): Promise<ScenarioResult> => {
      const started = Date.now();
      const unavailable = options.referenceErrors?.get(scenario.id);
      const { outcome, clipped }: Evaluation =
        unavailable !== undefined
          ? {
              outcome: errorOutcome(
                'baseline',
                new Error(
                  `The target-branch capture failed, so there is nothing to compare with: ${unavailable}`,
                ),
              ),
            }
          : await evaluateScenario(deps, options.config, scenario, warnings);
      const result: ScenarioResult = {
        scenario,
        outcome,
        durationMs: Date.now() - started,
        ...(clipped === true ? { clipped } : {}),
      };
      options.onResult?.(result);
      return result;
    },
  );

  // A target-branch capture that failed for a scenario this branch no longer has cannot affect
  // any comparison, but it is not silently dropped.
  const run = new Set<string>(options.scenarios.map((scenario) => scenario.id));
  for (const [id, message] of options.referenceErrors ?? []) {
    if (!run.has(id)) {
      warnings.add(
        `The target-branch capture of "${id}" failed and this scenario was not compared: ${message}`,
      );
    }
  }

  const known = new Set<string>(options.discoveredIds);
  const withoutScenario = (await deps.store.list()).filter((id) => !known.has(id));

  // A baseline whose scenario is gone is only acceptable if the change removes it too.
  let obsolete = withoutScenario;
  let removed: ScenarioId[] = [];
  if (deps.proposed !== undefined) {
    const stillProposed = new Set<string>(await deps.proposed.list());
    obsolete = withoutScenario.filter((id) => stillProposed.has(id));
    removed = withoutScenario.filter((id) => !stillProposed.has(id));
  }

  return {
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    environment: deps.session.environment,
    ...(options.reference !== undefined ? { reference: options.reference } : {}),
    scenarios,
    obsolete,
    ...(deps.proposed !== undefined ? { removed } : {}),
    ...(options.selection !== undefined ? { selection: options.selection } : {}),
    ...(options.policy !== undefined ? { policy: options.policy } : {}),
    ...(warnings.size > 0 ? { warnings: [...warnings] } : {}),
  };
}
