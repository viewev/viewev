import { describe, expect, it } from 'vitest';
import { selectScenarios } from '../../src/core/selection.js';
import type { ScenarioId, VisualScenario } from '../../src/scenarios/model.js';

function scenario(id: string): VisualScenario {
  return {
    id: id as ScenarioId,
    name: id,
    target: { kind: 'url', url: `http://localhost/${id}` },
    origin: { provider: 'test', ref: id },
    viewport: { width: 100, height: 100 },
  };
}

const all = ['button--primary', 'button--secondary', 'tile--default'].map(scenario);
const ids = (list: readonly VisualScenario[]) => list.map((s) => s.id);

describe('selectScenarios', () => {
  it('selects everything without filters', () => {
    expect(ids(selectScenarios(all, { include: [], exclude: [] }))).toEqual([
      'button--primary',
      'button--secondary',
      'tile--default',
    ]);
  });

  it('applies include patterns', () => {
    expect(ids(selectScenarios(all, { include: ['button--*'], exclude: [] }))).toEqual([
      'button--primary',
      'button--secondary',
    ]);
  });

  it('applies exclude patterns', () => {
    expect(ids(selectScenarios(all, { include: [], exclude: ['*--secondary'] }))).toEqual([
      'button--primary',
      'tile--default',
    ]);
  });

  it('lets exclusion win over inclusion', () => {
    expect(
      ids(selectScenarios(all, { include: ['button--*'], exclude: ['button--secondary'] })),
    ).toEqual(['button--primary']);
  });

  it('can select nothing', () => {
    expect(selectScenarios(all, { include: ['nope'], exclude: [] })).toEqual([]);
  });
});
