import {defineConfig, devices} from '@playwright/test';

// Tier 4 smoke run (../smoke-real-media.sh): one spec, one worker, no retries, everything kept as evidence.
export default defineConfig({
  testDir: '.',
  testMatch: /smoke\.spec\.ts/,
  outputDir: '/e2e/smoke-output/test-results',
  workers: 1,
  retries: 0,
  timeout: 180_000,
  reporter: [['list'], ['html', {outputFolder: '/e2e/smoke-output/report', open: 'never'}]],
  expect: {timeout: 30_000},
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://mix-server:5225',
    trace: 'on',
    screenshot: 'on',
    launchOptions: {
      args: [
        '--autoplay-policy=no-user-gesture-required',
        '--unsafely-treat-insecure-origin-as-secure=http://mix-server:5225',
      ],
    },
  },
});
