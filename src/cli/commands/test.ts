import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { environmentKey } from '../../baselines/environment-key.js';
import { createFileBaselineStore } from '../../baselines/file-store.js';
import { createGitBaselineStore } from '../../baselines/git-store.js';
import { renderGithubSummary } from '../../ci/github-summary.js';
import { compareImages } from '../../comparison/compare.js';
import { exitCodeFor, summarize } from '../../core/result.js';
import { runTest } from '../../core/test-run.js';
import { createArtifactWriter, prepareReportDir } from '../../reporting/artifacts.js';
import { writeReport } from '../../reporting/report.js';
import { toResultsFile } from '../../reporting/results-json.js';
import { ConfigError } from '../../shared/errors.js';
import type { CommandContext } from '../context.js';
import { baselineRefFor } from '../baseline-ref.js';
import { formatScenarioResult, formatTestSummary } from '../format.js';
import { requireSelection, withDiscovery, withSession } from '../session.js';

/** Runs with at least this many scenarios print a progress line every PROGRESS_STEP results. */
const PROGRESS_THRESHOLD = 100;
const PROGRESS_STEP = 100;

interface TestOptions {
  filter?: string[];
  verbose?: boolean;
  baselineDir?: string;
  proposedDir?: string;
  changed?: boolean;
  base?: string;
  baseRef?: string;
}

export function registerTestCommand(program: Command, context: CommandContext): void {
  program
    .command('test')
    .description('Capture scenarios and compare them with the approved baselines')
    .option(
      '-f, --filter <patterns...>',
      'only scenarios whose id matches a glob pattern (replaces "include" from the config)',
    )
    .option('-v, --verbose', 'also print scenarios that passed')
    .option(
      '--baseline-dir <dir>',
      'use this directory as the approved baselines instead of reading them from Git',
    )
    .option(
      '--base-ref <ref>',
      'read approved baselines from this Git branch, tag or commit (defaults to GitHub PR target or baselines.baseRef)',
    )
    .option(
      '--proposed-dir <dir>',
      'baselines proposed by this change; differences that match them are reported as "changed" instead of failing',
    )
    .option(
      '--changed',
      'only scenarios affected by the changes since the base branch (needs "impact" in the config)',
    )
    .option('--base <ref>', 'branch or commit to measure --changed from (default: impact.baseRef)')
    .action(async (options: TestOptions) => {
      const { io } = context;
      const verbose = options.verbose === true;
      if (options.baselineDir !== undefined && options.baseRef !== undefined) {
        throw new ConfigError('Use either --baseline-dir or --base-ref, not both.');
      }
      const impact =
        options.changed === true
          ? {
              ...((options.base ?? options.baseRef) !== undefined
                ? { baseRef: options.base ?? options.baseRef }
                : {}),
            }
          : undefined;

      await withDiscovery(
        context,
        options.filter,
        async (discovery) => {
          requireSelection(discovery);
          if (discovery.impact !== undefined && verbose) {
            for (const [id, reasons] of Object.entries(discovery.impact.reasons ?? {})) {
              io.stdout(`  select  ${id}  ${reasons.join('; ')}\n`);
            }
          }
          const { config, paths } = discovery.loaded;
          const total = discovery.selected.length;
          const relative = (target: string): string => path.relative(io.cwd, target) || '.';
          const approvedDir = options.baselineDir
            ? path.resolve(io.cwd, options.baselineDir)
            : paths.baselines;
          const baselineRef = baselineRefFor({
            option: options.baseRef,
            githubBaseRef: io.env?.['GITHUB_BASE_REF'],
            configured: config.baselines.baseRef,
          });

          await withSession(context, discovery, async (session) => {
            const key = environmentKey(session.environment);
            const store =
              options.baselineDir !== undefined || baselineRef === undefined
                ? createFileBaselineStore({ dir: approvedDir, environmentKey: key })
                : await createGitBaselineStore({
                    cwd: discovery.loaded.rootDir,
                    dir: paths.baselines,
                    environmentKey: key,
                    ref: baselineRef,
                  });
            const baselineLabel =
              baselineRef !== undefined && options.baselineDir === undefined
                ? `${baselineRef}:${relative(path.join(paths.baselines, key))}`
                : relative(path.join(approvedDir, key));
            const proposed =
              options.proposedDir !== undefined
                ? createFileBaselineStore({
                    dir: path.resolve(io.cwd, options.proposedDir),
                    environmentKey: key,
                  })
                : undefined;
            await prepareReportDir(paths.report);

            let done = 0;
            const result = await runTest(
              {
                session,
                store,
                compare: compareImages,
                artifacts: createArtifactWriter(paths.report),
                ...(proposed !== undefined ? { proposed } : {}),
              },
              {
                config,
                scenarios: discovery.selected,
                discoveredIds: discovery.discovered.map((scenario) => scenario.id),
                ...(discovery.impact !== undefined ? { selection: discovery.impact } : {}),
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
                baselineDir: baselineLabel,
              }),
            );

            // GitHub Actions shows this file on the run page. CI-specific output lives here in
            // the CLI, never in the core engine.
            const summaryFile = io.env?.['GITHUB_STEP_SUMMARY'];
            if (summaryFile !== undefined && summaryFile !== '') {
              await appendFile(summaryFile, renderGithubSummary(toResultsFile(result)));
            }

            context.setExitCode(
              exitCodeFor(summary, { failOnObsolete: config.baselines.failOnObsolete }),
            );
          });
        },
        impact,
      );
    });
}
