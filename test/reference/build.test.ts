import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildReference, windowsCommandLine } from '../../src/reference/build.js';
import { ConfigError } from '../../src/shared/errors.js';

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'viewev-build-test-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function script(name: string, source: string): Promise<string> {
  const file = path.join(directory, name);
  await writeFile(file, source);
  return file;
}

function contextFor() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    context: {
      directory,
      ref: 'origin/main',
      commit: 'abc123',
      stdout: (text: string) => void stdout.push(text),
      stderr: (text: string) => void stderr.push(text),
    },
  };
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntil(condition: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('buildReference', () => {
  it('runs the steps in the checkout with the reference environment', async () => {
    const file = await script(
      'env.js',
      "console.log([process.env.VIEWEV_REFERENCE_REF, process.env.VIEWEV_REFERENCE_COMMIT].join(','));",
    );
    const { context, stdout } = contextFor();

    await buildReference([{ command: process.execPath, args: [file] }], context);

    expect(stdout.join('')).toContain('origin/main,abc123');
  });

  it('fails with the exit code of a step that fails, and runs no later step', async () => {
    const fail = await script('fail.js', 'process.exit(3);');
    const later = await script('later.js', "console.log('later step ran');");
    const { context, stdout } = contextFor();

    await expect(
      buildReference(
        [
          { command: process.execPath, args: [fail] },
          { command: process.execPath, args: [later] },
        ],
        context,
      ),
    ).rejects.toThrow(/command 1 .* failed with exit code 3/);
    expect(stdout.join('')).not.toContain('later step ran');
  });

  it('reports a command that cannot be started', async () => {
    const { context } = contextFor();

    await expect(
      buildReference([{ command: 'viewev-no-such-command', args: [] }], context),
    ).rejects.toThrow(/Could not start|failed with/);
  });

  it('stops a step that runs longer than its timeout', async () => {
    const hang = await script('hang.js', 'setInterval(() => {}, 1000);');
    const { context } = contextFor();
    const started = Date.now();

    await expect(
      buildReference([{ command: process.execPath, args: [hang], timeoutMs: 300 }], context),
    ).rejects.toThrow(/timed out after 300 ms/);
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it(
    'stops everything a timed-out step started, not just the step itself',
    { timeout: 20_000 },
    async () => {
      const tree = await script(
        'tree.js',
        `const { spawn } = require('node:child_process');
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
console.log('child:' + child.pid);
setInterval(() => {}, 1000);`,
      );
      const { context, stdout } = contextFor();

      await expect(
        buildReference([{ command: process.execPath, args: [tree], timeoutMs: 2000 }], context),
      ).rejects.toThrow(/timed out/);

      const pid = Number(/child:(\d+)/.exec(stdout.join(''))?.[1]);
      expect(pid).toBeGreaterThan(0);
      await waitUntil(() => !isRunning(pid), 5000);
      expect(isRunning(pid)).toBe(false);
    },
  );
});

describe('windowsCommandLine', () => {
  it('leaves plain words as they are', () => {
    expect(windowsCommandLine('yarn', ['install', '--immutable'])).toBe('yarn install --immutable');
    expect(windowsCommandLine('node', ['C:\\work\\build.js'])).toBe('node C:\\work\\build.js');
  });

  it('quotes words with spaces or shell operators so they are not interpreted', () => {
    expect(windowsCommandLine('node', ['C:\\My Dir\\a.js'])).toBe('node "C:\\My Dir\\a.js"');
    expect(windowsCommandLine('node', ['a&b', 'c|d', 'e>f'])).toBe('node "a&b" "c|d" "e>f"');
  });

  it('doubles trailing backslashes so they cannot escape the closing quote', () => {
    expect(windowsCommandLine('node', ['C:\\My Dir\\'])).toBe('node "C:\\My Dir\\\\"');
  });

  it('rejects words that cmd.exe would interpret even inside quotes', () => {
    expect(() => windowsCommandLine('node', ['say "hi"'])).toThrow(ConfigError);
    expect(() => windowsCommandLine('node', ['%PATH%'])).toThrow(/cmd\.exe/);
    expect(() => windowsCommandLine('node', ['a\nb'])).toThrow(ConfigError);
  });
});
