import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { openStorybook } from '../adapters/storybook/index.js';
import type { StorybookSource } from '../adapters/storybook/index.js';
import type { LoadedConfig } from '../config/load.js';
import { buildReference } from '../reference/build.js';
import { createGitWorktree } from '../reference/git-worktree.js';
import type { GitWorktree } from '../reference/git-worktree.js';
import { ConfigError } from '../shared/errors.js';
import type { CliIO } from './context.js';

/**
 * Folder inside the disposable target checkout where the target branch's screenshots are kept
 * for one run. Keeping them on disk instead of in memory means memory use does not grow with the
 * size of the catalog, and the files disappear with the checkout, even when the run is cancelled.
 */
export const REFERENCE_CAPTURE_DIR = '.viewev-reference-captures';

export interface OpenReference {
  readonly source: StorybookSource;
  readonly worktree: GitWorktree;
  readonly commit: string;
  readonly storyRoot: string;
  close(): Promise<void>;
}

/** Checks out, builds and opens the target branch's configured Storybook. */
export async function openReference(
  loaded: LoadedConfig,
  ref: string,
  io: CliIO,
): Promise<OpenReference> {
  const reference = loaded.config.reference;
  if (reference === undefined) {
    throw new ConfigError(
      'Dynamic branch comparison needs a "reference.build" command list in viewev.config. ' +
        'See the branch comparison configuration in the Viewev documentation.',
    );
  }
  const staticDir = loaded.config.provider.staticDir;
  if (staticDir === undefined) {
    throw new ConfigError(
      'Dynamic branch comparison needs provider.staticDir so Viewev can open the target branch Storybook.',
    );
  }

  const worktree = await createGitWorktree(loaded.rootDir, ref);
  let source: StorybookSource | undefined;
  try {
    io.stdout(
      `[viewev] Preparing ${ref} (${worktree.commit.slice(0, 12)}) in ${worktree.directory}\n`,
    );

    const [repoRoot, configRoot] = await Promise.all([
      realpath(worktree.repoRoot),
      realpath(loaded.rootDir),
    ]);
    const configRelative = path.relative(repoRoot, configRoot);
    const referenceConfigRoot = path.join(worktree.directory, configRelative);
    const referenceStaticDir = path.resolve(referenceConfigRoot, staticDir);
    // An absolute path, or one that leaves the repository, would point at this checkout's build
    // instead of the target's, so both sides would show the same UI and nothing could differ.
    // Checked before the build so a wrong path fails in seconds, not after the install.
    const outside = path.relative(worktree.directory, referenceStaticDir);
    if (outside === '..' || outside.startsWith(`..${path.sep}`) || path.isAbsolute(outside)) {
      throw new ConfigError(
        `provider.staticDir ("${staticDir}") must be a path relative to the config file and inside the repository, so the target checkout reads its own build instead of this one.`,
      );
    }

    await buildReference(reference.build, {
      directory: worktree.directory,
      ref,
      commit: worktree.commit,
      stdout: io.stdout,
      stderr: io.stderr,
    });

    source = await openStorybook({
      staticDir: referenceStaticDir,
      viewport: loaded.config.viewport,
      variants: loaded.config.variants,
    });

    let closed = false;
    return {
      source,
      worktree,
      commit: worktree.commit,
      storyRoot: path.dirname(referenceStaticDir),
      close: async () => {
        if (closed) return;
        closed = true;
        try {
          await source?.close();
        } finally {
          await worktree.close();
        }
      },
    };
  } catch (error) {
    await source?.close().catch(() => undefined);
    await worktree.close().catch(() => undefined);
    throw error;
  }
}
