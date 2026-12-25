import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  timeout: 30_000,
  globalTimeout: 10 * 60_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:8768',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'webkit-iphone',
      use: { ...devices['iPhone 13'] },
      // Playwright's service-worker inspection is supported in Chromium.
      testIgnore: '**/pwa.spec.js',
    },
  ],
  webServer: {
    command: 'node tests/browser/support/server.mjs',
    url: 'http://127.0.0.1:8768/time-tracker/',
    reuseExistingServer: false,
    timeout: 10_000,
  },
});
