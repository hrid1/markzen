import { env } from 'node:process';
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  use: {
    ...devices['Desktop Chrome'],
    channel: 'chrome',
    baseURL: env.MARKZEN_E2E_DASHBOARD_ORIGIN ?? 'http://127.0.0.1:3100',
  },
  workers: 1,
  reporter: 'list',
});
