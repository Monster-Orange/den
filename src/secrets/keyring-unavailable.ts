export const KEYRING_UNAVAILABLE = "keyring_unavailable";

export class KeyringUnavailableError extends Error {
  readonly code = KEYRING_UNAVAILABLE;
  constructor(
    readonly provider: string,
    reason: string,
  ) {
    super(reason);
    this.name = "KeyringUnavailableError";
  }
}

export function keyringFailure(
  provider: string,
  message: string,
): KeyringUnavailableError | null {
  return /keyring/i.test(message)
    ? new KeyringUnavailableError(provider, message)
    : null;
}
