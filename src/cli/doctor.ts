import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { createFileBaselineStore } from '../baselines/file-store.js';
import { environmentKeyFor } from '../baselines/environment-key.js';
import { currentPlatform, playwrightVersion } from '../browser/playwright/environment.js';
import { createPlaywrightCapturer } from '../browser/playwright/index.js';
import { captureEnvironmentFrom, captureRequestFor } from '../core/capture-settings.js';
import type { LoadedConfig } from '../config/load.js';
import { themeNames } from '../config/themes.js';
import { discoverScenarios } from '../core/discovery.js';
import type { VisualScenario } from '../scenarios/model.js';
import { isShallowRepository, resolveGitRef } from '../reference/git-worktree.js';
import { isCi } from '../shared/ci.js';
import { findExecutable } from '../shared/executable.js';
import { pullRequestTargetRef } from './baseline-ref.js';
import { loadConfigFor, openConfiguredStorybook } from './context.js';
import type { CommandContext } from './context.js';
import { formatEnvironment } from './format.js';

export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface DoctorCheck {
  readonly name: string;
  readonly status: CheckStatus;
  readonly detail: string;
}

export const CONFIG_CHECK_NAME = 'Configuration';

const MINIMUM_NODE_MAJOR = 20;

export function checkNodeVersion(version: string): DoctorCheck {
  const major = Number(version.split('.')[0]);
  return major >= MINIMUM_NODE_MAJOR
    ? { name: 'Node.js', status: 'ok', detail: version }
    : {
        name: 'Node.js',
        status: 'fail',
        detail: `${version} is too old; Viewev needs Node.js ${MINIMUM_NODE_MAJOR} or later.`,
      };
}

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? 'Unknown error';
}

async function attempt(
  name: string,
  action: () => Promise<Pick<DoctorCheck, 'status' | 'detail'>>,
): Promise<DoctorCheck> {
  try {
    return { name, ...(await action()) };
  } catch (error) {
    return { name, status: 'fail', detail: message(error) };
  }
}

/**
 * Checks what a branch comparison needs besides the current Storybook: the target ref, the
 * commands that build it, and where its Storybook output will be. Nothing is built or run.
 *
 * A target ref that cannot be resolved is a failure in CI (the run would fail the same way) and a
 * warning elsewhere, where the ref is often just not fetched yet.
 */
export async function checkReference(
  loaded: LoadedConfig,
  env: Readonly<Record<string, string | undefined>> | undefined,
): Promise<DoctorCheck[]> {
  const reference = loaded.config.reference;
  if (reference === undefined) return [];
  const checks: DoctorCheck[] = [];

  const ref = pullRequestTargetRef(env) ?? reference.baseRef;
  let repoRoot: string | undefined;
  try {
    const resolved = await resolveGitRef(loaded.rootDir, ref);
    repoRoot = resolved.repoRoot;
    checks.push({
      name: 'Target ref',
      status: 'ok',
      detail: `${ref} at ${resolved.commit.slice(0, 12)}`,
    });
    if ((await isShallowRepository(resolved.repoRoot)) === true) {
      checks.push({
        name: 'Git history',
        status: 'warn',
        detail:
          'shallow clone: changed files cannot be found, so every scenario runs; fetch the full history (for example fetch-depth: 0)',
      });
    }
  } catch (error) {
    checks.push({
      name: 'Target ref',
      status: isCi(env) ? 'fail' : 'warn',
      detail: message(error),
    });
  }

  // Steps that start with a path are created or located inside the checkout by the build, so only
  // bare command names (and absolute paths) can be checked here.
  const commands = [...new Set(reference.build.map((step) => step.command))];
  const missing: string[] = [];
  for (const command of commands) {
    if (!path.isAbsolute(command) && /[\\/]/.test(command)) continue;
    if ((await findExecutable(command, env ?? process.env)) === undefined) missing.push(command);
  }
  checks.push(
    missing.length === 0
      ? {
          name: 'Build commands',
          status: 'ok',
          detail: `${reference.build.length} step(s) using ${commands.join(', ')}`,
        }
      : {
          name: 'Build commands',
          status: 'fail',
          detail: `not found on PATH: ${missing.join(', ')}`,
        },
  );

  const staticDir = loaded.config.provider.staticDir;
  if (staticDir !== undefined) {
    const detail = await staticDirProblem(loaded.rootDir, staticDir, repoRoot);
    checks.push(
      detail === undefined
        ? {
            name: 'Static output',
            status: 'ok',
            detail: `${staticDir}, built inside the target checkout by the build commands`,
          }
        : { name: 'Static output', status: 'fail', detail },
    );
  }
  return checks;
}

/**
 * The target checkout reads its Storybook from provider.staticDir inside itself. An absolute path
 * or one that leaves the repository would make both sides read the same files, so every
 * comparison would report "no changes".
 */
async function staticDirProblem(
  rootDir: string,
  staticDir: string,
  repoRoot: string | undefined,
): Promise<string | undefined> {
  const explanation =
    'provider.staticDir must be a path relative to the config file and inside the repository, so the target checkout reads its own build instead of this one';
  if (path.isAbsolute(staticDir)) return `"${staticDir}" is an absolute path; ${explanation}`;
  if (repoRoot === undefined) return undefined;
  const [repo, root] = await Promise.all([realpath(repoRoot), realpath(rootDir)]);
  const relative = path.relative(repo, path.resolve(root, staticDir));
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return `"${staticDir}" is outside the repository; ${explanation}`;
  }
  return undefined;
}

/** How many stories the theme check renders in every theme. */
const THEME_SAMPLE_STORIES = 3;

/**
 * Picks the stories the theme check renders: up to `count` stories, each with all of its themed
 * scenarios. A story that is rendered in fewer than two themes cannot show a difference.
 */
export function sampleThemeScenarios(
  scenarios: readonly VisualScenario[],
  count: number = THEME_SAMPLE_STORIES,
): VisualScenario[][] {
  const byStory = new Map<string, VisualScenario[]>();
  for (const scenario of scenarios) {
    if (scenario.variant?.theme === undefined) continue;
    const group = byStory.get(scenario.origin.ref) ?? [];
    group.push(scenario);
    byStory.set(scenario.origin.ref, group);
  }
  return [...byStory.values()].filter((group) => group.length >= 2).slice(0, count);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return Buffer.from(a).equals(Buffer.from(b));
}

/**
 * Renders a few stories in every theme and says whether the themes make a difference. A theme
 * that is not applied still produces a screenshot, so without this check a wrong setup passes
 * every test: the failure mode this check exists for is "all themes look the same".
 */
export async function checkThemes(loaded: LoadedConfig): Promise<DoctorCheck[]> {
  const themes = loaded.config.themes;
  if (themes === undefined) return [];
  const names = themeNames(themes);
  const checks: DoctorCheck[] = [];
  if (themes.verify === undefined) {
    checks.push({
      name: 'Theme verify',
      status: 'warn',
      detail:
        'themes.verify is not set, so Viewev cannot tell whether a theme was applied; add a selector that only matches once the theme is on',
    });
  }

  checks.push(
    await attempt('Themes', async () => {
      const source = await openConfiguredStorybook(loaded);
      try {
        const scenarios = await discoverScenarios(source.provider, {
          signal: new AbortController().signal,
        });
        const groups = sampleThemeScenarios(scenarios);
        if (groups.length === 0) {
          return {
            status: 'warn',
            detail: `${names.length} theme(s) configured, but no story is rendered in two or more of them`,
          };
        }

        const session = await createPlaywrightCapturer().open(
          captureEnvironmentFrom(loaded.config),
        );
        try {
          let identical = 0;
          for (const group of groups) {
            const screenshots: Uint8Array[] = [];
            for (const scenario of group) {
              const result = await session.capture(captureRequestFor(scenario, loaded.config));
              if (!result.ok) {
                return {
                  status: 'fail',
                  detail: `${scenario.id}: [${result.error.phase}] ${result.error.message}`,
                };
              }
              screenshots.push(result.png);
            }
            const [first, ...rest] = screenshots;
            if (first !== undefined && rest.every((other) => sameBytes(first, other)))
              identical += 1;
          }
          const stories = groups.map((group) => group[0]?.origin.ref ?? '').join(', ');
          return identical === groups.length
            ? {
                status: 'warn',
                detail: `every theme rendered identically for ${stories}; the theme may not be applied (check themes.apply and themes.verify)`,
              }
            : {
                status: 'ok',
                detail: `${names.join(', ')} render differently (checked ${stories})`,
              };
        } finally {
          await session.close();
        }
      } finally {
        await source.close();
      }
    }),
  );
  return checks;
}

/** Checks everything a first `viewev test` depends on, and says what to fix. */
export async function runDoctor(context: CommandContext): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [checkNodeVersion(process.versions.node)];

  checks.push(
    await attempt('Platform', async () => ({
      status: 'ok',
      detail: `${currentPlatform()}/${process.arch}`,
    })),
  );

  let config: LoadedConfig;
  try {
    config = await loadConfigFor(context);
    checks.push({
      name: CONFIG_CHECK_NAME,
      status: 'ok',
      detail: path.relative(context.io.cwd, config.configFile),
    });
  } catch (error) {
    checks.push({ name: CONFIG_CHECK_NAME, status: 'fail', detail: message(error) });
    return checks;
  }

  checks.push({
    name: 'Playwright',
    status: 'ok',
    detail: `playwright-core ${playwrightVersion()}`,
  });

  checks.push(
    await attempt('Chromium', async () => {
      const session = await createPlaywrightCapturer().open(captureEnvironmentFrom(config.config));
      try {
        return { status: 'ok', detail: formatEnvironment(session.environment) };
      } finally {
        await session.close();
      }
    }),
  );

  const storybookCheck = await attempt('Storybook', async () => {
    const source = await openConfiguredStorybook(config);
    try {
      const scenarios = await discoverScenarios(source.provider, {
        signal: new AbortController().signal,
      });
      return scenarios.length === 0
        ? { status: 'warn', detail: 'reachable, but no capturable stories were found' }
        : { status: 'ok', detail: `${scenarios.length} scenarios discovered` };
    } finally {
      await source.close();
    }
  });
  checks.push(storybookCheck);

  if (storybookCheck.status !== 'fail') {
    checks.push(...(await checkThemes(config)));
  }

  if (config.config.reference !== undefined) {
    checks.push(...(await checkReference(config, context.io.env)));
  } else {
    checks.push(
      await attempt('Baselines', async () => {
        const key = environmentKeyFor(currentPlatform(), config.config.browser.engine);
        const count = (
          await createFileBaselineStore({ dir: config.paths.baselines, environmentKey: key }).list()
        ).length;
        const where = path.relative(context.io.cwd, path.join(config.paths.baselines, key)) || '.';
        return count === 0
          ? { status: 'warn', detail: `none yet in ${where}; run "viewev baseline create"` }
          : { status: 'ok', detail: `${count} in ${where}` };
      }),
    );
  }

  return checks;
}

const MARKS: Record<CheckStatus, string> = { ok: 'ok  ', warn: 'warn', fail: 'FAIL' };

export function formatDoctor(checks: readonly DoctorCheck[]): string {
  const width = Math.max(...checks.map((check) => check.name.length));
  const lines = checks.map(
    (check) => `  ${MARKS[check.status]}  ${check.name.padEnd(width)}  ${check.detail}`,
  );
  const failed = checks.filter((check) => check.status === 'fail').length;
  const warned = checks.filter((check) => check.status === 'warn').length;
  const verdict =
    failed > 0
      ? `${failed} problem${failed === 1 ? '' : 's'} found.`
      : warned > 0
        ? 'Ready, with warnings.'
        : 'Everything looks good.';
  return `${lines.join('\n')}\n\n${verdict}\n`;
}
