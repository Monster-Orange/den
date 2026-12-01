
import { chromium } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import type { BrowserLoginConfig, Environment } from "../../shared/types/index.js";
import { getDistRoot } from "../../shared/paths.js";
import { PLAYWRIGHT_AUTH_DIR } from "../../secrets/credential-paths.js";
import { getSecretsProvider } from "../../secrets/stores/index.js";
import { sharedTestAccount } from "./test-accounts.js";

import { product } from "../../shared/product.js";
const PROJECT_ROOT = getDistRoot();

const AUTH_DIR = path.resolve(PROJECT_ROOT, PLAYWRIGHT_AUTH_DIR);

const LOCAL_CONFIG_DIR = path.resolve(PROJECT_ROOT, "config/local");

interface AdminAuthConfig {
  email: string;
  opRef: string;
  itemId?: string;
  vaultId?: string;
  fieldLabel?: string;
}

function loadAdminConfig(environment: Environment): AdminAuthConfig | null {
  const candidates = [
    path.join(LOCAL_CONFIG_DIR, `admin-auth-${environment}.json`),
    path.join(LOCAL_CONFIG_DIR, "admin-auth.json"),
  ];
  for (const configPath of candidates) {
    try {
      if (!fs.existsSync(configPath)) continue;
      return JSON.parse(
        fs.readFileSync(configPath, "utf-8"),
      ) as AdminAuthConfig;
    } catch {
      continue;
    }
  }
  return null;
}

async function opGetField(opts: {
  item: string;
  vault?: string;
  field: string;
}): Promise<string> {
  return getSecretsProvider().get({
    vault: opts.vault ?? "",
    item: opts.item,
    field: opts.field,
  });
}

const ENV_PREFIX: Record<"admin" | "user" | "beta" | "root_admin", string> = {
  admin: "E2E_ADMIN",
  user: "E2E_USER",
  beta: "E2E_BETA",
  root_admin: "E2E_ROOT_ADMIN",
};

export async function getCredentials(
  role: "admin" | "user" | "beta" | "root_admin",
  environment: Environment,
): Promise<{ email: string; password: string } | null> {
  const prefix = ENV_PREFIX[role];
  const envEmail = process.env[`${prefix}_EMAIL`];
  const envPassword = process.env[`${prefix}_PASSWORD`];
  if (envEmail && envPassword) {
    console.log(`  Using ENV var credentials for ${role}`);
    return { email: envEmail, password: envPassword };
  }

  try {
    const shared = sharedTestAccount(role, environment);
    if (shared) {
      const password = await opGetField({
        item: shared.ref.item,
        vault: shared.ref.vault,
        field: shared.ref.field,
      });
      console.log(
        `  Using secrets-backend credentials for ${role} (${shared.email})`,
      );
      return { email: shared.email, password };
    }

    if (role === "admin" || role === "root_admin") {
      const adminConfig = loadAdminConfig(environment);
      if (adminConfig?.email && adminConfig?.opRef) {
        const password = await opGetField({
          item: adminConfig.itemId ?? adminConfig.opRef,
          vault: adminConfig.vaultId,
          field: adminConfig.fieldLabel ?? "password",
        });
        console.log(
          `  Using secrets-backend credentials for ${role} (${adminConfig.email})`,
        );
        return { email: adminConfig.email, password };
      }
      console.log(
        `  No admin config for ${environment} — run: make auth-configure env=${environment}`,
      );
    } else {
      console.log(
        `  No shared ${role} account for ${environment} — set test_accounts.roles.${role} in the org config`,
      );
    }
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    if (
      msg.includes("not signed in") ||
      msg.includes("sign in") ||
      msg.includes("ENOENT") ||
      msg.includes("not found") ||
      msg.includes("command not found")
    ) {
      console.log(
        `  Secrets backend unavailable — sign in (make ${product().cli}-setup-secrets)`,
      );
    } else {
      console.log(`  Secrets backend error: ${msg.split("\n")[0]}`);
    }
  }

  return null;
}

/* istanbul ignore next */
export async function headlessLogin(
  role: "admin" | "user" | "beta",
  baseUrl: string,
  email: string,
  password: string,
  outputPath?: string,
  login: BrowserLoginConfig = {},
): Promise<void> {
  const env = process.env.E2E_ENVIRONMENT || "local";
  const authFile = outputPath ?? path.join(AUTH_DIR, `${role}-${env}.json`);

  console.log(`  Logging in: ${role} (${email})`);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    const loginPath = login.loginPath ?? "/";
    const loginUrl = `${baseUrl.replace(/\/$/, "")}${loginPath.startsWith("/") ? "" : "/"}${loginPath}`;
    const appOrigin = new URL(baseUrl).origin;
    await page.goto(loginUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });

    await page.waitForURL((url) => url.origin !== appOrigin, {
      timeout: 15000,
    });

    await page.fill('input[name="username"], input[type="email"]', email, {
      timeout: 10000,
    });

    const continueBtn = page.locator(
      'button:has-text("Continue"), button[name="action"][value="default"]',
    );
    if ((await continueBtn.count()) > 0) {
      await continueBtn.first().click();
      await page.waitForTimeout(500);
    }

    await page.fill(
      'input[name="password"], input[type="password"]',
      password,
      { timeout: 10000 },
    );

    await page.click('button[type="submit"], button[name="action"]', {
      timeout: 10000,
    });

    await page.waitForURL((url) => url.origin === appOrigin, {
      timeout: 30000,
    });

    console.log(`  ✓ ${role} authenticated → ${page.url()}`);

    if (!fs.existsSync(AUTH_DIR)) {
      fs.mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
    }
    await context.storageState({ path: authFile });
    fs.chmodSync(authFile, 0o600);
  } finally {
    await browser.close();
  }
}
