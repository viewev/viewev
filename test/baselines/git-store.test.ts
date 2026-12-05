import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGitBaselineStore } from '../../src/baselines/git-store.js';
import { serializeMetadata } from '../../src/baselines/metadata.js';
import { ConfigError } from '../../src/shared/errors.js';
import type { ScenarioId } from '../../src/scenarios/model.js';
import { baselineOf, scenarioFor } from '../helpers/fakes.js';
import { BLUE, RED, makePng } from '../helpers/png.js';

const run = promisify(execFile);
const scenario = scenarioFor('button--primary');
const baselineRoot = '.viewev/baselines';
const environmentKey = 'linux-chromium';

let repo: string;

async function git(...args: string[]): Promise<string> {
  const { stdout } = await run(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: repo },
  );
  return stdout.trim();
}

async function writeBaseline(id: ScenarioId, png: Uint8Array): Promise<void> {
  const directory = path.join(repo, baselineRoot, environmentKey);
  const baseline = baselineOf(scenarioFor(id), png);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, `${id}.png`), png);
  await writeFile(path.join(directory, `${id}.json`), serializeMetadata(baseline.metadata));
}

async function commit(message: string): Promise<void> {
  await git('add', '-A');
  await git('commit', '-m', message);
}

beforeEach(async () => {
  repo = await realpath(await mkdtemp(path.join(tmpdir(), 'viewev-git-baselines-')));
  await git('init', '-b', 'main');
  await writeBaseline(scenario.id, makePng(4, 4, BLUE));
  await commit('add approved baseline');
  await git('checkout', '-b', 'feature');
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
});

function store(ref = 'main', dir = path.join(repo, baselineRoot)) {
  return createGitBaselineStore({ cwd: repo, dir, environmentKey, ref });
}

describe('Git baseline store', () => {
  it('reads and lists baselines from the target ref, not the working tree', async () => {
    await writeBaseline(scenario.id, makePng(4, 4, RED));

    const approved = await store('main');
    const read = await approved.read(scenario.id);

    expect(new Uint8Array(read?.png ?? [])).toEqual(makePng(4, 4, BLUE));
    expect(await approved.list()).toEqual([scenario.id]);
  });

  it('resolves a short branch name to its remote-tracking ref', async () => {
    const main = await git('rev-parse', 'main');
    await git('update-ref', 'refs/remotes/origin/release', main);

    const approved = await store('release');

    expect(new Uint8Array((await approved.read(scenario.id))?.png ?? [])).toEqual(
      makePng(4, 4, BLUE),
    );
  });

  it('returns no baseline when the target tree has no matching scenario', async () => {
    const approved = await store('main');

    expect(await approved.read('missing' as ScenarioId)).toBeUndefined();
  });

  it('rejects a baseline directory outside the worktree', async () => {
    await expect(store('main', path.join(repo, '..', 'baselines'))).rejects.toThrow(
      /must be inside the Git worktree/,
    );
  });

  it('explains when the target ref is unavailable locally', async () => {
    await expect(store('does-not-exist')).rejects.toBeInstanceOf(ConfigError);
    await expect(store('does-not-exist')).rejects.toThrow(/fetch-depth: 0/);
  });
});
