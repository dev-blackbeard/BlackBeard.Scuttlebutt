import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/sim/**/*.test.ts', 'tests/api/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 60000,
  },
})
