import path from 'node:path';
import { environmentKey } from '../baselines/environment-key.js';
import { createFileBaselineStore } from '../baselines/file-store.js';
import { createGitBaselineStore } from '../baselines/git-store.js';
import { compareImages } from '../comparison/compare.js';
import { runPolicyFor } from '../core/policy.js';
import { exitCodeFor, summarize } from '../core/result.js';
import { runTest } from '../core/test-run.js';
import { createArtifactWriter, prepareReportDir } from '../reporting/artifacts.js';
import { writeReport } from '../reporting/report.js';
import { baselineRefFor } from './baseline-ref.js';
import type { CommandContext } from './context.js';
import { formatTestSummary } from './format.js';
import { selectByImpact } from './impact.js';
import { requireSelection, withSession } from './session.js';
import type { Discovery } from './session.js';
import { appendGithubSummary, createResultPrinter } from './test-output.js';
import type { TestOptions } from './test-output.js';

/**
 * `viewev test` against stored image baselines (the legacy mode): reads the approved baselines
 * from a directory or from a Git ref and compares the current UI with them.
 */
export async function runBaselineComparison(
  context: CommandContext,
  discovery: Discovery,
  options: TestOptions,
): Promise<void> {
  const { io } = context;
  const { config, paths } = discovery.loaded;
  const verbose = options.verbose === true;
  const relative = (target: string): string => path.relative(io.cwd, target) || '.';
  const approvedDir = options.baselineDir
    ? path.resolve(io.cwd, options.baselineDir)
    : paths.baselines;

  let runDiscovery = discovery;
  if (options.changed === true) {
    const impact = {
      ...((options.base ?? options.baseRef) !== undefined
        ? { baseRef: options.base ?? options.baseRef }
        : {}),
    };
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
  const policy = runPolicyFor(config, false);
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
        policy,
        onResult: createResultPrinter(io, total, verbose),
      },
    );

    const { resultsPath, reportPath } = await writeReport(paths.report, result);
    const summary = summarize(result);
    io.stdout(
      formatTestSummary(result, summary, {
        failOnObsolete: policy.failOnObsolete,
        failOnMissing: policy.failOnMissing,
        resultsPath: relative(resultsPath),
        reportPath: relative(reportPath),
        baselineDir: baselineLabel,
      }),
    );
    await appendGithubSummary(io, result);
    context.setExitCode(exitCodeFor(summary, policy));
  });
}
