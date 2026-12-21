import { defineConfig } from 'vitest/config';

// Testes de integração do Worker (Node + Postgres real). Ver worker/api.test.ts.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['worker/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
