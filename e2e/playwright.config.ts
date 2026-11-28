import {defineConfig, devices} from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  outputDir: './output/test-results',
  // One server and one user for the whole run: specs share playback state, so run them one at a time.
  fullyParallel: false,
  workers: 1,
  // No retries: a flaky spec should fail and be fixed at the root.
  retries: 0,
  forbidOnly: !!process.env['CI'],
  reporter: [['list'], ['html', {outputFolder: './output/report', open: 'never'}]],
  globalSetup: './tests/global-setup.ts',
  expect: {timeout: 15_000},
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://mix-server:5225',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: [
        '--autoplay-policy=no-user-gesture-required',
        // The stack is plain http on a docker network host name; real deployments sit behind https.
        '--unsafely-treat-insecure-origin-as-secure=http://mix-server:5225',
      ],
    },
  },
  projects: [
    {
      name: 'first-login',
      testMatch: /first-login\.setup\.ts/,
      use: {...devices['Desktop Chrome']},
    },
    {
      name: 'chromium',
      testMatch: /\.spec\.ts/,
      dependencies: ['first-login'],
      use: {...devices['Desktop Chrome']},
    },
  ],
});
