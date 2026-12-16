import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: { assetsInlineLimit: 0 },
  test: { environment: 'jsdom', include: ['tests/**/*.test.{mjs,ts,tsx}'], restoreMocks: true },
});
