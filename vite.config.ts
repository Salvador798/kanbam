import { defineConfig } from 'vitest/config';

export default defineConfig({
  publicDir: 'src/public',
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts', 'tests/contract/**/*.test.ts', 'tests/migration/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'dom',
          environment: 'happy-dom',
          include: ['tests/ui/**/*.test.ts'],
        },
      },
    ],
  },
});
