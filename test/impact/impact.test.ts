import { describe, expect, it } from 'vitest';
import { applyImpact, fallbackToAll } from '../../src/core/impact.js';
import { parseImpactSelection } from '../../src/impact/types.js';
import { scenarioFor } from '../helpers/fakes.js';

const scenarios = ['a--one', 'a--two', 'b--one'].map((id) => scenarioFor(id));
const context = { baseRef: 'origin/main', changedFileCount: 3 };

describe('applyImpact', () => {
  it('keeps only the selected scenarios, with their reasons', () => {
    const plan = applyImpact(
      scenarios,
      {
        mode: 'subset',
        scenarios: { 'a--two': ['src/a.js changed'], 'b--one': ['tokens changed'] },
      },
      context,
    );

    expect(plan.selected.map((s) => s.id)).toEqual(['a--two', 'b--one']);
    expect(plan.info).toEqual({
      mode: 'impact',
      total: 3,
      selected: 2,
      baseRef: 'origin/main',
      changedFileCount: 3,
      reasons: { 'a--two': ['src/a.js changed'], 'b--one': ['tokens changed'] },
    });
  });

  it('ignores ids that were filtered out or no longer exist', () => {
    const plan = applyImpact(
      scenarios.slice(0, 1),
      {
        mode: 'subset',
        scenarios: { 'a--one': ['x'], 'b--one': ['filtered out'], 'ghost--id': ['gone'] },
      },
      context,
    );

    expect(plan.selected.map((s) => s.id)).toEqual(['a--one']);
    expect(plan.info.total).toBe(1);
    expect(Object.keys(plan.info.reasons ?? {})).toEqual(['a--one']);
  });

  it('can select nothing', () => {
    const plan = applyImpact(scenarios, { mode: 'subset', scenarios: {} }, context);
    expect(plan.selected).toEqual([]);
    expect(plan.info).toMatchObject({ mode: 'impact', selected: 0, total: 3 });
  });

  it('runs everything for an "all" selection and records why', () => {
    const plan = applyImpact(scenarios, fallbackToAll('tokens changed'), context);

    expect(plan.selected).toHaveLength(3);
    expect(plan.info).toMatchObject({
      mode: 'all',
      selected: 3,
      total: 3,
      reason: 'tokens changed',
    });
  });
});

describe('parseImpactSelection', () => {
  it('accepts both shapes', () => {
    expect(parseImpactSelection({ mode: 'all', reason: 'because' })).toEqual({
      mode: 'all',
      reason: 'because',
    });
    expect(parseImpactSelection({ mode: 'subset', scenarios: { 'a--one': ['why'] } })).toEqual({
      mode: 'subset',
      scenarios: { 'a--one': ['why'] },
    });
  });

  it.each([
    ['not an object', 'all'],
    ['unknown mode', { mode: 'some' }],
    ['all without a reason', { mode: 'all' }],
    ['subset without scenarios', { mode: 'subset' }],
    ['a scenario without reasons', { mode: 'subset', scenarios: { 'a--one': [] } }],
    ['unexpected fields', { mode: 'all', reason: 'x', extra: 1 }],
    ['undefined', undefined],
  ])('rejects %s', (_label, value) => {
    expect(() => parseImpactSelection(value)).toThrow(/invalid result/);
  });
});
