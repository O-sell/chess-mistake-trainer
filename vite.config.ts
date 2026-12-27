import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify((process.env.GITHUB_SHA ?? 'dev').slice(0, 7)) },
  plugins: [VitePWA({
    registerType: 'autoUpdate',
    manifest: {
      name: 'ミス復習', short_name: 'ミス復習', lang: 'ja', display: 'standalone', start_url: './', scope: './',
      background_color: '#f6f4ee', theme_color: '#2f5d50',
      icons: [192, 512].map((s) => ({ src: `icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' as const })),
    },
    workbox: { globPatterns: ['**/*.{html,js,css,svg,png,wasm,txt}'], maximumFileSizeToCacheInBytes: 5_000_000 },
  })],
  test: { include: ['tests/**/*.test.ts'] },
})
