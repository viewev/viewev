import type { Command } from 'commander';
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
    .action(async (options: { filter?: string[] }) => {
      await withDiscovery(context, options.filter, async ({ discovered, selected }) => {
        for (const scenario of selected) context.io.stdout(`${scenario.id}\n`);
        context.io.stdout(
          `\n${selected.length} of ${discovered.length} scenarios selected (storybook).\n`,
        );
      });
    });
}
