import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { telemetrySink } from './telemetry/plugin.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), telemetrySink()],
  test: {
    // Full-game contracts are synchronous CPU workloads. Running several in
    // parallel makes their local timeouts measure worker contention instead
    // of the behavior under test. Keep the standard repository gate
    // deterministic without requiring a special command-line flag.
    fileParallelism: false,
    maxWorkers: 1,
    // Some contracts simulate several full campaigns. They outlast Vitest's
    // 5-second default on a normal laptop without anything being wrong.
    testTimeout: 120_000,
  },
  server: {
    // Respect the port assigned by preview tooling; fall back to Vite default.
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
    strictPort: false,
  },
})
