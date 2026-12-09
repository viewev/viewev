import type { Command } from 'commander';
import { ExitCode } from '../../shared/errors.js';
import type { CommandContext } from '../context.js';
import { CONFIG_CHECK_NAME, formatDoctor, runDoctor } from '../doctor.js';

export function registerDoctorCommand(program: Command, context: CommandContext): void {
  program
    .command('doctor')
    .description(
      'Check that Node.js, the config, Chromium, Storybook and (with "reference") the target ref and its build commands are ready',
    )
    .action(async () => {
      const checks = await runDoctor(context);
      context.io.stdout(`\n${formatDoctor(checks)}`);

      const failed = checks.filter((check) => check.status === 'fail');
      if (failed.some((check) => check.name === CONFIG_CHECK_NAME)) {
        context.setExitCode(ExitCode.ConfigError);
      } else if (failed.length > 0) {
        context.setExitCode(ExitCode.ExecutionError);
      }
    });
}
