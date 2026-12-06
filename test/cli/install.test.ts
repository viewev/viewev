import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { installBrowser, playwrightInstallerPath } from '../../src/browser/playwright/index.js';
import type { InstallerRunner } from '../../src/browser/playwright/index.js';
import { run } from '../../src/cli/program.js';
import { ExitCode, ViewevError } from '../../src/shared/errors.js';

function recordingRunner(code: number): { run: InstallerRunner; calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    run: async (command, args) => {
      calls.push([command, ...args]);
      return code;
    },
  };
}

describe('playwrightInstallerPath', () => {
  it('finds the command line of the pinned playwright-core', () => {
    const installer = playwrightInstallerPath();

    expect(path.isAbsolute(installer)).toBe(true);
    expect(existsSync(installer)).toBe(true);
    expect(installer).toContain('playwright-core');
  });
});

describe('installBrowser', () => {
  it('installs chromium with the bundled installer', async () => {
    const recorder = recordingRunner(0);

    await installBrowser({ stdout: () => {}, stderr: () => {}, run: recorder.run });

    expect(recorder.calls).toEqual([
      [process.execPath, playwrightInstallerPath(), 'install', 'chromium'],
    ]);
  });

  it('passes --with-deps through', async () => {
    const recorder = recordingRunner(0);

    await installBrowser({
      withDeps: true,
      stdout: () => {},
      stderr: () => {},
      run: recorder.run,
    });

    expect(recorder.calls[0]).toEqual([
      process.execPath,
      playwrightInstallerPath(),
      'install',
      '--with-deps',
      'chromium',
    ]);
  });

  it('forwards the installer output', async () => {
    let stdout = '';
    let stderr = '';

    await installBrowser({
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
      run: async (_command, _args, output) => {
        output.stdout('downloading\n');
        output.stderr('warning\n');
        return 0;
      },
    });

    expect(stdout).toBe('downloading\n');
    expect(stderr).toBe('warning\n');
  });

  it('fails with an execution error when the installer exits non-zero', async () => {
    const recorder = recordingRunner(3);

    const failure = await installBrowser({
      stdout: () => {},
      stderr: () => {},
      run: recorder.run,
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ViewevError);
    expect((failure as ViewevError).exitCode).toBe(ExitCode.ExecutionError);
    expect((failure as ViewevError).message).toContain('exited with code 3');
  });

  it('fails with an execution error when the installer cannot start', async () => {
    const failure = await installBrowser({
      stdout: () => {},
      stderr: () => {},
      run: async () => {
        throw new Error('spawn failed');
      },
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ViewevError);
    expect((failure as ViewevError).message).toContain('spawn failed');
  });
});

describe('viewev install', () => {
  it('is registered and documents --with-deps', async () => {
    let stdout = '';

    const code = await run(['install', '--help'], {
      cwd: process.cwd(),
      stdout: (text) => {
        stdout += text;
      },
      stderr: () => {},
    });

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('--with-deps');
  });
});
