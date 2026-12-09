import { mkdtemp, rm } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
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

/** Where a comparison ref points. */
export interface ResolvedGitRef {
  readonly repoRoot: string;
  readonly commit: string;
}

/**
 * Finds the commit a comparison ref names, trying the ref as given and then its `origin/`
 * remote-tracking forms, so `main` works where only `origin/main` was fetched.
 */
export async function resolveGitRef(cwd: string, ref: string): Promise<ResolvedGitRef> {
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
      commit = await git(root, [
        'rev-parse',
        '--verify',
        '--end-of-options',
        `${candidate}^{commit}`,
      ]);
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
  return { repoRoot: root, commit };
}

/**
 * Whether the repository is a shallow clone. A shallow clone has no merge base with the target
 * branch, so changed files cannot be found and impact analysis falls back to every scenario.
 * Undefined when Git cannot say (for example an old Git).
 */
export async function isShallowRepository(root: string): Promise<boolean | undefined> {
  try {
    const answer = await git(root, ['rev-parse', '--is-shallow-repository']);
    return answer === 'true' ? true : answer === 'false' ? false : undefined;
  } catch {
    return undefined;
  }
}

/** Creates a disposable checkout of a Git ref outside the active worktree. */
export async function createGitWorktree(cwd: string, ref: string): Promise<GitWorktree> {
  const { repoRoot: root, commit } = await resolveGitRef(cwd, ref);
  const directory = await mkdtemp(path.join(tmpdir(), 'viewev-reference-'));
  try {
    await git(root, ['worktree', 'add', '--detach', directory, commit]);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw new ConfigError(`Could not create a temporary checkout of "${ref}".`, { cause: error });
  }

  // Ctrl+C or a CI cancellation skips `finally` blocks, which would leave the checkout and its
  // Git worktree entry behind. Clean up synchronously, then let the signal take its default effect.
  const SIGNALS = ['SIGINT', 'SIGTERM'] as const;
  const onSignal = (signal: NodeJS.Signals): void => {
    removeSignalHandlers();
    try {
      execFileSync('git', ['worktree', 'remove', '--force', directory], {
        cwd: root,
        stdio: 'ignore',
      });
    } catch {
      // Fall through: the directory is removed below and `git worktree prune` can tidy up later.
    }
    try {
      rmSync(directory, { recursive: true, force: true });
    } catch {
      // Nothing more can be done while the process is being terminated.
    }
    process.kill(process.pid, signal);
  };
  function removeSignalHandlers(): void {
    for (const signal of SIGNALS) process.removeListener(signal, onSignal);
  }
  for (const signal of SIGNALS) process.on(signal, onSignal);

  let closed = false;
  return {
    repoRoot: root,
    directory,
    commit,
    close: async () => {
      if (closed) return;
      closed = true;
      removeSignalHandlers();
      try {
        await git(root, ['worktree', 'remove', '--force', directory]);
      } finally {
        await rm(directory, { recursive: true, force: true });
        await git(root, ['worktree', 'prune']).catch(() => undefined);
      }
    },
  };
}
