import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'

// Tests point local D1 at a throwaway folder. The deploy script points the build at the
// generated Wrangler file that carries the real database id (see scripts/deploy.mjs).
const persistPath = process.env.SCUTTLEBUTT_PERSIST
const configPath = process.env.SCUTTLEBUTT_WRANGLER_CONFIG

export default defineConfig({
  plugins: [
    react(),
    cloudflare({
      ...(configPath ? { configPath } : {}),
      ...(persistPath ? { persistState: { path: persistPath } } : {}),
    }),
  ],
})
