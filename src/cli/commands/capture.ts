import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { captureRequestFor } from '../../core/capture-settings.js';
import { mapWithConcurrency } from '../../core/pool.js';
import { ExitCode } from '../../shared/errors.js';
import type { CommandContext } from '../context.js';
import { requireSelection, withDiscovery, withSession } from '../session.js';

export function registerCaptureCommand(program: Command, context: CommandContext): void {
  program
    .command('capture')
    .description('Capture screenshots into a directory, without comparing them (debugging aid)')
    .requiredOption('-o, --out <dir>', 'directory to write the PNG files to')
    .option(
      '-f, --filter <patterns...>',
      'only scenarios whose id matches a glob pattern (replaces "include" from the config)',
    )
    .option(
      '--theme <names...>',
      'only scenarios rendered in these themes (needs "themes" in the config)',
    )
    .action(async (options: { out: string; filter?: string[]; theme?: string[] }) => {
      const { io } = context;
      const outDir = path.resolve(io.cwd, options.out);

      await withDiscovery(
        context,
        options.filter,
        async (discovery) => {
          requireSelection(discovery);
          const { config } = discovery.loaded;
          await mkdir(outDir, { recursive: true });

          let failures = 0;
          await withSession(context, discovery, async (session) => {
            await mapWithConcurrency(discovery.selected, config.concurrency, async (scenario) => {
              const started = Date.now();
              const result = await session.capture(captureRequestFor(scenario, config));
              const elapsed = `${Date.now() - started} ms`;

              if (!result.ok) {
                failures += 1;
                io.stdout(
                  `  FAIL  ${scenario.id}  [${result.error.phase}] ${result.error.message}\n`,
                );
                return;
              }
              await writeFile(path.join(outDir, `${scenario.id}.png`), result.png);
              const note = result.clipped ? '  (clipped by the viewport)' : '';
              io.stdout(
                `  ok    ${scenario.id}  ${result.size.width}x${result.size.height}  ${elapsed}${note}\n`,
              );
            });
          });

          io.stdout(
            `\nCaptured ${discovery.selected.length - failures} of ${discovery.selected.length} scenarios in ${outDir}\n`,
          );
          if (failures > 0) context.setExitCode(ExitCode.ExecutionError);
        },
        undefined,
        options.theme,
      );
    });
}
