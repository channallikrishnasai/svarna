import { defineConfig } from "@playwright/test";

// Starts the counter server on its own data folder and runs the browser tests against it. All data is DEMO data.
// Set PW_CHROMIUM to a Chromium executable to use a browser already on this machine; otherwise Playwright's own
// browser is used (install it with: npx playwright install chromium).
const executablePath = process.env.PW_CHROMIUM || undefined;

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3900",
    trace: "retain-on-failure",
    launchOptions: { executablePath },
  },
  webServer: {
    command: "npm start",
    url: "http://127.0.0.1:3900/api/info",
    reuseExistingServer: false,
    env: { PORT: "3900", DATA_DIR: "e2e/.data", LENDER_KEY: "e2e-lender-key", GEMINI_API_KEY: "" },
    timeout: 60_000,
  },
});
