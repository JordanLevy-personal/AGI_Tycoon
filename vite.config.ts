import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { telemetrySink } from './telemetry/plugin.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), telemetrySink()],
  test: {
    // Half the cores, so a run leaves the machine usable.
    maxWorkers: '50%',
    // Some contracts simulate several full campaigns, and how long that takes
    // depends on what else the machine is doing. These limits only catch a
    // hang. Do not add tighter ones per test: they fail when the machine is
    // busy, and a timed-out test keeps running into the tests after it.
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
  server: {
    // Respect the port assigned by preview tooling; fall back to Vite default.
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
    strictPort: false,
  },
})
