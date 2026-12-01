
import { test as base, Page } from "@playwright/test";
import { envSelector } from "../../../../projects/environment/env-selector.js";
import { getCredentials } from "../../../../sign-in/auth/headless-login.js";
import { Auth0Helper } from "../../../../sign-in/auth/auth0-helper.js";
import path from "path";
import { getDistRoot } from "../../../../shared/paths.js";
import type {
  Environment,
  EnvironmentConfig,
} from "../../../../shared/types/index.js";

type CustomFixtures = {
  environment: Environment;
  envConfig: EnvironmentConfig;
  credentials: {
    username: string;
    password: string;
    auth0ClientId?: string;
  };
  auth0Helper: Auth0Helper;
  authenticatedPage: Page;
  adminPage: Page;
  userPage: Page;
  betaPage: Page;
};

export const test = base.extend<CustomFixtures>({
  // eslint-disable-next-line no-empty-pattern
  environment: async ({}, use) => {
    const env = (process.env.E2E_ENVIRONMENT as Environment) || "local";
    await use(env);
  },

  envConfig: async ({ environment }, use) => {
    const config = await envSelector.loadEnvironment(environment);
    console.log(`[Fixture] Using environment: ${environment}`);
    console.log(`[Fixture] Web URL: ${config.baseUrls.web}`);
    await use(config);
  },

  credentials: async ({ environment }, use) => {
    const creds = await getCredentials("user", environment);
    if (creds) {
      await use({ username: creds.email, password: creds.password });
    } else {
      console.warn(
        "[Fixture] No credentials available - tests will use saved auth state",
      );
      await use({ username: "", password: "" });
    }
  },

  auth0Helper: async ({ envConfig }, use) => {
    if (!envConfig.auth0) {
      throw new Error(
        `auth0Helper fixture needs an "auth0" block in config/environments/${envConfig.name}.json`,
      );
    }
    const helper = new Auth0Helper({
      domain: envConfig.auth0.domain,
      clientId: envConfig.auth0.clientId,
      audience: envConfig.auth0.audience,
    });
    await use(helper);
  },

  authenticatedPage: async ({ page, envConfig }, use) => {
    await page.goto(envConfig.baseUrls.web);

    await page.waitForTimeout(1000);

    await use(page);
  },

  adminPage: async ({ browser }, use) => {
    const sessionEnv = process.env.E2E_ENVIRONMENT || "local";
    console.log(`[Auth] Using saved admin session (${sessionEnv})`);

    const adminAuthPath = path.resolve(
      getDistRoot(),
      `playwright/.auth/admin-${sessionEnv}.json`,
    );

    const context = await browser.newContext({
      storageState: adminAuthPath,
    });
    const page = await context.newPage();

    await page.route("**/api/tou/status*", (route) => {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await page.addInitScript(() => {
      try {
        localStorage.setItem(
          "pref:account:user:changelog.lastSeenVersion",
          JSON.stringify({ _default: "0.2.0" }),
        );
      } catch {
        /* empty */
      }
    });

    await use(page);
    await context.close();
  },

  userPage: async ({ browser }, use) => {
    const sessionEnv = process.env.E2E_ENVIRONMENT || "local";
    console.log(`[Auth] Using saved user session (${sessionEnv})`);

    const userAuthPath = path.resolve(
      getDistRoot(),
      `playwright/.auth/user-${sessionEnv}.json`,
    );

    const context = await browser.newContext({
      storageState: userAuthPath,
    });
    const page = await context.newPage();

    await page.route("**/api/tou/status*", (route) => {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await page.addInitScript(() => {
      try {
        localStorage.setItem(
          "pref:account:user:changelog.lastSeenVersion",
          JSON.stringify({ _default: "0.2.0" }),
        );
      } catch {
        /* empty */
      }
    });

    await use(page);
    await context.close();
  },

  betaPage: async ({ browser }, use) => {
    const sessionEnv = process.env.E2E_ENVIRONMENT || "local";
    console.log(`[Auth] Using saved beta session (${sessionEnv})`);

    const betaAuthPath = path.resolve(
      getDistRoot(),
      `playwright/.auth/beta-${sessionEnv}.json`,
    );

    const context = await browser.newContext({
      storageState: betaAuthPath,
    });
    const page = await context.newPage();

    await page.route("**/api/tou/status*", (route) => {
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await page.addInitScript(() => {
      try {
        localStorage.setItem(
          "pref:account:user:changelog.lastSeenVersion",
          JSON.stringify({ _default: "0.2.0" }),
        );
      } catch {
        /* empty */
      }
    });

    await use(page);
    await context.close();
  },
});

export { expect } from "@playwright/test";

