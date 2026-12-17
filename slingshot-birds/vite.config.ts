import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    base: './',
    define: {
      __TEST_HOOKS__: JSON.stringify(env.VITE_TEST_HOOKS === 'true'),
    },
    build: {
      target: ['chrome80', 'edge79', 'safari13.1', 'firefox72'],
      sourcemap: false,
      cssCodeSplit: true,
    },
  };
});
