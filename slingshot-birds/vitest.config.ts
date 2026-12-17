import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // 视图层与入口由 Playwright E2E 覆盖（上游 TASK-034/039/040 明确不设 Node DOM 单测），
      // 不纳入 Node 单元/集成覆盖率分母；其余源码统一受阈值门禁约束。
      exclude: ['src/vite-env.d.ts', 'src/ui/views/**'],
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
      thresholds: {
        lines: 70,
        'src/core/**/*.ts': {
          lines: 85,
        },
      },
    },
  },
});
