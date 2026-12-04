import path from 'node:path';
import type { Command } from 'commander';
import { environmentKey } from '../../baselines/environment-key.js';
import { createFileBaselineStore } from '../../baselines/file-store.js';
import { compareImages } from '../../comparison/compare.js';
import { exitCodeFor, summarize } from '../../core/result.js';
import { runTest } from '../../core/test-run.js';
import { createArtifactWriter, prepareReportDir } from '../../reporting/artifacts.js';
import { writeReport } from '../../reporting/report.js';
import type { CommandContext } from '../context.js';
import { formatScenarioResult, formatTestSummary } from '../format.js';
import { requireSelection, withDiscovery, withSession } from '../session.js';

/** Runs with at least this many scenarios print a progress line every PROGRESS_STEP results. */
const PROGRESS_THRESHOLD = 100;
const PROGRESS_STEP = 100;

export function registerTestCommand(program: Command, context: CommandContext): void {
  program
    .command('test')
    .description('Capture scenarios and compare them with the approved baselines')
    .option(
      '-f, --filter <patterns...>',
      'only scenarios whose id matches a glob pattern (replaces "include" from the config)',
    )
    .option('-v, --verbose', 'also print scenarios that passed')
    .action(async (options: { filter?: string[]; verbose?: boolean }) => {
      const { io } = context;
      const verbose = options.verbose === true;

      await withDiscovery(context, options.filter, async (discovery) => {
        requireSelection(discovery);
        const { config, paths } = discovery.loaded;
        const total = discovery.selected.length;
        const relative = (target: string): string => path.relative(io.cwd, target) || '.';

        await withSession(context, discovery, async (session) => {
          const key = environmentKey(session.environment);
          const store = createFileBaselineStore({ dir: paths.baselines, environmentKey: key });
          await prepareReportDir(paths.report);

          let done = 0;
          const result = await runTest(
            {
              session,
              store,
              compare: compareImages,
              artifacts: createArtifactWriter(paths.report),
            },
            {
              config,
              scenarios: discovery.selected,
              discoveredIds: discovery.discovered.map((scenario) => scenario.id),
              onResult: (scenarioResult) => {
                const line = formatScenarioResult(scenarioResult, verbose);
                if (line !== undefined) io.stdout(`${line}\n`);
                done += 1;
                if (total >= PROGRESS_THRESHOLD && done % PROGRESS_STEP === 0) {
                  io.stdout(`  ... ${done} of ${total} scenarios done\n`);
                }
              },
            },
          );

          const { resultsPath, reportPath } = await writeReport(paths.report, result);
          const summary = summarize(result);
          io.stdout(
            formatTestSummary(result, summary, {
              failOnObsolete: config.baselines.failOnObsolete,
              resultsPath: relative(resultsPath),
              reportPath: relative(reportPath),
              baselineDir: relative(path.join(paths.baselines, key)),
            }),
          );
          context.setExitCode(
            exitCodeFor(summary, { failOnObsolete: config.baselines.failOnObsolete }),
          );
        });
      });
    });
}
