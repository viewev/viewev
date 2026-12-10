import path from 'node:path';
import { environmentKey } from '../baselines/environment-key.js';
import { createFileBaselineStore } from '../baselines/file-store.js';
import { compareImages } from '../comparison/compare.js';
import { runBaselineWrite } from '../core/baseline-run.js';
import { discoverScenarios } from '../core/discovery.js';
import { applyImpact, fallbackToAll } from '../core/impact.js';
import { runPolicyFor } from '../core/policy.js';
import { exitCodeFor, summarize } from '../core/result.js';
import { selectScenarios } from '../core/selection.js';
import { runTest } from '../core/test-run.js';
import { changedFiles } from '../impact/git.js';
import { selectStorybookImpact } from '../impact/storybook.js';
import type { ImpactSelection } from '../impact/types.js';
import { createArtifactWriter, prepareReportDir } from '../reporting/artifacts.js';
import { writeReport } from '../reporting/report.js';
import type { VisualScenario } from '../scenarios/model.js';
import { ConfigError, ExitCode, ViewevError } from '../shared/errors.js';
import type { CommandContext } from './context.js';
import { formatTestSummary } from './format.js';
import { analyzeWithConfiguredImpact } from './impact.js';
import { openReference, REFERENCE_CAPTURE_DIR } from './reference.js';
import { requireSelection, withSession } from './session.js';
import type { Discovery } from './session.js';
import { appendGithubSummary, createResultPrinter } from './test-output.js';
import type { TestOptions } from './test-output.js';

/**
 * `viewev test` against a fresh capture of the target branch: builds the target ref in a
 * disposable checkout, captures it and the current branch, and compares the two.
 */
export async function runBranchComparison(
  context: CommandContext,
  discovery: Discovery,
  referenceRef: string,
  options: TestOptions,
): Promise<void> {
  const { io } = context;
  const { config, paths } = discovery.loaded;
  const verbose = options.verbose === true;
  const relative = (target: string): string => path.relative(io.cwd, target) || '.';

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
      themes: options.theme,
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
    const runDiscovery: Discovery = {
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
    const policy = runPolicyFor(config, true);
    await withSession(context, runDiscovery, async (session) => {
      // Target-branch screenshots go to disk inside the disposable checkout, so memory use does
      // not grow with the catalog and cleanup comes with the checkout.
      const store = createFileBaselineStore({
        dir: path.join(reference.worktree.directory, REFERENCE_CAPTURE_DIR),
        environmentKey: environmentKey(session.environment),
      });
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
      const failedCaptures = captured.filter((item) => item.action === 'error');
      if (captured.length > 1 && failedCaptures.length === captured.length) {
        // Not one scenario could be captured: the browser, the build or the server is the
        // problem, not a single story, so there is no point comparing anything.
        const first = failedCaptures[0];
        throw new ViewevError(
          `Could not capture any target-branch scenario. First failure, "${first?.scenario.id ?? 'unknown'}": ${first?.message ?? 'unknown capture error'}`,
          ExitCode.ExecutionError,
        );
      }
      const referenceErrors = new Map<string, string>();
      for (const item of failedCaptures) {
        const message = item.message ?? 'unknown capture error';
        referenceErrors.set(item.scenario.id, message);
        io.stdout(`  reference error  ${item.scenario.id}  ${message}\n`);
      }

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
          scenarios: currentScenarios,
          discoveredIds: discovery.discovered.map((scenario) => scenario.id),
          selection: plan.info,
          reference: { ref: referenceRef, commit: reference.commit },
          policy,
          ...(referenceErrors.size > 0 ? { referenceErrors } : {}),
          onResult: createResultPrinter(io, total, verbose, referenceRef),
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
          baselineDir: `fresh capture from ${referenceRef} (${reference.commit.slice(0, 12)})`,
        }),
      );
      await appendGithubSummary(io, result);
      context.setExitCode(exitCodeFor(summary, policy));
    });
  } finally {
    await reference.close();
  }
}
