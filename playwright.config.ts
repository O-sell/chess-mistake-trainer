import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'e2e', timeout: 60_000,
  use: { baseURL: 'http://localhost:4173', viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, locale: 'ja-JP', serviceWorkers: 'block' },
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: false },
})
