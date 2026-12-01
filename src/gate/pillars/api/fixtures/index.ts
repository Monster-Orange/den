
import { test as base, request } from "@playwright/test";
import { envSelector } from "../../../../projects/environment/env-selector.js";
import { getApiToken } from "../../../../sign-in/auth/api-token.js";
import { openApiValidator } from "./openapi-validator.js";
import type {
  Environment,
  EnvironmentConfig,
} from "../../../../shared/types/index.js";
import type { APIRequestContext } from "@playwright/test";

type CustomFixtures = {
  environment: Environment;
  envConfig: EnvironmentConfig;
  apiContext: APIRequestContext;
  adminToken: string;
  userToken: string;
  adminContext: APIRequestContext;
  userContext: APIRequestContext;
  authenticatedContext: APIRequestContext;
  accessToken: string;
  validator: typeof openApiValidator;
};

export const test = base.extend<CustomFixtures>({
  // eslint-disable-next-line no-empty-pattern
  environment: async ({}, use) => {
    const env = (process.env.E2E_ENVIRONMENT as Environment) || "local";
    await use(env);
  },

  envConfig: async ({ environment }, use) => {
    const config = await envSelector.loadEnvironment(environment);
    await use(config);
  },


  adminToken: async ({ environment }, use) => {
    const token = await getApiToken("admin", environment);
    await use(token);
  },

  userToken: async ({ environment }, use) => {
    const token = await getApiToken("user", environment);
    await use(token);
  },

  accessToken: async ({ adminToken }, use) => {
    await use(adminToken);
  },


  apiContext: async ({ envConfig }, use) => {
    const context = await request.newContext({
      baseURL: envConfig.baseUrls.api,
      extraHTTPHeaders: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
    });
    await use(context);
    await context.dispose();
  },

  adminContext: async ({ envConfig, adminToken }, use) => {
    const context = await request.newContext({
      baseURL: envConfig.baseUrls.api,
      extraHTTPHeaders: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
    });
    await use(context);
    await context.dispose();
  },

  userContext: async ({ envConfig, userToken }, use) => {
    const context = await request.newContext({
      baseURL: envConfig.baseUrls.api,
      extraHTTPHeaders: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
    });
    await use(context);
    await context.dispose();
  },

  authenticatedContext: async ({ adminContext }, use) => {
    await use(adminContext);
  },

  // eslint-disable-next-line no-empty-pattern
  validator: async ({}, use) => {
    await use(openApiValidator);
  },
});

export { expect } from "@playwright/test";
