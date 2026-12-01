import { defineConfig, devices } from '@playwright/test'

// End-to-end tests run against a real backend + frontend.
// Both servers use dedicated ports and a throwaway SQLite DB so they never
// touch the dev servers (5173 / 8000) or the dev database.
function e2ePort(key, fallback) {
  const port = Number(process.env[key] ?? fallback)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${key} must be a TCP port between 1 and 65535`)
  }
  return port
}

const BACKEND_PORT = e2ePort('E2E_BACKEND_PORT', 8010)
const FRONTEND_PORT = e2ePort('E2E_FRONTEND_PORT', 5180)

if (BACKEND_PORT === FRONTEND_PORT) {
  throw new Error('E2E_BACKEND_PORT and E2E_FRONTEND_PORT must be different')
}

export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${FRONTEND_PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: `uv run --project ../.. python e2e/serve_backend.py ${BACKEND_PORT}`,
      url: `${BACKEND_URL}/`,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${FRONTEND_PORT} --strictPort`,
      url: `http://127.0.0.1:${FRONTEND_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        VITE_API_BASE_URL: BACKEND_URL,
      },
    },
  ],
})
