import type { ImpactSelection } from '../impact/types.js';
import type { VisualScenario } from '../scenarios/model.js';
import type { SelectionInfo } from './result.js';

export interface ImpactContext {
  readonly baseRef: string;
  readonly changedFileCount: number;
}

export interface ImpactPlan {
  readonly selected: VisualScenario[];
  readonly info: SelectionInfo;
}

/**
 * Narrows `scenarios` (already filtered by include, exclude and --filter) to the ones the
 * analysis selected. Ids the analysis names that are not in `scenarios` are ignored: the user
 * may have filtered them out.
 */
export function applyImpact(
  scenarios: readonly VisualScenario[],
  selection: ImpactSelection,
  context: ImpactContext,
): ImpactPlan {
  const base = {
    total: scenarios.length,
    baseRef: context.baseRef,
    changedFileCount: context.changedFileCount,
  };

  if (selection.mode === 'all') {
    return {
      selected: [...scenarios],
      info: { mode: 'all', selected: scenarios.length, reason: selection.reason, ...base },
    };
  }

  const selected = scenarios.filter((scenario) => Object.hasOwn(selection.scenarios, scenario.id));
  const reasons: Record<string, readonly string[]> = {};
  for (const scenario of selected) reasons[scenario.id] = selection.scenarios[scenario.id] ?? [];

  return { selected, info: { mode: 'impact', selected: selected.length, reasons, ...base } };
}

/** A selection that runs everything, used when the analysis cannot be trusted. */
export function fallbackToAll(reason: string): ImpactSelection {
  return { mode: 'all', reason };
}
