import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 3100, open: false },
  build: { outDir: 'dist', sourcemap: true },
  test: {
    globals: true,
    environment: 'node',
    // Whole matches are played out; the machine that publishes the site is slower than this one.
    testTimeout: 60000,
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
  },
});
