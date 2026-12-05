import { pathToFileURL } from 'node:url';
import type { LoadedConfig } from '../config/load.js';
import { applyImpact, fallbackToAll } from '../core/impact.js';
import type { ImpactPlan } from '../core/impact.js';
import type { ImpactAnalyzer, ImpactSelection } from '../impact/types.js';
import { parseImpactSelection } from '../impact/types.js';
import { changedFiles } from '../impact/git.js';
import type { VisualScenario } from '../scenarios/model.js';
import { ConfigError } from '../shared/errors.js';

export interface ImpactRequest {
  /** Overrides impact.baseRef from the config. */
  readonly baseRef?: string;
}

function describe(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? 'unknown error';
}

async function loadAnalyzer(file: string): Promise<ImpactAnalyzer> {
  let loaded: { default?: unknown };
  try {
    loaded = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as { default?: unknown };
  } catch (error) {
    throw new Error(`could not load ${file}: ${describe(error)}`, { cause: error });
  }
  if (typeof loaded.default !== 'function') {
    throw new Error(`${file} must export a function as its default export`);
  }
  return loaded.default as ImpactAnalyzer;
}

/**
 * Picks the scenarios a change affects. Whenever the analysis cannot be trusted (Git cannot
 * tell what changed, the module is broken or returns nonsense) every scenario runs: running
 * too much is safe, running too little is not. The reason is recorded and shown in the report.
 */
export async function selectByImpact(
  loaded: LoadedConfig,
  discovered: readonly VisualScenario[],
  filtered: readonly VisualScenario[],
  request: ImpactRequest,
): Promise<ImpactPlan> {
  const { impact } = loaded.config;
  const modulePath = loaded.paths.impactModule;
  if (impact === undefined || modulePath === undefined) {
    throw new ConfigError(
      'Impact analysis is not configured. Add impact: { module: "./impact.mjs" } to the config ' +
        'to use --changed. See docs/impact.md.',
    );
  }
  const baseRef = request.baseRef ?? impact.baseRef;

  let changes: Awaited<ReturnType<typeof changedFiles>>;
  try {
    changes = await changedFiles(loaded.rootDir, baseRef);
  } catch (error) {
    return applyImpact(
      filtered,
      fallbackToAll(
        `Changed files could not be determined (${describe(error)}), so every scenario runs.`,
      ),
      { baseRef, changedFileCount: 0 },
    );
  }

  let selection: ImpactSelection;
  try {
    const analyzer = await loadAnalyzer(modulePath);
    selection = parseImpactSelection(
      await analyzer({
        changedFiles: changes.files,
        scenarios: discovered,
        repoRoot: changes.repoRoot,
        baseRef,
      }),
    );
  } catch (error) {
    selection = fallbackToAll(
      `The impact analysis failed (${describe(error)}), so every scenario runs.`,
    );
  }

  return applyImpact(filtered, selection, { baseRef, changedFileCount: changes.files.length });
}
