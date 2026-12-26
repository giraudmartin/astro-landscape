import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:5196'

export default defineConfig({
  testDir: './e2e',
  outputDir: 'artifacts/tests/browser',
  reporter: [['list'], ['html', { outputFolder: 'artifacts/tests/html', open: 'never' }]],
  workers: 1,
  forbidOnly: true,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    browserName: 'chromium', channel: 'chromium',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    serviceWorkers: 'block',
    actionTimeout: 15_000,
    trace: 'retain-on-failure', screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'bureau', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    ...(process.env.E2E_PREVIEW === '1' ? [{
      name: 'production',
      testMatch: '**/*.prod.mjs',
      use: { baseURL: 'http://127.0.0.1:4196', viewport: { width: 1440, height: 900 } },
    }] : []),
  ],
  globalSetup: './e2e/server.mjs',
})
