import { matchesAnyGlob } from '../scenarios/glob.js';
import type { VisualScenario } from '../scenarios/model.js';

export interface SelectionFilters {
  /** Glob patterns matched against scenario ids. Empty means every scenario. */
  readonly include: readonly string[];
  /** Exclusion wins over inclusion. */
  readonly exclude: readonly string[];
}

export function selectScenarios(
  scenarios: readonly VisualScenario[],
  filters: SelectionFilters,
): VisualScenario[] {
  return scenarios.filter((scenario) => {
    const included = filters.include.length === 0 || matchesAnyGlob(scenario.id, filters.include);
    return included && !matchesAnyGlob(scenario.id, filters.exclude);
  });
}
