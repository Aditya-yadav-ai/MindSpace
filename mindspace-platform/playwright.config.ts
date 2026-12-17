import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  webServer: {
    command: "npm --workspace=@mindspace/web run start -- --port 3100",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: !process.env["CI"],
    timeout: 60_000,
  },
});
