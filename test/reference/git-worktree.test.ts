import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { createGitWorktree } from '../../src/reference/git-worktree.js';
import { buildReference } from '../../src/reference/build.js';

const execFileAsync = promisify(execFile);
let directory: string | undefined;

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

afterEach(async () => {
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

describe('temporary Git references', () => {
  it('checks out an immutable ref and removes the worktree on close', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'viewev-worktree-test-'));
    await git(directory, 'init', '-b', 'main');
    await git(directory, 'config', 'user.email', 'viewev@example.test');
    await git(directory, 'config', 'user.name', 'Viewev Test');
    await writeFile(path.join(directory, 'value.txt'), 'base');
    await git(directory, 'add', 'value.txt');
    await git(directory, 'commit', '-m', 'base');
    await writeFile(path.join(directory, 'value.txt'), 'head');

    const worktree = await createGitWorktree(directory, 'main');
    expect(await readFile(path.join(worktree.directory, 'value.txt'), 'utf8')).toBe('base');
    await worktree.close();
    expect(await git(directory, 'worktree', 'list', '--porcelain')).not.toContain(
      worktree.directory,
    );
  });

  it('runs configured build commands in the temporary reference directory', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'viewev-build-test-'));
    let stdout = '';
    let stderr = '';
    await buildReference(
      [
        {
          command: process.execPath,
          args: [
            '-e',
            `require('node:fs').writeFileSync('built.txt', process.env.VIEWEV_REFERENCE_COMMIT)`,
          ],
        },
      ],
      {
        directory,
        ref: 'main',
        commit: 'abc123',
        stdout: (text) => {
          stdout += text;
        },
        stderr: (text) => {
          stderr += text;
        },
      },
    );
    expect(await readFile(path.join(directory, 'built.txt'), 'utf8')).toBe('abc123');
    expect(stdout).toContain(process.execPath);
    expect(stderr).toBe('');
  });
});
