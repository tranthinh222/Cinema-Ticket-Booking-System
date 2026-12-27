import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4174",
    browserName: "chromium",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4174 --strictPort --bypass-lock",
    url: "http://127.0.0.1:4174",
    reuseExistingServer: !process.env.CI && !process.env.E2E_API_BASE_URL,
    env: { VITE_API_BASE_URL: process.env.E2E_API_BASE_URL || "/api" },
  },
});
