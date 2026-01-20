import { defineConfig, devices } from '@playwright/test';
import path from 'path';

/**
 * Playwright configuration for GA4 Network Capture Extension
 *
 * Projects:
 * - unit: Pure function tests (no browser required)
 * - integration: IndexedDB and ZIP export tests (browser context)
 * - e2e-extension: Chrome extension loading and GA4 capture tests
 */
export default defineConfig({
  testDir: './tests',

  // Run tests in parallel within each file
  fullyParallel: true,

  // Fail the build on CI if you accidentally left test.only in the source code
  forbidOnly: !!process.env.CI,

  // Retry on CI only
  retries: process.env.CI ? 2 : 0,

  // Opt out of parallel tests on CI
  workers: process.env.CI ? 1 : undefined,

  // Reporter configuration
  reporter: [
    ['html', { outputFolder: 'test-results/html-report' }],
    ['list']
  ],

  // Global timeout
  timeout: 30000,

  // Expect timeout
  expect: {
    timeout: 5000
  },

  // Output directory for test artifacts
  outputDir: 'test-results/artifacts',

  projects: [
    // Tier 1: Unit Tests - Pure function tests
    {
      name: 'unit',
      testDir: './tests/unit',
      testMatch: '**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
      },
    },

    // Tier 2: Integration Tests - IndexedDB and ZIP export
    {
      name: 'integration',
      testDir: './tests/integration',
      testMatch: '**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        // Allow service workers for IndexedDB tests
        serviceWorkers: 'allow',
      },
    },

    // Tier 3: E2E Tests - GA4 pattern and logic tests (no extension required)
    {
      name: 'e2e-extension',
      testDir: './tests/e2e',
      testMatch: '**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        // Standard browser for pattern/logic tests
        actionTimeout: 10000,
        navigationTimeout: 30000,
      },
    },
  ],
});
