
import * as fs from "fs/promises";
import { chromium } from "@playwright/test";
import type { BrowserLoginConfig } from "../../shared/types/index.js";

interface StorageState {
  cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite: "Strict" | "Lax" | "None";
  }>;
  origins: Array<{
    origin: string;
    localStorage: Array<{
      name: string;
      value: string;
    }>;
  }>;
}

export async function refreshAuthIfNeeded(
  authFilePath: string,
  baseUrl: string,
  login: BrowserLoginConfig = {},
): Promise<boolean> {
  const signedInPath = normalisePath(login.signedInPath ?? "/");
  try {
    const fileExists = await fs
      .access(authFilePath)
      .then(() => true)
      .catch(() => false);
    if (!fileExists) {
      console.log(`⚠️  No auth session found at: ${authFilePath}`);
      return false;
    }

    const storageStateContent = await fs.readFile(authFilePath, "utf-8");
    const storageState: StorageState = JSON.parse(storageStateContent);

    const isValid = await checkTokenValidity(
      storageState,
      baseUrl,
      signedInPath,
    );

    if (isValid) {
      console.log("✓ Auth session is still valid");
      return true;
    }

    console.log("⚠️  Auth session expired, attempting to refresh...");

    const refreshed = await attemptRefresh(
      authFilePath,
      baseUrl,
      storageState,
      signedInPath,
    );

    if (refreshed) {
      console.log("✓ Auth session refreshed successfully");
      return true;
    } else {
      console.log(
        "❌ Could not refresh auth session - manual re-authentication required",
      );
      return false;
    }
  } catch (error) {
    console.warn(`Token refresh check failed: ${(error as Error).message}`);
    return false;
  }
}

function normalisePath(p: string): string {
  return p.startsWith("/") ? p : `/${p}`;
}

export function isSignedInUrl(
  href: string,
  baseUrl: string,
  signedInPath: string,
): boolean {
  try {
    const url = new URL(href);
    if (url.origin !== new URL(baseUrl).origin) return false;
    const prefix = signedInPath.replace(/\/+$/, "");
    return (
      prefix === "" ||
      url.pathname === prefix ||
      url.pathname.startsWith(`${prefix}/`)
    );
  } catch {
    return false;
  }
}

async function settleOnApp(
  page: { waitForURL(fn: (url: URL) => boolean, o: object): Promise<void> },
  baseUrl: string,
): Promise<void> {
  const appOrigin = new URL(baseUrl).origin;
  try {
    await page.waitForURL((url) => url.origin === appOrigin, {
      timeout: 5000,
    });
  } catch {
    /* empty */
  }
}

async function checkTokenValidity(
  storageState: StorageState,
  baseUrl: string,
  signedInPath: string,
): Promise<boolean> {
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ storageState });
    const page = await context.newPage();

    await page.goto(baseUrl.replace(/\/$/, "") + signedInPath, {
      waitUntil: "domcontentloaded",
      timeout: 10000,
    });
    await settleOnApp(page, baseUrl);

    return isSignedInUrl(page.url(), baseUrl, signedInPath);
  } catch (error) {
    const errorMsg = (error as Error).message;
    if (
      errorMsg.includes("ERR_NAME_NOT_RESOLVED") ||
      errorMsg.includes("ERR_CONNECTION_REFUSED")
    ) {
      console.log("  ℹ️  Cannot reach app - skipping validation");
      return true;
    }
    console.warn(`  Token validity check failed: ${errorMsg}`);
    return false;
  } finally {
    await browser?.close();
  }
}

async function attemptRefresh(
  authFilePath: string,
  baseUrl: string,
  oldStorageState: StorageState,
  signedInPath: string,
): Promise<boolean> {
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ storageState: oldStorageState });
    const page = await context.newPage();

    await page.goto(baseUrl, {
      waitUntil: "networkidle",
      timeout: 30000,
    });
    await settleOnApp(page, baseUrl);

    await page.goto(baseUrl.replace(/\/$/, "") + signedInPath, {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    await settleOnApp(page, baseUrl);

    const isAuthenticated = isSignedInUrl(page.url(), baseUrl, signedInPath);

    if (isAuthenticated) {
      await context.storageState({ path: authFilePath });
      return true;
    }

    return false;
  } catch (error) {
    const errorMsg = (error as Error).message;
    if (
      errorMsg.includes("ERR_NAME_NOT_RESOLVED") ||
      errorMsg.includes("ERR_CONNECTION_REFUSED")
    ) {
      console.log("  ℹ️  Cannot reach app - skipping refresh");
      return true;
    }
    console.warn(`  Token refresh attempt failed: ${errorMsg}`);
    return false;
  } finally {
    await browser?.close();
  }
}

function getTokenExpiry(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(parts[1], "base64").toString());
    return payload.exp || null;
  } catch {
    return null;
  }
}

export function isTokenExpired(token: string): boolean {
  const expiry = getTokenExpiry(token);
  if (!expiry) {
    return true;
  }

  const now = Math.floor(Date.now() / 1000);
  const bufferSeconds = 300;

  return now >= expiry - bufferSeconds;
}
