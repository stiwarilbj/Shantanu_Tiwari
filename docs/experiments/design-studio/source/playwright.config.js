import { defineConfig } from '@playwright/test'

const port = 43181

// The tests run against the development server so they can also reach the drawing engine directly.
export default defineConfig({
  testDir: './browser',
  fullyParallel: true,
  workers: 3,
  timeout: 60000,
  use: {
    actionTimeout: 8000,
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1280, height: 820 },
    permissions: ['clipboard-read', 'clipboard-write'],
  },
  webServer: { command: `npx vite --port ${port} --strictPort`, url: `http://localhost:${port}`, reuseExistingServer: true },
})
