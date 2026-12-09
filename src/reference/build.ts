import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { ReferenceCommand } from '../config/schema.js';
import { ConfigError, ExitCode, ViewevError } from '../shared/errors.js';

/** Longest a single install or build step may run unless its `timeoutMs` says otherwise. */
export const DEFAULT_BUILD_TIMEOUT_MS = 15 * 60 * 1000;

export interface ReferenceBuildContext {
  readonly directory: string;
  readonly ref: string;
  readonly commit: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** Arguments that need no quoting in cmd.exe. `%` is excluded: cmd expands it even in quotes. */
const WINDOWS_SAFE_WORD = /^[\w@+=:,./\\-]+$/;
/** Characters that cannot be passed through cmd.exe without being interpreted. */
const WINDOWS_UNSAFE_CHARACTER = /["%\r\n\0]/;

function windowsWord(word: string, what: string): string {
  if (WINDOWS_SAFE_WORD.test(word)) return word;
  if (WINDOWS_UNSAFE_CHARACTER.test(word)) {
    throw new ConfigError(
      `The ${what} "${word}" contains a double quote, a percent sign or a line break, which cannot ` +
        'be passed to a command on Windows without being interpreted by cmd.exe. Put it in a ' +
        'script file instead.',
    );
  }
  // Backslashes before the closing quote would escape it, so they are doubled.
  return `"${word.replace(/(\\+)$/, '$1$1')}"`;
}

/**
 * The single command line that runs one build step through cmd.exe, so `.cmd` shims such as npm
 * and yarn resolve. Every word is quoted (or rejected) so nothing in an argument is interpreted
 * as a shell operator. Passing one string also avoids Node's deprecation warning for combining an
 * argument array with `shell: true`.
 */
export function windowsCommandLine(command: string, args: readonly string[]): string {
  return [
    windowsWord(command, 'build command'),
    ...args.map((arg) => windowsWord(arg, 'build argument')),
  ].join(' ');
}

/** Kills a build step and everything it started, without waiting. Safe to call more than once. */
function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      // The step leads its own process group (see `detached` below), so this reaches every
      // process it started: package managers, build tools and their workers.
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // Already gone, or the platform refused; the caller still rejects the step.
  }
}

const SIGNALS = ['SIGINT', 'SIGTERM'] as const;

function formatDuration(milliseconds: number): string {
  return milliseconds < 1000 ? `${milliseconds} ms` : `${Math.round(milliseconds / 1000)} s`;
}

/** Runs project-owned install/build commands in the disposable target-ref checkout. */
export async function buildReference(
  commands: readonly ReferenceCommand[],
  context: ReferenceBuildContext,
): Promise<void> {
  for (const [index, command] of commands.entries()) {
    context.stdout(`\n[viewev] ${command.command} ${command.args.join(' ')}\n`);
    const timeoutMs = command.timeoutMs ?? DEFAULT_BUILD_TIMEOUT_MS;
    const options = {
      cwd: context.directory,
      env: {
        ...process.env,
        VIEWEV_REFERENCE_REF: context.ref,
        VIEWEV_REFERENCE_COMMIT: context.commit,
        VIEWEV_REFERENCE_DIR: context.directory,
      },
      stdio: ['ignore', 'pipe', 'pipe'] as ['ignore', 'pipe', 'pipe'],
    };

    await new Promise<void>((resolve, reject) => {
      const child =
        process.platform === 'win32'
          ? spawn(windowsCommandLine(command.command, command.args), { ...options, shell: true })
          : spawn(command.command, [...command.args], { ...options, detached: true });

      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child);
      }, timeoutMs);

      // Ctrl+C or a CI cancellation must not leave an install or build running in a checkout that
      // is about to be deleted. This runs before the checkout's own cleanup handler.
      const onSignal = (): void => killTree(child);
      for (const signal of SIGNALS) process.prependListener(signal, onSignal);
      const finish = (): void => {
        clearTimeout(timer);
        for (const signal of SIGNALS) process.removeListener(signal, onSignal);
      };

      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => context.stdout(chunk));
      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => context.stderr(chunk));
      child.once('error', (error) => {
        finish();
        reject(
          new ViewevError(
            `Could not start target-ref build command ${index + 1} (${command.command}): ${error.message}`,
            ExitCode.ExecutionError,
            { cause: error },
          ),
        );
      });
      child.once('close', (code, signal) => {
        finish();
        if (timedOut) {
          reject(
            new ViewevError(
              `Target-ref build command ${index + 1} (${command.command}) timed out after ${formatDuration(timeoutMs)} and was stopped. Raise "timeoutMs" on that build step if it needs longer.`,
              ExitCode.ExecutionError,
            ),
          );
          return;
        }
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
