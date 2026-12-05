import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ConfigError } from '../shared/errors.js';

const execFileAsync = promisify(execFile);

export interface ChangedFiles {
  /** Absolute path of the repository root. */
  readonly repoRoot: string;
  /** The commit the change is measured from. */
  readonly mergeBase: string;
  /** Paths relative to the repository root, using forward slashes. */
  readonly files: readonly string[];
}

async function git(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', [...args], {
      cwd,
      maxBuffer: 256 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    const stderr = (error as { stderr?: unknown }).stderr;
    const detail =
      typeof stderr === 'string' && stderr.trim() !== '' ? stderr.trim() : String(error);
    throw new ConfigError(`git ${args[0] ?? ''} failed: ${detail}`, { cause: error });
  }
}

function splitNul(output: string): string[] {
  return output.split('\0').filter((entry) => entry !== '');
}

/**
 * Lists the files a change touches: everything that differs from the merge base of `baseRef`
 * and HEAD, in commits, in the working tree, and untracked files that are not ignored.
 *
 * Measuring from the merge base (not from the tip of `baseRef`) means that work merged into
 * the base branch after this branch was created is not mistaken for part of this change.
 * Renames are reported as a deletion plus an addition, so both paths are seen.
 */
export async function changedFiles(cwd: string, baseRef: string): Promise<ChangedFiles> {
  let repoRoot: string;
  try {
    repoRoot = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
  } catch {
    throw new ConfigError(`${cwd} is not inside a Git repository, so changed files are unknown.`);
  }

  let mergeBase: string;
  try {
    mergeBase = (await git(repoRoot, ['merge-base', baseRef, 'HEAD'])).trim();
  } catch (error) {
    throw new ConfigError(
      `Could not find the merge base of "${baseRef}" and HEAD. In CI, fetch the full history ` +
        `(for GitHub Actions: actions/checkout with fetch-depth: 0) and make sure "${baseRef}" ` +
        'exists. ' +
        (error instanceof Error ? error.message : ''),
      { cause: error },
    );
  }

  const [tracked, untracked] = await Promise.all([
    git(repoRoot, ['diff', '--name-only', '--no-renames', '-z', mergeBase]),
    git(repoRoot, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);

  const files = [...new Set([...splitNul(tracked), ...splitNul(untracked)])].sort();
  return { repoRoot, mergeBase, files };
}
