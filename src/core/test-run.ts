import { environmentDifferences } from '../baselines/environment-check.js';
import type { BaselineStore } from '../baselines/types.js';
import type { CaptureSession } from '../browser/types.js';
import type { ComparisonOptions, ImageComparator } from '../comparison/types.js';
import type { ViewevConfig } from '../config/schema.js';
import type { ScenarioId, VisualScenario } from '../scenarios/model.js';
import type { ArtifactWriter } from './artifacts.js';
import { captureRequestFor } from './capture-settings.js';
import { mapWithConcurrency } from './pool.js';
import type { RunResult, ScenarioError, ScenarioOutcome, ScenarioResult } from './result.js';

export interface TestRunDeps {
  readonly session: CaptureSession;
  readonly store: BaselineStore;
  readonly compare: ImageComparator;
  readonly artifacts: ArtifactWriter;
}

export interface TestRunOptions {
  readonly config: ViewevConfig;
  /** The scenarios to run, after filtering. */
  readonly scenarios: readonly VisualScenario[];
  /** Every discovered scenario, before filtering; baselines without one are obsolete. */
  readonly discoveredIds: readonly ScenarioId[];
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
  const captured = await deps.session.capture(captureRequestFor(scenario, config));
  if (!captured.ok) {
    return {
      outcome: {
        status: 'error',
        error: { phase: captured.error.phase, message: captured.error.message },
      },
    };
  }

  const clipped = captured.clipped;
  let phase: ScenarioError['phase'] = 'baseline';
  try {
    const baseline = await deps.store.read(scenario.id);
    if (baseline === undefined) {
      const actual = await deps.artifacts.write(scenario.id, 'actual', captured.png);
      return { outcome: { status: 'missing-baseline', artifacts: { actual } }, clipped };
    }

    const differences = environmentDifferences(
      baseline.metadata.environment,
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
    const result = deps.compare(baseline.png, captured.png, comparisonOptionsFor(scenario, config));

    if (result.kind === 'match') {
      return { outcome: { status: 'passed', stats: result.stats }, clipped };
    }

    const expected = await deps.artifacts.write(scenario.id, 'expected', baseline.png);
    const actual = await deps.artifacts.write(scenario.id, 'actual', captured.png);

    if (result.cause === 'dimensions') {
      return {
        outcome: {
          status: 'regression',
          cause: 'dimensions',
          expected: result.expected,
          actual: result.actual,
          artifacts: { expected, actual },
        },
        clipped,
      };
    }

    const diff = await deps.artifacts.write(scenario.id, 'diff', result.diffPng);
    return {
      outcome: {
        status: 'regression',
        cause: 'pixels',
        stats: result.stats,
        artifacts: { expected, actual, diff },
      },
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
      const { outcome, clipped } = await evaluateScenario(deps, options.config, scenario, warnings);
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

  const known = new Set<string>(options.discoveredIds);
  const obsolete = (await deps.store.list()).filter((id) => !known.has(id));

  return {
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    environment: deps.session.environment,
    scenarios,
    obsolete,
    ...(warnings.size > 0 ? { warnings: [...warnings] } : {}),
  };
}
