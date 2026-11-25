import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'src/domain/money.ts',
        'src/domain/payroll.ts',
        'src/domain/sickLeave.ts',
        'src/domain/ytd.ts',
        'src/domain/periods.ts',
      ],
      reporter: ['text', 'html'],
    },
  },
});
