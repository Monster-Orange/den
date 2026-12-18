import { createHash, timingSafeEqual } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { panes } from "../sign-in/access-words.js";

export const FIXTURE_SETUP_SECRET_ENV_KEY = "FIXTURE_SETUP_SECRET";
export const FROM_SETUP_SECRET_FLAG = "--from-setup-secret";
export const SETUP_SECRET_AUDIT = "fixture person made from the setup secret";

export type SetupSecretRefusal =
  | "no_setup_secret"
  | "setup_secret_used"
  | "setup_secret_wrong";

const digest = (v: string) => createHash("sha256").update(v, "utf8").digest();

export const SETUP_SECRET_SPENT_FILE = "fixture-setup-secret.spent";
const SPENT_CONTEXT = "den-fixture-setup-spent-v1:";
const spentTag = (v: string) =>
  createHash("sha256")
    .update(SPENT_CONTEXT + v, "utf8")
    .digest("hex");

function spentTags(stateDir: string): Set<string> {
  try {
    return new Set(
      fs
        .readFileSync(path.join(stateDir, SETUP_SECRET_SPENT_FILE), "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => /^[0-9a-f]{64}$/.test(l)),
    );
  } catch {
    return new Set();
  }
}

export class SetupSecret {
  private held: Buffer | null;
  private tag: string | null;
  private spent: boolean;
  private stateDir: string | null;

  constructor(value: string | null | undefined, stateDir?: string) {
    const v = typeof value === "string" ? value : "";
    this.held = v ? digest(v) : null;
    this.tag = v ? spentTag(v) : null;
    this.stateDir = stateDir ?? null;
    this.spent =
      !!this.tag && !!this.stateDir && spentTags(this.stateDir).has(this.tag);
    if (this.spent) this.held = null;
  }

  get waiting(): boolean {
    return this.held !== null;
  }

  drop(): void {
    this.held = null;
    this.tag = null;
    this.spent = false;
  }

  take(
    presented: unknown,
  ): { ok: true } | { ok: false; code: SetupSecretRefusal } {
    if (this.spent) return { ok: false, code: "setup_secret_used" };
    if (!this.held) return { ok: false, code: "no_setup_secret" };
    const want = this.held;
    this.held = null;
    this.spent = true;
    if (this.stateDir && this.tag) {
      try {
        fs.appendFileSync(
          path.join(this.stateDir, SETUP_SECRET_SPENT_FILE),
          `${this.tag}\n`,
          { mode: 0o600 },
        );
      } catch {
        return { ok: false, code: "setup_secret_used" };
      }
    }
    const got = digest(typeof presented === "string" ? presented : "");
    return timingSafeEqual(got, want)
      ? { ok: true }
      : { ok: false, code: "setup_secret_wrong" };
  }
}

export function setupSecretRefusal(
  code: SetupSecretRefusal,
  cli: string,
): string {
  switch (code) {
    case "no_setup_secret":
      return (
        "This install wasn't started with a setup value, so it can't make the test person " +
        `this way. Start it with the launcher's setup value, or press ${panes.test()} in a browser.`
      );
    case "setup_secret_used":
      return (
        "The setup value was already used on this install; it works once. Restart the test " +
        `install with a new one, or sign in as the fixture person with \`${cli} web fixture-login\`.`
      );
    case "setup_secret_wrong":
      return (
        "That setup value doesn't match the one this install was started with. It is spent " +
        "now: restart the test install with a new one."
      );
  }
}

export type FixtureMadeBy = "setup-secret" | "settings" | "creation" | "grant";
export const FIXTURE_MADE_BY_FILE = "fixture-person.made-by";
const MADE_BY = new Set<FixtureMadeBy>([
  "grant",
  "setup-secret",
  "settings",
  "creation",
]);

export function writeFixtureMadeBy(stateDir: string, how: FixtureMadeBy): void {
  try {
    writeFileAtomic(path.join(stateDir, FIXTURE_MADE_BY_FILE), `${how}\n`, {
      mode: 0o600,
    });
  } catch {
    /* empty */
  }
}

export function readFixtureMadeBy(stateDir: string): FixtureMadeBy | null {
  try {
    const v = fs
      .readFileSync(path.join(stateDir, FIXTURE_MADE_BY_FILE), "utf8")
      .trim() as FixtureMadeBy;
    return MADE_BY.has(v) ? v : null;
  } catch {
    return null;
  }
}
