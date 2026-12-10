import type { Command } from 'commander';
import { ConfigError } from '../../shared/errors.js';
import { runBaselineComparison } from '../baseline-comparison.js';
import { pullRequestTargetRef } from '../baseline-ref.js';
import { runBranchComparison } from '../branch-comparison.js';
import type { CommandContext } from '../context.js';
import { withDiscovery } from '../session.js';
import type { TestOptions } from '../test-output.js';

function rejectConflictingOptions(options: TestOptions): void {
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
      '--theme <names...>',
      'only scenarios rendered in these themes (needs "themes" in the config)',
    )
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
      rejectConflictingOptions(options);
      await withDiscovery(
        context,
        options.filter,
        async (discovery) => {
          const { config } = discovery.loaded;
          const usesImageBaselines =
            options.baselineDir !== undefined || options.baseRef !== undefined;

          // GitHub sets GITHUB_BASE_REF to an empty string outside pull requests.
          const githubBaseRef = pullRequestTargetRef(context.io.env);
          const referenceRef =
            options.compareRef ??
            (usesImageBaselines ? undefined : (githubBaseRef ?? config.reference?.baseRef));

          if (
            githubBaseRef !== undefined &&
            config.reference === undefined &&
            options.compareRef === undefined &&
            !usesImageBaselines
          ) {
            throw new ConfigError(
              'Pull request visual tests must render the target branch. Add reference.build to viewev.config, ' +
                'or explicitly select the legacy image-baseline mode with --base-ref.',
            );
          }

          if (referenceRef !== undefined) {
            await runBranchComparison(context, discovery, referenceRef, options);
          } else {
            await runBaselineComparison(context, discovery, options);
          }
        },
        undefined,
        options.theme,
      );
    });
}
