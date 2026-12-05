import { loadConfig } from '../config/load.js';
import type { LoadedConfig } from '../config/load.js';
import { openStorybook } from '../adapters/storybook/index.js';
import type { StorybookSource } from '../adapters/storybook/index.js';
import type { ExitCode } from '../shared/errors.js';

export interface CliIO {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly cwd: string;
  /** Environment variables, used to detect CI. Optional so tests need not provide it. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/** What every command needs from the surrounding program. */
export interface CommandContext {
  readonly io: CliIO;
  /** Value of the global --config option, if given. */
  configPath(): string | undefined;
  /** Sets the process exit code the command wants; the first non-zero code is kept. */
  setExitCode(code: ExitCode): void;
}

export function loadConfigFor(context: CommandContext): Promise<LoadedConfig> {
  const configPath = context.configPath();
  return loadConfig({
    cwd: context.io.cwd,
    ...(configPath !== undefined ? { configPath } : {}),
  });
}

/** Opens the configured scenario source. The caller must close it. */
export function openConfiguredStorybook(loaded: LoadedConfig): Promise<StorybookSource> {
  const { provider, viewport, variants } = loaded.config;
  return openStorybook({
    viewport,
    variants,
    ...(provider.url !== undefined ? { url: provider.url } : {}),
    ...(loaded.paths.storybookStaticDir !== undefined
      ? { staticDir: loaded.paths.storybookStaticDir }
      : {}),
  });
}
