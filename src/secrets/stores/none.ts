import { product } from "../../shared/product.js";
import type { PreflightResult, SecretRef, SecretsProvider } from "./types.js";

export function notConfiguredMessage(refName = "<name>"): string {
  return `not configured: set secrets.provider and secrets.refs.${refName} in ${product().configFile}`;
}

export class SecretsNotConfiguredError extends Error {
  readonly code = "not-configured";
  constructor(message = notConfiguredMessage()) {
    super(message);
    this.name = "SecretsNotConfiguredError";
  }
}

export class NoneProvider implements SecretsProvider {
  readonly name = "none" as const;

  async isReady(): Promise<boolean> {
    return false;
  }

  async get(ref: SecretRef): Promise<string> {
    throw new SecretsNotConfiguredError(
      `${ref.field || "secret"}: no secrets backend is configured (${notConfiguredMessage()})`,
    );
  }

  async tryGet(): Promise<string | null> {
    return null;
  }

  async set(): Promise<void> {
    throw new SecretsNotConfiguredError();
  }

  async preflight(): Promise<PreflightResult> {
    return { ok: true, message: "no secrets backend configured" };
  }

  runPrefix(): string[] {
    return [];
  }
}
