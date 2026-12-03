import type {
  ScenarioProvider,
  ScenarioProviderContext,
  VisualScenario,
} from '../scenarios/model.js';
import { validateScenarios } from '../scenarios/schema.js';
import { ExitCode, ViewevError } from '../shared/errors.js';

/** Runs a provider and validates what it returns. */
export async function discoverScenarios(
  provider: ScenarioProvider,
  context: ScenarioProviderContext,
): Promise<VisualScenario[]> {
  let found: readonly VisualScenario[];
  try {
    found = await provider.discover(context);
  } catch (error) {
    if (error instanceof ViewevError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new ViewevError(
      `Scenario provider "${provider.name}" failed: ${reason}`,
      ExitCode.ExecutionError,
      { cause: error },
    );
  }
  return validateScenarios(found, provider.name);
}
