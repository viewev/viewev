import { describe, expect, it } from 'vitest';
import { environmentDifferences } from '../../src/baselines/environment-check.js';
import {
  createMetadata,
  parseMetadata,
  serializeMetadata,
  sha256Hex,
} from '../../src/baselines/metadata.js';
import { makePng } from '../helpers/png.js';
import { scenarioFor, testEnvironment } from '../helpers/fakes.js';

describe('baseline metadata', () => {
  const png = makePng(8, 6);
  const scenario = scenarioFor('button--primary', {
    viewport: { width: 8, height: 6 },
    variant: { theme: 'g100' },
  });
  const metadata = createMetadata({
    scenario,
    environment: testEnvironment(),
    deviceScaleFactor: 1,
    png,
  });

  it('records the scenario, viewport, screenshot size and checksum', () => {
    expect(metadata).toMatchObject({
      schemaVersion: 1,
      scenarioId: 'button--primary',
      viewport: { width: 8, height: 6 },
      deviceScaleFactor: 1,
      screenshot: { width: 8, height: 6 },
      sha256: sha256Hex(png),
      variant: { theme: 'g100' },
    });
    expect(metadata.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('round-trips through JSON', () => {
    expect(parseMetadata(serializeMetadata(metadata), 'x.json')).toEqual(metadata);
  });

  it('serializes to readable JSON that ends with a newline', () => {
    const text = serializeMetadata(metadata);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "scenarioId": "button--primary"');
  });

  it('rejects invalid JSON, unknown fields and bad checksums', () => {
    expect(() => parseMetadata('{ nope', 'x.json')).toThrow(/not valid JSON/);
    expect(() => parseMetadata(JSON.stringify({ ...metadata, extra: 1 }), 'x.json')).toThrow(
      /invalid/,
    );
    expect(() => parseMetadata(JSON.stringify({ ...metadata, sha256: 'abc' }), 'x.json')).toThrow(
      /sha256/,
    );
    expect(() =>
      parseMetadata(JSON.stringify({ ...metadata, schemaVersion: 2 }), 'x.json'),
    ).toThrow(/schemaVersion/);
  });
});

describe('environmentDifferences', () => {
  it('reports nothing for identical environments', () => {
    expect(environmentDifferences(testEnvironment(), testEnvironment())).toEqual([]);
  });

  it('ignores the OS release and the container flag', () => {
    const other = {
      ...testEnvironment(),
      os: { platform: 'linux' as const, arch: 'x64', release: '9.9.9' },
      container: false,
    };
    expect(environmentDifferences(testEnvironment(), other)).toEqual([]);
  });

  it('reports a different Chromium version', () => {
    const differences = environmentDifferences(
      testEnvironment({ chromium: '130.0.0.0' }),
      testEnvironment({ chromium: '131.0.0.0' }),
    );
    expect(differences).toEqual(['Chromium 130.0.0.0 (baseline) vs 131.0.0.0 (now)']);
  });

  it('reports a different Playwright version, architecture and platform', () => {
    const base = testEnvironment();
    const other = {
      ...base,
      automation: { name: 'playwright-core', version: '1.61.0' },
      os: { platform: 'darwin' as const, arch: 'arm64', release: '1' },
    };
    expect(environmentDifferences(base, other)).toHaveLength(3);
  });
});
