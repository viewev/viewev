import { createPlaywrightCapturer } from '../browser/playwright/index.js';
import type { CaptureSession } from '../browser/types.js';
import type { LoadedConfig } from '../config/load.js';
import { themeNames } from '../config/themes.js';
import { captureEnvironmentFrom } from '../core/capture-settings.js';
import { discoverScenarios } from '../core/discovery.js';
import type { SelectionInfo } from '../core/result.js';
import { selectScenarios } from '../core/selection.js';
import type { VisualScenario } from '../scenarios/model.js';
import { ConfigError } from '../shared/errors.js';
import { loadConfigFor, openConfiguredStorybook } from './context.js';
import type { CommandContext } from './context.js';
import { formatEnvironment } from './format.js';
import { selectByImpact } from './impact.js';
import type { ImpactRequest } from './impact.js';

export interface Discovery {
  readonly loaded: LoadedConfig;
  /** Every scenario the provider found, before filtering. */
  readonly discovered: readonly VisualScenario[];
  /**
   * The scenarios to run: those that pass the include and exclude filters (or --filter) and,
   * with --changed, that the change affects.
   */
  readonly selected: readonly VisualScenario[];
  /** Present when impact analysis took part in choosing `selected`. */
  readonly impact?: SelectionInfo;
}

/**
 * Rejects a --theme that cannot match anything, so a typo does not look like "no scenarios".
 * Without this the run would stop with a generic empty selection.
 */
function requireKnownThemes(loaded: LoadedConfig, themes: readonly string[] | undefined): void {
  if (themes === undefined || themes.length === 0) return;
  const configured = loaded.config.themes;
  if (configured === undefined) {
    throw new ConfigError('--theme needs a "themes" option in the config.');
  }
  const known = themeNames(configured);
  const unknown = themes.filter((theme) => !known.includes(theme));
  if (unknown.length > 0) {
    throw new ConfigError(
      `Unknown theme ${unknown.map((theme) => `"${theme}"`).join(', ')}. ` +
        `Configured themes: ${known.join(', ')}.`,
    );
  }
}

/** Loads the config, opens the Storybook, discovers and filters scenarios, then cleans up. */
export async function withDiscovery<T>(
  context: CommandContext,
  filter: readonly string[] | undefined,
  action: (discovery: Discovery) => Promise<T>,
  impact?: ImpactRequest,
  themes?: readonly string[],
): Promise<T> {
  const loaded = await loadConfigFor(context);
  requireKnownThemes(loaded, themes);
  const source = await openConfiguredStorybook(loaded);
  try {
    const discovered = await discoverScenarios(source.provider, {
      signal: new AbortController().signal,
    });
    const filtered = selectScenarios(discovered, {
      include: filter ?? loaded.config.include,
      exclude: loaded.config.exclude,
      themes,
    });

    if (impact === undefined) {
      return await action({ loaded, discovered, selected: filtered });
    }
    const plan = await selectByImpact(loaded, discovered, filtered, impact);
    return await action({ loaded, discovered, selected: plan.selected, impact: plan.info });
  } finally {
    await source.close();
  }
}

/**
 * Stops runs that would do nothing by mistake. With impact analysis an empty selection is a
 * legitimate result ("this change affects no scenario"), unless the filters already left nothing.
 */
export function requireSelection(discovery: Discovery): void {
  const affectedNothing = discovery.impact !== undefined && discovery.impact.total > 0;
  if (discovery.selected.length === 0 && !affectedNothing) {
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
