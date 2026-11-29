import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4173/sketch/',
    viewport: { width: 1440, height: 900 },
    trace: 'off',
    // point at a preinstalled Chromium if the bundled one isn't downloaded
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: { command: 'npm run build && npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173/sketch/', reuseExistingServer: true, timeout: 120_000 },
});
