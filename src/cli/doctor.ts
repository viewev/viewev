import path from 'node:path';
import { createFileBaselineStore } from '../baselines/file-store.js';
import { environmentKeyFor } from '../baselines/environment-key.js';
import { currentPlatform, playwrightVersion } from '../browser/playwright/environment.js';
import { createPlaywrightCapturer } from '../browser/playwright/index.js';
import { captureEnvironmentFrom } from '../core/capture-settings.js';
import type { LoadedConfig } from '../config/load.js';
import { discoverScenarios } from '../core/discovery.js';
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

  checks.push(
    await attempt('Storybook', async () => {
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
    }),
  );

  if (config.config.reference !== undefined) {
    checks.push({
      name: 'Reference',
      status: 'ok',
      detail: `fresh UI capture from ${config.config.reference.baseRef}; ${config.config.reference.build.length} build command(s) configured`,
    });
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
