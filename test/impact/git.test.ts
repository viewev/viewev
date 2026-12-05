import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changedFiles } from '../../src/impact/git.js';
import { ConfigError } from '../../src/shared/errors.js';

const run = promisify(execFile);

let repo: string;

async function git(...args: string[]): Promise<void> {
  await run(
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
}

async function write(file: string, content = 'x'): Promise<void> {
  await mkdir(path.dirname(path.join(repo, file)), { recursive: true });
  await writeFile(path.join(repo, file), content);
}

async function commit(message: string): Promise<void> {
  await git('add', '-A');
  await git('commit', '-m', message);
}

beforeEach(async () => {
  repo = await realpath(await mkdtemp(path.join(tmpdir(), 'viewev-git-')));
  await git('init', '-b', 'main');
  await write('shared.txt', '1');
  await write('src/a.js', '1');
  await commit('initial');
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
});

describe('changedFiles', () => {
  it('lists the files changed on a branch since it left the base', async () => {
    await git('checkout', '-b', 'feature');
    await write('src/a.js', '2');
    await write('src/new.js');
    await commit('feature work');

    const result = await changedFiles(repo, 'main');

    expect(result.files).toEqual(['src/a.js', 'src/new.js']);
    // Git prints forward slashes on Windows, so compare the directory name only.
    expect(path.basename(result.repoRoot)).toBe(path.basename(repo));
  });

  it('measures from the merge base, not from the current tip of the base branch', async () => {
    await git('checkout', '-b', 'feature');
    await write('src/feature.js');
    await commit('feature work');

    await git('checkout', 'main');
    await write('shared.txt', '2'); // work that reached main after the branch was created
    await commit('main moved on');
    await git('checkout', 'feature');

    expect((await changedFiles(repo, 'main')).files).toEqual(['src/feature.js']);
  });

  it('includes uncommitted and untracked files, but not ignored ones', async () => {
    await git('checkout', '-b', 'feature');
    await write('.gitignore', 'ignored.txt\n');
    await commit('ignore file');
    await write('src/a.js', 'changed but not committed');
    await write('src/untracked.js');
    await write('ignored.txt');

    const { files } = await changedFiles(repo, 'main');

    expect(files).toContain('src/a.js');
    expect(files).toContain('src/untracked.js');
    expect(files).not.toContain('ignored.txt');
  });

  it('reports a rename as both the old and the new path', async () => {
    await git('checkout', '-b', 'feature');
    await git('mv', 'src/a.js', 'src/b.js');
    await commit('rename');

    expect((await changedFiles(repo, 'main')).files).toEqual(['src/a.js', 'src/b.js']);
  });

  it('reports deleted files', async () => {
    await git('checkout', '-b', 'feature');
    await git('rm', 'shared.txt');
    await commit('delete');

    expect((await changedFiles(repo, 'main')).files).toEqual(['shared.txt']);
  });

  it('returns an empty list when nothing changed', async () => {
    await git('checkout', '-b', 'feature');
    expect((await changedFiles(repo, 'main')).files).toEqual([]);
  });

  it('works from a sub-directory and still reports root-relative paths', async () => {
    await git('checkout', '-b', 'feature');
    await write('src/a.js', '2');
    await commit('feature');

    expect((await changedFiles(path.join(repo, 'src'), 'main')).files).toEqual(['src/a.js']);
  });

  it('explains an unknown base reference', async () => {
    const error = await changedFiles(repo, 'does-not-exist').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toContain('fetch-depth: 0');
  });

  it('explains when the directory is not a Git repository', async () => {
    const outside = await mkdtemp(path.join(tmpdir(), 'viewev-nogit-'));
    try {
      await expect(changedFiles(outside, 'main')).rejects.toThrow(/not inside a Git repository/);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});
