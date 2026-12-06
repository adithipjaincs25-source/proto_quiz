import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    globals: false,
    environment: 'node',
    fileParallelism: false,
    include: ['tests/**/*.test.ts', 'src/modules/**/tests/**/*.test.ts'],
    testTimeout: 10000,
    hookTimeout: 10000,
  },
});
