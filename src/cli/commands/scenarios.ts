import type { Command } from 'commander';
import { formatSelectionNote } from '../format.js';
import { withDiscovery } from '../session.js';
import type { CommandContext } from '../context.js';

export function registerScenariosCommand(program: Command, context: CommandContext): void {
  const scenarios = program.command('scenarios').description('Inspect discovered scenarios');

  scenarios
    .command('list')
    .description('List the scenarios Viewev would capture')
    .option(
      '-f, --filter <patterns...>',
      'only scenarios whose id matches a glob pattern (replaces "include" from the config)',
    )
    .option(
      '--theme <names...>',
      'only scenarios rendered in these themes (needs "themes" in the config)',
    )
    .option(
      '--changed',
      'only scenarios affected by the changes since the base branch (needs "impact" in the config)',
    )
    .option('--base <ref>', 'branch or commit to measure --changed from (default: impact.baseRef)')
    .option('-v, --verbose', 'with --changed, also say why each scenario was selected')
    .action(
      async (options: {
        filter?: string[];
        theme?: string[];
        changed?: boolean;
        base?: string;
        verbose?: boolean;
      }) => {
        const impact =
          options.changed === true
            ? { ...(options.base !== undefined ? { baseRef: options.base } : {}) }
            : undefined;

        await withDiscovery(
          context,
          options.filter,
          async ({ discovered, selected, impact: selection }) => {
            for (const scenario of selected) {
              const reasons = selection?.reasons?.[scenario.id];
              const why =
                options.verbose === true && reasons !== undefined ? `  ${reasons.join('; ')}` : '';
              context.io.stdout(`${scenario.id}${why}\n`);
            }
            context.io.stdout(
              `\n${selected.length} of ${discovered.length} scenarios selected (storybook).\n`,
            );
            if (selection !== undefined) {
              for (const line of formatSelectionNote(selection)) context.io.stdout(`${line}\n`);
            }
          },
          impact,
          options.theme,
        );
      },
    );
}
