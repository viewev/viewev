import { defineConfig } from 'vitest/config';

// Integration tests launch a real Chromium. Install it first, with the CLI that is built from
// this repository (the same command users run):
//   npm run build && node dist/cli/bin.js install
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
