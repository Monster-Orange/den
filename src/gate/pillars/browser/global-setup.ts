
import { type FullConfig } from "@playwright/test";
import * as path from "path";
import * as fs from "fs";
import {
  getCredentials,
  headlessLogin,
} from "../../../sign-in/auth/headless-login.js";
import { envSelector } from "../../../projects/environment/env-selector.js";
import type {
  BrowserLoginConfig,
  Environment,
} from "../../../shared/types/index.js";
import { getDistRoot } from "../../../shared/paths.js";

import { product } from "../../../shared/product.js";
const AUTH_DIR = path.resolve(getDistRoot(), "playwright/.auth");

async function login(
  role: "admin" | "user" | "beta",
  baseUrl: string,
  environment: Environment,
  browserLogin?: BrowserLoginConfig,
): Promise<void> {
  const authFile = path.join(AUTH_DIR, `${role}-${environment}.json`);
  const creds = await getCredentials(role, environment);
  if (!creds) {
    const localHint =
      role === "admin"
        ? `  Local: make auth-configure env=${environment}  (sets up your admin account)\n`
        : `  Local: sign in to the secrets backend; the ${role} account comes from test_accounts in the org config\n`;
    throw new Error(
      `No credentials for ${role}.\n` +
        localHint +
        `  CI: set E2E_${role.toUpperCase()}_EMAIL / E2E_${role.toUpperCase()}_PASSWORD`,
    );
  }
  await headlessLogin(
    role,
    baseUrl,
    creds.email,
    creds.password,
    authFile,
    browserLogin,
  );
}

async function globalSetup(_config: FullConfig) {
  const environment = (process.env.E2E_ENVIRONMENT as Environment) || "local";
  const envConfig = await envSelector.loadEnvironment(environment);
  const baseUrl = envConfig.baseUrls.web;
  const browserLogin = envConfig.auth?.browser;

  console.log(`\n🏥 Health check: ${baseUrl}\n`);
  try {
    const response = await fetch(baseUrl, {
      method: "GET",
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok && response.status !== 401 && response.status !== 403) {
      console.error(`❌ Host returned error status: ${response.status}`);
      console.error(`   URL: ${baseUrl}`);
      console.error(
        `\n💡 Make sure the app is running before running tests.\n`,
      );
      process.exit(1);
    }

    console.log(`✅ Host is reachable (status: ${response.status})\n`);
  } catch (error: unknown) {
    const isLocalUrl = baseUrl.startsWith("http://");

    console.error(`❌ Cannot reach host: ${baseUrl}`);
    console.error(`   Error: ${(error as Error).message}`);
    if (isLocalUrl) {
      console.error(`\n💡 The app does not appear to be running.`);
      console.error(
        `   Start it first (for example: ${product().cli} up, or the app repo's own make up).\n`,
      );
    } else {
      console.error(`\n💡 Cannot reach ${baseUrl}. Check your network.\n`);
    }
    process.exit(1);
  }

  console.log("🔐 Authenticating (admin + user + beta in parallel)...\n");

  if (!fs.existsSync(AUTH_DIR)) {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
  }

  try {
    await Promise.all([
      login("admin", baseUrl, environment, browserLogin),
      login("user", baseUrl, environment, browserLogin),
    ]);
  } catch (err: unknown) {
    console.error(`\n❌ Authentication failed: ${(err as Error).message}\n`);
    process.exit(1);
  }

  try {
    await login("beta", baseUrl, environment, browserLogin);
  } catch (err: unknown) {
    console.warn(`\n⚠️  Beta login skipped: ${(err as Error).message}`);
    console.warn(
      `   Ensure the beta test account exists for ${environment}.\n`,
    );
  }

  for (const role of ["admin", "user", "beta"]) {
    const bare = path.join(AUTH_DIR, `${role}.json`);
    const target = `${role}-${environment}.json`;
    if (fs.existsSync(bare)) fs.unlinkSync(bare);
    fs.symlinkSync(target, bare);
  }

  console.log("\n✅ Pre-flight checks complete\n");
}

export default globalSetup;
