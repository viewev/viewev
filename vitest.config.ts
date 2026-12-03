import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Browser tests need Chromium; run them with `npm run test:integration`.
    exclude: ['**/node_modules/**', 'test/integration/**'],
  },
});
