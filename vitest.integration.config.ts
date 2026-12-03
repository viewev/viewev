import { defineConfig } from 'vitest/config';

// Integration tests launch a real Chromium. Install it first:
//   npx playwright-core install chromium
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
