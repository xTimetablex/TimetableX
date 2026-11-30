import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    // The app refuses to run without a session secret; tests use a fixed one.
    env: { TIMETABLEX_AUTH_SECRET: 'test-only-secret' },
  },
});
