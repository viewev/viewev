import { access, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openStorybook } from '../../src/adapters/storybook/provider.js';
import { captureRequestFor } from '../../src/core/capture-settings.js';
import { discoverScenarios } from '../../src/core/discovery.js';
import { createPlaywrightCapturer } from '../../src/browser/playwright/index.js';
import { compareImages } from '../../src/comparison/compare.js';
import { parseConfig } from '../../src/config/load.js';
import { createGitWorktree } from '../../src/reference/git-worktree.js';
import { run } from '../../src/cli/program.js';
import { ExitCode } from '../../src/shared/errors.js';

const fixtureDir = new URL('../fixtures/storybook-static', import.meta.url);
const execFileAsync = promisify(execFile);
let workDir: string;

async function git(...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd: workDir });
  return stdout.trim();
}

async function viewev(args: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await run(args, {
    cwd: workDir,
    env: {},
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
  const page = path.join(workDir, 'storybook-static', 'iframe.html');
  const html = await readFile(page, 'utf8');
  await writeFile(page, html.replace(`background: ${from}`, `background: ${to}`));
  const stylesheet = path.join(workDir, 'src', 'box.css');
  const css = await readFile(stylesheet, 'utf8');
  await writeFile(stylesheet, css.replace(`background: ${from}`, `background: ${to}`));
}

beforeAll(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'viewev-reference-flow-'));
  await cp(fixtureDir, path.join(workDir, 'storybook-template'), { recursive: true });
  await cp(fixtureDir, path.join(workDir, 'storybook-static'), { recursive: true });
  await writeFile(path.join(workDir, '.gitignore'), 'storybook-static/\n');
  await mkdir(path.join(workDir, 'src'), { recursive: true });
  await writeFile(path.join(workDir, 'box.stories.js'), `import './src/box.css';\n`);
  await writeFile(path.join(workDir, 'late.stories.js'), `import './src/late.css';\n`);
  await writeFile(path.join(workDir, 'spinner.stories.js'), `import './src/spinner.css';\n`);
  await writeFile(path.join(workDir, 'tall.stories.js'), `import './src/tall.css';\n`);
  await writeFile(path.join(workDir, 'src', 'box.css'), `.box { background: #0f62fe; }\n`);
  await writeFile(path.join(workDir, 'src', 'late.css'), `.late { background: #0f62fe; }\n`);
  await writeFile(path.join(workDir, 'src', 'spinner.css'), `.spinner { color: #0f62fe; }\n`);
  await writeFile(path.join(workDir, 'src', 'tall.css'), `.tall { color: #0f62fe; }\n`);
  await writeFile(
    path.join(workDir, 'viewev.config.json'),
    JSON.stringify({
      provider: { type: 'storybook', staticDir: 'storybook-static' },
      reference: {
        baseRef: 'main',
        build: [
          {
            command: process.execPath,
            args: [
              '-e',
              `require('node:fs').cpSync('storybook-template','storybook-static',{recursive:true})`,
            ],
          },
        ],
      },
      capture: { timeoutMs: 10_000 },
    }),
  );
  await git('init', '-b', 'main');
  await git('config', 'user.email', 'viewev@example.test');
  await git('config', 'user.name', 'Viewev Test');
  await git(
    'add',
    '.gitignore',
    'storybook-template',
    'viewev.config.json',
    'box.stories.js',
    'late.stories.js',
    'spinner.stories.js',
    'tall.stories.js',
    'src',
  );
  await git('commit', '-m', 'base UI');
  await git('checkout', '-b', 'feature');
  await recolorBox('#0f62fe', '#da1e28');
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe('fresh branch comparison (real Chromium)', () => {
  it('can capture different UI from the current branch and target branch', async () => {
    const worktree = await createGitWorktree(workDir, 'main');
    const config = parseConfig({
      provider: { type: 'storybook', staticDir: 'storybook-static' },
      capture: { timeoutMs: 10_000 },
    });
    const headSource = await openStorybook({
      staticDir: path.join(workDir, 'storybook-static'),
      viewport: config.viewport,
    });
    const baseSource = await openStorybook({
      staticDir: path.join(worktree.directory, 'storybook-template'),
      viewport: config.viewport,
    });
    const session = await createPlaywrightCapturer().open({
      browser: 'chromium',
      deviceScaleFactor: 1,
      locale: 'en-US',
      timezoneId: 'UTC',
      colorScheme: 'light',
      reducedMotion: true,
    });
    try {
      const [headScenario] = await discoverScenarios(headSource.provider, {
        signal: new AbortController().signal,
      });
      const [baseScenario] = await discoverScenarios(baseSource.provider, {
        signal: new AbortController().signal,
      });
      expect(headScenario).toBeDefined();
      expect(baseScenario).toBeDefined();
      const head = await session.capture(captureRequestFor(headScenario!, config));
      const base = await session.capture(captureRequestFor(baseScenario!, config));
      expect(head.ok).toBe(true);
      expect(base.ok).toBe(true);
      if (head.ok && base.ok) {
        expect(compareImages(base.png, head.png, config.comparison)).toMatchObject({
          kind: 'mismatch',
          cause: 'pixels',
        });
      }
    } finally {
      await session.close();
      await headSource.close();
      await baseSource.close();
      await worktree.close();
    }
  });

  it('captures the target branch at runtime without writing approved baselines', async () => {
    expect(await readFile(path.join(workDir, 'storybook-static', 'iframe.html'), 'utf8')).toContain(
      '#da1e28',
    );
    const { code, stdout, stderr } = await viewev(['test', '--verbose']);

    expect(code, `${stdout}\n${stderr}`).toBe(ExitCode.VisualFailure);
    expect(stdout).toContain('Capturing 1 reference scenarios from main.');
    expect(stdout).toContain('FAIL  fixture-box--default');
    expect(stdout).toContain('Reference: main');
    expect(stdout).toContain('Impact analysis: 1 of 4 scenarios selected');
    await expect(access(path.join(workDir, '.viewev', 'baselines'))).rejects.toThrow();

    const results = JSON.parse(
      await readFile(path.join(workDir, '.viewev', 'report', 'results.json'), 'utf8'),
    ) as { summary: { regressions: number; missingBaselines: number } };
    expect(results.summary.regressions).toBeGreaterThan(0);
    expect(results.summary.missingBaselines).toBe(0);
  });

  it('accepts a project impact module when the provider needs custom mapping', async () => {
    await writeFile(
      path.join(workDir, 'impact.mjs'),
      `export default ({ scenarios, baseScenarios }) => {\n` +
        `  const ids = new Set([...scenarios, ...baseScenarios].map((scenario) => scenario.id));\n` +
        `  return { mode: 'subset', scenarios: Object.fromEntries([...ids].filter((id) => id === 'fixture-spinner--default').map((id) => [id, ['project impact rule']])) };\n` +
        `};\n`,
    );
    await writeFile(
      path.join(workDir, 'viewev.config.json'),
      JSON.stringify({
        provider: { type: 'storybook', staticDir: 'storybook-static' },
        reference: {
          baseRef: 'main',
          build: [
            {
              command: process.execPath,
              args: [
                '-e',
                `require('node:fs').cpSync('storybook-template','storybook-static',{recursive:true})`,
              ],
            },
          ],
        },
        impact: { module: './impact.mjs' },
        capture: { timeoutMs: 10_000 },
      }),
    );

    const { code, stdout, stderr } = await viewev(['test', '--verbose']);

    expect(code, `${stdout}\n${stderr}`).toBe(ExitCode.Ok);
    expect(stdout).toContain('Capturing 1 reference scenarios from main.');
    expect(stdout).toContain('pass  fixture-spinner--default');
    expect(stdout).toContain('1 of 4 scenarios selected');
  });
});
