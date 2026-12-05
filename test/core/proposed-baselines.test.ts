import { describe, expect, it } from 'vitest';
import { compareImages } from '../../src/comparison/compare.js';
import { exitCodeFor, summarize } from '../../src/core/result.js';
import type { ScenarioResult } from '../../src/core/result.js';
import { runTest } from '../../src/core/test-run.js';
import type { ScenarioId } from '../../src/scenarios/model.js';
import { ExitCode } from '../../src/shared/errors.js';
import {
  baselineOf,
  fakeSession,
  memoryArtifacts,
  memoryStore,
  scenarioFor,
  testConfig,
} from '../helpers/fakes.js';
import { BLUE, RED, makePng } from '../helpers/png.js';

const blue = makePng(4, 4, BLUE);
const red = makePng(4, 4, RED);
const tall = makePng(4, 6, BLUE);

const store = (baselines: Record<string, Uint8Array>) =>
  memoryStore(
    Object.fromEntries(
      Object.entries(baselines).map(([id, png]) => [id, baselineOf(scenarioFor(id), png)]),
    ),
  );

async function run(options: {
  approved: Record<string, Uint8Array>;
  proposed?: Record<string, Uint8Array>;
  shots: Record<string, Uint8Array>;
  ids?: string[];
}) {
  const ids = options.ids ?? Object.keys(options.shots);
  const artifacts = memoryArtifacts();
  const result = await runTest(
    {
      session: fakeSession(options.shots),
      store: store(options.approved),
      compare: compareImages,
      artifacts,
      ...(options.proposed !== undefined ? { proposed: store(options.proposed) } : {}),
    },
    {
      config: testConfig(),
      scenarios: ids.map((id) => scenarioFor(id)),
      discoveredIds: ids as unknown as ScenarioId[],
    },
  );
  const outcome = (id: string) =>
    result.scenarios.find((r: ScenarioResult) => r.scenario.id === id)?.outcome;
  return { result, outcome, artifacts };
}

describe('baselines proposed by the change under test', () => {
  it('reports a difference that matches the proposed baseline as changed, not as a regression', async () => {
    const { outcome, artifacts } = await run({
      approved: { 'a--one': blue },
      proposed: { 'a--one': red },
      shots: { 'a--one': red },
    });

    expect(outcome('a--one')).toMatchObject({
      status: 'changed',
      change: 'modified',
      cause: 'pixels',
      stats: { diffPixels: 16 },
      artifacts: {
        expected: 'artifacts/a--one.expected.png',
        actual: 'artifacts/a--one.actual.png',
        diff: 'artifacts/a--one.diff.png',
      },
    });
    expect(artifacts.written).toHaveLength(3);
  });

  it('reports a size change that matches the proposal as changed', async () => {
    const { outcome } = await run({
      approved: { 'a--one': blue },
      proposed: { 'a--one': tall },
      shots: { 'a--one': tall },
    });

    expect(outcome('a--one')).toMatchObject({
      status: 'changed',
      change: 'modified',
      cause: 'dimensions',
      expected: { width: 4, height: 4 },
      actual: { width: 4, height: 6 },
    });
  });

  it('reports a new scenario whose baseline is proposed as changed (added)', async () => {
    const { outcome } = await run({
      approved: {},
      proposed: { 'a--one': blue },
      shots: { 'a--one': blue },
    });

    expect(outcome('a--one')).toMatchObject({ status: 'changed', change: 'added' });
  });

  it('does not trust a proposal the screenshot does not match', async () => {
    const { outcome } = await run({
      approved: { 'a--one': blue, 'b--two': blue },
      proposed: { 'a--one': red },
      shots: { 'a--one': makePng(4, 4, [1, 2, 3, 255]), 'b--two': red },
    });

    // The proposed baseline is red, but the screenshot is something else entirely.
    expect(outcome('a--one')).toMatchObject({ status: 'regression' });
    // No proposal at all for b--two.
    expect(outcome('b--two')).toMatchObject({ status: 'regression' });
  });

  it('still reports a missing baseline when nothing is proposed or the proposal does not match', async () => {
    const { outcome } = await run({
      approved: {},
      proposed: { 'a--one': red },
      shots: { 'a--one': blue, 'b--two': blue },
    });

    expect(outcome('a--one')).toMatchObject({ status: 'missing-baseline' });
    expect(outcome('b--two')).toMatchObject({ status: 'missing-baseline' });
  });

  it('passes scenarios that match the approved baseline, whatever is proposed', async () => {
    const { outcome, artifacts } = await run({
      approved: { 'a--one': blue },
      proposed: { 'a--one': red },
      shots: { 'a--one': blue },
    });

    expect(outcome('a--one')).toMatchObject({ status: 'passed' });
    expect(artifacts.written).toEqual([]);
  });

  it('behaves exactly as before when nothing is proposed', async () => {
    const { outcome, result } = await run({
      approved: { 'a--one': blue },
      shots: { 'a--one': red },
    });

    expect(outcome('a--one')).toMatchObject({ status: 'regression' });
    expect(result.removed).toBeUndefined();
  });

  it('accepts removing a baseline only when the change removes it too', async () => {
    const { result } = await run({
      approved: { 'a--one': blue, 'gone--removed': blue, 'gone--kept': blue },
      proposed: { 'a--one': blue, 'gone--kept': blue },
      shots: { 'a--one': blue },
      ids: ['a--one'],
    });

    expect(result.removed).toEqual(['gone--removed']);
    expect(result.obsolete).toEqual(['gone--kept']);
  });
});

describe('exit code with proposed changes', () => {
  it('does not fail the run for changed scenarios or removed baselines', async () => {
    const { result } = await run({
      approved: { 'a--one': blue, 'gone--removed': blue },
      proposed: { 'a--one': red },
      shots: { 'a--one': red },
      ids: ['a--one'],
    });

    const summary = summarize(result);
    expect(summary).toMatchObject({ changed: 1, regressions: 0, obsolete: 0, removed: 1 });
    expect(exitCodeFor(summary, { failOnObsolete: true })).toBe(ExitCode.Ok);
  });

  it('still fails for a regression next to a changed scenario', async () => {
    const { result } = await run({
      approved: { 'a--one': blue, 'b--two': blue },
      proposed: { 'a--one': red },
      shots: { 'a--one': red, 'b--two': red },
    });

    expect(exitCodeFor(summarize(result), { failOnObsolete: true })).toBe(ExitCode.VisualFailure);
  });
});
