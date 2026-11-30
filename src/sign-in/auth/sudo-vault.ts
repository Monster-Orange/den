
import {
  getSecretsProvider,
  namedSecretRef,
  notConfiguredMessage,
  readSecretsConfig,
  secretsStatus,
  SecretsNotConfiguredError,
  type SecretRef,
  type SecretsConfig,
  type SecretsProviderName,
} from "../../secrets/stores/index.js";
import {
  readDenConfig,
  readUserConfig,
  writeUserConfig,
} from "../../shared/den-config.js";
import { envKey, product } from "../../shared/product.js";

export const SUDO_REF_NAME = "sudo";

export function sudoRef(): SecretRef | null {
  try {
    const cfg = readSecretsConfig();
    let team: SecretsConfig["refs"];
    try {
      team = readDenConfig().secrets?.refs;
    } catch {
      team = undefined;
    }
    const fromTeam = team?.[SUDO_REF_NAME]
      ? namedSecretRef(SUDO_REF_NAME, {
          ...cfg,
          refs: { [SUDO_REF_NAME]: team[SUDO_REF_NAME] },
        })
      : null;
    return fromTeam ?? namedSecretRef(SUDO_REF_NAME, cfg);
  } catch {
    return null;
  }
}

export function newSudoRef(
  backend: SecretsProviderName,
): Partial<SecretRef> | null {
  switch (backend) {
    case "1password":
      return { item: `${product().title} admin password`, field: "password" };
    case "doppler":
      return { key: envKey("LOCAL_ADMIN_PWD") };
    default:
      return null;
  }
}

export async function isSecretsBackendReady(): Promise<boolean> {
  if (!sudoRef()) return false;
  return getSecretsProvider().isReady();
}

export const isOpSignedIn = isSecretsBackendReady;

export async function readSudoFromVault(): Promise<string | null> {
  const ref = sudoRef();
  if (!ref) return null;
  return getSecretsProvider().tryGet(ref);
}

export async function hasSudoInVault(): Promise<boolean> {
  return (await readSudoFromVault()) !== null;
}

function withoutSecret(err: unknown, password: string): Error {
  const msg = String((err as Error)?.message ?? err)
    .split("\n")
    .filter((l) => !/^Command failed:/.test(l))
    .join(" ")
    .split(password)
    .join("***")
    .trim();
  return new Error(msg || "the secrets backend refused it");
}

export async function saveSudoToVault(
  password: string,
): Promise<{ ref: "configured" | "created" }> {
  const ref = sudoRef();
  if (ref) {
    try {
      await getSecretsProvider().set(ref, password);
    } catch (err) {
      throw withoutSecret(err, password);
    }
    return { ref: "configured" };
  }
  const st = secretsStatus(readSecretsConfig(), process.env);
  const fresh =
    !st.implicit && st.detect.available ? newSudoRef(st.backend) : null;
  const made = fresh
    ? namedSecretRef(
        SUDO_REF_NAME,
        { refs: { [SUDO_REF_NAME]: fresh } },
        st.backend,
      )
    : null;
  if (!fresh || !made)
    throw new SecretsNotConfiguredError(notConfiguredMessage(SUDO_REF_NAME));
  try {
    await getSecretsProvider().set(made, password);
  } catch (err) {
    throw withoutSecret(err, password);
  }
  const user = readUserConfig();
  const secrets = user.secrets ?? {};
  writeUserConfig({
    ...user,
    secrets: { ...secrets, refs: { ...secrets.refs, [SUDO_REF_NAME]: fresh } },
  });
  return { ref: "created" };
}

export interface SudoVaultStatus {
  backend: SecretsProviderName;
  label: string;
  configured: boolean;
  canSave: boolean;
  backendAvailable: boolean;
  reason?: string;
  configFile: string;
  hasStored: boolean;
  opAvailable: boolean;
}

export async function sudoVaultStatus(): Promise<SudoVaultStatus> {
  const cfg = readSecretsConfig();
  const ref = sudoRef();
  const pre = secretsStatus(cfg, process.env, { detect: false });
  const probe = !!ref || (!pre.implicit && pre.backend !== "none");
  const st = probe ? secretsStatus(cfg, process.env) : pre;
  const out = (
    backendAvailable: boolean,
    hasStored: boolean,
    reason?: string,
  ): SudoVaultStatus => ({
    backend: st.backend,
    label: st.label,
    configured: !!ref,
    canSave: backendAvailable && (!!ref || !!newSudoRef(st.backend)),
    backendAvailable,
    ...(reason ? { reason } : {}),
    configFile: product().configFile,
    hasStored,
    opAvailable: backendAvailable,
  });
  if (!ref)
    return out(
      probe && st.detect.available,
      false,
      notConfiguredMessage(SUDO_REF_NAME),
    );
  if (!st.detect.available)
    return out(false, false, `not available: ${st.detect.reason ?? ""}`.trim());
  if (!(await getSecretsProvider().isReady()))
    return out(false, false, `${st.label} is not signed in`);
  return out(true, await hasSudoInVault());
}

export function sudoVaultWhere(): { configured: boolean; label: string } {
  try {
    const st = secretsStatus(readSecretsConfig(), process.env, {
      detect: false,
    });
    return { configured: !!sudoRef(), label: st.label };
  } catch {
    return { configured: false, label: "" };
  }
}

export function secretsBackendLabel(): string {
  return secretsStatus().label;
}
