import { createMetadata } from '../../src/baselines/metadata.js';
import type { BaselineStore, StoredBaseline } from '../../src/baselines/types.js';
import type { CaptureError, CaptureSession } from '../../src/browser/types.js';
import type { ArtifactKind, ArtifactWriter } from '../../src/core/artifacts.js';
import { parseConfig } from '../../src/config/load.js';
import type { ViewevConfig } from '../../src/config/schema.js';
import type { ScenarioId, VisualScenario } from '../../src/scenarios/model.js';
import type { EnvironmentInfo } from '../../src/shared/environment.js';
import { readPngSize } from '../../src/shared/png.js';

export function testEnvironment(overrides: { chromium?: string } = {}): EnvironmentInfo {
  return {
    browser: { name: 'chromium', version: overrides.chromium ?? '130.0.0.0' },
    automation: { name: 'playwright-core', version: '1.60.0' },
    os: { platform: 'linux', arch: 'x64', release: '6.0.0' },
    container: true,
  };
}

export function testConfig(extra: Record<string, unknown> = {}): ViewevConfig {
  return parseConfig({
    provider: { type: 'storybook', url: 'http://localhost:6006' },
    concurrency: 2,
    ...extra,
  });
}

export function scenarioFor(id: string, overrides: Partial<VisualScenario> = {}): VisualScenario {
  return {
    id: id as ScenarioId,
    name: id,
    target: { kind: 'url', url: `http://localhost/${id}` },
    origin: { provider: 'test', ref: id },
    viewport: { width: 4, height: 4 },
    ...overrides,
  };
}

/** A baseline as the store would hold it for `png`, captured in `environment`. */
export function baselineOf(
  scenario: VisualScenario,
  png: Uint8Array,
  environment: EnvironmentInfo = testEnvironment(),
): StoredBaseline {
  return { png, metadata: createMetadata({ scenario, environment, deviceScaleFactor: 1, png }) };
}

export interface MemoryStore extends BaselineStore {
  readonly contents: Map<string, StoredBaseline>;
  readonly unreadable: Set<string>;
}

export function memoryStore(initial: Record<string, StoredBaseline> = {}): MemoryStore {
  const contents = new Map<string, StoredBaseline>(Object.entries(initial));
  const unreadable = new Set<string>();
  return {
    contents,
    unreadable,
    async read(id) {
      if (unreadable.has(id)) throw new Error(`cannot read baseline ${id}`);
      return contents.get(id);
    },
    async write(id, baseline) {
      contents.set(id, baseline);
      unreadable.delete(id);
    },
    async list() {
      return [...contents.keys()].sort() as ScenarioId[];
    },
    async remove(id) {
      contents.delete(id);
    },
  };
}

export interface FakeSession extends CaptureSession {
  readonly captured: string[];
}

/** A capture session that returns prepared screenshots (or errors) keyed by scenario url. */
export function fakeSession(
  shots: Record<string, Uint8Array | CaptureError>,
  environment: EnvironmentInfo = testEnvironment(),
  clippedIds: readonly string[] = [],
): FakeSession {
  const captured: string[] = [];
  return {
    captured,
    environment,
    async capture(request) {
      const id = request.url.split('/').pop() as string;
      captured.push(id);
      const shot = shots[id];
      if (shot === undefined)
        return { ok: false, error: { phase: 'navigate', message: 'no shot' } };
      if (!(shot instanceof Uint8Array)) return { ok: false, error: shot };
      return { ok: true, png: shot, size: readPngSize(shot), clipped: clippedIds.includes(id) };
    },
    async close() {},
  };
}

export interface MemoryArtifacts extends ArtifactWriter {
  readonly written: Array<{ id: string; kind: ArtifactKind }>;
}

export function memoryArtifacts(): MemoryArtifacts {
  const written: Array<{ id: string; kind: ArtifactKind }> = [];
  return {
    written,
    async write(id, kind) {
      written.push({ id, kind });
      return `artifacts/${id}.${kind}.png`;
    },
  };
}
