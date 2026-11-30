import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { product } from "../shared/product.js";

export const TEST_ANNOUNCE_ENV_KEY = "TEST_ANNOUNCE";
export const SETUP_GRANT_SPENT_DIR = "fixture-grant.spent.d";
export const SETUP_GRANT_DEFAULT_SECONDS = 30;
export const SETUP_GRANT_MAX_SECONDS = 120;
const ANNOUNCE_MAX_BYTES = 4096;
const GRANT_MAX_CHARS = 512;
const GRANT_KEY_LABEL = "den-816-setup-grant-v1";
const HEX16 = /^[0-9a-f]{16}$/;

const real = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};
const uid = (): number | null =>
  typeof process.getuid === "function" ? process.getuid() : null;

export function announceDir(home: string = os.homedir()): string {
  return path.join(home, `.${product().cli}`, "test-installs");
}

export function installIdOf(stateDir: string): string {
  return createHash("sha256").update(real(stateDir)).digest("hex").slice(0, 16);
}

export interface Announced {
  id: string;
  stateDir: string;
  port: number;
  pid: number;
  startedAt: string;
}

export function announceTestInstall(
  dir: string,
  o: { stateDir: string; port: number; pid: number; now?: Date },
): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const stateDir = real(o.stateDir);
  const id = installIdOf(stateDir);
  const body: Announced = {
    id,
    stateDir,
    port: o.port,
    pid: o.pid,
    startedAt: (o.now ?? new Date()).toISOString(),
  };
  writeFileAtomic(path.join(dir, `${id}.json`), JSON.stringify(body) + "\n", {
    mode: 0o600,
  });
}

export function unannounceTestInstall(dir: string, stateDir: string): void {
  try {
    fs.rmSync(path.join(dir, `${installIdOf(stateDir)}.json`), {
      force: true,
    });
  } catch {
    /* empty */
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readAnnouncement(file: string): Announced | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const st = fs.fstatSync(fd);
    if (!st.isFile() || (st.mode & 0o777) !== 0o600) return null;
    if (uid() !== null && st.uid !== uid()) return null;
    if (st.size > ANNOUNCE_MAX_BYTES) return null;
    const buf = Buffer.alloc(st.size);
    fs.readSync(fd, buf, 0, st.size, 0);
    const v = JSON.parse(buf.toString("utf8")) as Record<string, unknown>;
    if (typeof v.stateDir !== "string" || !path.isAbsolute(v.stateDir))
      return null;
    if (
      typeof v.port !== "number" ||
      !Number.isInteger(v.port) ||
      v.port < 1024 ||
      v.port > 65535
    )
      return null;
    if (typeof v.pid !== "number" || !Number.isInteger(v.pid) || v.pid < 1)
      return null;
    return {
      id: "",
      stateDir: v.stateDir,
      port: v.port,
      pid: v.pid,
      startedAt: typeof v.startedAt === "string" ? v.startedAt : "",
    };
  } catch {
    return null;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function stateDirOk(stateDir: string, ownStateDir: string): boolean {
  try {
    const st = fs.lstatSync(stateDir);
    if (!st.isDirectory() || (st.mode & 0o777) !== 0o700) return false;
    if (uid() !== null && st.uid !== uid()) return false;
    if (real(stateDir) !== stateDir) return false;
    if (real(stateDir) === real(ownStateDir)) return false;
    const secret = fs.lstatSync(path.join(stateDir, "web.secret"));
    return secret.isFile();
  } catch {
    return false;
  }
}

export function listAnnounced(
  dir: string,
  o: { ownStateDir: string },
): Announced[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const out: Announced[] = [];
  for (const n of names.sort()) {
    const a = readAnnouncement(path.join(dir, n));
    if (!a || !stateDirOk(a.stateDir, o.ownStateDir) || !alive(a.pid)) continue;
    out.push({ ...a, id: installIdOf(a.stateDir) });
  }
  return out;
}

export function setupGrantKey(secret: Buffer): Buffer {
  return createHmac("sha256", secret).update(GRANT_KEY_LABEL).digest();
}

const macOf = (secret: Buffer, msg: string) =>
  createHmac("sha256", setupGrantKey(secret)).update(msg).digest("base64url");

export function mintSetupGrant(o: {
  secret: Buffer;
  id: string;
  from: string;
  ttlSeconds?: number;
  now?: number;
}): string {
  const exp = Math.floor(
    ((o.now ?? Date.now()) +
      (o.ttlSeconds ?? SETUP_GRANT_DEFAULT_SECONDS) * 1000) /
      1000,
  );
  const nonce = randomBytes(16).toString("hex");
  const head = ["v1", o.id, o.from, nonce, String(exp)];
  return [...head, macOf(o.secret, head.join("|"))].join(".");
}

export type GrantRefusal =
  | "bad_grant"
  | "not_this_install"
  | "expired"
  | "too_long"
  | "spent"
  | "cannot_spend";

const spentTag = (g: string) =>
  createHash("sha256").update(`den-816-grant-spent-v1:${g}`).digest("hex");

export function spentMarkerPath(stateDir: string, grant: string): string {
  return path.join(stateDir, SETUP_GRANT_SPENT_DIR, spentTag(grant));
}

export function takeSetupGrant(
  grant: string,
  o: { secret: Buffer; stateDir: string; now?: number; maxSeconds?: number },
): { ok: true; from: string } | { ok: false; code: GrantRefusal } {
  if (typeof grant !== "string" || grant.length > GRANT_MAX_CHARS)
    return { ok: false, code: "bad_grant" };
  const parts = grant.split(".");
  if (parts.length !== 6 || parts[0] !== "v1")
    return { ok: false, code: "bad_grant" };
  const [, id, from, nonce, expS, mac] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (!HEX16.test(id) || !HEX16.test(from) || !/^[0-9a-f]{32}$/.test(nonce))
    return { ok: false, code: "bad_grant" };
  if (!/^\d{1,12}$/.test(expS)) return { ok: false, code: "bad_grant" };
  const want = Buffer.from(
    macOf(o.secret, parts.slice(0, 5).join("|")),
    "utf8",
  );
  const got = Buffer.from(mac, "utf8");
  const a = createHash("sha256").update(want).digest();
  const b = createHash("sha256").update(got).digest();
  if (!timingSafeEqual(a, b)) return { ok: false, code: "bad_grant" };
  if (id !== installIdOf(o.stateDir))
    return { ok: false, code: "not_this_install" };
  const now = Math.floor((o.now ?? Date.now()) / 1000);
  const exp = Number(expS);
  const max = Math.min(
    o.maxSeconds ?? SETUP_GRANT_MAX_SECONDS,
    SETUP_GRANT_MAX_SECONDS,
  );
  if (exp <= now) return { ok: false, code: "expired" };
  if (exp - now > max) return { ok: false, code: "too_long" };
  const marker = spentMarkerPath(o.stateDir, grant);
  try {
    fs.mkdirSync(path.dirname(marker), { recursive: true, mode: 0o700 });
    fs.closeSync(fs.openSync(marker, "wx", 0o600));
  } catch (e) {
    return {
      ok: false,
      code:
        (e as NodeJS.ErrnoException).code === "EEXIST"
          ? "spent"
          : "cannot_spend",
    };
  }
  return { ok: true, from };
}
