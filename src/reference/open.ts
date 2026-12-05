import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { openStorybook } from '../adapters/storybook/index.js';
import type { StorybookSource } from '../adapters/storybook/index.js';
import type { LoadedConfig } from '../config/load.js';
import type { CliIO } from '../cli/context.js';
import { ConfigError } from '../shared/errors.js';
import { buildReference } from './build.js';
import { createGitWorktree } from './git-worktree.js';
import type { GitWorktree } from './git-worktree.js';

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
    await buildReference(reference.build, {
      directory: worktree.directory,
      ref,
      commit: worktree.commit,
      stdout: io.stdout,
      stderr: io.stderr,
    });

    const [repoRoot, configRoot] = await Promise.all([
      realpath(worktree.repoRoot),
      realpath(loaded.rootDir),
    ]);
    const configRelative = path.relative(repoRoot, configRoot);
    const referenceConfigRoot = path.join(worktree.directory, configRelative);
    const referenceStaticDir = path.resolve(referenceConfigRoot, staticDir);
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
