import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@contracts': path.resolve(import.meta.dirname, '../server/src/contracts'),
      '@': import.meta.dirname,
    },
  },
  test: { environment: 'jsdom', globals: true, include: ['test/**/*.test.tsx'] },
});
