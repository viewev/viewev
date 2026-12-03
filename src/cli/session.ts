import { createPlaywrightCapturer } from '../browser/playwright/index.js';
import type { CaptureSession } from '../browser/types.js';
import type { LoadedConfig } from '../config/load.js';
import { captureEnvironmentFrom } from '../core/capture-settings.js';
import { discoverScenarios } from '../core/discovery.js';
import { selectScenarios } from '../core/selection.js';
import type { VisualScenario } from '../scenarios/model.js';
import { ConfigError } from '../shared/errors.js';
import { loadConfigFor, openConfiguredStorybook } from './context.js';
import type { CommandContext } from './context.js';
import { formatEnvironment } from './format.js';

export interface Discovery {
  readonly loaded: LoadedConfig;
  /** Every scenario the provider found, before filtering. */
  readonly discovered: readonly VisualScenario[];
  /** The scenarios that pass the include and exclude filters (or --filter). */
  readonly selected: readonly VisualScenario[];
}

/** Loads the config, opens the Storybook, discovers and filters scenarios, then cleans up. */
export async function withDiscovery<T>(
  context: CommandContext,
  filter: readonly string[] | undefined,
  action: (discovery: Discovery) => Promise<T>,
): Promise<T> {
  const loaded = await loadConfigFor(context);
  const source = await openConfiguredStorybook(loaded);
  try {
    const discovered = await discoverScenarios(source.provider, {
      signal: new AbortController().signal,
    });
    const selected = selectScenarios(discovered, {
      include: filter ?? loaded.config.include,
      exclude: loaded.config.exclude,
    });
    return await action({ loaded, discovered, selected });
  } finally {
    await source.close();
  }
}

export function requireSelection(discovery: Discovery): void {
  if (discovery.selected.length === 0) {
    throw new ConfigError(
      `No scenarios selected (${discovery.discovered.length} discovered). ` +
        'Check --filter, include and exclude.',
    );
  }
}

/** Opens a browser session, prints which environment it is, and always closes it. */
export async function withSession<T>(
  context: CommandContext,
  discovery: Discovery,
  action: (session: CaptureSession) => Promise<T>,
): Promise<T> {
  const session = await createPlaywrightCapturer().open(
    captureEnvironmentFrom(discovery.loaded.config),
  );
  try {
    context.io.stdout(`${formatEnvironment(session.environment)}\n`);
    return await action(session);
  } finally {
    await session.close();
  }
}
