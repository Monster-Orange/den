import { createHash, randomBytes, timingSafeEqual } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readStateJson } from "../shared/state-backup.js";

export const RUNNER_TOKEN_PREFIX = "den_gr_";
const TOKEN_RE = /^den_gr_([0-9a-f]{16})_[A-Za-z0-9_-]{43}$/;
const ID_RE = /^[0-9a-f]{16}$/;
export const RUNNER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const TOUCH_MS = 60_000;

export interface RunnerView {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
}

interface Stored extends RunnerView {
  hash: string;
}

const sha = (t: string) => createHash("sha256").update(t).digest();
const NONE = Buffer.alloc(32);

const view = (r: Stored): RunnerView => {
  const { hash: _hash, ...v } = r;
  return v;
};

const str = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.length <= max ? v : undefined;

function parse(v: unknown): Stored | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const id = str(r.id, 16);
  const hash = str(r.hash, 64);
  const name = str(r.name, 64);
  const createdAt = str(r.createdAt, 64);
  if (
    !id ||
    !ID_RE.test(id) ||
    !hash ||
    !/^[0-9a-f]{64}$/.test(hash) ||
    !name ||
    !RUNNER_NAME_RE.test(name) ||
    !createdAt
  )
    return null;
  const lastUsedAt = str(r.lastUsedAt, 64);
  const revokedAt = str(r.revokedAt, 64);
  return {
    id,
    hash,
    name,
    createdAt,
    ...(lastUsedAt ? { lastUsedAt } : {}),
    ...(revokedAt ? { revokedAt } : {}),
  };
}

export type RunnerCheck =
  | { ok: true; runner: RunnerView }
  | { ok: false; code: "bad_token" | "token_revoked" };

export class RunnerTokens {
  private readonly file: string;

  constructor(
    private readonly stateDir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.file = path.join(stateDir, "gate", "runner-tokens.json");
  }

  static at(stateDir: string, now?: () => number): RunnerTokens {
    return new RunnerTokens(stateDir, now);
  }

  private read(): Stored[] {
    try {
      const r = readStateJson(this.stateDir, this.file);
      if (!r.ok) return [];
      const v = (r.value ?? {}) as {
        tokens?: unknown;
      };
      return Array.isArray(v.tokens)
        ? v.tokens.map(parse).filter((r): r is Stored => !!r)
        : [];
    } catch {
      return [];
    }
  }

  private write(tokens: Stored[]): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    writeFileAtomic(this.file, `${JSON.stringify({ tokens }, null, 2)}\n`, {
      mode: 0o600,
    });
  }

  create(name: string): { token: string; view: RunnerView } {
    if (!RUNNER_NAME_RE.test(name))
      throw new Error(
        "a runner's name is letters, digits, dot, dash or underscore, at most 64",
      );
    const tokens = this.read();
    if (tokens.some((t) => t.name === name && !t.revokedAt))
      throw new Error(
        `a runner named ${name} has a token already: revoke it first`,
      );
    let id: string;
    do id = randomBytes(8).toString("hex");
    while (tokens.some((t) => t.id === id));
    const token = `${RUNNER_TOKEN_PREFIX}${id}_${randomBytes(32).toString("base64url")}`;
    const rec: Stored = {
      id,
      hash: sha(token).toString("hex"),
      name,
      createdAt: new Date(this.now()).toISOString(),
    };
    this.write([...tokens, rec]);
    return { token, view: view(rec) };
  }

  list(): RunnerView[] {
    return this.read()
      .map(view)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  named(name: string): boolean {
    return this.read().some((t) => t.name === name && !t.revokedAt);
  }

  revoke(id: unknown): RunnerView | null {
    if (typeof id !== "string" || !ID_RE.test(id)) return null;
    const tokens = this.read();
    const t = tokens.find((x) => x.id === id);
    if (!t) return null;
    if (!t.revokedAt) {
      t.revokedAt = new Date(this.now()).toISOString();
      this.write(tokens);
    }
    return view(t);
  }

  check(token: unknown): RunnerCheck {
    const m =
      typeof token === "string" && token.length <= 128
        ? TOKEN_RE.exec(token)
        : null;
    const tokens = m ? this.read() : [];
    const rec = m ? tokens.find((t) => t.id === m[1]) : undefined;
    const want = rec ? Buffer.from(rec.hash, "hex") : NONE;
    const same = timingSafeEqual(
      sha(typeof token === "string" ? token : ""),
      want,
    );
    if (!rec || !same) return { ok: false, code: "bad_token" };
    if (rec.revokedAt) return { ok: false, code: "token_revoked" };
    const t = this.now();
    if (!rec.lastUsedAt || t - Date.parse(rec.lastUsedAt) > TOUCH_MS)
      this.touch(rec.id, t);
    return { ok: true, runner: view(rec) };
  }

  private touch(id: string, t: number): void {
    try {
      const fresh = this.read();
      const r = fresh.find((x) => x.id === id);
      if (!r || r.revokedAt) return;
      r.lastUsedAt = new Date(t).toISOString();
      this.write(fresh);
    } catch {
      /* empty */
    }
  }

  live(id: string): boolean {
    return this.read().some((t) => t.id === id && !t.revokedAt);
  }
}
