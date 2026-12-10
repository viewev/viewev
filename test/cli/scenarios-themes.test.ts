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
  dir = await mkdtemp(path.join(tmpdir(), 'viewev-themes-'));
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

const plain = { provider: { type: 'storybook', staticDir: fixtureDir } };
const themed = {
  ...plain,
  themes: { values: ['light', 'dark'], apply: { storybookGlobal: 'theme' } },
};

describe('scenarios list with themes', () => {
  it('lists every story once per theme', async () => {
    const { code, stdout } = await runCli(['scenarios', 'list'], themed);

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('fixture-box--default@light');
    expect(stdout).toContain('fixture-box--default@dark');
    expect(stdout).toContain('8 of 8 scenarios selected');
  });

  it('applies --theme', async () => {
    const { code, stdout } = await runCli(['scenarios', 'list', '--theme', 'dark'], themed);

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('fixture-box--default@dark');
    expect(stdout).not.toContain('@light');
    expect(stdout).toContain('4 of 8 scenarios selected');
  });

  it('combines --theme with --filter', async () => {
    const { stdout } = await runCli(
      ['scenarios', 'list', '--theme', 'light', '--filter', 'fixture-box--*'],
      themed,
    );

    expect(stdout).toContain('fixture-box--default@light');
    expect(stdout).toContain('1 of 8 scenarios selected');
  });

  it('rejects a theme that is not configured and names the configured ones', async () => {
    const { code, stderr } = await runCli(['scenarios', 'list', '--theme', 'nope'], themed);

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('Unknown theme "nope"');
    expect(stderr).toContain('light, dark');
  });

  it('rejects --theme when the config has no themes', async () => {
    const { code, stderr } = await runCli(['scenarios', 'list', '--theme', 'dark'], plain);

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('needs a "themes" option');
  });
});
