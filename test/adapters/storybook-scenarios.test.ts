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
