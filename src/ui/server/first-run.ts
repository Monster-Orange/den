import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { CLAIM_NONCES_FILE } from "../../shared/claim-code.js";
import { WEB_SESSIONS_FILE } from "../../shared/web/web-session.js";

export const FIRST_RUN_FILE = "web-first-run.json";

export function signInTraces(stateDir: string): boolean {
  const read = (name: string): unknown => {
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(stateDir, name), "utf-8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      return null;
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  };
  const isObj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);
  const sessions = read(WEB_SESSIONS_FILE);
  if (sessions === null) return true;
  if (sessions !== undefined && !isObj(sessions)) return true;
  const claims = read(CLAIM_NONCES_FILE);
  if (claims === null) return true;
  if (claims !== undefined && (!isObj(claims) || Object.keys(claims).length))
    return true;
  return false;
}

type Via = string | undefined;

export interface FirstRunDeps {
  stateDir: () => string;
  sessionVias: () => Via[];
  ownerLinked: () => boolean;
  now?: () => number;
}

export function personVia(via: Via): boolean {
  return via !== "fixture" && via !== "agent-view";
}

export class FirstRun {
  private seen = false;
  constructor(private readonly deps: FirstRunDeps) {}

  private file(): string {
    return path.join(this.deps.stateDir(), FIRST_RUN_FILE);
  }

  done(): boolean {
    if (this.seen) return true;
    if (fs.existsSync(this.file())) return (this.seen = true);
    let before: boolean;
    try {
      before =
        this.deps.ownerLinked() ||
        this.deps.sessionVias().some(personVia) ||
        signInTraces(this.deps.stateDir());
    } catch {
      return true;
    }
    if (before) this.mark();
    return before;
  }

  mark(): void {
    this.seen = true;
    try {
      fs.mkdirSync(this.deps.stateDir(), { recursive: true, mode: 0o700 });
      if (!fs.existsSync(this.file()))
        writeFileAtomic(
          this.file(),
          `${JSON.stringify({ v: 1, at: new Date((this.deps.now ?? Date.now)()).toISOString() })}\n`,
          { mode: 0o600 },
        );
    } catch {
      /* empty */
    }
  }
}
