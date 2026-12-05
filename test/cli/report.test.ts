import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ExitCode } from '../../src/shared/errors.js';
import { run } from '../../src/cli/program.js';
import { writeReport } from '../../src/reporting/report.js';
import { scenarioFor } from '../helpers/fakes.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'viewev-report-cli-'));
  await writeFile(
    path.join(dir, 'viewev.config.json'),
    JSON.stringify({ provider: { type: 'storybook', url: 'http://localhost:6006' } }),
  );
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function viewev(...args: string[]) {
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

const reportDir = () => path.join(dir, '.viewev', 'report');

describe('viewev report', () => {
  it('renders the report again from the last results', async () => {
    await writeReport(reportDir(), {
      startedAt: '2026-12-05T10:00:00.000Z',
      durationMs: 1,
      scenarios: [
        {
          scenario: scenarioFor('a--one'),
          outcome: {
            status: 'missing-baseline',
            artifacts: { actual: 'artifacts/a--one.actual.png' },
          },
          durationMs: 1,
        },
      ],
      obsolete: [],
    });
    await rm(path.join(reportDir(), 'index.html'));

    const { code, stdout } = await viewev('report');

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('Report written to');
    expect(await readFile(path.join(reportDir(), 'index.html'), 'utf8')).toContain('a--one');
  });

  it('explains what to do when there are no results', async () => {
    const { code, stderr } = await viewev('report');

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('Run "viewev test" first');
  });

  it('rejects a results file that is damaged or from something else', async () => {
    await writeReport(reportDir(), {
      startedAt: '2026-12-05T10:00:00.000Z',
      durationMs: 1,
      scenarios: [],
      obsolete: [],
    });
    await writeFile(path.join(reportDir(), 'results.json'), JSON.stringify({ hello: 'world' }));

    const { code, stderr } = await viewev('report');

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('not a Viewev results file');

    await writeFile(path.join(reportDir(), 'results.json'), '{ nope');
    expect((await viewev('report')).stderr).toContain('not valid JSON');
  });

  it('re-renders a downloaded report into a publish directory without loading project config', async () => {
    const input = path.join(dir, 'downloaded-report');
    const output = path.join(dir, 'pages', 'pr', '18');
    await writeReport(input, {
      startedAt: '2026-12-05T10:00:00.000Z',
      durationMs: 1,
      scenarios: [
        {
          scenario: scenarioFor('a--one'),
          outcome: {
            status: 'missing-baseline',
            artifacts: { actual: 'artifacts/a--one.actual.png' },
          },
          durationMs: 1,
        },
      ],
      obsolete: [],
    });
    const image = path.join(input, 'artifacts', 'a--one.actual.png');
    await mkdir(path.dirname(image), { recursive: true });
    await writeFile(image, new Uint8Array([1, 2, 3]));

    const { code, stdout } = await viewev('report', '--from', input, '--to', output);

    expect(code).toBe(ExitCode.Ok);
    expect(stdout).toContain('Report written to');
    expect(await readFile(path.join(output, 'index.html'), 'utf8')).toContain('a--one');
    expect(
      new Uint8Array(await readFile(path.join(output, 'artifacts', 'a--one.actual.png'))),
    ).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('requires both source and destination for a relocated report', async () => {
    const { code, stderr } = await viewev('report', '--from', 'somewhere');

    expect(code).toBe(ExitCode.ConfigError);
    expect(stderr).toContain('Use both --from and --to');
  });

  it('writes a GitHub summary with the hosted report URL when requested', async () => {
    const input = path.join(dir, 'downloaded-report');
    const output = path.join(dir, 'pages', 'pr', '18');
    const summaryFile = path.join(dir, 'nested', 'comment.md');
    await writeReport(input, {
      startedAt: '2026-12-05T10:00:00.000Z',
      durationMs: 1,
      scenarios: [
        {
          scenario: scenarioFor('a--one'),
          outcome: {
            status: 'missing-baseline',
            artifacts: { actual: 'artifacts/a--one.actual.png' },
          },
          durationMs: 1,
        },
      ],
      obsolete: [],
    });
    const image = path.join(input, 'artifacts', 'a--one.actual.png');
    await mkdir(path.dirname(image), { recursive: true });
    await writeFile(image, new Uint8Array([1, 2, 3]));

    const { code } = await viewev(
      'report',
      '--from',
      input,
      '--to',
      output,
      '--url',
      'https://example.github.io/repo/pr/18/',
      '--github-summary',
      summaryFile,
    );

    expect(code).toBe(ExitCode.Ok);
    const summary = await readFile(summaryFile, 'utf8');
    expect(summary).toContain('**[Open visual report](https://example.github.io/repo/pr/18/)**');
    expect(summary).toContain('`a--one`');
  });

  it('rejects --url without --github-summary or with a non-HTTP URL', async () => {
    const missingSummary = await viewev('report', '--url', 'https://example.github.io/repo/pr/18/');
    expect(missingSummary.code).toBe(ExitCode.ConfigError);
    expect(missingSummary.stderr).toContain('Use --url together with --github-summary');

    const badUrl = await viewev(
      'report',
      '--url',
      'javascript:alert(1)',
      '--github-summary',
      'comment.md',
    );
    expect(badUrl.code).toBe(ExitCode.ConfigError);
    expect(badUrl.stderr).toContain('--url must be an http:// or https:// URL');
  });
});
