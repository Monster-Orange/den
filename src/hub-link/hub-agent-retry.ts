import { HubCallError } from "./hub.js";
import {
  AGENTS_NOT_COVERED,
  INSTALL_TOKEN_REQUIRED,
} from "./hub-agent-grant.js";

const FIRST_WAIT_MS = 5_000;
const OUTAGE_PAUSES_MS = [500, 1_500];

interface Wait {
  tries: number;
  until: number;
}

export class MintPacing {
  private readonly waits = new Map<string, Wait>();
  private readonly stopped = new Set<string>();

  constructor(private readonly now: () => number) {}

  backOff(key: string, capSeconds: number): void {
    const tries = (this.waits.get(key)?.tries ?? 0) + 1;
    const wait = Math.min(capSeconds * 1000, FIRST_WAIT_MS * 2 ** (tries - 1));
    this.waits.set(key, { tries, until: this.now() + wait });
  }

  hold(key: string, seconds: number): void {
    this.waits.set(key, {
      tries: this.waits.get(key)?.tries ?? 0,
      until: this.now() + seconds * 1000,
    });
  }

  stop(key: string): void {
    this.stopped.add(key);
  }

  waiting(key: string): boolean {
    return (
      this.stopped.has(key) || (this.waits.get(key)?.until ?? 0) > this.now()
    );
  }

  clear(key: string): void {
    this.waits.delete(key);
    this.stopped.delete(key);
  }

  reset(): void {
    this.waits.clear();
    this.stopped.clear();
  }
}

export const ROLE_CANNOT_MINT_CODES: readonly string[] = [
  "agents_manage_missing",
  "role_refused",
  "agent_role_refused",
  "guest_refused",
];

export type MintRefusal =
  | "connection_gone"
  | "not_allowed"
  | "cannot_mint"
  | "other_403"
  | "wrong_token"
  | "bad_request"
  | "not_offered"
  | "outage";

export function mintRefusal(e: unknown): MintRefusal {
  if (!(e instanceof HubCallError)) return "outage";
  if (e.kind === "rejected" || e.status === 401) return "connection_gone";
  if (e.code === INSTALL_TOKEN_REQUIRED) return "wrong_token";
  if (e.code === AGENTS_NOT_COVERED) return "not_allowed";
  if (e.code && ROLE_CANNOT_MINT_CODES.includes(e.code)) return "cannot_mint";
  if (e.kind === "forbidden" || e.status === 403) return "other_403";
  if (e.status === 404 || e.status === 405) return "not_offered";
  if (e.status === 400) return "bad_request";
  return "outage";
}

function shortOutage(e: unknown): boolean {
  return (
    e instanceof HubCallError &&
    (e.kind === "unreachable" || (e.status ?? 0) >= 500)
  );
}

export async function overShortOutage<T>(
  call: () => Promise<T>,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((done) => setTimeout(done, ms)),
): Promise<T> {
  for (const pause of OUTAGE_PAUSES_MS) {
    try {
      return await call();
    } catch (e) {
      if (!shortOutage(e)) throw e;
      await sleep(pause);
    }
  }
  return call();
}
