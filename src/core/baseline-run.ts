import { environmentDifferences } from '../baselines/environment-check.js';
import { createMetadata, sha256Hex } from '../baselines/metadata.js';
import type { BaselineStore, StoredBaseline } from '../baselines/types.js';
import type { CaptureSession } from '../browser/types.js';
import type { ViewevConfig } from '../config/schema.js';
import type { VisualScenario } from '../scenarios/model.js';
import { captureRequestFor } from './capture-settings.js';
import { captureWithRetry } from './capture-retry.js';
import { mapWithConcurrency } from './pool.js';

export type BaselineMode = 'create' | 'update';

export type BaselineAction =
  /** A new baseline was written. */
  | 'created'
  /** An existing baseline was replaced because the screenshot changed. */
  | 'updated'
  /** The screenshot is identical to the existing baseline; nothing was written. */
  | 'unchanged'
  /** `create` left an existing baseline alone. */
  | 'kept'
  | 'error';

export interface BaselineResult {
  readonly scenario: VisualScenario;
  readonly action: BaselineAction;
  readonly message?: string;
  readonly clipped?: boolean;
}

export interface BaselineRunDeps {
  readonly session: CaptureSession;
  readonly store: BaselineStore;
}

export interface BaselineRunOptions {
  readonly mode: BaselineMode;
  readonly config: ViewevConfig;
  readonly scenarios: readonly VisualScenario[];
  /** Allow replacing baselines that were captured with another Chromium or Playwright version. */
  readonly allowEnvironmentChange: boolean;
  readonly onResult?: (result: BaselineResult) => void;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function processScenario(
  deps: BaselineRunDeps,
  options: BaselineRunOptions,
  scenario: VisualScenario,
): Promise<BaselineResult> {
  const { session, store } = deps;

  let existing: StoredBaseline | undefined;
  let replacedUnreadable: string | undefined;
  try {
    existing = await store.read(scenario.id);
  } catch (error) {
    // An unreadable baseline cannot be trusted. `create` must not touch it; `update` is how
    // it gets replaced.
    if (options.mode === 'create') {
      return { scenario, action: 'error', message: describe(error) };
    }
    replacedUnreadable = describe(error);
  }

  if (options.mode === 'create' && existing !== undefined) {
    return { scenario, action: 'kept' };
  }

  const captured = await captureWithRetry(
    session,
    captureRequestFor(scenario, options.config),
    options.config.capture.retries,
  );
  if (!captured.ok) {
    return {
      scenario,
      action: 'error',
      message: `[${captured.error.phase}] ${captured.error.message}`,
    };
  }
  const clipped = captured.clipped ? { clipped: true } : {};

  if (existing !== undefined) {
    const differences = environmentDifferences(existing.metadata.environment, session.environment);
    if (differences.length > 0 && !options.allowEnvironmentChange) {
      return {
        scenario,
        action: 'error',
        message:
          `The existing baseline was captured in a different environment (${differences.join('; ')}). ` +
          'Updating only some baselines would mix environments. Use --all to rebaseline everything, ' +
          'or --allow-environment-change to override.',
        ...clipped,
      };
    }
    if (sha256Hex(captured.png) === existing.metadata.sha256) {
      return { scenario, action: 'unchanged', ...clipped };
    }
  }

  try {
    await store.write(scenario.id, {
      png: captured.png,
      metadata: createMetadata({
        scenario,
        environment: session.environment,
        deviceScaleFactor: options.config.capture.deviceScaleFactor,
        png: captured.png,
      }),
    });
  } catch (error) {
    return { scenario, action: 'error', message: describe(error) };
  }

  return {
    scenario,
    action: existing === undefined && replacedUnreadable === undefined ? 'created' : 'updated',
    ...(replacedUnreadable !== undefined
      ? { message: `replaced an unreadable baseline (${replacedUnreadable})` }
      : {}),
    ...clipped,
  };
}

/**
 * Writes baselines for the given scenarios. This is the only code path that changes
 * baselines, and it only runs when the user explicitly asks for it.
 */
export async function runBaselineWrite(
  deps: BaselineRunDeps,
  options: BaselineRunOptions,
): Promise<BaselineResult[]> {
  return mapWithConcurrency(options.scenarios, options.config.concurrency, async (scenario) => {
    const result = await processScenario(deps, options, scenario);
    options.onResult?.(result);
    return result;
  });
}
