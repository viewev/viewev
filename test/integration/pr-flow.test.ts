import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../src/cli/program.js';
import { ExitCode } from '../../src/shared/errors.js';

const fixtureDir = fileURLToPath(new URL('../fixtures/storybook-static', import.meta.url));

let workDir: string;
let page: string;

async function viewev(args: string[], env: Record<string, string> = {}) {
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

async function recolorBox(from: string, to: string): Promise<void> {
  const html = await readFile(page, 'utf8');
  const pattern = new RegExp(`(\\.box\\s*\\{[^}]*?background:\\s*)${from}`);
  await writeFile(page, html.replace(pattern, `$1${to}`));
}

beforeAll(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'viewev-pr-'));
  await cp(fixtureDir, path.join(workDir, 'storybook-static'), { recursive: true });
  page = path.join(workDir, 'storybook-static', 'iframe.html');
  await writeFile(
    path.join(workDir, 'viewev.config.json'),
    JSON.stringify({
      provider: { type: 'storybook', staticDir: 'storybook-static' },
      capture: { timeoutMs: 10_000 },
    }),
  );
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

// Simulates a pull request: "approved" is the target branch, the working tree is the PR.
describe('pull request flow (real Chromium)', () => {
  it('starts from approved baselines, like the target branch', async () => {
    expect((await viewev(['baseline', 'create'])).code).toBe(ExitCode.Ok);
    await cp(path.join(workDir, '.viewev', 'baselines'), path.join(workDir, 'approved'), {
      recursive: true,
    });

    const { code } = await viewev(['test', '--baseline-dir', 'approved']);
    expect(code).toBe(ExitCode.Ok);
  });

  it('fails a visual change that the pull request does not propose baselines for', async () => {
    await recolorBox('#0f62fe', '#da1e28');

    const { code, stdout } = await viewev(['test', '--baseline-dir', 'approved']);

    expect(code).toBe(ExitCode.VisualFailure);
    expect(stdout).toContain('FAIL  fixture-box--default');
  });

  it('reports the same change as "changed", not failing, once baselines are proposed', async () => {
    expect((await viewev(['baseline', 'update', '--all'])).code).toBe(ExitCode.Ok);
    const summaryFile = path.join(workDir, 'summary.md');

    const { code, stdout } = await viewev(
      ['test', '--baseline-dir', 'approved', '--proposed-dir', '.viewev/baselines'],
      { GITHUB_STEP_SUMMARY: summaryFile },
    );

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('CHG   fixture-box--default');
    expect(stdout).toContain('CHG   fixture-late--default');
    expect(stdout).toContain('2 changed by this change');
    expect(stdout).not.toContain('FAIL');

    const html = await readFile(path.join(workDir, '.viewev', 'report', 'index.html'), 'utf8');
    expect(html).toContain('Changed in this PR (2)');

    const summary = await readFile(summaryFile, 'utf8');
    expect(summary).toContain('Viewev visual tests');
    expect(summary).toContain('Visual changes need review');
    expect(summary).toContain('`fixture-box--default`');
  });

  it('does not accept a proposal that the screenshots do not match', async () => {
    await recolorBox('#da1e28', '#198038');

    const { code, stdout } = await viewev([
      'test',
      '--baseline-dir',
      'approved',
      '--proposed-dir',
      '.viewev/baselines',
    ]);

    expect(code).toBe(ExitCode.VisualFailure);
    expect(stdout).toContain('FAIL  fixture-box--default');
  });
});
