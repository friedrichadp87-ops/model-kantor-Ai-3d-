import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

const deployedBaseUrl = process.env.BASE_URL;
const baseURL = deployedBaseUrl || 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.mjs',
  fullyParallel: false,
  workers: process.env.CI ? 1 : undefined,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: {
    timeout: 20_000,
  },
  reporter: [
    ['list'],
    [
      'html',
      {
        outputFolder: process.env.PW_REPORT_DIR || 'playwright-report',
        open: 'never',
      },
    ],
  ],
  outputDir: path.resolve(process.cwd(), process.env.PW_OUTPUT_DIR || 'test-results'),
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    headless: true,
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
    launchOptions: {
      args: [
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--use-angle=swiftshader',
      ],
    },
  },
  ...(deployedBaseUrl
    ? {}
    : {
        webServer: {
          command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
});
