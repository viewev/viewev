import { describe, expect, it } from 'vitest';
import { toStorybookScenarios } from '../../src/adapters/storybook/scenarios.js';
import { parseStorybookIndex } from '../../src/adapters/storybook/storybook-index.js';
import { parseConfig } from '../../src/config/load.js';
import { captureRequestFor } from '../../src/core/capture-settings.js';
import { validateScenarios } from '../../src/scenarios/schema.js';

const base = { provider: { type: 'storybook', url: 'http://localhost:6006' } };

const carbonThemes = {
  values: ['white', 'g10', 'g90', 'g100'],
  apply: { storybookGlobal: 'backgrounds.value' },
  verify: { selector: 'html[data-carbon-theme="{theme}"]' },
};

describe('themes in the config', () => {
  it('turns every theme into a variant that applies the global and verifies it', () => {
    const config = parseConfig({ ...base, themes: carbonThemes });
    expect(config.variants.map((variant) => variant.name)).toEqual(['white', 'g10', 'g90', 'g100']);
    expect(config.variants[3]).toEqual({
      name: 'g100',
      theme: 'g100',
      globals: { 'backgrounds.value': 'g100' },
      verifySelector: 'html[data-carbon-theme="g100"]',
    });
  });

  it('leaves variants alone when there are no themes', () => {
    const config = parseConfig({
      ...base,
      variants: [{ name: 'sm', viewport: { width: 320, height: 568 } }],
    });
    expect(config.themes).toBeUndefined();
    expect(config.variants).toEqual([{ name: 'sm', viewport: { width: 320, height: 568 } }]);
  });

  it('works without a verify selector', () => {
    const config = parseConfig({
      ...base,
      themes: { values: ['dark'], apply: { storybookGlobal: 'theme' } },
    });
    expect(config.variants).toEqual([{ name: 'dark', theme: 'dark', globals: { theme: 'dark' } }]);
  });

  it('accepts { name, value } when the app expects a different value than the id', () => {
    const config = parseConfig({
      ...base,
      themes: {
        values: ['light', { name: 'dark', value: 'Dark_Mode' }],
        apply: { storybookGlobal: 'theme' },
        verify: { selector: 'body[data-mode="{theme}"]' },
      },
    });
    expect(config.variants[1]).toEqual({
      name: 'dark',
      theme: 'dark',
      globals: { theme: 'Dark_Mode' },
      verifySelector: 'body[data-mode="Dark_Mode"]',
    });
  });

  it('renders every theme once per explicit variant', () => {
    const config = parseConfig({
      ...base,
      themes: { values: ['white', 'g100'], apply: { storybookGlobal: 'backgrounds.value' } },
      variants: [
        { name: 'md', viewport: { width: 768, height: 1024 } },
        { name: 'rtl', globals: { dir: 'rtl' } },
      ],
    });
    expect(config.variants.map((variant) => variant.name)).toEqual([
      'white@md',
      'white@rtl',
      'g100@md',
      'g100@rtl',
    ]);
    expect(config.variants[0]?.viewport).toEqual({ width: 768, height: 1024 });
    expect(config.variants[1]?.globals).toEqual({ dir: 'rtl', 'backgrounds.value': 'white' });
  });

  it('rejects an empty theme list, bad names and bad values', () => {
    const themes = (values: unknown[]) => ({
      ...base,
      themes: { values, apply: { storybookGlobal: 'theme' } },
    });
    expect(() => parseConfig(themes([]))).toThrow(/themes.values/);
    expect(() => parseConfig(themes(['G100']))).toThrow(/theme name "G100"/);
    expect(() => parseConfig(themes(['a b']))).toThrow(/theme name "a b"/);
    expect(() => parseConfig(themes([{ name: 'x', value: 'a;b' }]))).toThrow(/theme value "a;b"/);
  });

  it('rejects duplicate theme names', () => {
    expect(() =>
      parseConfig({
        ...base,
        themes: { values: ['g10', 'g10'], apply: { storybookGlobal: 'theme' } },
      }),
    ).toThrow(/Duplicate theme name "g10"/);
  });

  it('rejects a global name that needs URL encoding and unknown keys', () => {
    expect(() =>
      parseConfig({ ...base, themes: { values: ['a'], apply: { storybookGlobal: 'a b' } } }),
    ).toThrow(/global names/);
    expect(() =>
      parseConfig({
        ...base,
        themes: { values: ['a'], apply: { storybookGlobal: 'theme', rootAttribute: 'x' } },
      }),
    ).toThrow(/rootAttribute/);
    expect(() => parseConfig({ ...base, themes: { values: ['a'] } })).toThrow(/themes.apply/);
  });

  it('rejects a variant that sets the global the themes already set', () => {
    expect(() =>
      parseConfig({
        ...base,
        themes: carbonThemes,
        variants: [{ name: 'x', globals: { 'backgrounds.value': 'g10' } }],
      }),
    ).toThrow(/set by "themes.apply"/);
  });
});

describe('themes in scenarios and captures', () => {
  const entries = parseStorybookIndex(
    {
      entries: {
        'button--primary': {
          type: 'story',
          id: 'button--primary',
          name: 'Primary',
          title: 'Components/Button',
        },
      },
    },
    'index.json',
  );
  const config = parseConfig({ ...base, themes: carbonThemes });
  const scenarios = toStorybookScenarios(entries, {
    baseUrl: 'http://localhost:6006/',
    viewport: config.viewport,
    variants: config.variants,
  });

  it('captures every story once per theme with valid ids', () => {
    expect(scenarios.map((scenario) => scenario.id)).toEqual([
      'button--primary@white',
      'button--primary@g10',
      'button--primary@g90',
      'button--primary@g100',
    ]);
    expect(() => validateScenarios(scenarios, 'storybook')).not.toThrow();
  });

  it('records the theme on the scenario and sets the global in the url', () => {
    const g100 = scenarios[3];
    expect(g100?.variant).toEqual({ name: 'g100', theme: 'g100' });
    expect(new URL(g100?.target.url ?? '').searchParams.get('globals')).toBe(
      'backgrounds.value:g100',
    );
  });

  it('asks the capture to verify the theme after the story is ready', () => {
    const g100 = scenarios[3];
    expect(g100?.capture?.verifySelector).toBe('html[data-carbon-theme="g100"]');
    expect(g100?.capture?.waitForSelector).toContain('sb-show-main');
    if (g100 === undefined) throw new Error('missing scenario');
    expect(captureRequestFor(g100, config).verifySelector).toBe('html[data-carbon-theme="g100"]');
  });

  it('does not add a verify selector when themes have none', () => {
    const plain = parseConfig({
      ...base,
      themes: { values: ['dark'], apply: { storybookGlobal: 'theme' } },
    });
    const [scenario] = toStorybookScenarios(entries, {
      baseUrl: 'http://localhost:6006/',
      viewport: plain.viewport,
      variants: plain.variants,
    });
    expect(scenario?.capture?.verifySelector).toBeUndefined();
    if (scenario === undefined) throw new Error('missing scenario');
    expect('verifySelector' in captureRequestFor(scenario, plain)).toBe(false);
  });
});
