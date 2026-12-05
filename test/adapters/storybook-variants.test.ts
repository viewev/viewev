import { describe, expect, it } from 'vitest';
import { storyUrl, toStorybookScenarios } from '../../src/adapters/storybook/scenarios.js';
import type { StorybookVariant } from '../../src/adapters/storybook/scenarios.js';
import { parseStorybookIndex } from '../../src/adapters/storybook/storybook-index.js';
import { parseConfig } from '../../src/config/load.js';
import { validateScenarios } from '../../src/scenarios/schema.js';

const entries = parseStorybookIndex(
  {
    entries: {
      'button--primary': {
        type: 'story',
        id: 'button--primary',
        name: 'Primary',
        title: 'Components/Button',
      },
      'tile--default': {
        type: 'story',
        id: 'tile--default',
        name: 'Default',
        title: 'Components/Tile',
      },
    },
  },
  'index.json',
);

const variants: StorybookVariant[] = [
  { name: 'g10', globals: { 'backgrounds.value': 'g10' } },
  { name: 'g100', globals: { 'backgrounds.value': 'g100' } },
  { name: 'sm', viewport: { width: 320, height: 568 } },
];

const options = { baseUrl: 'http://localhost:6006/', viewport: { width: 1280, height: 720 } };

describe('storyUrl with globals', () => {
  it('writes globals in Storybook URL syntax', () => {
    const url = new URL(storyUrl('http://localhost:6006', 'a--b', { 'backgrounds.value': 'g100' }));
    expect(url.searchParams.get('id')).toBe('a--b');
    expect(url.searchParams.get('globals')).toBe('backgrounds.value:g100');
  });

  it('separates several globals with semicolons and omits an empty set', () => {
    const url = new URL(storyUrl('http://localhost:6006', 'a--b', { 'a.b': 'x', dir: 'rtl' }));
    expect(url.searchParams.get('globals')).toBe('a.b:x;dir:rtl');
    expect(new URL(storyUrl('http://localhost:6006', 'a--b', {})).searchParams.has('globals')).toBe(
      false,
    );
  });
});

describe('storybook variants', () => {
  const scenarios = toStorybookScenarios(entries, { ...options, variants });

  it('captures every story once per variant', () => {
    expect(scenarios.map((s) => s.id)).toEqual([
      'button--primary@g10',
      'button--primary@g100',
      'button--primary@sm',
      'tile--default@g10',
      'tile--default@g100',
      'tile--default@sm',
    ]);
  });

  it('passes globals to the story url and keeps the story as the origin', () => {
    const g100 = scenarios.find((s) => s.id === 'button--primary@g100');
    expect(new URL(g100?.target.url ?? '').searchParams.get('globals')).toBe(
      'backgrounds.value:g100',
    );
    expect(g100?.origin).toEqual({ provider: 'storybook', ref: 'button--primary' });
    expect(g100?.variant).toEqual({ name: 'g100' });
    expect(g100?.name).toBe('Components/Button / Primary [g100]');
  });

  it('uses a variant viewport only for that variant', () => {
    const small = scenarios.find((s) => s.id === 'button--primary@sm');
    expect(small?.viewport).toEqual({ width: 320, height: 568 });
    expect(new URL(small?.target.url ?? '').searchParams.has('globals')).toBe(false);
    expect(scenarios.find((s) => s.id === 'button--primary@g10')?.viewport).toEqual({
      width: 1280,
      height: 720,
    });
  });

  it('produces valid, unique scenario ids', () => {
    expect(() => validateScenarios(scenarios, 'storybook')).not.toThrow();
  });

  it('behaves exactly as before without variants', () => {
    for (const empty of [undefined, []]) {
      const plain = toStorybookScenarios(entries, { ...options, variants: empty });
      expect(plain.map((s) => s.id)).toEqual(['button--primary', 'tile--default']);
      expect(plain[0]?.variant).toBeUndefined();
    }
  });
});

describe('variants in the config', () => {
  const base = { provider: { type: 'storybook', url: 'http://localhost:6006' } };

  it('defaults to no variants', () => {
    expect(parseConfig(base).variants).toEqual([]);
  });

  it('accepts globals, viewports or both', () => {
    const config = parseConfig({
      ...base,
      variants: [
        { name: 'g100', globals: { 'backgrounds.value': 'g100' } },
        { name: 'sm', viewport: { width: 320, height: 568 } },
        { name: 'rtl-sm', globals: { dir: 'rtl' }, viewport: { width: 320, height: 568 } },
      ],
    });
    expect(config.variants.map((v) => v.name)).toEqual(['g100', 'sm', 'rtl-sm']);
  });

  it('rejects names that are not file-name safe', () => {
    for (const name of ['G100', 'with space', 'a@b', '-x', '']) {
      expect(() => parseConfig({ ...base, variants: [{ name, globals: { a: 'b' } }] })).toThrow(
        /variants/,
      );
    }
  });

  it('rejects duplicate names', () => {
    expect(() =>
      parseConfig({
        ...base,
        variants: [
          { name: 'a', globals: { x: 'y' } },
          { name: 'a', globals: { x: 'z' } },
        ],
      }),
    ).toThrow(/Duplicate variant name "a"/);
  });

  it('rejects a variant that changes nothing', () => {
    expect(() => parseConfig({ ...base, variants: [{ name: 'empty' }] })).toThrow(
      /needs "globals", "viewport"/,
    );
  });

  it('rejects globals that need URL encoding', () => {
    expect(() =>
      parseConfig({ ...base, variants: [{ name: 'x', globals: { 'a.b': 'c;d' } }] }),
    ).toThrow(/global values/);
    expect(() =>
      parseConfig({ ...base, variants: [{ name: 'x', globals: { 'a b': 'c' } }] }),
    ).toThrow(/global names/);
  });
});
