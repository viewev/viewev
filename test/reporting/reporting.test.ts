import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RunResult } from '../../src/core/result.js';
import { createArtifactWriter, prepareReportDir } from '../../src/reporting/artifacts.js';
import {
  parseResultsFile,
  toResultsFile,
  writeResultsFile,
} from '../../src/reporting/results-json.js';
import { copyReportArtifacts } from '../../src/reporting/report.js';
import type { ScenarioId } from '../../src/scenarios/model.js';
import { scenarioFor, testEnvironment } from '../helpers/fakes.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'viewev-report-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const result: RunResult = {
  startedAt: '2026-12-05T10:00:00.000Z',
  durationMs: 1234,
  environment: testEnvironment(),
  scenarios: [
    {
      scenario: scenarioFor('a--one', { group: ['A'], tags: ['dev'] }),
      outcome: { status: 'passed', stats: { diffPixels: 0, totalPixels: 16, diffRatio: 0 } },
      durationMs: 10,
    },
    {
      scenario: scenarioFor('b--two'),
      outcome: { status: 'missing-baseline', artifacts: { actual: 'artifacts/b--two.actual.png' } },
      durationMs: 12,
      clipped: true,
    },
  ],
  obsolete: ['old--one' as ScenarioId],
  warnings: ['careful'],
};

describe('results file', () => {
  it('contains the summary, scenarios, obsolete baselines and warnings', () => {
    const file = toResultsFile(result);

    expect(file.schemaVersion).toBe(1);
    expect(file.summary).toEqual({
      total: 2,
      passed: 1,
      regressions: 0,
      changed: 0,
      missingBaselines: 1,
      errors: 0,
      obsolete: 1,
      removed: 0,
    });
    expect(file.obsolete).toEqual(['old--one']);
    expect(file.removed).toEqual([]);
    expect(file.warnings).toEqual(['careful']);
    expect(file.scenarios[0]).toMatchObject({ id: 'a--one', group: ['A'], tags: ['dev'] });
    expect(file.scenarios[1]).toMatchObject({ id: 'b--two', clipped: true });
    expect(file.scenarios[0]).not.toHaveProperty('clipped');
  });

  it('writes valid JSON into the report directory', async () => {
    const reportDir = path.join(dir, 'nested', 'report');
    const file = await writeResultsFile(reportDir, result);

    expect(path.basename(file)).toBe('results.json');
    expect(JSON.parse(await readFile(file, 'utf8')).summary.total).toBe(2);
  });

  it('validates report data and rejects image paths that can leave the artifact directory', () => {
    const file = toResultsFile(result);
    expect(parseResultsFile(file)).toEqual(file);

    const untrusted = structuredClone(file) as unknown as {
      scenarios: Array<{ outcome: { artifacts?: { actual?: string } } }>;
    };
    const outcome = untrusted.scenarios[1]?.outcome;
    if (outcome?.artifacts !== undefined) outcome.artifacts.actual = '../../index.html';

    expect(parseResultsFile(untrusted)).toBeUndefined();
  });

  it('copies only the screenshots referenced by validated report results', async () => {
    const sourceDir = path.join(dir, 'source');
    const outputDir = path.join(dir, 'published', 'pr', '17');
    const sourceImage = path.join(sourceDir, 'artifacts', 'b--two.actual.png');
    await mkdir(path.dirname(sourceImage), { recursive: true });
    await writeFile(sourceImage, new Uint8Array([1, 2, 3]));
    await writeFile(path.join(sourceDir, 'artifacts', 'not-referenced.png'), 'do not copy');

    await copyReportArtifacts(sourceDir, outputDir, toResultsFile(result));

    expect(
      new Uint8Array(await readFile(path.join(outputDir, 'artifacts', 'b--two.actual.png'))),
    ).toEqual(new Uint8Array([1, 2, 3]));
    await expect(
      readFile(path.join(outputDir, 'artifacts', 'not-referenced.png')),
    ).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});

describe('artifacts', () => {
  it('writes images and returns report-relative paths with forward slashes', async () => {
    await prepareReportDir(dir);
    const writer = createArtifactWriter(dir);

    const relative = await writer.write('a--one' as ScenarioId, 'diff', new Uint8Array([1, 2, 3]));

    expect(relative).toBe('artifacts/a--one.diff.png');
    expect(new Uint8Array(await readFile(path.join(dir, 'artifacts', 'a--one.diff.png')))).toEqual(
      new Uint8Array([1, 2, 3]),
    );
  });

  it('clears stale artifacts but leaves everything else in the directory alone', async () => {
    await mkdir(path.join(dir, 'artifacts'), { recursive: true });
    await writeFile(path.join(dir, 'artifacts', 'stale.actual.png'), 'old');
    await writeFile(path.join(dir, 'keep.txt'), 'keep');

    await prepareReportDir(dir);

    expect(await readdir(path.join(dir, 'artifacts'))).toEqual([]);
    expect(await readFile(path.join(dir, 'keep.txt'), 'utf8')).toBe('keep');
  });
});
