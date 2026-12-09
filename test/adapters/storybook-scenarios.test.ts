import { describe, expect, it } from 'vitest';
import {
  READY_SELECTOR,
  SKIP_TAG,
  storyUrl,
  toScenarioId,
  toStorybookScenarios,
} from '../../src/adapters/storybook/scenarios.js';
import { parseStorybookIndex } from '../../src/adapters/storybook/storybook-index.js';
import { validateScenarios } from '../../src/scenarios/schema.js';
import { scenarioIdProblem } from '../../src/scenarios/model.js';

const options = { baseUrl: 'http://localhost:6006/', viewport: { width: 1280, height: 720 } };

const v5Index = {
  v: 5,
  entries: {
    'button--primary': {
      type: 'story',
      id: 'button--primary',
      name: 'Primary',
      title: 'Components/Button',
      importPath: './button.stories.js',
      tags: ['dev', 'test'],
    },
    'button--docs': {
      type: 'docs',
      id: 'button--docs',
      name: 'Docs',
      title: 'Components/Button',
      importPath: './button.mdx',
    },
    'button--play': {
      type: 'story',
      subtype: 'test',
      id: 'button--play',
      name: 'Play',
      title: 'Components/Button',
      importPath: './button.stories.js',
    },
    'tile--hidden': {
      type: 'story',
      id: 'tile--hidden',
      name: 'Hidden',
      title: 'Components/Tile',
      importPath: './tile.stories.js',
      tags: [SKIP_TAG],
    },
  },
};

describe('parseStorybookIndex', () => {
  it('reads entries from a v5 index', () => {
    expect(parseStorybookIndex(v5Index, 'index.json').map((e) => e.id)).toEqual([
      'button--docs',
      'button--play',
      'button--primary',
      'tile--hidden',
    ]);
  });

  it('reads the older "stories" layout where entries have no type', () => {
    const entries = parseStorybookIndex(
      { v: 3, stories: { 'a--b': { id: 'a--b', name: 'B', title: 'A' } } },
      'stories.json',
    );
    expect(entries).toHaveLength(1);
  });

  it('sorts entries so discovery order is stable', () => {
    const entries = parseStorybookIndex(
      {
        entries: {
          'z--a': { id: 'z--a', name: 'A', title: 'Z' },
          'a--a': { id: 'a--a', name: 'A', title: 'A' },
        },
      },
      'index.json',
    );
    expect(entries.map((e) => e.id)).toEqual(['a--a', 'z--a']);
  });

  it('rejects JSON that is not a Storybook index', () => {
    expect(() => parseStorybookIndex({ hello: 'world' }, 'index.json')).toThrow(
      /not a Storybook index/,
    );
    expect(() => parseStorybookIndex('nope', 'index.json')).toThrow(/not a Storybook index/);
  });
});

describe('toStorybookScenarios', () => {
  const scenarios = toStorybookScenarios(parseStorybookIndex(v5Index, 'index.json'), options);

  it('keeps only stories that can be captured', () => {
    expect(scenarios.map((s) => s.id)).toEqual(['button--primary']);
  });

  it('builds a provider-independent scenario', () => {
    expect(scenarios[0]).toMatchObject({
      id: 'button--primary',
      name: 'Components/Button / Primary',
      group: ['Components', 'Button'],
      target: {
        kind: 'url',
        url: 'http://localhost:6006/iframe.html?id=button--primary&viewMode=story',
      },
      origin: { provider: 'storybook', ref: 'button--primary' },
      viewport: { width: 1280, height: 720 },
      capture: { waitForSelector: READY_SELECTOR },
      tags: ['dev', 'test'],
    });
  });

  it('produces scenarios that pass validation', () => {
    expect(() => validateScenarios(scenarios, 'storybook')).not.toThrow();
  });
});

describe('storyUrl', () => {
  it('works with and without a trailing slash and with a path prefix', () => {
    expect(storyUrl('http://localhost:6006', 'a--b')).toBe(
      'http://localhost:6006/iframe.html?id=a--b&viewMode=story',
    );
    expect(storyUrl('http://localhost:6006/', 'a--b')).toBe(
      'http://localhost:6006/iframe.html?id=a--b&viewMode=story',
    );
    expect(storyUrl('https://example.com/storybook', 'a--b')).toBe(
      'https://example.com/storybook/iframe.html?id=a--b&viewMode=story',
    );
  });

  it('encodes unusual characters in the story id', () => {
    expect(storyUrl('http://localhost:6006/', 'a b&c')).toContain('id=a+b%26c');
  });
});

describe('toScenarioId', () => {
  it('leaves normal Storybook ids unchanged', () => {
    expect(toScenarioId('components-button--primary')).toBe('components-button--primary');
  });

  it('removes characters that are unsafe in file names', () => {
    expect(toScenarioId('Café Menu--Über')).toBe('cafe-menu--uber');
    expect(toScenarioId('a/b:c')).toBe('a-b-c');
    expect(toScenarioId('--leading')).toBe('leading');
  });
});

describe('scenario ids that cannot be used as they are', () => {
  const entry = (id: string) => ({ id, name: 'Story', title: 'Group' }) as const;
  const convert = (ids: string[], variants?: Array<{ name: string }>) =>
    toStorybookScenarios(ids.map(entry), { ...options, ...(variants ? { variants } : {}) });

  it('shortens ids that are too long, keeping them valid, unique and stable', () => {
    const long = `group-${'x'.repeat(200)}`;
    const [first] = convert([`${long}--a`]);
    const [again] = convert([`${long}--a`]);
    const [other] = convert([`${long}--b`]);
    expect(first?.id.length).toBeLessThanOrEqual(120);
    expect(first?.id).toBe(again?.id);
    expect(first?.id).not.toBe(other?.id);
    const both = convert([`${long}--a`, `${long}--b`]);
    expect(() => validateScenarios(both, 'storybook')).not.toThrow();
  });

  it('leaves room for the variant suffix', () => {
    const scenarios = convert([`g-${'y'.repeat(200)}--a`], [{ name: 'dark-high-contrast' }]);
    expect(scenarios[0]?.id.length).toBeLessThanOrEqual(120);
    expect(scenarios[0]?.id.endsWith('@dark-high-contrast')).toBe(true);
    expect(() => validateScenarios(scenarios, 'storybook')).not.toThrow();
  });

  it('gives stories that would share an id different ids', () => {
    const scenarios = convert(['Button--Primary', 'button--primary', 'button--other']);
    const ids = scenarios.map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids).toContain('button--other');
    expect(() => validateScenarios(scenarios, 'storybook')).not.toThrow();
  });

  it('replaces empty and Windows-reserved ids', () => {
    const scenarios = convert(['---', 'con', 'nul.x']);
    for (const scenario of scenarios) expect(scenarioIdProblem(scenario.id)).toBeUndefined();
    expect(() => validateScenarios(scenarios, 'storybook')).not.toThrow();
  });

  it('does not change ids that are already valid', () => {
    expect(convert(['components-button--primary']).map((scenario) => scenario.id)).toEqual([
      'components-button--primary',
    ]);
  });
});
