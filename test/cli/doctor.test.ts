import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkNodeVersion, formatDoctor } from '../../src/cli/doctor.js';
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
