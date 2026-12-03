import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileBaselineStore } from '../../src/baselines/file-store.js';
import type { ScenarioId } from '../../src/scenarios/model.js';
import { baselineOf, scenarioFor } from '../helpers/fakes.js';
import { BLUE, RED, makePng } from '../helpers/png.js';

const id = (value: string): ScenarioId => value as ScenarioId;

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'viewev-baselines-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function store(environmentKey = 'linux-chromium') {
  return createFileBaselineStore({ dir, environmentKey });
}

describe('file baseline store', () => {
  const scenario = scenarioFor('button--primary');
  const png = makePng(4, 4, BLUE);

  it('writes an image and a sidecar into the environment folder', async () => {
    await store().write(scenario.id, baselineOf(scenario, png));

    const folder = path.join(dir, 'linux-chromium');
    expect(new Uint8Array(await readFile(path.join(folder, 'button--primary.png')))).toEqual(png);
    const sidecar = JSON.parse(await readFile(path.join(folder, 'button--primary.json'), 'utf8'));
    expect(sidecar.scenarioId).toBe('button--primary');
  });

  it('reads back what was written', async () => {
    const baseline = baselineOf(scenario, png);
    await store().write(scenario.id, baseline);

    const read = await store().read(scenario.id);

    expect(new Uint8Array(read?.png ?? [])).toEqual(png);
    expect(read?.metadata).toEqual(baseline.metadata);
  });

  it('returns undefined when there is no baseline, even without a directory', async () => {
    expect(await store().read(id('nope'))).toBeUndefined();
  });

  it('keeps environments apart', async () => {
    await store('linux-chromium').write(scenario.id, baselineOf(scenario, png));

    expect(await store('darwin-chromium').read(scenario.id)).toBeUndefined();
    expect(await store('darwin-chromium').list()).toEqual([]);
    expect(await store('linux-chromium').list()).toEqual(['button--primary']);
  });

  it('overwrites an existing baseline', async () => {
    await store().write(scenario.id, baselineOf(scenario, png));
    const changed = makePng(4, 4, RED);
    await store().write(scenario.id, baselineOf(scenario, changed));

    expect(new Uint8Array((await store().read(scenario.id))?.png ?? [])).toEqual(changed);
  });

  it('lists scenario ids sorted, ignoring other files', async () => {
    for (const name of ['b--one', 'a--one']) {
      await store().write(id(name), baselineOf(scenarioFor(name), png));
    }
    await writeFile(path.join(dir, 'linux-chromium', 'notes.txt'), 'hi');
    await writeFile(path.join(dir, 'linux-chromium', 'a--one.png.123.tmp'), 'partial');
    await writeFile(path.join(dir, 'linux-chromium', 'Bad Name.png'), 'x');

    expect(await store().list()).toEqual(['a--one', 'b--one']);
  });

  it('removes both files and tolerates a second removal', async () => {
    await store().write(scenario.id, baselineOf(scenario, png));
    await store().remove(scenario.id);
    await store().remove(scenario.id);

    expect(await store().read(scenario.id)).toBeUndefined();
    expect(await store().list()).toEqual([]);
  });

  it('fails clearly when a baseline is incomplete', async () => {
    await store().write(scenario.id, baselineOf(scenario, png));
    await rm(path.join(dir, 'linux-chromium', 'button--primary.json'));

    await expect(store().read(scenario.id)).rejects.toThrow(/incomplete.*metadata/);
  });

  it('fails when the image no longer matches its checksum', async () => {
    await store().write(scenario.id, baselineOf(scenario, png));
    await writeFile(path.join(dir, 'linux-chromium', 'button--primary.png'), makePng(4, 4, RED));

    await expect(store().read(scenario.id)).rejects.toThrow(/checksum/);
  });

  it('fails when the metadata belongs to another scenario', async () => {
    const other = scenarioFor('other--one');
    await store().write(scenario.id, baselineOf(scenario, png));
    await writeFile(
      path.join(dir, 'linux-chromium', 'button--primary.json'),
      JSON.stringify(baselineOf(other, png).metadata),
    );

    await expect(store().read(scenario.id)).rejects.toThrow(/belongs to "other--one"/);
  });

  it('fails when the metadata is corrupt', async () => {
    await store().write(scenario.id, baselineOf(scenario, png));
    await writeFile(path.join(dir, 'linux-chromium', 'button--primary.json'), '{ broken');

    await expect(store().read(scenario.id)).rejects.toThrow(/not valid JSON/);
  });
});
