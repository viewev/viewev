import path from 'node:path';
import type { Command } from 'commander';
import { currentPlatform } from '../../browser/playwright/environment.js';
import { environmentKey, environmentKeyFor } from '../../baselines/environment-key.js';
import { createFileBaselineStore } from '../../baselines/file-store.js';
import { runBaselineWrite } from '../../core/baseline-run.js';
import type { BaselineMode } from '../../core/baseline-run.js';
import { ConfigError, ExitCode } from '../../shared/errors.js';
import type { CommandContext } from '../context.js';
import { formatBaselineResult, formatBaselineSummary } from '../format.js';
import { requireSelection, withDiscovery, withSession } from '../session.js';

interface WriteOptions {
  filter?: string[];
  all?: boolean;
  allowEnvironmentChange?: boolean;
  verbose?: boolean;
}

async function writeBaselines(
  context: CommandContext,
  mode: BaselineMode,
  options: WriteOptions,
): Promise<void> {
  const { io } = context;
  const verbose = options.verbose === true;

  await withDiscovery(context, options.filter, async (discovery) => {
    requireSelection(discovery);
    const { config, paths } = discovery.loaded;

    await withSession(context, discovery, async (session) => {
      const key = environmentKey(session.environment);
      const results = await runBaselineWrite(
        { session, store: createFileBaselineStore({ dir: paths.baselines, environmentKey: key }) },
        {
          mode,
          config,
          scenarios: discovery.selected,
          allowEnvironmentChange: options.all === true || options.allowEnvironmentChange === true,
          onResult: (result) => {
            const line = formatBaselineResult(result, verbose);
            if (line !== undefined) io.stdout(`${line}\n`);
          },
        },
      );

      io.stdout(
        formatBaselineSummary(
          results,
          path.relative(io.cwd, path.join(paths.baselines, key)) || '.',
        ),
      );
      if (results.some((result) => result.action === 'error')) {
        context.setExitCode(ExitCode.ExecutionError);
      }
    });
  });
}

export function registerBaselineCommand(program: Command, context: CommandContext): void {
  const baseline = program
    .command('baseline')
    .description('Create, update and prune the approved baselines');

  baseline
    .command('create')
    .description('Create baselines that do not exist yet; existing baselines are never changed')
    .option('-f, --filter <patterns...>', 'only scenarios whose id matches a glob pattern')
    .option('-v, --verbose', 'also print scenarios that were left alone')
    .action(async (options: WriteOptions) => {
      await writeBaselines(context, 'create', options);
    });

  baseline
    .command('update')
    .description('Approve the current screenshots as the new baselines')
    .option('-f, --filter <patterns...>', 'only scenarios whose id matches a glob pattern')
    .option('--all', 'update every selected scenario, and allow switching Chromium versions')
    .option(
      '--allow-environment-change',
      'replace baselines that were captured with another Chromium or Playwright version',
    )
    .option('-v, --verbose', 'also print scenarios that did not change')
    .action(async (options: WriteOptions) => {
      if (options.filter === undefined && options.all !== true) {
        throw new ConfigError(
          'Updating baselines needs --filter <patterns...> or --all, so that no visual change ' +
            'is approved by accident.',
        );
      }
      await writeBaselines(context, 'update', options);
    });

  baseline
    .command('prune')
    .description('Delete baselines that no longer have a scenario')
    .option('--yes', 'actually delete; without it the obsolete baselines are only listed')
    .action(async (options: { yes?: boolean }) => {
      const { io } = context;
      // Pruning must see every scenario, so no filter is applied.
      await withDiscovery(context, ['*'], async ({ loaded, discovered }) => {
        const key = environmentKeyFor(currentPlatform(), loaded.config.browser.engine);
        const store = createFileBaselineStore({ dir: loaded.paths.baselines, environmentKey: key });
        const known = new Set<string>(discovered.map((scenario) => scenario.id));
        const obsolete = (await store.list()).filter((id) => !known.has(id));

        if (obsolete.length === 0) {
          io.stdout('No obsolete baselines.\n');
          return;
        }
        for (const id of obsolete)
          io.stdout(`  ${options.yes === true ? 'removed' : 'obsolete'}  ${id}\n`);

        if (options.yes === true) {
          for (const id of obsolete) await store.remove(id);
          io.stdout(
            `\nRemoved ${obsolete.length} obsolete baseline${obsolete.length === 1 ? '' : 's'}.\n`,
          );
        } else {
          io.stdout('\nNothing was deleted. Run again with --yes to delete them.\n');
        }
      });
    });
}
