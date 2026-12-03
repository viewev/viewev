import type { Command } from 'commander';
import path from 'node:path';
import { loadConfigFor } from '../context.js';
import type { CommandContext } from '../context.js';

export function registerConfigCommand(program: Command, context: CommandContext): void {
  const config = program.command('config').description('Inspect the Viewev configuration');

  config
    .command('check')
    .description('Validate the config file and print the effective settings')
    .action(async () => {
      const { io } = context;
      const loaded = await loadConfigFor(context);
      const { config: settings, paths } = loaded;
      const relative = (target: string): string => path.relative(io.cwd, target) || '.';

      io.stdout(`Config OK: ${relative(loaded.configFile)}\n`);
      io.stdout(
        [
          `  provider:    storybook (${settings.provider.url ?? relative(paths.storybookStaticDir ?? '')})`,
          `  browser:     ${settings.browser.engine}`,
          `  viewport:    ${settings.viewport.width}x${settings.viewport.height} @${settings.capture.deviceScaleFactor}x`,
          `  baselines:   ${relative(paths.baselines)}`,
          `  report:      ${relative(paths.report)}`,
          `  concurrency: ${settings.concurrency}`,
          '',
        ].join('\n'),
      );
    });
}
