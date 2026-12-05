import type { EnvironmentInfo } from '../shared/environment.js';
import type { Size } from '../shared/size.js';
import type { ScenarioId } from '../scenarios/model.js';

/** Sidecar file stored next to every baseline image. */
export interface BaselineMetadata {
  /** Format version of this metadata. Revision history is Git's job, not ours. */
  readonly schemaVersion: 1;
  readonly scenarioId: ScenarioId;
  readonly environment: EnvironmentInfo;
  readonly viewport: Size;
  readonly deviceScaleFactor: number;
  readonly screenshot: Size;
  /** SHA-256 of the PNG bytes; verifies that the sidecar and the image belong together. */
  readonly sha256: string;
  readonly variant?: Readonly<Record<string, string>>;
}

export interface StoredBaseline {
  readonly png: Uint8Array;
  readonly metadata: BaselineMetadata;
}

/** Operations needed to compare against approved baselines. */
export interface BaselineReader {
  read(id: ScenarioId): Promise<StoredBaseline | undefined>;
  list(): Promise<readonly ScenarioId[]>;
}

/**
 * Baselines live in one directory per environment key (see environmentKey), because
 * Chromium text rendering differs between operating systems.
 */
export interface BaselineStore extends BaselineReader {
  write(id: ScenarioId, baseline: StoredBaseline): Promise<void>;
  remove(id: ScenarioId): Promise<void>;
}
