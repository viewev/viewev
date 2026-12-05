import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { run } from '../../src/cli/program.js';
import { ExitCode } from '../../src/shared/errors.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'viewev-cli-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function runCli(args: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await run(args, {
    cwd: dir,
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });
  return { code, stdout, stderr };
}

describe('cli', () => {
  it('prints help and exits 0', async () => {
    const { code, stdout } = await runCli(['--help']);
    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('Visual evaluation for the web');
    expect(stdout).toContain('config');
  });

  it('prints the version and exits 0', async () => {
    const { code, stdout } = await runCli(['--version']);
    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toMatch(/\d+\.\d+\.\d+/);
  });

  it('treats unknown commands as usage errors', async () => {
    const { code, stderr } = await runCli(['frobnicate']);
    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('frobnicate');
  });

  it('requires one approved baseline source', async () => {
    const { code, stderr } = await runCli([
      'test',
      '--baseline-dir',
      'approved',
      '--base-ref',
      'origin/main',
    ]);

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('Use either --baseline-dir or --base-ref');
  });

  it('config check succeeds for a valid config', async () => {
    await writeFile(
      path.join(dir, 'viewev.config.json'),
      JSON.stringify({ provider: { type: 'storybook', url: 'http://localhost:6006' } }),
    );

    const { code, stdout } = await runCli(['config', 'check']);

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('Config OK');
    expect(stdout).toContain('http://localhost:6006');
  });

  it('config check reports problems and exits 3', async () => {
    await writeFile(path.join(dir, 'viewev.config.json'), JSON.stringify({ provider: {} }));

    const { code, stderr } = await runCli(['config', 'check']);

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('error: Invalid config');
  });

  it('config check reports a missing config file and exits 3', async () => {
    const { code, stderr } = await runCli(['config', 'check']);

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('No config file found');
  });

  it('config check accepts --config', async () => {
    await writeFile(
      path.join(dir, 'other.json'),
      JSON.stringify({ provider: { type: 'storybook', staticDir: 'sb' } }),
    );

    const { code, stdout } = await runCli(['--config', 'other.json', 'config', 'check']);

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('other.json');
  });
});
