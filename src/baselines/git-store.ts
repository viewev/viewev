import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { isValidScenarioId } from '../scenarios/model.js';
import type { ScenarioId } from '../scenarios/model.js';
import { ConfigError, ExitCode, ViewevError } from '../shared/errors.js';
import { parseStoredBaseline } from './metadata.js';
import type { BaselineReader, StoredBaseline } from './types.js';

const execFileAsync = promisify(execFile);
const MAX_BUFFER = 256 * 1024 * 1024;

export interface GitBaselineStoreOptions {
  /** Directory inside the Git worktree that contains the baseline environment folders. */
  readonly dir: string;
  /** Environment folder, for example "linux-chromium". */
  readonly environmentKey: string;
  /** Branch, tag, or commit that contains the approved baselines. */
  readonly ref: string;
  /** Any directory inside the worktree. */
  readonly cwd: string;
}

async function gitText(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', [...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER,
    });
    return stdout;
  } catch (error) {
    const detail = (error as { stderr?: unknown }).stderr;
    throw new ConfigError(
      `git ${args[0] ?? ''} failed: ${typeof detail === 'string' ? detail.trim() : String(error)}`,
      { cause: error },
    );
  }
}

async function gitBlob(cwd: string, spec: string): Promise<Buffer> {
  try {
    const { stdout } = await execFileAsync('git', ['cat-file', 'blob', spec], {
      cwd,
      encoding: 'buffer',
      maxBuffer: MAX_BUFFER,
    });
    return stdout;
  } catch (error) {
    const detail = (error as { stderr?: unknown }).stderr;
    throw new ViewevError(
      `Could not read ${spec} from the approved Git baseline ref. ` +
        (typeof detail === 'string' ? detail.trim() : String(error)),
      ExitCode.ExecutionError,
      { cause: error },
    );
  }
}

function candidateRefs(ref: string): string[] {
  if (ref.startsWith('refs/') || /^[0-9a-f]{40,64}$/i.test(ref)) return [ref];
  if (ref.startsWith('origin/')) {
    return [ref, `refs/remotes/${ref}`, `refs/heads/${ref.slice('origin/'.length)}`];
  }
  return [ref, `origin/${ref}`, `refs/remotes/origin/${ref}`, `refs/heads/${ref}`];
}

async function resolveCommit(cwd: string, requested: string): Promise<string> {
  for (const ref of candidateRefs(requested)) {
    try {
      return (
        await gitText(cwd, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])
      ).trim();
    } catch {
      // Try the next unambiguous local or remote-tracking ref name.
    }
  }
  throw new ConfigError(
    `Could not resolve baseline ref "${requested}" in this Git checkout. ` +
      'Fetch the target branch (in GitHub Actions, use actions/checkout with fetch-depth: 0), ' +
      'or pass --baseline-dir to use an already checked-out directory.',
  );
}

async function canonicalPath(target: string): Promise<string> {
  const absolute = path.resolve(target);
  try {
    return await realpath(absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const parent = path.dirname(absolute);
    if (parent === absolute) return absolute;
    return path.join(await canonicalPath(parent), path.basename(absolute));
  }
}

async function worktreeRelativePath(root: string, directory: string): Promise<string> {
  const [canonicalRoot, canonicalDirectory] = await Promise.all([
    canonicalPath(root),
    canonicalPath(directory),
  ]);
  const relative = path.relative(canonicalRoot, canonicalDirectory);
  if (relative === '' || relative === '.') return '';
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new ConfigError(`Git-backed baselines must be inside the Git worktree: ${directory}`);
  }
  return relative.split(path.sep).join('/');
}

/**
 * Reads approved baselines directly from a Git commit tree. It is intentionally read-only;
 * baseline creation and updates continue to use the working-tree file store.
 */
export async function createGitBaselineStore(
  options: GitBaselineStoreOptions,
): Promise<BaselineReader> {
  const root = (await gitText(options.cwd, ['rev-parse', '--show-toplevel'])).trim();
  const commit = await resolveCommit(root, options.ref);
  const baselineDirectory = path.isAbsolute(options.dir)
    ? options.dir
    : path.resolve(root, options.dir);
  const configuredDir = await worktreeRelativePath(root, baselineDirectory);
  const environmentDir = [configuredDir, options.environmentKey].filter(Boolean).join('/');
  const displayRef = options.ref;

  let fileNames: Promise<Set<string>> | undefined;
  const listFiles = (): Promise<Set<string>> => {
    fileNames ??= (async () => {
      if (environmentDir === '') return new Set<string>();
      const output = await gitText(root, [
        'ls-tree',
        '-r',
        '-z',
        '--name-only',
        commit,
        '--',
        `:(literal)${environmentDir}`,
      ]);
      return new Set(output.split('\0').filter((name) => name !== ''));
    })();
    return fileNames;
  };

  const filePath = (id: ScenarioId, extension: 'png' | 'json'): string =>
    `${environmentDir}/${id}.${extension}`;

  return {
    async read(id): Promise<StoredBaseline | undefined> {
      if (!isValidScenarioId(id)) return undefined;
      const files = await listFiles();
      const image = filePath(id, 'png');
      const metadata = filePath(id, 'json');
      const hasImage = files.has(image);
      const hasMetadata = files.has(metadata);
      if (!hasImage && !hasMetadata) return undefined;
      if (!hasImage || !hasMetadata) {
        const missing = hasImage ? 'metadata' : 'image';
        throw new ViewevError(
          `Baseline "${id}" is incomplete: its ${missing} file is missing in ` +
            `${displayRef}:${environmentDir}.`,
          ExitCode.ExecutionError,
        );
      }

      const png = await gitBlob(root, `${commit}:${image}`);
      const metadataText = await gitBlob(root, `${commit}:${metadata}`);
      return parseStoredBaseline(
        id,
        png,
        metadataText.toString('utf8'),
        `${displayRef}:${image}`,
        `${displayRef}:${metadata}`,
      );
    },

    async list(): Promise<readonly ScenarioId[]> {
      const files = await listFiles();
      const prefix = environmentDir === '' ? '' : `${environmentDir}/`;
      return [...files]
        .filter((file) => file.startsWith(prefix) && file.endsWith('.png'))
        .map((file) => file.slice(prefix.length, -'.png'.length))
        .filter(isValidScenarioId)
        .sort();
    },
  };
}
