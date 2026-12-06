import { createRequire } from 'node:module';
import { Command, CommanderError } from 'commander';
import { ExitCode, ViewevError } from '../shared/errors.js';
import { registerBaselineCommand } from './commands/baseline.js';
import { registerCaptureCommand } from './commands/capture.js';
import { registerConfigCommand } from './commands/config.js';
import { registerDoctorCommand } from './commands/doctor.js';
import { registerInstallCommand } from './commands/install.js';
import { registerReportCommand } from './commands/report.js';
import { registerScenariosCommand } from './commands/scenarios.js';
import { registerTestCommand } from './commands/test.js';
import type { CliIO, CommandContext } from './context.js';

export type { CliIO } from './context.js';

const nodeRequire = createRequire(import.meta.url);
// Resolves to the package root from both src/cli and dist/cli.
const { version } = nodeRequire('../../package.json') as { version: string };

const INFORMATIONAL_COMMANDER_CODES = new Set([
  'commander.help',
  'commander.helpDisplayed',
  'commander.version',
]);

interface BuiltProgram {
  readonly program: Command;
  exitCode(): ExitCode;
}

export function createProgram(io: CliIO): BuiltProgram {
  const program = new Command();
  let exitCode: ExitCode = ExitCode.Ok;

  const context: CommandContext = {
    io,
    configPath: () => program.opts<{ config?: string }>().config,
    setExitCode: (code) => {
      if (exitCode === ExitCode.Ok) exitCode = code;
    },
  };

  program
    .name('viewev')
    .description('Visual evaluation for the web. Open-source visual regression testing.')
    .version(version)
    .option('-c, --config <path>', 'path to the config file')
    .configureOutput({
      writeOut: (text) => io.stdout(text),
      writeErr: (text) => io.stderr(text),
    })
    .exitOverride();

  registerConfigCommand(program, context);
  registerScenariosCommand(program, context);
  registerTestCommand(program, context);
  registerBaselineCommand(program, context);
  registerReportCommand(program, context);
  registerDoctorCommand(program, context);
  registerInstallCommand(program, context);
  registerCaptureCommand(program, context);

  return { program, exitCode: () => exitCode };
}

/** Runs the CLI and returns the process exit code. Never calls process.exit. */
export async function run(argv: readonly string[], io: CliIO): Promise<ExitCode> {
  const built = createProgram(io);
  try {
    await built.program.parseAsync([...argv], { from: 'user' });
    return built.exitCode();
  } catch (error) {
    if (error instanceof CommanderError) {
      // Commander has already printed its message through configureOutput.
      return INFORMATIONAL_COMMANDER_CODES.has(error.code) ? ExitCode.Ok : ExitCode.ConfigError;
    }
    if (error instanceof ViewevError) {
      io.stderr(`error: ${error.message}\n`);
      return error.exitCode;
    }
    const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
    io.stderr(`unexpected error: ${detail}\n`);
    return ExitCode.ExecutionError;
  }
}
