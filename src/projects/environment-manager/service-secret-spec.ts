import { readManifest } from "../manifest/read-manifest.js";
import {
  assertSecretEnvSpec,
  type SecretEnvSpec,
} from "../../secrets/stores/secret-env.js";
import type { ResolvedService } from "../../shared/types/index.js";
import { product } from "../../shared/product.js";

export function startsService(command: string): boolean {
  return command === "up" || command === "restart";
}

export function serviceSecretEnvSpec(
  resolved: ResolvedService,
): SecretEnvSpec | undefined {
  const raw = readManifest(resolved.repoPath)?.services?.[resolved.subsystem]
    ?.secret_env;
  return assertSecretEnvSpec(
    raw,
    `${resolved.address}: services.${resolved.subsystem}.secret_env`,
  );
}
