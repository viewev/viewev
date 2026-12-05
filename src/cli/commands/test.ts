import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { environmentKey } from '../../baselines/environment-key.js';
import { createFileBaselineStore } from '../../baselines/file-store.js';
import { createGitBaselineStore } from '../../baselines/git-store.js';
import { createMemoryBaselineStore } from '../../baselines/memory-store.js';
import { discoverScenarios } from '../../core/discovery.js';
import { applyImpact, fallbackToAll } from '../../core/impact.js';
import { renderGithubSummary } from '../../ci/github-summary.js';
import { compareImages } from '../../comparison/compare.js';
import { runBaselineWrite } from '../../core/baseline-run.js';
import { exitCodeFor, summarize } from '../../core/result.js';
import { runTest } from '../../core/test-run.js';
import { selectStorybookImpact } from '../../impact/storybook.js';
import { changedFiles } from '../../impact/git.js';
import type { ImpactSelection } from '../../impact/types.js';
import { selectScenarios } from '../../core/selection.js';
import { createArtifactWriter, prepareReportDir } from '../../reporting/artifacts.js';
import { writeReport } from '../../reporting/report.js';
import { toResultsFile } from '../../reporting/results-json.js';
import { ConfigError, ExitCode, ViewevError } from '../../shared/errors.js';
import type { VisualScenario } from '../../scenarios/model.js';
import type { CommandContext } from '../context.js';
import { baselineRefFor, pullRequestTargetRef } from '../baseline-ref.js';
import { formatScenarioResult, formatTestSummary } from '../format.js';
import { requireSelection, withDiscovery, withSession } from '../session.js';
import { openReference } from '../../reference/open.js';
import { analyzeWithConfiguredImpact } from '../impact.js';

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
  compareRef?: string;
}

export function registerTestCommand(program: Command, context: CommandContext): void {
  program
    .command('test')
    .description('Compare the current UI with a fresh target-branch capture or image baselines')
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
      'read image baselines from this Git branch, tag or commit (legacy baseline mode)',
    )
    .option(
      '--compare-ref <ref>',
      'build this Git ref in a temporary checkout and compare its UI with the current branch',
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
      if (
        options.compareRef !== undefined &&
        (options.baselineDir !== undefined || options.baseRef !== undefined)
      ) {
        throw new ConfigError(
          'Use --compare-ref by itself; it captures the target branch instead of reading image baselines.',
        );
      }
      await withDiscovery(context, options.filter, async (discovery) => {
        const { config, paths } = discovery.loaded;
        const relative = (target: string): string => path.relative(io.cwd, target) || '.';
        const approvedDir = options.baselineDir
          ? path.resolve(io.cwd, options.baselineDir)
          : paths.baselines;
        // GitHub sets GITHUB_BASE_REF to an empty string outside pull requests.
        const githubBaseRef = pullRequestTargetRef(io.env);
        const referenceRef =
          options.compareRef ??
          (options.baselineDir === undefined && options.baseRef === undefined
            ? (githubBaseRef ?? config.reference?.baseRef)
            : undefined);
        if (
          githubBaseRef !== undefined &&
          config.reference === undefined &&
          options.compareRef === undefined &&
          options.baselineDir === undefined &&
          options.baseRef === undefined
        ) {
          throw new ConfigError(
            'Pull request visual tests must render the target branch. Add reference.build to viewev.config, ' +
              'or explicitly select the legacy image-baseline mode with --base-ref.',
          );
        }

        if (referenceRef !== undefined) {
          if (options.proposedDir !== undefined) {
            throw new ConfigError('--proposed-dir only applies to the legacy image-baseline mode.');
          }
          if (options.changed === true) {
            throw new ConfigError(
              'Dynamic branch comparison already selects affected scenarios; omit --changed.',
            );
          }
          const reference = await openReference(discovery.loaded, referenceRef, io);
          try {
            const baseDiscovered = await discoverScenarios(reference.source.provider, {
              signal: new AbortController().signal,
            });
            const current = discovery.selected;
            const base = selectScenarios(baseDiscovered, {
              include: options.filter ?? config.include,
              exclude: config.exclude,
            });
            const allById = new Map<string, VisualScenario>();
            for (const scenario of base) allById.set(scenario.id, scenario);
            for (const scenario of current) allById.set(scenario.id, scenario);

            let impactSelection: ImpactSelection;
            let changedFileCount = 0;
            try {
              const changes = await changedFiles(discovery.loaded.rootDir, reference.commit);
              changedFileCount = changes.files.length;
              impactSelection =
                paths.impactModule !== undefined
                  ? await analyzeWithConfiguredImpact(discovery.loaded, {
                      changedFiles: changes.files,
                      scenarios: discovery.discovered,
                      repoRoot: changes.repoRoot,
                      baseRef: referenceRef,
                      baseScenarios: baseDiscovered,
                      baseRepoRoot: reference.worktree.directory,
                    })
                  : await selectStorybookImpact({
                      changedFiles: changes.files,
                      sides: [
                        {
                          repoRoot: changes.repoRoot,
                          storyRoot: path.dirname(paths.storybookStaticDir ?? ''),
                          scenarios: current,
                        },
                        {
                          repoRoot: reference.worktree.directory,
                          storyRoot: reference.storyRoot,
                          scenarios: base,
                        },
                      ],
                    });
            } catch (error) {
              const reason = error instanceof Error ? error.message : String(error);
              impactSelection = fallbackToAll(
                `Changed files could not be mapped (${reason}); every scenario will be compared.`,
              );
            }
            const plan = applyImpact([...allById.values()], impactSelection, {
              baseRef: referenceRef,
              changedFileCount,
            });
            const selectedIds = new Set(plan.selected.map((scenario) => scenario.id));
            const referenceScenarios = base.filter((scenario) => selectedIds.has(scenario.id));
            const currentScenarios = current.filter((scenario) => selectedIds.has(scenario.id));
            const runDiscovery = {
              ...discovery,
              selected: currentScenarios,
              impact: plan.info,
            };
            requireSelection(runDiscovery);
            if (verbose) {
              for (const [id, reasons] of Object.entries(plan.info.reasons ?? {})) {
                io.stdout(`  select  ${id}  ${reasons.join('; ')}\n`);
              }
            }

            const total = currentScenarios.length;
            await withSession(context, runDiscovery, async (session) => {
              const store = createMemoryBaselineStore();
              io.stdout(
                `Capturing ${referenceScenarios.length} reference scenarios from ${referenceRef}.\n`,
              );
              const captured = await runBaselineWrite(
                { session, store },
                {
                  mode: 'create',
                  config,
                  scenarios: referenceScenarios,
                  allowEnvironmentChange: false,
                },
              );
              const failedCapture = captured.find((item) => item.action === 'error');
              if (failedCapture !== undefined) {
                throw new ViewevError(
                  `Could not capture the target-branch UI for "${failedCapture.scenario.id}": ${failedCapture.message ?? 'unknown capture error'}`,
                  ExitCode.ExecutionError,
                );
              }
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
                  scenarios: currentScenarios,
                  discoveredIds: discovery.discovered.map((scenario) => scenario.id),
                  selection: plan.info,
                  reference: { ref: referenceRef, commit: reference.commit },
                  onResult: (scenarioResult) => {
                    const line = formatScenarioResult(scenarioResult, verbose, referenceRef);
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
                  baselineDir: `fresh capture from ${referenceRef} (${reference.commit.slice(0, 12)})`,
                }),
              );
              const summaryFile = io.env?.['GITHUB_STEP_SUMMARY'];
              if (summaryFile !== undefined && summaryFile !== '') {
                await appendFile(summaryFile, renderGithubSummary(toResultsFile(result)));
              }
              context.setExitCode(
                exitCodeFor(summary, { failOnObsolete: config.baselines.failOnObsolete }),
              );
            });
          } finally {
            await reference.close();
          }
          return;
        }

        let runDiscovery = discovery;
        if (options.changed === true) {
          const impact = {
            ...((options.base ?? options.baseRef) !== undefined
              ? { baseRef: options.base ?? options.baseRef }
              : {}),
          };
          const { selectByImpact } = await import('../impact.js');
          const plan = await selectByImpact(
            discovery.loaded,
            discovery.discovered,
            discovery.selected,
            impact,
          );
          runDiscovery = { ...discovery, selected: plan.selected, impact: plan.info };
        }
        requireSelection(runDiscovery);
        if (runDiscovery.impact !== undefined && verbose) {
          for (const [id, reasons] of Object.entries(runDiscovery.impact.reasons ?? {})) {
            io.stdout(`  select  ${id}  ${reasons.join('; ')}\n`);
          }
        }
        const total = runDiscovery.selected.length;
        const baselineRef = baselineRefFor({
          option: options.baseRef,
          githubBaseRef: undefined,
          configured: config.baselines.baseRef,
        });

        await withSession(context, runDiscovery, async (session) => {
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
              scenarios: runDiscovery.selected,
              discoveredIds: runDiscovery.discovered.map((scenario) => scenario.id),
              ...(runDiscovery.impact !== undefined ? { selection: runDiscovery.impact } : {}),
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
      });
    });
}
