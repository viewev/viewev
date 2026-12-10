import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const playwrightMessage = 'Only src/browser/playwright may import Playwright.';

// Exact package names go in `paths`: a bare `patterns` entry such as "playwright" would also
// match our own src/browser/playwright folder, because patterns match any path segment.
const playwrightPaths = [
  { name: 'playwright', message: playwrightMessage },
  { name: 'playwright-core', message: playwrightMessage },
];

const playwrightImports = {
  group: ['playwright/*', 'playwright-core/*'],
  message: playwrightMessage,
};

const adapterImports = {
  group: ['**/adapters/**'],
  message: 'Only the CLI composition root may import concrete adapters.',
};

const cliImports = {
  group: ['**/cli/**'],
  message: 'Modules below the CLI must not import from it.',
};

const implementationImports = {
  group: ['**/browser/playwright/**', 'pixelmatch', 'pngjs'],
  message: 'The core engine depends on interfaces only, not concrete implementations.',
};

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules', '.viewev', '.spike'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Default for all source files: Playwright stays behind the capture interface.
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: playwrightPaths, patterns: [playwrightImports] }],
    },
  },
  {
    // Core engine: interfaces only. Wiring happens in the CLI.
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: playwrightPaths,
          patterns: [playwrightImports, adapterImports, cliImports, implementationImports],
        },
      ],
    },
  },
  {
    // Leaf modules must not reach up into the CLI or into concrete adapters.
    files: [
      'src/scenarios/**/*.ts',
      'src/comparison/**/*.ts',
      'src/baselines/**/*.ts',
      'src/browser/**/*.ts',
      'src/config/**/*.ts',
      'src/reference/**/*.ts',
      'src/impact/**/*.ts',
      'src/reporting/**/*.ts',
      'src/ci/**/*.ts',
      'src/shared/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: playwrightPaths, patterns: [playwrightImports, adapterImports, cliImports] },
      ],
    },
  },
  {
    // The one place Playwright is allowed.
    files: ['src/browser/playwright/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [adapterImports, cliImports] }],
    },
  },
);
