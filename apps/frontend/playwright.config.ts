import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

const FRONTEND_PORT = 3100;
const BACKEND_PORT = 5055;
const HAS_SYSTEM_CHROME =
  !process.env.CI && fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${FRONTEND_PORT}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'pnpm --filter @lensvault/backend exec tsx tests/e2e-server.ts',
      cwd: '../..',
      url: `http://localhost:${BACKEND_PORT}/api/v1/health/live`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `pnpm --filter @lensvault/frontend exec next dev --port ${FRONTEND_PORT}`,
      cwd: '../..',
      url: `http://localhost:${FRONTEND_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        NEXT_PUBLIC_API_URL: `http://localhost:${BACKEND_PORT}/api/v1`,
        NEXT_PUBLIC_MAX_FILE_SIZE_BYTES: '10485760',
      },
    },
  ],
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(HAS_SYSTEM_CHROME ? { channel: 'chrome' } : {}),
      },
    },
  ],
});
