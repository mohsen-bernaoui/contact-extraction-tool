import { defineConfig, devices } from '@playwright/test';

// Runs against the Docker Compose stack: `docker compose up --build` first, on an empty database.
export default defineConfig({
  testDir: './tests',
  // The tests share one database, so they run one at a time and in order.
  workers: 1,
  use: {
    baseURL: process.env['BASE_URL'] ?? 'http://localhost:8097',
    channel: process.env['BROWSER_CHANNEL'],
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
