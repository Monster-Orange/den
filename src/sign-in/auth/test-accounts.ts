
import { readDenConfig } from "../../shared/den-config.js";
import type { SecretRef } from "../../shared/secrets/index.js";

export type TestRole = "admin" | "user" | "beta" | "root_admin";

export interface TestAccountConfig {
  email: string;
  item: string;
  field?: string;
  vault?: string;
  environments?: string[];
}

export interface TestAccountsConfig {
  vault?: string;
  roles?: Partial<Record<TestRole, TestAccountConfig>>;
}

export const DEFAULT_TEST_ACCOUNTS_VAULT = "test-accounts";

export function readTestAccountsConfig(): TestAccountsConfig {
  try {
    return readDenConfig().test_accounts ?? {};
  } catch {
    return {};
  }
}

export function testAccountsVault(
  cfg: TestAccountsConfig = readTestAccountsConfig(),
): string {
  return cfg.vault?.trim() || DEFAULT_TEST_ACCOUNTS_VAULT;
}

export interface SharedTestAccount {
  email: string;
  ref: SecretRef;
}

export function sharedTestAccount(
  role: TestRole,
  environment: string,
  cfg: TestAccountsConfig = readTestAccountsConfig(),
): SharedTestAccount | undefined {
  const account = cfg.roles?.[role];
  if (!account?.email?.trim() || !account.item?.trim()) return undefined;
  if (
    Array.isArray(account.environments) &&
    !account.environments.includes(environment)
  ) {
    return undefined;
  }
  return {
    email: account.email.trim(),
    ref: {
      vault: account.vault?.trim() || testAccountsVault(cfg),
      item: account.item.trim(),
      field: account.field?.trim() || "password",
    },
  };
}
