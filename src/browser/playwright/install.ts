import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ExitCode, ViewevError } from '../../shared/errors.js';

/**
 * Starts a process and resolves with its exit code. Output is passed on as it arrives. Injectable
 * so tests do not download a browser.
 */
export type InstallerRunner = (
  command: string,
  args: readonly string[],
  output: { readonly stdout: (text: string) => void; readonly stderr: (text: string) => void },
) => Promise<number>;

export const spawnInstaller: InstallerRunner = (command, args, output) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk: Buffer) => output.stdout(chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => output.stderr(chunk.toString('utf8')));
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? 1));
  });

/**
 * Path of the command line that ships with the pinned playwright-core. It is found through the
 * package's `bin` entry, which is its documented interface; the file itself is not an export.
 */
export function playwrightInstallerPath(): string {
  const manifestPath = createRequire(import.meta.url).resolve('playwright-core/package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    bin?: string | Record<string, string>;
  };
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.['playwright-core'];
  if (bin === undefined) {
    throw new ViewevError(
      'Could not find the Playwright installer: the playwright-core package has no "bin" entry.',
      ExitCode.ExecutionError,
    );
  }
  return path.resolve(path.dirname(manifestPath), bin);
}

export interface InstallBrowserOptions {
  /** Also install the operating system packages Chromium needs (Linux only). */
  readonly withDeps?: boolean;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly run?: InstallerRunner;
}

/**
 * Installs the Chromium build that matches the playwright-core version Viewev ships with, so a
 * project never has to keep a separate Playwright version in step with Viewev.
 */
export async function installBrowser(options: InstallBrowserOptions): Promise<void> {
  const run = options.run ?? spawnInstaller;
  const args = [
    playwrightInstallerPath(),
    'install',
    ...(options.withDeps === true ? ['--with-deps'] : []),
    'chromium',
  ];

  let code: number;
  try {
    code = await run(process.execPath, args, {
      stdout: options.stdout,
      stderr: options.stderr,
    });
  } catch (error) {
    throw new ViewevError(
      `Could not start the Chromium installer: ${error instanceof Error ? error.message : String(error)}`,
      ExitCode.ExecutionError,
      { cause: error },
    );
  }
  if (code !== 0) {
    throw new ViewevError(
      `The Chromium installer exited with code ${code}.`,
      ExitCode.ExecutionError,
    );
  }
}
