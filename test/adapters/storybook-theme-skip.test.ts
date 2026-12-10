import { describe, expect, it } from 'vitest';
import { themeSkipTag, toStorybookScenarios } from '../../src/adapters/storybook/scenarios.js';
import type { StorybookVariant } from '../../src/adapters/storybook/scenarios.js';
import { parseStorybookIndex } from '../../src/adapters/storybook/storybook-index.js';

const entries = parseStorybookIndex(
  {
    entries: {
      'button--primary': {
        type: 'story',
        id: 'button--primary',
        name: 'Primary',
        title: 'Components/Button',
      },
      'light-only--default': {
        type: 'story',
        id: 'light-only--default',
        name: 'Default',
        title: 'Components/LightOnly',
        tags: [themeSkipTag('g100')],
      },
    },
  },
  'index.json',
);

const themes: StorybookVariant[] = [
  { name: 'white', theme: 'white', globals: { 'backgrounds.value': 'white' } },
  { name: 'g100', theme: 'g100', globals: { 'backgrounds.value': 'g100' } },
];

const options = { baseUrl: 'http://localhost:6006/', viewport: { width: 1280, height: 720 } };

describe('viewev-skip-theme-<name> tag', () => {
  it('builds the tag from the theme name', () => {
    expect(themeSkipTag('g100')).toBe('viewev-skip-theme-g100');
  });

  it('leaves a story out of the tagged theme only', () => {
    const scenarios = toStorybookScenarios(entries, { ...options, variants: themes });
    expect(scenarios.map((scenario) => scenario.id)).toEqual([
      'button--primary@white',
      'button--primary@g100',
      'light-only--default@white',
    ]);
  });

  it('does not affect stories when no variant has a theme', () => {
    const plain: StorybookVariant[] = [{ name: 'sm', viewport: { width: 320, height: 568 } }];
    const scenarios = toStorybookScenarios(entries, { ...options, variants: plain });
    expect(scenarios.map((scenario) => scenario.id)).toEqual([
      'button--primary@sm',
      'light-only--default@sm',
    ]);
  });
});
