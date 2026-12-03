import type { ScenarioId } from '../scenarios/model.js';

export type ArtifactKind = 'expected' | 'actual' | 'diff';

/** Stores the images a report needs. Returns a path relative to the report directory. */
export interface ArtifactWriter {
  write(id: ScenarioId, kind: ArtifactKind, png: Uint8Array): Promise<string>;
}
