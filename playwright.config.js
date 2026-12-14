// Browser (end-to-end) tests: npm run test:e2e
// Starts the app on a local test database (tests/e2e/server.js) and drives Chromium through real pages.
// Needs a local MongoDB, like the integration tests. First run once: npx playwright install chromium
const { defineConfig, devices } = require("@playwright/test");

const PORT = Number(process.env.E2E_PORT) || 4317;

module.exports = defineConfig({
    testDir: "tests/e2e",
    tsconfig: "./tests/e2e/tsconfig.json",
    testMatch: /.*\.spec\.js$/,
    timeout: 60_000,
    expect: { timeout: 10_000 },
    fullyParallel: false,
    workers: 1,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : "list",
    use: {
        baseURL: `http://127.0.0.1:${PORT}`,
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
        ...devices["Desktop Chrome"],
    },
    webServer: {
        command: "node tests/e2e/server.js",
        url: `http://127.0.0.1:${PORT}/healthz`,
        reuseExistingServer: false,
        timeout: 60_000,
        stdout: "ignore",
        stderr: "pipe",
    },
});
