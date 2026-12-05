import { spawn } from 'node:child_process';
import type { ReferenceCommand } from '../config/schema.js';
import { ExitCode, ViewevError } from '../shared/errors.js';

export interface ReferenceBuildContext {
  readonly directory: string;
  readonly ref: string;
  readonly commit: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** Runs project-owned install/build commands in the disposable target-ref checkout. */
export async function buildReference(
  commands: readonly ReferenceCommand[],
  context: ReferenceBuildContext,
): Promise<void> {
  for (const [index, command] of commands.entries()) {
    context.stdout(`\n[viewev] ${command.command} ${command.args.join(' ')}\n`);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(command.command, [...command.args], {
        cwd: context.directory,
        env: {
          ...process.env,
          VIEWEV_REFERENCE_REF: context.ref,
          VIEWEV_REFERENCE_COMMIT: context.commit,
          VIEWEV_REFERENCE_DIR: context.directory,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: process.platform === 'win32',
      });

      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => context.stdout(chunk));
      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => context.stderr(chunk));
      child.once('error', (error) => {
        reject(
          new ViewevError(
            `Could not start target-ref build command ${index + 1} (${command.command}): ${error.message}`,
            ExitCode.ExecutionError,
            { cause: error },
          ),
        );
      });
      child.once('close', (code, signal) => {
        if (code === 0) {
          resolve();
          return;
        }
        reject(
          new ViewevError(
            `Target-ref build command ${index + 1} (${command.command}) failed with ${signal ?? `exit code ${String(code)}`}.`,
            ExitCode.ExecutionError,
          ),
        );
      });
    });
  }
}
