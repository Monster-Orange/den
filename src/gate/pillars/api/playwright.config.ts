
import { defineConfig } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import { getDistRoot } from "../../../shared/paths.js";
import { distPath, enginePath } from "../../../shared/engine.js";

function getApiBaseUrl(): string {
  if (process.env.BASE_API_URL) return process.env.BASE_API_URL;

  const env = process.env.E2E_ENVIRONMENT || "local";
  try {
    const configPath = path.join(
      getDistRoot(),
      `config/environments/${env}.json`,
    );
    const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    const url = config.baseUrls?.api;
    if (url) return url;
  } catch {
    /* empty */
  }

  return "http://localhost:4000";
}

export default defineConfig({
  testDir: "./tests",

  globalSetup: enginePath("src/gate/pillars/api/global-setup.ts"),

  fullyParallel: true,

  forbidOnly: !!process.env.CI,

  retries: process.env.CI ? 2 : 0,

  workers: process.env.CI ? 1 : undefined,

  reporter: [
    [
      "html",
      {
        outputFolder:
          process.env.PLAYWRIGHT_HTML_REPORT || distPath("playwright-report"),
        open: "never",
      },
    ],
    ["list"],
    ["junit", { outputFile: distPath("reports", "junit-api-results.xml") }],
  ],

  use: {
    baseURL: getApiBaseUrl(),

    extraHTTPHeaders: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },

    timeout: 30000,
  },

  projects: [
    {
      name: "api",
      use: {},
    },
  ],

  timeout: 60000,

  expect: {
    timeout: 10000,
  },
});
