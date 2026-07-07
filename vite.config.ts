import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { telemetrySink } from './telemetry/plugin.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), telemetrySink()],
  server: {
    // Respect the port assigned by preview tooling; fall back to Vite default.
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
    strictPort: false,
  },
})
