import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { run } from '../../src/cli/program.js';
import { ExitCode } from '../../src/shared/errors.js';

const fixtureDir = fileURLToPath(new URL('../fixtures/storybook-static', import.meta.url));

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'viewev-scenarios-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function runCli(args: string[], config: object) {
  await writeFile(path.join(dir, 'viewev.config.json'), JSON.stringify(config));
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

const config = { provider: { type: 'storybook', staticDir: fixtureDir } };

describe('scenarios list', () => {
  it('lists capturable scenarios', async () => {
    const { code, stdout } = await runCli(['scenarios', 'list'], config);

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('fixture-box--default');
    expect(stdout).toContain('fixture-tall--default');
    expect(stdout).not.toContain('fixture-box--docs');
    expect(stdout).not.toContain('fixture-skipped--default');
    expect(stdout).toContain('4 of 4 scenarios selected');
  });

  it('applies --filter', async () => {
    const { stdout } = await runCli(['scenarios', 'list', '--filter', 'fixture-box--*'], config);

    expect(stdout).toContain('fixture-box--default');
    expect(stdout).not.toContain('fixture-tall--default');
    expect(stdout).toContain('1 of 4 scenarios selected');
  });

  it('applies include and exclude from the config', async () => {
    const { stdout } = await runCli(['scenarios', 'list'], {
      ...config,
      include: ['fixture-*'],
      exclude: ['*-spinner--*', 'fixture-tall--default'],
    });

    expect(stdout).toContain('2 of 4 scenarios selected');
    expect(stdout).not.toContain('fixture-spinner--default');
  });

  it('exits with a configuration error when the build directory is missing', async () => {
    const { code, stderr } = await runCli(['scenarios', 'list'], {
      provider: { type: 'storybook', staticDir: path.join(dir, 'missing') },
    });

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('No built Storybook found');
  });
});
