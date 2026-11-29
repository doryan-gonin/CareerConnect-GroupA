import { defineConfig, devices } from "@playwright/test";

// Only target the public beta URL. The launcher reads fixture credentials from stdin.
export default defineConfig({
  testDir: "./e2e-live",
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  use: {
    baseURL: "https://careerconnect-beta.joojoo-lab.xyz",
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  workers: 1,
  retries: 0,
  preserveOutput: "never",
  outputDir: "./test-results/live",
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
});
