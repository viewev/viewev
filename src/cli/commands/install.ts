import type { Command } from 'commander';
import { installBrowser } from '../../browser/playwright/index.js';
import type { CommandContext } from '../context.js';

interface InstallOptions {
  withDeps?: boolean;
}

export function registerInstallCommand(program: Command, context: CommandContext): void {
  program
    .command('install')
    .description('Install the Chromium build that matches this version of Viewev')
    .option('--with-deps', 'also install the system packages Chromium needs (Linux only)')
    .action(async (options: InstallOptions) => {
      const { io } = context;
      io.stdout('Installing Chromium for Playwright...\n');
      await installBrowser({
        withDeps: options.withDeps === true,
        stdout: io.stdout,
        stderr: io.stderr,
      });
      io.stdout('Chromium is ready. Run "viewev doctor" to check the rest of your setup.\n');
    });
}
