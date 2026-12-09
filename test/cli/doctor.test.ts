import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/load.js';
import { checkNodeVersion, checkReference, formatDoctor } from '../../src/cli/doctor.js';
import type { DoctorCheck } from '../../src/cli/doctor.js';
import { run } from '../../src/cli/program.js';
import { ExitCode } from '../../src/shared/errors.js';

describe('checkNodeVersion', () => {
  it('accepts supported versions', () => {
    expect(checkNodeVersion('20.0.0').status).toBe('ok');
    expect(checkNodeVersion('22.11.0').status).toBe('ok');
  });

  it('rejects old versions with an explanation', () => {
    const check = checkNodeVersion('18.19.0');
    expect(check.status).toBe('fail');
    expect(check.detail).toContain('20');
  });
});

describe('formatDoctor', () => {
  const ok: DoctorCheck = { name: 'Node.js', status: 'ok', detail: '22.0.0' };
  const warn: DoctorCheck = { name: 'Baselines', status: 'warn', detail: 'none yet' };
  const fail: DoctorCheck = { name: 'Chromium', status: 'fail', detail: 'not installed' };

  it('aligns the checks and gives a verdict', () => {
    const text = formatDoctor([ok, warn]);
    expect(text).toContain('  ok    Node.js    22.0.0');
    expect(text).toContain('  warn  Baselines  none yet');
    expect(text).toContain('Ready, with warnings.');
  });

  it('counts problems', () => {
    expect(formatDoctor([ok, fail])).toContain('1 problem found.');
    expect(formatDoctor([fail, { ...fail, name: 'Storybook' }])).toContain('2 problems found.');
    expect(formatDoctor([ok])).toContain('Everything looks good.');
  });
});

describe('viewev doctor', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'viewev-doctor-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reports a missing config and stops there', async () => {
    let stdout = '';
    const code = await run(['doctor'], {
      cwd: dir,
      stdout: (text) => {
        stdout += text;
      },
      stderr: () => {},
    });

    expect(code).toBe(ExitCode.ConfigError);
    expect(stdout).toContain('FAIL  Configuration');
    expect(stdout).toContain('No config file found');
    expect(stdout).not.toContain('Chromium');
  });

  it('reports an invalid config as a configuration problem', async () => {
    await writeFile(path.join(dir, 'viewev.config.json'), JSON.stringify({ provider: {} }));
    let stdout = '';

    const code = await run(['doctor'], {
      cwd: dir,
      stdout: (text) => {
        stdout += text;
      },
      stderr: () => {},
    });

    expect(code).toBe(ExitCode.ConfigError);
    expect(stdout).toContain('1 problem found.');
  });
});

const execFileAsync = promisify(execFile);

async function git(cwd: string, ...args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd });
}

describe('checkReference', () => {
  let repo: string;
  // A PATH that contains Node.js, so a build step using "node" can be found.
  const nodeDirectory = path.dirname(process.execPath);

  beforeEach(async () => {
    repo = await mkdtemp(path.join(tmpdir(), 'viewev-doctor-ref-'));
    await git(repo, 'init', '-b', 'main');
    await git(repo, 'config', 'user.email', 'viewev@example.test');
    await git(repo, 'config', 'user.name', 'Viewev Test');
    await writeFile(path.join(repo, 'value.txt'), 'base');
    await git(repo, 'add', 'value.txt');
    await git(repo, 'commit', '-m', 'base');
  });

  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  async function checksFor(
    reference: Record<string, unknown> = {},
    env: Record<string, string | undefined> = {},
    staticDir = 'storybook-static',
  ): Promise<DoctorCheck[]> {
    await writeFile(
      path.join(repo, 'viewev.config.json'),
      JSON.stringify({
        provider: { type: 'storybook', staticDir },
        reference: { baseRef: 'main', build: [{ command: 'node', args: ['-v'] }], ...reference },
      }),
    );
    const loaded = await loadConfig({ cwd: repo });
    return checkReference(loaded, { PATH: nodeDirectory, ...env });
  }

  const named = (checks: readonly DoctorCheck[], name: string) =>
    checks.find((check) => check.name === name);

  it('passes when the ref resolves, the commands exist and the output is inside the repository', async () => {
    const checks = await checksFor();

    expect(named(checks, 'Target ref')).toMatchObject({
      status: 'ok',
      detail: expect.stringContaining('main at'),
    });
    expect(named(checks, 'Build commands')?.status).toBe('ok');
    expect(named(checks, 'Static output')?.status).toBe('ok');
    expect(checks.every((check) => check.status === 'ok')).toBe(true);
  });

  it('fails a target ref that cannot be resolved in CI', async () => {
    const checks = await checksFor({ baseRef: 'origin/missing' }, { CI: 'true' });

    expect(named(checks, 'Target ref')).toMatchObject({
      status: 'fail',
      detail: expect.stringContaining('Could not resolve comparison ref'),
    });
  });

  it('only warns about a target ref that cannot be resolved outside CI', async () => {
    const checks = await checksFor({ baseRef: 'origin/missing' });

    expect(named(checks, 'Target ref')?.status).toBe('warn');
  });

  it('checks the pull request target branch when GitHub provides one', async () => {
    const checks = await checksFor({ baseRef: 'origin/missing' }, { GITHUB_BASE_REF: 'main' });

    expect(named(checks, 'Target ref')).toMatchObject({
      status: 'ok',
      detail: expect.stringContaining('main at'),
    });
  });

  it('fails when a build command is not on PATH, without running anything', async () => {
    const checks = await checksFor({
      build: [{ command: 'viewev-no-such-tool' }, { command: 'node' }],
    });

    expect(named(checks, 'Build commands')).toMatchObject({
      status: 'fail',
      detail: 'not found on PATH: viewev-no-such-tool',
    });
  });

  it('does not look for build commands that are paths inside the checkout', async () => {
    const checks = await checksFor({ build: [{ command: './scripts/build.sh' }] });

    expect(named(checks, 'Build commands')?.status).toBe('ok');
  });

  it('fails an absolute provider.staticDir, which would make both sides read the same build', async () => {
    const checks = await checksFor({}, {}, path.join(repo, 'storybook-static'));

    expect(named(checks, 'Static output')).toMatchObject({
      status: 'fail',
      detail: expect.stringContaining('absolute path'),
    });
  });

  it('fails a provider.staticDir outside the repository', async () => {
    const checks = await checksFor({}, {}, '../outside');

    expect(named(checks, 'Static output')).toMatchObject({
      status: 'fail',
      detail: expect.stringContaining('outside the repository'),
    });
  });
});
