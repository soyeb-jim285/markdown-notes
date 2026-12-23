import { defineConfig } from '@playwright/test'

// Without BASE_URL the built server is started with an empty database: run `npm run build` first.
// With BASE_URL the tests run against that address, such as a container. They create notes there.
const own = 'http://localhost:3120'
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: 'list',
  use: { baseURL: process.env.BASE_URL ?? own, viewport: { width: 1440, height: 900 } }, // no trace: its page snapshots alone take half a second in the 100 KB test,
  webServer: process.env.BASE_URL
    ? undefined
    : { command: 'rm -rf test-results/data && DATA_DIR=test-results/data PORT=3120 SCALAR_FILE=dist/scalar.js node dist/server.js', url: `${own}/api/health`, reuseExistingServer: false },
})
