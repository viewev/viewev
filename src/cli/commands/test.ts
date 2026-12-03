import path from 'node:path';
import type { Command } from 'commander';
import { environmentKey } from '../../baselines/environment-key.js';
import { createFileBaselineStore } from '../../baselines/file-store.js';
import { compareImages } from '../../comparison/compare.js';
import { exitCodeFor, summarize } from '../../core/result.js';
import { runTest } from '../../core/test-run.js';
import { createArtifactWriter, prepareReportDir } from '../../reporting/artifacts.js';
import { writeResultsFile } from '../../reporting/results-json.js';
import type { CommandContext } from '../context.js';
import { formatScenarioResult, formatTestSummary } from '../format.js';
import { requireSelection, withDiscovery, withSession } from '../session.js';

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
        const relative = (target: string): string => path.relative(io.cwd, target) || '.';

        await withSession(context, discovery, async (session) => {
          const baselineDir = path.join(paths.baselines, environmentKey(session.environment));
          const store = createFileBaselineStore({
            dir: paths.baselines,
            environmentKey: environmentKey(session.environment),
          });
          await prepareReportDir(paths.report);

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
              },
            },
          );

          const resultsPath = await writeResultsFile(paths.report, result);
          const summary = summarize(result);
          io.stdout(
            formatTestSummary(result, summary, {
              failOnObsolete: config.baselines.failOnObsolete,
              resultsPath: relative(resultsPath),
              baselineDir: relative(baselineDir),
            }),
          );
          context.setExitCode(
            exitCodeFor(summary, { failOnObsolete: config.baselines.failOnObsolete }),
          );
        });
      });
    });
}
