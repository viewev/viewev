import { describe, expect, it } from 'vitest';
import { runBaselineWrite } from '../../src/core/baseline-run.js';
import type { BaselineMode } from '../../src/core/baseline-run.js';
import {
  baselineOf,
  fakeSession,
  memoryStore,
  scenarioFor,
  testConfig,
  testEnvironment,
} from '../helpers/fakes.js';
import { BLUE, RED, makePng } from '../helpers/png.js';

const blue = makePng(4, 4, BLUE);
const red = makePng(4, 4, RED);

function run(options: {
  mode: BaselineMode;
  ids: string[];
  store: ReturnType<typeof memoryStore>;
  shots: Parameters<typeof fakeSession>[0];
  allowEnvironmentChange?: boolean;
  sessionEnvironment?: ReturnType<typeof testEnvironment>;
}) {
  const session = fakeSession(options.shots, options.sessionEnvironment);
  const promise = runBaselineWrite(
    { session, store: options.store },
    {
      mode: options.mode,
      config: testConfig(),
      scenarios: options.ids.map((id) => scenarioFor(id)),
      allowEnvironmentChange: options.allowEnvironmentChange ?? false,
    },
  );
  return { session, promise };
}

const actions = (results: Awaited<ReturnType<typeof runBaselineWrite>>) =>
  Object.fromEntries(results.map((r) => [r.scenario.id, r.action]));

describe('baseline create', () => {
  it('creates missing baselines with metadata', async () => {
    const store = memoryStore();
    const { promise } = run({ mode: 'create', ids: ['a--one'], store, shots: { 'a--one': blue } });

    expect(actions(await promise)).toEqual({ 'a--one': 'created' });

    const stored = store.contents.get('a--one');
    expect(stored?.png).toEqual(blue);
    expect(stored?.metadata).toMatchObject({
      scenarioId: 'a--one',
      screenshot: { width: 4, height: 4 },
      deviceScaleFactor: 1,
    });
    expect(stored?.metadata.environment.browser.name).toBe('chromium');
  });

  it('never changes an existing baseline, and does not even capture it', async () => {
    const store = memoryStore({ 'a--one': baselineOf(scenarioFor('a--one'), blue) });
    const { session, promise } = run({
      mode: 'create',
      ids: ['a--one', 'b--two'],
      store,
      shots: { 'a--one': red, 'b--two': red },
    });

    expect(actions(await promise)).toEqual({ 'a--one': 'kept', 'b--two': 'created' });
    expect(store.contents.get('a--one')?.png).toEqual(blue);
    expect(session.captured).toEqual(['b--two']);
  });

  it('does not touch an unreadable baseline', async () => {
    const store = memoryStore({ 'a--one': baselineOf(scenarioFor('a--one'), blue) });
    store.unreadable.add('a--one');
    const { session, promise } = run({
      mode: 'create',
      ids: ['a--one'],
      store,
      shots: { 'a--one': red },
    });

    expect(actions(await promise)).toEqual({ 'a--one': 'error' });
    expect(session.captured).toEqual([]);
  });

  it('reports capture failures without writing anything', async () => {
    const store = memoryStore();
    const { promise } = run({
      mode: 'create',
      ids: ['a--one'],
      store,
      shots: { 'a--one': { phase: 'navigate', message: 'refused' } },
    });

    const [result] = await promise;
    expect(result?.action).toBe('error');
    expect(result?.message).toContain('[navigate] refused');
    expect(store.contents.size).toBe(0);
  });
});

describe('baseline update', () => {
  it('replaces a baseline whose screenshot changed', async () => {
    const store = memoryStore({ 'a--one': baselineOf(scenarioFor('a--one'), blue) });
    const { promise } = run({ mode: 'update', ids: ['a--one'], store, shots: { 'a--one': red } });

    expect(actions(await promise)).toEqual({ 'a--one': 'updated' });
    expect(store.contents.get('a--one')?.png).toEqual(red);
  });

  it('leaves an identical baseline untouched', async () => {
    const original = baselineOf(scenarioFor('a--one'), blue);
    const store = memoryStore({ 'a--one': original });
    const { promise } = run({ mode: 'update', ids: ['a--one'], store, shots: { 'a--one': blue } });

    expect(actions(await promise)).toEqual({ 'a--one': 'unchanged' });
    expect(store.contents.get('a--one')).toBe(original);
  });

  it('creates baselines that are missing', async () => {
    const store = memoryStore();
    const { promise } = run({ mode: 'update', ids: ['a--one'], store, shots: { 'a--one': blue } });

    expect(actions(await promise)).toEqual({ 'a--one': 'created' });
  });

  it('refuses to mix environments unless explicitly allowed', async () => {
    const older = testEnvironment({ chromium: '129.0.0.0' });
    const newer = testEnvironment({ chromium: '130.0.0.0' });
    const store = memoryStore({ 'a--one': baselineOf(scenarioFor('a--one'), blue, older) });

    const refused = run({
      mode: 'update',
      ids: ['a--one'],
      store,
      shots: { 'a--one': red },
      sessionEnvironment: newer,
    });
    const [refusal] = await refused.promise;
    expect(refusal?.action).toBe('error');
    expect(refusal?.message).toContain('--all');
    expect(store.contents.get('a--one')?.png).toEqual(blue);

    const allowed = run({
      mode: 'update',
      ids: ['a--one'],
      store,
      shots: { 'a--one': red },
      sessionEnvironment: newer,
      allowEnvironmentChange: true,
    });
    expect(actions(await allowed.promise)).toEqual({ 'a--one': 'updated' });
    expect(store.contents.get('a--one')?.metadata.environment.browser.version).toBe('130.0.0.0');
  });

  it('replaces an unreadable baseline', async () => {
    const store = memoryStore({ 'a--one': baselineOf(scenarioFor('a--one'), blue) });
    store.unreadable.add('a--one');
    const { promise } = run({ mode: 'update', ids: ['a--one'], store, shots: { 'a--one': red } });

    const [result] = await promise;
    expect(result?.action).toBe('updated');
    expect(result?.message).toContain('unreadable');
    expect(store.contents.get('a--one')?.png).toEqual(red);
  });
});
