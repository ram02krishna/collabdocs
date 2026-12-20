import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Component tests render TSX; Next compiles JSX itself, so tell esbuild to use the automatic runtime.
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'apps/web'),
      '@collabdocs/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
      '@collabdocs/crdt': path.resolve(__dirname, 'packages/crdt/src/index.ts'),
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts', 'apps/**/*.test.tsx'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.next/**'],
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    poolOptions: {
      threads: {
        execArgv: ['--no-experimental-webstorage'],
      },
      forks: {
        execArgv: ['--no-experimental-webstorage'],
      },
    },
  },
});
