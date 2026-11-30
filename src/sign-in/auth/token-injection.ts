
import type { Page, BrowserContext } from "@playwright/test";
import type { TokenSet } from "../../shared/types/index.js";
import type { Auth0Helper } from "./auth0-helper.js";

export async function injectAuth0Tokens(
  page: Page,
  tokens: TokenSet,
  baseUrl: string,
): Promise<void> {
  await page.goto(baseUrl);

  await page.evaluate(
    ({ accessToken, idToken, refreshToken, expiresIn }) => {
      const auth0Key = `@@auth0spajs@@::${window.location.origin}`;

      const expiresAt = Date.now() + (expiresIn || 3600) * 1000;

      const auth0Data = {
        body: {
          access_token: accessToken,
          id_token: idToken,
          refresh_token: refreshToken,
          expires_in: expiresIn || 3600,
          token_type: "Bearer",
          scope: "openid profile email",
        },
        expiresAt,
      };

      localStorage.setItem(auth0Key, JSON.stringify(auth0Data));

      localStorage.setItem("id_token", idToken || "");
      localStorage.setItem("access_token", accessToken);

      console.log("✓ Auth0 tokens injected into localStorage");
    },
    {
      accessToken: tokens.access_token,
      idToken: tokens.id_token,
      refreshToken: tokens.refresh_token,
      expiresIn: tokens.expires_in,
    },
  );
}

export async function injectAuth0Session(
  context: BrowserContext,
  tokens: TokenSet,
  baseUrl: string,
): Promise<void> {
  const page = await context.newPage();

  try {
    const response = await page.request.post(`${baseUrl}/api/auth/callback`, {
      data: {
        code: tokens.access_token,
        state: "test-state",
      },
      failOnStatusCode: false,
    });

    if (response.ok()) {
      console.log("✓ Auth0 session established via API callback");
    } else {
      console.warn(
        `⚠️  Auth callback returned status ${response.status()}, falling back to localStorage`,
      );
      await injectAuth0Tokens(page, tokens, baseUrl);
    }
  } catch (error) {
    console.warn(
      `⚠️  Auth callback failed: ${(error as Error).message}, falling back to localStorage`,
    );
    await injectAuth0Tokens(page, tokens, baseUrl);
  } finally {
    await page.close();
  }
}

export async function setupAuthenticatedPage(
  page: Page,
  username: string,
  password: string,
  auth0Helper: Auth0Helper,
  baseUrl: string,
): Promise<TokenSet> {
  console.log(`🔐 Getting JWT tokens for ${username}...`);
  const tokens = await auth0Helper.loginWithPassword(username, password);
  console.log("✓ JWT tokens received");

  await injectAuth0Tokens(page, tokens, baseUrl);

  return tokens;
}

export async function hasValidAuthTokens(page: Page): Promise<boolean> {
  return await page.evaluate(() => {
    const auth0Keys = Object.keys(localStorage).filter((key) =>
      key.includes("@@auth0spajs@@"),
    );

    if (auth0Keys.length === 0) {
      return false;
    }

    try {
      const auth0Data = JSON.parse(localStorage.getItem(auth0Keys[0]) || "{}");
      const expiresAt = auth0Data.expiresAt || 0;
      const now = Date.now();

      return now < expiresAt;
    } catch {
      return false;
    }
  });
}

export async function clearAuthTokens(page: Page): Promise<void> {
  await page.evaluate(() => {
    const auth0Keys = Object.keys(localStorage).filter(
      (key) => key.includes("auth0") || key.includes("@@auth0spajs@@"),
    );
    auth0Keys.forEach((key) => localStorage.removeItem(key));

    localStorage.removeItem("id_token");
    localStorage.removeItem("access_token");

    console.log("✓ Auth tokens cleared from localStorage");
  });
}
