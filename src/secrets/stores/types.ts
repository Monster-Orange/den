
export interface SecretRef {
  vault: string;
  item: string;
  field: string;
  key?: string;
  scoped?: true;
}

export type SecretsProviderName = "none" | "doppler" | "1password" | "env";

export interface PreflightResult {
  ok: boolean;
  message?: string;
}

export interface SecretsProvider {
  readonly name: SecretsProviderName;
  isReady(): Promise<boolean>;
  get(ref: SecretRef): Promise<string>;
  tryGet(ref: SecretRef): Promise<string | null>;
  tryGetWithReason?(
    ref: SecretRef,
  ): Promise<{ value: string | null; reason?: string }>;
  set(ref: SecretRef, value: string): Promise<void>;
  delete?(ref: SecretRef, opts?: { wholeItem?: boolean }): Promise<void>;
  preflight(): Promise<PreflightResult>;
  runPrefix(): string[];
}
