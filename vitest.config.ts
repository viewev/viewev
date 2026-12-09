import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Browser tests need Chromium; run them with `npm run test:integration`.
    exclude: ['**/node_modules/**', 'test/integration/**'],
    // Keeps the tests that create real Git repositories independent of the developer's Git config.
    setupFiles: ['test/setup/git-config.ts'],
    // Many tests start real Git and Node processes. When the whole suite runs in parallel on a
    // busy machine (or a slow Windows runner) the first of them can take well over the 5 s default.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
