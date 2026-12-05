import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ConfigError } from '../shared/errors.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', [...args], {
      cwd,
      maxBuffer: 16 * 1024 * 1024,
    });
    return stdout.trim();
  } catch (error) {
    const stderr = (error as { stderr?: unknown }).stderr;
    const detail =
      typeof stderr === 'string' && stderr.trim() !== '' ? stderr.trim() : String(error);
    throw new ConfigError(`git ${args[0] ?? ''} failed: ${detail}`, { cause: error });
  }
}

export interface GitWorktree {
  readonly repoRoot: string;
  readonly directory: string;
  readonly commit: string;
  close(): Promise<void>;
}

/** Creates a disposable checkout of a Git ref outside the active worktree. */
export async function createGitWorktree(cwd: string, ref: string): Promise<GitWorktree> {
  if (ref.trim() === '') throw new ConfigError('The comparison Git ref must not be empty.');

  let root: string;
  try {
    root = await git(cwd, ['rev-parse', '--show-toplevel']);
  } catch (error) {
    throw new ConfigError(`Could not locate the Git repository for comparison ref "${ref}".`, {
      cause: error,
    });
  }

  let commit: string | undefined;
  let lastResolutionError: unknown;
  const refs = [ref, `refs/remotes/origin/${ref}`, `origin/${ref}`];
  for (const candidate of [...new Set(refs)]) {
    try {
      commit = await git(root, ['rev-parse', '--verify', `${candidate}^{commit}`]);
      break;
    } catch (error) {
      lastResolutionError = error;
    }
  }
  if (commit === undefined) {
    throw new ConfigError(
      `Could not resolve comparison ref "${ref}". Fetch it before running Viewev.`,
      { cause: lastResolutionError },
    );
  }
  const directory = await mkdtemp(path.join(tmpdir(), 'viewev-reference-'));
  try {
    await git(root, ['worktree', 'add', '--detach', directory, commit]);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw new ConfigError(`Could not create a temporary checkout of "${ref}".`, { cause: error });
  }

  let closed = false;
  return {
    repoRoot: root,
    directory,
    commit,
    close: async () => {
      if (closed) return;
      closed = true;
      try {
        await git(root, ['worktree', 'remove', '--force', directory]);
      } finally {
        await rm(directory, { recursive: true, force: true });
        await git(root, ['worktree', 'prune']).catch(() => undefined);
      }
    },
  };
}
