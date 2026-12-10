import { describe, expect, it } from 'vitest';
import { selectScenarios } from '../../src/core/selection.js';
import type { ScenarioId, VisualScenario } from '../../src/scenarios/model.js';

function scenario(story: string, theme?: string): VisualScenario {
  return {
    id: (theme === undefined ? story : `${story}@${theme}`) as ScenarioId,
    name: story,
    target: { kind: 'url', url: `http://localhost:6006/iframe.html?id=${story}` },
    origin: { provider: 'storybook', ref: story },
    viewport: { width: 1280, height: 720 },
    ...(theme !== undefined ? { variant: { name: theme, theme } } : {}),
  };
}

const scenarios = [
  scenario('button--primary', 'white'),
  scenario('button--primary', 'g100'),
  scenario('tile--default', 'white'),
  scenario('tile--default', 'g100'),
  scenario('plain--default'),
];

const ids = (selected: readonly VisualScenario[]): string[] => selected.map((item) => item.id);

describe('selectScenarios with themes', () => {
  it('keeps every scenario when no theme is given', () => {
    expect(selectScenarios(scenarios, { include: [], exclude: [] })).toHaveLength(5);
    expect(selectScenarios(scenarios, { include: [], exclude: [], themes: [] })).toHaveLength(5);
    expect(
      selectScenarios(scenarios, { include: [], exclude: [], themes: undefined }),
    ).toHaveLength(5);
  });

  it('keeps only scenarios rendered in the given themes', () => {
    expect(ids(selectScenarios(scenarios, { include: [], exclude: [], themes: ['g100'] }))).toEqual(
      ['button--primary@g100', 'tile--default@g100'],
    );
    expect(
      selectScenarios(scenarios, { include: [], exclude: [], themes: ['white', 'g100'] }),
    ).toHaveLength(4);
  });

  it('drops scenarios without a theme when a theme is requested', () => {
    const selected = selectScenarios(scenarios, { include: [], exclude: [], themes: ['white'] });
    expect(ids(selected)).not.toContain('plain--default');
  });

  it('combines with include and exclude', () => {
    expect(
      ids(selectScenarios(scenarios, { include: ['button--*'], exclude: [], themes: ['g100'] })),
    ).toEqual(['button--primary@g100']);
    expect(
      ids(selectScenarios(scenarios, { include: [], exclude: ['tile--*'], themes: ['white'] })),
    ).toEqual(['button--primary@white']);
  });
});
