import { describe, expect, it } from 'vitest';
import { compareImages } from '../../src/comparison/compare.js';
import { comparisonOptionsFor, runTest } from '../../src/core/test-run.js';
import type { ScenarioResult } from '../../src/core/result.js';
import type { ScenarioId } from '../../src/scenarios/model.js';
import {
  baselineOf,
  fakeSession,
  memoryArtifacts,
  memoryStore,
  scenarioFor,
  testConfig,
  testEnvironment,
} from '../helpers/fakes.js';
import { BLUE, RED, makePng } from '../helpers/png.js';

const ids = (list: readonly string[]) => list as unknown as ScenarioId[];
const outcomeOf = (results: readonly ScenarioResult[], id: string) =>
  results.find((r) => r.scenario.id === id)?.outcome;

function setup(options: {
  scenarios: string[];
  baselines?: Record<string, Uint8Array>;
  shots: Record<string, Parameters<typeof fakeSession>[0][string]>;
  config?: Record<string, unknown>;
  baselineEnvironment?: ReturnType<typeof testEnvironment>;
  sessionEnvironment?: ReturnType<typeof testEnvironment>;
  clipped?: string[];
}) {
  const scenarios = options.scenarios.map((id) => scenarioFor(id));
  const store = memoryStore(
    Object.fromEntries(
      Object.entries(options.baselines ?? {}).map(([id, png]) => [
        id,
        baselineOf(scenarioFor(id), png, options.baselineEnvironment),
      ]),
    ),
  );
  const session = fakeSession(options.shots, options.sessionEnvironment, options.clipped);
  const artifacts = memoryArtifacts();
  const config = testConfig(options.config);
  const run = () =>
    runTest(
      { session, store, compare: compareImages, artifacts },
      { config, scenarios, discoveredIds: ids(options.scenarios) },
    );
  return { run, store, session, artifacts, scenarios };
}

describe('runTest', () => {
  it('passes when the screenshot matches the baseline', async () => {
    const png = makePng(4, 4, BLUE);
    const { run, artifacts } = setup({
      scenarios: ['a--one'],
      baselines: { 'a--one': png },
      shots: { 'a--one': makePng(4, 4, BLUE) },
    });

    const result = await run();

    expect(outcomeOf(result.scenarios, 'a--one')).toMatchObject({ status: 'passed' });
    expect(artifacts.written).toEqual([]);
    expect(result.obsolete).toEqual([]);
  });

  it('reports a pixel regression with expected, actual and diff images', async () => {
    const { run, artifacts } = setup({
      scenarios: ['a--one'],
      baselines: { 'a--one': makePng(4, 4, BLUE) },
      shots: { 'a--one': makePng(4, 4, BLUE, (set) => set(0, 0, RED)) },
    });

    const result = await run();

    expect(outcomeOf(result.scenarios, 'a--one')).toMatchObject({
      status: 'regression',
      cause: 'pixels',
      stats: { diffPixels: 1 },
      artifacts: {
        expected: 'artifacts/a--one.expected.png',
        actual: 'artifacts/a--one.actual.png',
        diff: 'artifacts/a--one.diff.png',
      },
    });
    expect(artifacts.written.map((w) => w.kind).sort()).toEqual(['actual', 'diff', 'expected']);
  });

  it('reports a dimension change as a regression', async () => {
    const { run } = setup({
      scenarios: ['a--one'],
      baselines: { 'a--one': makePng(4, 4, BLUE) },
      shots: { 'a--one': makePng(4, 5, BLUE) },
    });

    expect(outcomeOf((await run()).scenarios, 'a--one')).toMatchObject({
      status: 'regression',
      cause: 'dimensions',
      expected: { width: 4, height: 4 },
      actual: { width: 4, height: 5 },
    });
  });

  it('reports a missing baseline and keeps the actual screenshot', async () => {
    const { run, artifacts, store } = setup({
      scenarios: ['a--one'],
      shots: { 'a--one': makePng(4, 4, BLUE) },
    });

    const result = await run();

    expect(outcomeOf(result.scenarios, 'a--one')).toMatchObject({
      status: 'missing-baseline',
      artifacts: { actual: 'artifacts/a--one.actual.png' },
    });
    expect(artifacts.written).toEqual([{ id: 'a--one', kind: 'actual' }]);
    // A test run must never create or change baselines.
    expect(store.contents.size).toBe(0);
  });

  it('reports a capture failure as an error with its phase', async () => {
    const { run } = setup({
      scenarios: ['a--one'],
      baselines: { 'a--one': makePng(4, 4, BLUE) },
      shots: { 'a--one': { phase: 'ready', message: 'Timeout 5000ms exceeded.' } },
    });

    expect(outcomeOf((await run()).scenarios, 'a--one')).toEqual({
      status: 'error',
      error: { phase: 'ready', message: 'Timeout 5000ms exceeded.' },
    });
  });

  it('reports an unreadable baseline as an error without failing other scenarios', async () => {
    const png = makePng(4, 4, BLUE);
    const { run, store } = setup({
      scenarios: ['a--one', 'b--two'],
      baselines: { 'a--one': png, 'b--two': png },
      shots: { 'a--one': png, 'b--two': png },
    });
    store.unreadable.add('a--one');

    const result = await run();

    expect(outcomeOf(result.scenarios, 'a--one')).toMatchObject({
      status: 'error',
      error: { phase: 'baseline' },
    });
    expect(outcomeOf(result.scenarios, 'b--two')).toMatchObject({ status: 'passed' });
  });

  it('lists baselines without a scenario as obsolete, but not filtered-out scenarios', async () => {
    const png = makePng(4, 4, BLUE);
    const session = fakeSession({ 'a--one': png });
    const store = memoryStore({
      'a--one': baselineOf(scenarioFor('a--one'), png),
      'b--filtered': baselineOf(scenarioFor('b--filtered'), png),
      'c--deleted': baselineOf(scenarioFor('c--deleted'), png),
    });

    const result = await runTest(
      { session, store, compare: compareImages, artifacts: memoryArtifacts() },
      {
        config: testConfig(),
        scenarios: [scenarioFor('a--one')],
        // b--filtered still exists as a scenario; the user only filtered this run to a--one.
        discoveredIds: ids(['a--one', 'b--filtered']),
      },
    );

    expect(result.obsolete).toEqual(['c--deleted']);
  });

  it('warns when baselines came from another Chromium version', async () => {
    const png = makePng(4, 4, BLUE);
    const { run } = setup({
      scenarios: ['a--one'],
      baselines: { 'a--one': png },
      shots: { 'a--one': png },
      baselineEnvironment: testEnvironment({ chromium: '129.0.0.0' }),
      sessionEnvironment: testEnvironment({ chromium: '130.0.0.0' }),
    });

    const result = await run();

    expect(outcomeOf(result.scenarios, 'a--one')).toMatchObject({ status: 'passed' });
    expect(result.warnings).toEqual([
      'Baselines were captured in a different environment: Chromium 129.0.0.0 (baseline) vs 130.0.0.0 (now).',
    ]);
  });

  it('fails scenarios instead of warning when strictEnvironment is set', async () => {
    const png = makePng(4, 4, BLUE);
    const { run } = setup({
      scenarios: ['a--one'],
      baselines: { 'a--one': png },
      shots: { 'a--one': png },
      baselineEnvironment: testEnvironment({ chromium: '129.0.0.0' }),
      sessionEnvironment: testEnvironment({ chromium: '130.0.0.0' }),
      config: { baselines: { strictEnvironment: true } },
    });

    const result = await run();

    expect(outcomeOf(result.scenarios, 'a--one')).toMatchObject({
      status: 'error',
      error: { phase: 'baseline' },
    });
    expect(result.warnings).toBeUndefined();
  });

  it('marks results whose page was clipped by the viewport', async () => {
    const png = makePng(4, 4, BLUE);
    const { run } = setup({
      scenarios: ['a--one', 'b--two'],
      baselines: { 'a--one': png, 'b--two': png },
      shots: { 'a--one': png, 'b--two': png },
      clipped: ['b--two'],
    });

    const result = await run();

    expect(result.scenarios.find((r) => r.scenario.id === 'b--two')?.clipped).toBe(true);
    expect(result.scenarios.find((r) => r.scenario.id === 'a--one')?.clipped).toBeUndefined();
  });

  it('applies scenario-level comparison options', async () => {
    const baseline = makePng(4, 4, BLUE);
    const noisy = makePng(4, 4, BLUE, (set) => set(0, 0, RED));
    const store = memoryStore({
      'a--one': baselineOf(scenarioFor('a--one'), baseline),
    });

    const result = await runTest(
      {
        session: fakeSession({ 'a--one': noisy }),
        store,
        compare: compareImages,
        artifacts: memoryArtifacts(),
      },
      {
        config: testConfig(),
        scenarios: [scenarioFor('a--one', { comparison: { maxDiffPixels: 1 } })],
        discoveredIds: ids(['a--one']),
      },
    );

    expect(outcomeOf(result.scenarios, 'a--one')).toMatchObject({ status: 'passed' });
  });

  it('keeps results in scenario order and records the environment', async () => {
    const png = makePng(4, 4, BLUE);
    const { run } = setup({
      scenarios: ['c--3', 'a--1', 'b--2'],
      baselines: { 'c--3': png, 'a--1': png, 'b--2': png },
      shots: { 'c--3': png, 'a--1': png, 'b--2': png },
    });

    const result = await run();

    expect(result.scenarios.map((r) => r.scenario.id)).toEqual(['c--3', 'a--1', 'b--2']);
    expect(result.environment?.browser.name).toBe('chromium');
  });

  it('reports a scenario whose target-branch capture failed as an error, without capturing it', async () => {
    const png = makePng(4, 4, BLUE);
    const session = fakeSession({ 'a--one': png, 'b--two': png });
    const store = memoryStore({ 'b--two': baselineOf(scenarioFor('b--two'), png) });

    const result = await runTest(
      { session, store, compare: compareImages, artifacts: memoryArtifacts() },
      {
        config: testConfig(),
        scenarios: [scenarioFor('a--one'), scenarioFor('b--two')],
        discoveredIds: ids(['a--one', 'b--two']),
        referenceErrors: new Map([
          ['a--one', '[navigate] refused'],
          ['c--gone', '[ready] timed out'],
        ]),
      },
    );

    expect(outcomeOf(result.scenarios, 'a--one')).toMatchObject({
      status: 'error',
      error: { phase: 'baseline', message: expect.stringContaining('[navigate] refused') },
    });
    // One broken scenario does not stop the others from being compared.
    expect(outcomeOf(result.scenarios, 'b--two')).toMatchObject({ status: 'passed' });
    expect(session.captured).toEqual(['b--two']);
    // A failure for a scenario this branch no longer has is mentioned, not dropped.
    expect(result.warnings).toEqual([expect.stringContaining('c--gone')]);
  });

  it('retries a failed capture before reporting an error', async () => {
    const png = makePng(4, 4, BLUE);
    const { run, session } = setup({
      scenarios: ['a--one'],
      baselines: { 'a--one': png },
      shots: { 'a--one': { phase: 'stabilize', message: 'did not settle' } },
      config: { capture: { retries: 2 } },
    });

    expect(outcomeOf((await run()).scenarios, 'a--one')).toMatchObject({ status: 'error' });
    expect(session.captured).toEqual(['a--one', 'a--one', 'a--one']);
  });
});

describe('comparisonOptionsFor', () => {
  it('falls back to the global settings', () => {
    expect(comparisonOptionsFor(scenarioFor('a--one'), testConfig())).toEqual({
      colorThreshold: 0.1,
      maxDiffPixels: 0,
    });
  });

  it('prefers scenario settings and includes the ratio when set', () => {
    const config = testConfig({ comparison: { maxDiffRatio: 0.01 } });
    expect(
      comparisonOptionsFor(scenarioFor('a--one', { comparison: { colorThreshold: 0.3 } }), config),
    ).toEqual({ colorThreshold: 0.3, maxDiffPixels: 0, maxDiffRatio: 0.01 });
  });
});
