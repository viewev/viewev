import type { BaselineStore, StoredBaseline } from './types.js';
import type { ScenarioId } from '../scenarios/model.js';

/** A per-run baseline store for screenshots captured from a target branch. */
export function createMemoryBaselineStore(): BaselineStore {
  const baselines = new Map<string, StoredBaseline>();
  return {
    read: async (id) => baselines.get(id),
    list: async () => [...baselines.keys()].sort() as ScenarioId[],
    write: async (id, baseline) => {
      baselines.set(id, baseline);
    },
    remove: async (id) => {
      baselines.delete(id);
    },
  };
}
