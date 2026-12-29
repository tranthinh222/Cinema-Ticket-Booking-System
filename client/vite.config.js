import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// https://vite.dev/config/
export default defineConfig({
  test: {
    include: ["src/**/*.test.{js,jsx}"],
    maxWorkers: 4,
    // Slow CI runners need more than the 1 s / 5 s defaults for lazy pages.
    setupFiles: ["./src/test/setup.js"],
    testTimeout: 20_000,
  },
  server: {
    proxy: {
      "/api": {
        target: process.env.E2E_API_BASE_URL ? new URL(process.env.E2E_API_BASE_URL).origin : "http://127.0.0.1:3000",
        ws: true,
      },
    },
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
