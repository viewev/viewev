import { matchesAnyGlob } from '../scenarios/glob.js';
import type { VisualScenario } from '../scenarios/model.js';

export interface SelectionFilters {
  /** Glob patterns matched against scenario ids. Empty means every scenario. */
  readonly include: readonly string[];
  /** Exclusion wins over inclusion. */
  readonly exclude: readonly string[];
  /** Only scenarios rendered in one of these themes. Missing or empty means every theme. */
  readonly themes?: readonly string[] | undefined;
}

export function selectScenarios(
  scenarios: readonly VisualScenario[],
  filters: SelectionFilters,
): VisualScenario[] {
  const themes = filters.themes ?? [];
  return scenarios.filter((scenario) => {
    const included = filters.include.length === 0 || matchesAnyGlob(scenario.id, filters.include);
    const theme = scenario.variant?.theme;
    const themed = themes.length === 0 || (theme !== undefined && themes.includes(theme));
    return included && themed && !matchesAnyGlob(scenario.id, filters.exclude);
  });
}
