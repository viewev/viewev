import { describe, expect, it } from 'vitest';
import { sampleThemeScenarios } from '../../src/cli/doctor.js';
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

describe('sampleThemeScenarios', () => {
  it('groups the themed scenarios of each story', () => {
    const groups = sampleThemeScenarios([
      scenario('a--one', 'white'),
      scenario('a--one', 'g100'),
      scenario('b--two', 'white'),
      scenario('b--two', 'g100'),
    ]);
    expect(groups.map((group) => group.map((item) => item.id))).toEqual([
      ['a--one@white', 'a--one@g100'],
      ['b--two@white', 'b--two@g100'],
    ]);
  });

  it('limits the number of stories', () => {
    const many = ['a', 'b', 'c', 'd', 'e'].flatMap((story) => [
      scenario(`${story}--x`, 'white'),
      scenario(`${story}--x`, 'g100'),
    ]);
    expect(sampleThemeScenarios(many)).toHaveLength(3);
    expect(sampleThemeScenarios(many, 2)).toHaveLength(2);
  });

  it('skips stories without themes or with a single theme', () => {
    const groups = sampleThemeScenarios([
      scenario('plain--default'),
      scenario('light-only--default', 'white'),
      scenario('both--default', 'white'),
      scenario('both--default', 'g100'),
    ]);
    expect(groups.map((group) => group[0]?.origin.ref)).toEqual(['both--default']);
  });

  it('returns nothing when there are no themed scenarios', () => {
    expect(sampleThemeScenarios([scenario('plain--default')])).toEqual([]);
  });
});
