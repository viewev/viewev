import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../src/cli/program.js';
import { ExitCode } from '../../src/shared/errors.js';

const runFile = promisify(execFile);
const fixtureDir = new URL('../fixtures/storybook-static', import.meta.url);

let workDir: string;

async function git(...args: string[]): Promise<void> {
  await runFile(
    'git',
    [
      '-c',
      'user.name=Viewev test',
      '-c',
      'user.email=viewev-test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: workDir },
  );
}

async function viewev(args: string[], env?: Record<string, string>) {
  let stdout = '';
  let stderr = '';
  const code = await run(args, {
    cwd: workDir,
    env,
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });
  return { code, stdout, stderr };
}

beforeAll(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'viewev-git-baseline-flow-'));
  await cp(fixtureDir, path.join(workDir, 'storybook-static'), { recursive: true });
  await writeFile(
    path.join(workDir, 'viewev.config.json'),
    JSON.stringify({ provider: { type: 'storybook', staticDir: 'storybook-static' } }),
  );
  await git('init', '-b', 'main');

  const created = await viewev(['baseline', 'create']);
  expect(created.code, created.stderr).toBe(ExitCode.Ok);
  await git('add', '-A');
  await git('commit', '-m', 'approved baseline');
  await git('checkout', '-b', 'feature');

  const page = path.join(workDir, 'storybook-static', 'iframe.html');
  const html = await readFile(page, 'utf8');
  await writeFile(page, html.replace(/(\.box\s*\{[^}]*?background:\s*)#0f62fe/, '$1#da1e28'));
  await rm(path.join(workDir, '.viewev', 'baselines'), { recursive: true, force: true });
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe('legacy Git image-baseline mode (real Chromium)', () => {
  it('can explicitly read approved screenshots from a Git ref in pull-request CI', async () => {
    const result = await viewev(['test', '--base-ref', 'origin/main'], { GITHUB_BASE_REF: 'main' });

    expect(result.code, `${result.stderr}\n${result.stdout}`).toBe(ExitCode.VisualFailure);
    expect(result.stdout).toContain('FAIL  fixture-box--default');
    expect(result.stdout).toContain('origin/main:.viewev/baselines');
    expect(result.stdout).toContain('0 missing baselines');
  });
});
