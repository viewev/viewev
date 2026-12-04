import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from '../../src/cli/program.js';
import { ExitCode } from '../../src/shared/errors.js';

const fixtureDir = fileURLToPath(new URL('../fixtures/storybook-static', import.meta.url));

let workDir: string;
let siteDir: string;
const key = `${process.platform}-chromium`;

async function viewev(...args: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await run(args, {
    cwd: workDir,
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });
  return { code, stdout, stderr };
}

const baselineFiles = async () =>
  (await readdir(path.join(workDir, '.viewev', 'baselines', key))).filter((n) =>
    n.endsWith('.png'),
  );

beforeAll(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'viewev-workflow-'));
  siteDir = path.join(workDir, 'storybook-static');
  await cp(fixtureDir, siteDir, { recursive: true });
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

// The steps build on each other, like a real project history.
describe('baseline workflow (real Chromium)', () => {
  it('reports every scenario as missing before any baseline exists, without creating any', async () => {
    const { code, stdout } = await viewev('test');

    expect(code).toBe(ExitCode.VisualFailure);
    expect(stdout).toContain('4 missing baselines');
    expect(stdout).toContain('viewev baseline create');
    await expect(readdir(path.join(workDir, '.viewev', 'baselines'))).rejects.toThrow();
  });

  it('creates the baselines explicitly', async () => {
    const { code, stdout } = await viewev('baseline', 'create');

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('Created 4');
    expect(await baselineFiles()).toHaveLength(4);
  });

  it('passes when nothing changed', async () => {
    const { code, stdout } = await viewev('test');

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('4 scenarios: 4 passed, 0 regressions, 0 missing baselines, 0 errors');
  });

  it('does not overwrite baselines on a second create', async () => {
    const { code, stdout } = await viewev('baseline', 'create');

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('Created 0, updated 0');
  });

  it('detects a visual change, never approving it silently', async () => {
    const page = path.join(siteDir, 'iframe.html');
    await writeFile(
      page,
      (await readFile(page, 'utf8')).replace(
        /(\.box\s*\{[^}]*?background:\s*)#0f62fe/,
        '$1#da1e28',
      ),
    );

    const { code, stdout } = await viewev('test');

    expect(code).toBe(ExitCode.VisualFailure);
    expect(stdout).toContain('FAIL  fixture-box--default');
    expect(stdout).toContain('FAIL  fixture-late--default');

    const results = JSON.parse(
      await readFile(path.join(workDir, '.viewev', 'report', 'results.json'), 'utf8'),
    );
    expect(results.summary.regressions).toBe(2);
    const artifacts = await readdir(path.join(workDir, '.viewev', 'report', 'artifacts'));
    expect(artifacts).toContain('fixture-box--default.diff.png');
    expect(artifacts).toContain('fixture-box--default.expected.png');
    expect(artifacts).toContain('fixture-box--default.actual.png');

    const html = await readFile(path.join(workDir, '.viewev', 'report', 'index.html'), 'utf8');
    expect(html).toContain('fixture-box--default');
    expect(html).toContain('src="artifacts/fixture-box--default.diff.png"');
    expect(html).toContain('Regression (2)');

    // Running the test again must not have changed what is approved.
    expect((await viewev('test')).code).toBe(ExitCode.VisualFailure);
  });

  it('requires an explicit scope for baseline update', async () => {
    const { code, stderr } = await viewev('baseline', 'update');

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('--filter');
  });

  it('updates only the selected baselines', async () => {
    const update = await viewev('baseline', 'update', '--filter', 'fixture-box--*');
    expect(update.code).toBe(ExitCode.Ok);
    expect(update.stdout).toContain('updated    fixture-box--default');

    const { code, stdout } = await viewev('test');
    expect(code).toBe(ExitCode.VisualFailure);
    expect(stdout).not.toContain('FAIL  fixture-box--default');
    expect(stdout).toContain('FAIL  fixture-late--default');
  });

  it('updates everything with --all and then passes', async () => {
    expect((await viewev('baseline', 'update', '--all')).code).toBe(ExitCode.Ok);
    expect((await viewev('test')).code).toBe(ExitCode.Ok);
  });

  it('fails on a baseline whose scenario was removed, and prunes it on request', async () => {
    const index = path.join(siteDir, 'index.json');
    const entries = JSON.parse(await readFile(index, 'utf8'));
    delete entries.entries['fixture-spinner--default'];
    await writeFile(index, JSON.stringify(entries));

    const failing = await viewev('test');
    expect(failing.code).toBe(ExitCode.VisualFailure);
    expect(failing.stdout).toContain('obsolete baseline');
    expect(failing.stdout).toContain('fixture-spinner--default');

    const dryRun = await viewev('baseline', 'prune');
    expect(dryRun.code).toBe(ExitCode.Ok);
    expect(dryRun.stdout).toContain('Nothing was deleted');
    expect(await baselineFiles()).toHaveLength(4);

    const prune = await viewev('baseline', 'prune', '--yes');
    expect(prune.stdout).toContain('Removed 1 obsolete baseline');
    expect(await baselineFiles()).toHaveLength(3);

    expect((await viewev('test')).code).toBe(ExitCode.Ok);
  });

  it('can run a subset without making other baselines obsolete', async () => {
    const { code, stdout } = await viewev('test', '--filter', 'fixture-box--*');

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('1 scenario: 1 passed');
    expect(stdout).not.toContain('obsolete');
  });

  it('reports a healthy setup with doctor', async () => {
    const { code, stdout } = await viewev('doctor');

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toMatch(/ok\s+Chromium\s+Chromium \d+/);
    expect(stdout).toMatch(/ok\s+Storybook\s+3 scenarios discovered/);
    expect(stdout).toMatch(/ok\s+Baselines\s+3 in/);
    expect(stdout).toContain('Everything looks good.');
  });
});
