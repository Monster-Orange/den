
import { type FullConfig } from "@playwright/test";
import { envSelector } from "../../../projects/environment/env-selector.js";
import { getApiToken } from "../../../sign-in/auth/api-token.js";
import type { Environment } from "../../../shared/types/index.js";

import { product } from "../../../shared/product.js";
async function globalSetup(_config: FullConfig) {
  const environment = (process.env.E2E_ENVIRONMENT as Environment) || "local";
  const envConfig = await envSelector.loadEnvironment(environment);

  const apiUrl = process.env.BASE_API_URL || envConfig.baseUrls.api;

  console.log(`\n🔌 Integration API Health Check`);
  console.log(`   Environment: ${environment}`);
  console.log(`   API URL:     ${apiUrl}\n`);

  const isDockerUrl =
    apiUrl.includes("localhost") || apiUrl.startsWith("http://");
  const needsVpn = apiUrl.includes(".internal.");

  try {
    let response: Response;
    try {
      response = await fetch(`${apiUrl}/healthz`, {
        method: "GET",
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      response = await fetch(apiUrl, {
        method: "GET",
        signal: AbortSignal.timeout(5000),
      });
    }

    console.log(`✅ API is reachable (status: ${response.status})`);
  } catch (error: unknown) {
    console.error(`❌ Cannot reach API: ${apiUrl}`);
    console.error(`   Error: ${(error as Error).message}`);

    if (isDockerUrl) {
      console.error(`\n💡 API service appears to be down.`);
      console.error(
        `   Start it first (for example: ${product().cli} up, or the API repo's own make up).\n`,
      );
    } else if (needsVpn) {
      console.error(`\n💡 Cannot reach VPN-protected API at ${apiUrl}.`);
      console.error(`   Check that your VPN is connected and try again.`);
      console.error(`\n   Note: Synthetic (browser) tests do NOT require VPN.`);
      console.error(`         Run: make test-syn-all env=${environment}\n`);
    } else {
      console.error(`\n💡 Check network connectivity and try again.\n`);
    }

    process.exit(1);
  }

  console.log(`\n🔑 Warming JWT token cache...`);
  for (const role of ["admin", "user"] as const) {
    try {
      await getApiToken(role, environment);
    } catch (err: unknown) {
      if ((err as Error).message?.includes("No credentials available")) {
        console.warn(
          `  ⚠  No credentials for ${role} — authenticated ${role} tests will fail`,
        );
        console.warn(
          `     set E2E_${role.toUpperCase()}_EMAIL / _PASSWORD, or set up the secrets backend (secrets.provider)`,
        );
      } else {
        console.error(
          `\n❌ Failed to fetch ${role} JWT: ${(err as Error).message}\n`,
        );
        process.exit(1);
      }
    }
  }
  console.log();
}

export default globalSetup;
