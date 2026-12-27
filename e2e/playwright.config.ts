// Project: Via Nostra
// File: e2e/playwright.config.ts
// Purpose: Settings for the browser tests. Tests run one at a time in Chromium against
//          the website on http://localhost:3000 and the API on http://127.0.0.1:3001.
//          If those servers are not already running, the tests start them. An API they start
//          has no request limits, because every test comes from this one computer.

import { defineConfig, devices } from '@playwright/test';

const WEB = process.env.E2E_WEB_URL ?? 'http://localhost:3000';
const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:3001/api/v1';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run dev',
      cwd: '../backend',
      env: { RATE_LIMITS: 'off' },
      url: `${API}/health`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'npm run dev',
      cwd: '../frontend',
      url: WEB,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});

// File: e2e/playwright.config.ts
// END OF FILE